import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError, HttpDawamApi, normalizeBaseUrl } from './api/client';
import { FixtureDawamApi } from './api/fixtureClient';
import {
  AttendanceEvent,
  BootstrapResponse,
  DEMO_ACTORS,
  DawamApi,
  DemoActor,
  PayrollPreview,
  isCompatibleVerification,
} from './api/types';
import { AttendanceTable } from './components/AttendanceTable';
import { OutboxPanel } from './components/OutboxPanel';
import { PayrollPanel } from './components/PayrollPanel';
import { PunchCard, PunchSubmission } from './components/PunchCard';
import { IndexedDbOutbox, OutboxRecord } from './outbox/indexedDbOutbox';

export type TransportMode = 'api' | 'fixture';

export interface AppProps {
  injectedApi?: DawamApi;
  injectedOutbox?: IndexedDbOutbox;
  initialMode?: TransportMode;
  initialActor?: DemoActor;
}

const DEFAULT_API_BASE_URL = normalizeBaseUrl(
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3000',
);

const ACTOR_LABELS: Record<DemoActor, string> = {
  'employee-1': 'موظف ١ (employee-1)',
  'employee-2': 'موظف ٢ (employee-2)',
  kiosk: 'كشك الفرع (kiosk)',
  admin: 'مدير النظام (admin)',
  accountant: 'المحاسب (accountant)',
};

function formatApiError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return `${err.message} [${err.code}${err.status ? ` · HTTP ${err.status}` : ''}]`;
  }
  return err instanceof Error ? err.message : 'حدث خطأ غير متوقع في الاتصال بالخادم';
}

export function App({
  injectedApi,
  injectedOutbox,
  initialMode = 'api',
  initialActor = 'employee-1',
}: AppProps) {
  const [mode, setMode] = useState<TransportMode>(injectedApi?.kind ?? initialMode);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(DEFAULT_API_BASE_URL);
  const [actor, setActor] = useState<DemoActor>(initialActor);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const fixtureRef = useRef<FixtureDawamApi | null>(null);
  if (!fixtureRef.current) {
    fixtureRef.current = new FixtureDawamApi();
  }

  const outbox = useMemo(() => injectedOutbox ?? new IndexedDbOutbox(), [injectedOutbox]);

  const api: DawamApi = useMemo(() => {
    if (injectedApi && injectedApi.kind === mode) {
      return injectedApi;
    }
    if (mode === 'fixture') {
      return fixtureRef.current!;
    }
    return new HttpDawamApi(apiBaseUrl);
  }, [injectedApi, mode, apiBaseUrl]);

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [payroll, setPayroll] = useState<PayrollPreview | null>(null);
  const [payrollEmployeeId, setPayrollEmployeeId] = useState<string>('employee-1');
  const [payrollMonth, setPayrollMonth] = useState<string>('2026-12');
  const [outboxItems, setOutboxItems] = useState<OutboxRecord[]>([]);

  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [syncingOutbox, setSyncingOutbox] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const refreshOutbox = useCallback(async () => {
    const items = await outbox.list();
    setOutboxItems(items);
  }, [outbox]);

  const loadActorData = useCallback(async () => {
    setLoadingData(true);
    setApiError(null);
    try {
      const boot = await api.bootstrap(actor);
      setBootstrap(boot);

      const role = boot.actor.role;
      const targetEmpId =
        role === 'employee'
          ? (boot.actor.employeeId ?? actor)
          : boot.employees.some((e) => e.id === payrollEmployeeId)
            ? payrollEmployeeId
            : (boot.employees[0]?.id ?? 'employee-1');

      if (role === 'employee' && targetEmpId !== payrollEmployeeId) {
        setPayrollEmployeeId(targetEmpId);
      }

      if (role === 'kiosk') {
        setEvents([]);
        setPayroll(null);
      } else {
        const [attRes, payRes] = await Promise.all([
          api.listAttendance(actor),
          api.payrollPreview(actor, targetEmpId, payrollMonth),
        ]);
        setEvents(attRes.events);
        setPayroll(payRes);
      }
    } catch (err) {
      // Explicit API failure state: never silently substitute fixture data.
      setApiError(formatApiError(err));
      setBootstrap(null);
      setEvents([]);
      setPayroll(null);
    } finally {
      setLoadingData(false);
    }
  }, [api, actor, payrollEmployeeId, payrollMonth]);

  const refreshPayrollOnly = useCallback(async () => {
    if (!bootstrap || bootstrap.actor.role === 'kiosk') return;
    setLoadingData(true);
    setApiError(null);
    try {
      const targetId =
        bootstrap.actor.role === 'employee'
          ? (bootstrap.actor.employeeId ?? actor)
          : payrollEmployeeId;
      const payRes = await api.payrollPreview(actor, targetId, payrollMonth);
      setPayroll(payRes);
    } catch (err) {
      setApiError(formatApiError(err));
    } finally {
      setLoadingData(false);
    }
  }, [api, actor, bootstrap, payrollEmployeeId, payrollMonth]);

  const handleFlushPending = useCallback(async () => {
    setSyncingOutbox(true);
    setStatusNotice(null);
    try {
      const summary = await outbox.flushPending(api, { includeFailed: true });
      await refreshOutbox();
      if (summary.attempted > 0) {
        setStatusNotice(
          `نتيجة المزامنة: ${summary.synced} متزامن (${summary.review} للمراجعة)، ${summary.conflicts} تعارض، ${summary.rejected} مرفوض، ${summary.failed} فشل.`,
        );
      }
      if (summary.synced > 0) {
        await loadActorData();
      }
    } finally {
      setSyncingOutbox(false);
    }
  }, [outbox, api, refreshOutbox, loadActorData]);

  useEffect(() => {
    void refreshOutbox();
  }, [refreshOutbox]);

  useEffect(() => {
    void loadActorData();
  }, [loadActorData]);

  useEffect(() => {
    function onOnline() {
      setIsOnline(true);
      void handleFlushPending();
    }
    function onOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleFlushPending]);

  async function handleSubmitPunch(submission: PunchSubmission) {
    setStatusNotice(null);
    if (!isCompatibleVerification(submission.source, submission.verification)) {
      setStatusNotice('تم رفض الإرسال محلياً: طريقة التحقق غير متوافقة مع مصدر التسجيل.');
      return;
    }
    const record = await outbox.enqueue(actor, {
      employeeId: submission.employeeId,
      kind: submission.kind,
      occurredAt: new Date().toISOString(),
      source: submission.source,
      verification: submission.verification,
    });
    await refreshOutbox();

    if (!isOnline && mode === 'api') {
      setStatusNotice('المتصفح غير متصل: تم حفظ الحدث محلياً في IndexedDB وسيُرسل عند عودة الاتصال.');
      return;
    }

    setSyncingOutbox(true);
    try {
      const sent = await outbox.sendItem(record.clientEventId, api);
      await refreshOutbox();
      if (sent?.status === 'synced') {
        setStatusNotice(
          sent.serverStatus === 'REVIEW'
            ? 'تم الإرسال للخادم، وتم تصنيف الحدث للمراجعة (REVIEW).'
            : 'تم تسجيل الحدث بنجاح على الخادم (ACCEPTED).',
        );
        if (bootstrap?.actor.role !== 'kiosk') {
          await loadActorData();
        }
      } else if (sent?.status === 'conflict') {
        setStatusNotice('تعارض (409): معرف الحدث مستخدم بحمولة مختلفة.');
      } else if (sent?.status === 'rejected') {
        setStatusNotice(
          sent.lastError ?? 'تم رفض الحدث نهائياً من الخادم (HTTP 400) ولن تتم إعادة محاولته.',
        );
      } else if (sent?.status === 'failed') {
        setStatusNotice(
          `بقي الحدث في صندوق المزامنة المحلي: ${sent.lastError ?? 'تعذر الإرسال للخادم'}.`,
        );
      }
    } finally {
      setSyncingOutbox(false);
    }
  }

  async function handleRetryItem(clientEventId: string) {
    setSyncingOutbox(true);
    setStatusNotice(null);
    try {
      const sent = await outbox.sendItem(clientEventId, api);
      await refreshOutbox();
      if (sent?.status === 'synced') {
        setStatusNotice('نجحت إعادة المحاولة وتمت مزامنة الحدث.');
        await loadActorData();
      } else if (sent?.lastError) {
        setStatusNotice(`تعذرت إعادة المحاولة: ${sent.lastError}`);
      }
    } finally {
      setSyncingOutbox(false);
    }
  }

  async function handleClearSynced() {
    const removed = await outbox.clearSynced();
    await refreshOutbox();
    setStatusNotice(`تم تنظيف ${removed} حدث متزامن من القائمة المحلية.`);
  }

  const effectiveRole = bootstrap?.actor.role ?? (actor === 'kiosk' ? 'kiosk' : actor === 'admin' || actor === 'accountant' ? actor : 'employee');
  const employees = bootstrap?.employees ?? [];

  return (
    <>
      <div className="demo-ribbon" role="banner">
        <span>
          <strong>نموذج أولي تجريبي (DEMO)</strong> — بيانات اصطناعية فقط، بدون مصادقة فعلية أو بيانات حقيقية.
        </span>
        <span>
          {mode === 'fixture'
            ? 'المصدر: وضع المحاكاة المحلي (Fixture) لاختبار الواجهة فقط'
            : `المصدر: API (${apiBaseUrl})`}
        </span>
      </div>

      <div className="app-shell">
        <header className="topbar">
          <div className="brand-block">
            <h1>دوام — بوابة الحضور التجريبية</h1>
            <p>
              {bootstrap
                ? `${bootstrap.branch.name} · المعرف التجريبي: ${bootstrap.actor.id}`
                : 'واجهة PWA عربية أولاً (RTL) مع صندوق مزامنة محلي'}
            </p>
            <div className="status-bar" style={{ marginTop: '0.5rem' }}>
              <span className={`pill ${isOnline ? 'ok' : 'warn'}`}>
                {isOnline ? 'الشبكة متصلة' : 'غير متصل بالشبكة'}
              </span>
              <span className={`pill ${mode === 'fixture' ? 'warn' : 'ok'}`}>
                {mode === 'fixture' ? 'وضع محاكاة محلي' : 'وضع API حقيقي'}
              </span>
            </div>
          </div>

          <div className="controls-grid">
            <div className="field">
              <label htmlFor="actor-select">الممثل التجريبي (X-Dawam-Demo-Actor)</label>
              <select
                id="actor-select"
                value={actor}
                onChange={(e) => setActor(e.target.value as DemoActor)}
              >
                {DEMO_ACTORS.map((a) => (
                  <option key={a} value={a}>
                    {ACTOR_LABELS[a]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="transport-mode">مصدر البيانات</label>
              <select
                id="transport-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as TransportMode)}
              >
                <option value="api">خادم API الحقيقي</option>
                <option value="fixture">وضع المحاكاة المحلي (Fixture)</option>
              </select>
            </div>

            {mode === 'api' && (
              <div className="field">
                <label htmlFor="api-base-url">عنوان الخادم (API Base URL)</label>
                <input
                  id="api-base-url"
                  type="url"
                  dir="ltr"
                  value={apiBaseUrl}
                  onChange={(e) => setApiBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:3000"
                />
              </div>
            )}
          </div>
        </header>

        {apiError && (
          <div className="alert err" role="alert">
            <div>
              <strong>فشل الاتصال بالخادم (لم يتم التحويل التلقائي إلى المحاكاة): </strong>
              <span>{apiError}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadActorData()}
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="alert warn" role="status" aria-live="polite">
            <span>{statusNotice}</span>
          </div>
        )}

        <main className="main-grid">
          {(effectiveRole === 'employee' || effectiveRole === 'kiosk') && (
            <PunchCard
              mode={effectiveRole === 'kiosk' ? 'kiosk' : 'employee'}
              employees={employees}
              fixedEmployeeId={
                effectiveRole === 'employee' ? (bootstrap?.actor.employeeId ?? actor) : undefined
              }
              busy={syncingOutbox}
              onSubmitPunch={handleSubmitPunch}
            />
          )}

          <OutboxPanel
            items={outboxItems}
            syncing={syncingOutbox}
            onFlushPending={handleFlushPending}
            onRetryItem={handleRetryItem}
            onClearSynced={handleClearSynced}
          />

          {effectiveRole === 'kiosk' ? (
            <section className="card card-full" aria-label="صلاحيات الكشك">
              <div className="card-header">
                <h2>نطاق الكشك التجريبي</h2>
                <span className="pill warn">صلاحية مقيدة</span>
              </div>
              <p className="muted">
                حسب العقد المشترك، حساب الكشك مخصص لتسجيل حضور وانصراف موظفي الفرع فقط ولا يمكنه عرض
                سجلات الحضور أو معاينة الرواتب.
              </p>
            </section>
          ) : (
            <>
              <AttendanceTable
                role={effectiveRole}
                events={events}
                employees={employees}
                loading={loadingData}
                onRefresh={loadActorData}
              />

              <PayrollPanel
                role={effectiveRole}
                employees={employees}
                selectedEmployeeId={payrollEmployeeId}
                month={payrollMonth}
                preview={payroll}
                loading={loadingData}
                onChangeEmployee={(id) => setPayrollEmployeeId(id)}
                onChangeMonth={(m) => setPayrollMonth(m)}
                onRefresh={refreshPayrollOnly}
              />
            </>
          )}
        </main>

        <footer className="footer-note">
          دوام V1-002 — نموذج أولي تجريبي ببيانات اصطناعية فقط. التوقيتات بتوقيت UTC والمبالغ بالدينار العراقي (IQD).
        </footer>
      </div>
    </>
  );
}

export default App;
