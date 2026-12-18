import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError, HttpDawamApi, isAuthFailureError } from './api/client';
import {
  AttendanceEvent,
  BootstrapActor,
  BootstrapResponse,
  DawamApi,
  PayrollPreview,
  isCompatibleVerification,
} from './api/types';
import { AttendanceTable } from './components/AttendanceTable';
import { LoginErrorState, LoginForm } from './components/LoginForm';
import { OutboxPanel } from './components/OutboxPanel';
import { PayrollPanel } from './components/PayrollPanel';
import { PunchCard, PunchSubmission } from './components/PunchCard';
import { IndexedDbOutbox, OutboxRecord, OutboxScope } from './outbox/indexedDbOutbox';

export type AuthStatus =
  | 'checking'
  | 'unauthenticated'
  | 'authenticated'
  | 'offline_logout_locked';

export interface AppProps {
  injectedApi?: DawamApi;
  injectedOutbox?: IndexedDbOutbox;
  apiOrigin?: string;
}

const ROLE_LABELS: Record<BootstrapActor['role'], string> = {
  admin: 'مدير النظام (admin)',
  accountant: 'المحاسب (accountant)',
  employee: 'موظف (employee)',
  kiosk: 'كشك الفرع (kiosk)',
};

function formatApiError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return `${err.message} [${err.code}${err.status ? ` · HTTP ${err.status}` : ''}]`;
  }
  return err instanceof Error ? err.message : 'حدث خطأ غير متوقع في الاتصال بالخادم';
}

function defaultApiOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:5174';
}

export function App({ injectedApi, injectedOutbox, apiOrigin }: AppProps) {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const resolvedOrigin = useMemo(() => apiOrigin ?? defaultApiOrigin(), [apiOrigin]);
  const outbox = useMemo(() => injectedOutbox ?? new IndexedDbOutbox(), [injectedOutbox]);
  const api: DawamApi = useMemo(() => injectedApi ?? new HttpDawamApi(''), [injectedApi]);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [sessionActor, setSessionActor] = useState<BootstrapActor | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<LoginErrorState | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [offlineLogoutError, setOfflineLogoutError] = useState<string | null>(null);

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [payroll, setPayroll] = useState<PayrollPreview | null>(null);
  const [payrollEmployeeId, setPayrollEmployeeId] = useState<string>('');
  const [payrollMonth, setPayrollMonth] = useState<string>('2026-12');
  const [outboxItems, setOutboxItems] = useState<OutboxRecord[]>([]);

  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [syncingOutbox, setSyncingOutbox] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const currentScope: OutboxScope | null = useMemo(() => {
    if (!sessionActor) return null;
    return {
      companyId: sessionActor.companyId,
      actorId: sessionActor.id,
      apiOrigin: resolvedOrigin,
    };
  }, [sessionActor, resolvedOrigin]);

  const clearUiMemoryState = useCallback(() => {
    setSessionActor(null);
    setBootstrap(null);
    setEvents([]);
    setPayroll(null);
    setPayrollEmployeeId('');
    setOutboxItems([]);
    setApiError(null);
    setStatusNotice(null);
  }, []);

  const clearSensitiveMemoryState = useCallback(() => {
    api.clearSession?.();
    clearUiMemoryState();
  }, [api, clearUiMemoryState]);

  const handleAuthFailure = useCallback(
    (message = 'انتهت صلاحية الجلسة أو يلزم إعادة المصادقة للمتابعة.') => {
      clearSensitiveMemoryState();
      setAuthStatus('unauthenticated');
      setLoginNotice(null);
      setLoginError({
        kind: 'session_expired',
        message,
      });
    },
    [clearSensitiveMemoryState],
  );

  const refreshOutbox = useCallback(
    async (scopeOverride?: OutboxScope | null) => {
      const targetScope = scopeOverride ?? currentScope;
      if (!targetScope) {
        setOutboxItems([]);
        return;
      }
      const items = await outbox.list(targetScope);
      setOutboxItems(items);
    },
    [outbox, currentScope],
  );

  const loadProtectedData = useCallback(
    async (actorOverride?: BootstrapActor) => {
      const activeActor = actorOverride ?? sessionActor;
      if (!activeActor) return;

      setLoadingData(true);
      setApiError(null);
      try {
        const boot = await api.bootstrap();
        setBootstrap(boot);

        const role = boot.actor.role;
        const targetEmpId =
          role === 'employee'
            ? (boot.actor.employeeId ?? boot.actor.id)
            : boot.employees.some((e) => e.id === payrollEmployeeId)
              ? payrollEmployeeId
              : (boot.employees[0]?.id ?? '');

        if (targetEmpId && targetEmpId !== payrollEmployeeId) {
          setPayrollEmployeeId(targetEmpId);
        }

        if (role === 'kiosk') {
          setEvents([]);
          setPayroll(null);
        } else {
          const [attRes, payRes] = await Promise.all([
            api.listAttendance(),
            targetEmpId
              ? api.payrollPreview(targetEmpId, payrollMonth)
              : Promise.resolve(null),
          ]);
          setEvents(attRes.events);
          setPayroll(payRes);
        }
      } catch (err) {
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        setApiError(formatApiError(err));
        setBootstrap(null);
        setEvents([]);
        setPayroll(null);
      } finally {
        setLoadingData(false);
      }
    },
    [api, sessionActor, payrollEmployeeId, payrollMonth, handleAuthFailure],
  );

  const refreshPayrollOnly = useCallback(async () => {
    if (!sessionActor || !bootstrap || bootstrap.actor.role === 'kiosk') return;
    const targetId =
      bootstrap.actor.role === 'employee'
        ? (bootstrap.actor.employeeId ?? bootstrap.actor.id)
        : payrollEmployeeId;
    if (!targetId) return;

    setLoadingData(true);
    setApiError(null);
    try {
      const payRes = await api.payrollPreview(targetId, payrollMonth);
      setPayroll(payRes);
    } catch (err) {
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      setApiError(formatApiError(err));
    } finally {
      setLoadingData(false);
    }
  }, [api, sessionActor, bootstrap, payrollEmployeeId, payrollMonth, handleAuthFailure]);

  const verifyAndFlushOutbox = useCallback(
    async (actorToVerify: BootstrapActor, options?: { assumeOnline?: boolean }) => {
      const onlineNow =
        options?.assumeOnline ??
        (typeof navigator !== 'undefined' ? navigator.onLine : isOnline);
      if (!onlineNow) return;
      setSyncingOutbox(true);
      try {
        const meRes = await api.me();
        const verifiedScope: OutboxScope = {
          companyId: meRes.actor.companyId,
          actorId: meRes.actor.id,
          apiOrigin: resolvedOrigin,
        };

        if (
          meRes.actor.id !== actorToVerify.id ||
          meRes.actor.companyId !== actorToVerify.companyId
        ) {
          // Session switched on the server; clear old view and never replay prior user's outbox.
          clearUiMemoryState();
          setSessionActor(meRes.actor);
          await refreshOutbox(verifiedScope);
          await loadProtectedData(meRes.actor);
          setStatusNotice('تم اكتشاف تبديل الجلسة على الخادم؛ تم تحديث العرض للمستخدم الحالي فقط.');
          return;
        }

        const summary = await outbox.flushPending(api, verifiedScope, { includeFailed: true });
        await refreshOutbox(verifiedScope);

        if (summary.haltedAuth) {
          handleAuthFailure('توقفت المزامنة لأن الجلسة تتطلب إعادة تسجيل الدخول.');
          return;
        }

        if (summary.attempted > 0) {
          setStatusNotice(
            `نتيجة المزامنة: ${summary.synced} متزامن (${summary.review} للمراجعة)، ${summary.conflicts} تعارض، ${summary.rejected} مرفوض، ${summary.failed} فشل.`,
          );
        }
        if (summary.synced > 0) {
          await loadProtectedData(meRes.actor);
        }
      } catch (err) {
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        setStatusNotice(`تعذر التحقق من الجلسة للمزامنة: ${formatApiError(err)}`);
      } finally {
        setSyncingOutbox(false);
      }
    },
    [
      isOnline,
      api,
      resolvedOrigin,
      clearSensitiveMemoryState,
      refreshOutbox,
      loadProtectedData,
      handleAuthFailure,
      outbox,
    ],
  );

  const checkInitialSession = useCallback(async () => {
    setAuthStatus('checking');
    setLoginError(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      clearSensitiveMemoryState();
      setAuthStatus('unauthenticated');
      setLoginError({
        kind: 'offline_cold_load',
        message:
          'المتصفح غير متصل بالشبكة عند بدء التشغيل. لا يمكن عرض البيانات المحمية أو تسجيل الحضور بدون التحقق من الخادم.',
      });
      return;
    }

    try {
      const meRes = await api.me();
      setSessionActor(meRes.actor);
      setAuthStatus('authenticated');
      const scope: OutboxScope = {
        companyId: meRes.actor.companyId,
        actorId: meRes.actor.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope);
      await loadProtectedData(meRes.actor);
    } catch (err) {
      clearSensitiveMemoryState();
      setAuthStatus('unauthenticated');
      if (isAuthFailureError(err)) {
        setLoginError(null);
      } else if (err instanceof ApiClientError && err.isNetworkError) {
        setLoginError({
          kind: 'offline_cold_load',
          message: 'تعذر الوصول إلى الخادم للتحقق من الجلسة الحالية (فشل مغلق).',
        });
      } else {
        setLoginError({
          kind: 'network',
          message: formatApiError(err),
        });
      }
    }
  }, [api, clearSensitiveMemoryState, resolvedOrigin, refreshOutbox, loadProtectedData]);

  useEffect(() => {
    void checkInitialSession();
    // Run initial /me gate once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onOnline() {
      setIsOnline(true);
      if (authStatus === 'authenticated' && sessionActor) {
        void verifyAndFlushOutbox(sessionActor, { assumeOnline: true });
      }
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
  }, [authStatus, sessionActor, verifyAndFlushOutbox]);

  async function handleLogin(username: string, password: string) {
    if (!isOnline) {
      setLoginError({
        kind: 'network',
        message: 'لا يمكن تسجيل الدخول أثناء عدم الاتصال بالشبكة.',
      });
      return;
    }

    setAuthBusy(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      const res = await api.login({ username, password });
      clearUiMemoryState();
      setSessionActor(res.actor);
      setAuthStatus('authenticated');

      const scope: OutboxScope = {
        companyId: res.actor.companyId,
        actorId: res.actor.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope);
      await loadProtectedData(res.actor);

      // Flush any pending items belonging strictly to this verified principal.
      const pending = await outbox.list(scope);
      if (pending.some((i) => i.status === 'pending' || i.status === 'failed')) {
        await verifyAndFlushOutbox(res.actor);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429 || err.code === 'AUTH_RATE_LIMIT') {
          setLoginError({
            kind: 'locked',
            message: err.message || 'تم تجاوز الحد المسموح لمحاولات تسجيل الدخول. يرجى المحاولة لاحقاً.',
          });
        } else if (err.isNetworkError) {
          setLoginError({
            kind: 'network',
            message: err.message,
          });
        } else {
          setLoginError({
            kind: 'invalid',
            message: err.message || 'اسم المستخدم أو كلمة المرور غير صحيحة.',
          });
        }
      } else {
        setLoginError({
          kind: 'network',
          message: formatApiError(err),
        });
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    setAuthBusy(true);
    setOfflineLogoutError(null);
    // Clear displayed sensitive state, CSRF, and in-memory auth immediately.
    clearSensitiveMemoryState();

    if (!isOnline) {
      setAuthStatus('offline_logout_locked');
      setAuthBusy(false);
      return;
    }

    try {
      await api.logout();
      setAuthStatus('unauthenticated');
      setLoginError(null);
      setLoginNotice('تم تسجيل الخروج وإلغاء الجلسة على الخادم بنجاح.');
    } catch (err) {
      if (isAuthFailureError(err)) {
        setAuthStatus('unauthenticated');
        setLoginError(null);
        setLoginNotice('تم إنهاء الجلسة المحلية.');
      } else {
        setAuthStatus('offline_logout_locked');
        setOfflineLogoutError(formatApiError(err));
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCompleteOfflineLogout() {
    setAuthBusy(true);
    setOfflineLogoutError(null);
    if (!isOnline) {
      setOfflineLogoutError('لا يزال المتصفح غير متصل بالشبكة. يرجى استعادة الاتصال أولاً.');
      setAuthBusy(false);
      return;
    }

    try {
      await api.logout();
      clearSensitiveMemoryState();
      setAuthStatus('unauthenticated');
      setLoginError(null);
      setLoginNotice('تم تأكيد إلغاء الجلسة على الخادم. يمكنك تسجيل الدخول الآن.');
    } catch (err) {
      if (isAuthFailureError(err)) {
        clearSensitiveMemoryState();
        setAuthStatus('unauthenticated');
        setLoginError(null);
        setLoginNotice('انتهت الجلسة على الخادم بالفعل. يمكنك تسجيل الدخول الآن.');
      } else {
        setOfflineLogoutError(formatApiError(err));
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSubmitPunch(submission: PunchSubmission) {
    if (authStatus !== 'authenticated' || !currentScope || !sessionActor) {
      handleAuthFailure('يجب تسجيل الدخول أولاً قبل تسجيل الحضور.');
      return;
    }

    setStatusNotice(null);
    if (!isCompatibleVerification(submission.source, submission.verification)) {
      setStatusNotice('تم رفض الإرسال محلياً: طريقة التحقق غير متوافقة مع مصدر التسجيل.');
      return;
    }

    const record = await outbox.enqueue(currentScope, {
      employeeId: submission.employeeId,
      kind: submission.kind,
      occurredAt: new Date().toISOString(),
      source: submission.source,
      verification: submission.verification,
    });
    await refreshOutbox(currentScope);

    if (!isOnline) {
      setStatusNotice('المتصفح غير متصل: تم حفظ الحدث محلياً في IndexedDB وسيُرسل عند عودة الاتصال.');
      return;
    }

    setSyncingOutbox(true);
    try {
      const { record: sent, authFailure } = await outbox.sendItem(
        record.clientEventId,
        api,
        currentScope,
      );
      if (authFailure) {
        handleAuthFailure('انتهت الجلسة أو رمز CSRF أثناء الإرسال. يرجى إعادة تسجيل الدخول.');
        return;
      }

      await refreshOutbox(currentScope);
      if (sent?.status === 'synced') {
        setStatusNotice(
          sent.serverStatus === 'REVIEW'
            ? 'تم الإرسال للخادم، وتم تصنيف الحدث للمراجعة (REVIEW).'
            : 'تم تسجيل الحدث بنجاح على الخادم (ACCEPTED).',
        );
        if (sessionActor.role !== 'kiosk') {
          await loadProtectedData(sessionActor);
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
    if (!currentScope || !sessionActor) return;
    if (!isOnline) {
      setStatusNotice('المتصفح غير متصل بالشبكة حالياً.');
      return;
    }

    setSyncingOutbox(true);
    setStatusNotice(null);
    try {
      const meRes = await api.me();
      if (
        meRes.actor.id !== sessionActor.id ||
        meRes.actor.companyId !== sessionActor.companyId
      ) {
        clearSensitiveMemoryState();
        setSessionActor(meRes.actor);
        await refreshOutbox({
          companyId: meRes.actor.companyId,
          actorId: meRes.actor.id,
          apiOrigin: resolvedOrigin,
        });
        await loadProtectedData(meRes.actor);
        return;
      }

      const { record: sent, authFailure } = await outbox.sendItem(
        clientEventId,
        api,
        currentScope,
      );
      if (authFailure) {
        handleAuthFailure('تتطلب إعادة المحاولة تسجيل الدخول مجدداً.');
        return;
      }
      await refreshOutbox(currentScope);
      if (sent?.status === 'synced') {
        setStatusNotice('نجحت إعادة المحاولة وتمت مزامنة الحدث.');
        await loadProtectedData(sessionActor);
      } else if (sent?.lastError) {
        setStatusNotice(`تعذرت إعادة المحاولة: ${sent.lastError}`);
      }
    } catch (err) {
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      setStatusNotice(`تعذرت إعادة المحاولة: ${formatApiError(err)}`);
    } finally {
      setSyncingOutbox(false);
    }
  }

  async function handleClearSynced() {
    if (!currentScope) return;
    const removed = await outbox.clearSynced(currentScope);
    await refreshOutbox(currentScope);
    setStatusNotice(`تم تنظيف ${removed} حدث متزامن من القائمة المحلية.`);
  }

  const effectiveRole = sessionActor?.role ?? null;
  const employees = bootstrap?.employees ?? [];

  return (
    <>
      <div className="demo-ribbon" role="banner">
        <span>
          <strong>نموذج أولي تجريبي (V2 Auth)</strong> — بيانات اصطناعية فقط، بدون بيانات حقيقية أو نشر إنتاجي.
        </span>
        <span>
          {sessionActor
            ? `الجلسة الموثقة: ${sessionActor.id} · ${sessionActor.companyId}`
            : 'غير مصادق'}
        </span>
      </div>

      <div className="app-shell">
        <header className="topbar">
          <div className="brand-block">
            <h1>دوام — بوابة الحضور التجريبية</h1>
            <p>
              {authStatus === 'authenticated' && sessionActor
                ? `${bootstrap?.branch.name ?? 'الفرع التجريبي'} · ${ROLE_LABELS[sessionActor.role]}`
                : 'واجهة PWA عربية أولاً (RTL) بمصادقة جلسة الخادم'}
            </p>
            <div className="status-bar" style={{ marginTop: '0.5rem' }}>
              <span className={`pill ${isOnline ? 'ok' : 'warn'}`}>
                {isOnline ? 'الشبكة متصلة' : 'غير متصل بالشبكة'}
              </span>
              {authStatus === 'authenticated' && sessionActor && (
                <span className="pill ok">جلسة موثقة ({sessionActor.role})</span>
              )}
            </div>
          </div>

          {authStatus === 'authenticated' && sessionActor && (
            <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={authBusy}
                onClick={() => void handleLogout()}
              >
                {authBusy ? 'جاري تسجيل الخروج...' : 'تسجيل الخروج'}
              </button>
            </div>
          )}
        </header>

        {authStatus === 'checking' && (
          <section className="card" aria-live="polite">
            <div className="card-header">
              <h2>التحقق من الجلسة</h2>
              <span className="pill warn">جاري الفحص...</span>
            </div>
            <p className="muted">جاري التحقق من الجلسة الحالية عبر الخادم...</p>
          </section>
        )}

        {authStatus === 'unauthenticated' && (
          <LoginForm
            loading={authBusy}
            isOnline={isOnline}
            error={loginError}
            notice={loginNotice}
            onSubmit={handleLogin}
            onRetrySessionCheck={checkInitialSession}
          />
        )}

        {authStatus === 'offline_logout_locked' && (
          <section className="card" role="alert" aria-labelledby="offline-logout-title">
            <div className="card-header">
              <h2 id="offline-logout-title">تم قفل الواجهة محلياً — تعذر تأكيد إلغاء الجلسة</h2>
              <span className="pill err">إلغاء غير مؤكد</span>
            </div>
            <p>
              تم مسح البيانات الحساسة ورمز الحماية من الذاكرة المحلية، لكن تعذر تأكيد إلغاء الجلسة على الخادم بسبب عدم توفر الاتصال. يرجى استعادة الاتصال وإكمال تسجيل الخروج أو إعادة المصادقة قبل تنفيذ أي طلبات محمية.
            </p>
            {offlineLogoutError && (
              <div className="alert err">
                <span>{offlineLogoutError}</span>
              </div>
            )}
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={authBusy || !isOnline}
                onClick={() => void handleCompleteOfflineLogout()}
              >
                {authBusy ? 'جاري التأكيد...' : 'إكمال تسجيل الخروج / إعادة المصادقة'}
              </button>
            </div>
          </section>
        )}

        {authStatus === 'authenticated' && sessionActor && effectiveRole && (
          <>
            {apiError && (
              <div className="alert err" role="alert">
                <div>
                  <strong>تعذر تحميل البيانات من الخادم: </strong>
                  <span>{apiError}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadProtectedData(sessionActor)}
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
                    effectiveRole === 'employee'
                      ? (sessionActor.employeeId ?? sessionActor.id)
                      : undefined
                  }
                  busy={syncingOutbox}
                  onSubmitPunch={handleSubmitPunch}
                />
              )}

              <OutboxPanel
                items={outboxItems}
                syncing={syncingOutbox}
                onFlushPending={() => verifyAndFlushOutbox(sessionActor)}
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
                    onRefresh={() => loadProtectedData(sessionActor)}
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
          </>
        )}

        <footer className="footer-note">
          دوام V2-002 — نموذج أولي تجريبي ببيانات اصطناعية فقط. التوقيتات بتوقيت UTC والمبالغ بالدينار العراقي (IQD).
        </footer>
      </div>
    </>
  );
}

export default App;
