import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  HttpDawamApi,
  isAuthFailureError,
  isSessionRevokedError,
} from './api/client';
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

export const PENDING_LOGOUT_STORAGE_KEY = 'dawam_v2_pending_logout';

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

function setPendingLogoutMarker(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, '1');
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === '1';
    }
    return false;
  } catch {
    return false;
  }
}

function readPendingLogoutMarker(): 'present' | 'absent' | 'error' {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === '1' ? 'present' : 'absent';
    }
    return 'error';
  } catch {
    return 'error';
  }
}

function clearPendingLogoutMarker(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(PENDING_LOGOUT_STORAGE_KEY);
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === null;
    }
    return false;
  } catch {
    return false;
  }
}

export function App({ injectedApi, injectedOutbox, apiOrigin }: AppProps) {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const resolvedOrigin = useMemo(() => apiOrigin ?? defaultApiOrigin(), [apiOrigin]);
  const outbox = useMemo(() => injectedOutbox ?? new IndexedDbOutbox(), [injectedOutbox]);
  const api: DawamApi = useMemo(() => injectedApi ?? new HttpDawamApi(''), [injectedApi]);

  const sessionGenRef = useRef<number>(0);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [sessionActor, setSessionActor] = useState<BootstrapActor | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<LoginErrorState | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [offlineLogoutError, setOfflineLogoutError] = useState<string | null>(null);
  const [logoutLockDurable, setLogoutLockDurable] = useState<boolean>(true);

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

  const bumpSessionGeneration = useCallback(
    (options: { preserveCsrf?: 'none' | 'logout' | 'active' } = {}): number => {
      sessionGenRef.current += 1;
      api.advanceSessionGeneration?.({ preserveCsrf: options.preserveCsrf ?? 'none' });
      return sessionGenRef.current;
    },
    [api],
  );

  const clearSensitiveMemoryState = useCallback(() => {
    bumpSessionGeneration({ preserveCsrf: 'none' });
    clearUiMemoryState();
  }, [bumpSessionGeneration, clearUiMemoryState]);

  const handleAuthFailure = useCallback(
    (message = 'انتهت صلاحية الجلسة أو يلزم إعادة المصادقة للمتابعة.') => {
      clearSensitiveMemoryState();
      setAuthBusy(false);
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
    async (scopeOverride?: OutboxScope | null, expectedGen?: number) => {
      const gen = expectedGen ?? sessionGenRef.current;
      const targetScope = scopeOverride ?? currentScope;
      if (!targetScope) {
        if (gen === sessionGenRef.current) {
          setOutboxItems([]);
        }
        return;
      }
      const items = await outbox.list(targetScope);
      if (gen !== sessionGenRef.current) return;
      setOutboxItems(items);
    },
    [outbox, currentScope],
  );

  const loadProtectedData = useCallback(
    async (actorOverride?: BootstrapActor, expectedGen?: number) => {
      const gen = expectedGen ?? sessionGenRef.current;
      const activeActor = actorOverride ?? sessionActor;
      if (!activeActor) return;

      setLoadingData(true);
      setApiError(null);
      try {
        const boot = await api.bootstrap();
        if (gen !== sessionGenRef.current) return;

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
          if (gen !== sessionGenRef.current) return;
          setEvents(attRes.events);
          setPayroll(payRes);
        }
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        setApiError(formatApiError(err));
        setBootstrap(null);
        setEvents([]);
        setPayroll(null);
      } finally {
        if (gen === sessionGenRef.current) {
          setLoadingData(false);
        }
      }
    },
    [api, sessionActor, payrollEmployeeId, payrollMonth, handleAuthFailure],
  );

  const refreshPayrollOnly = useCallback(async () => {
    const gen = sessionGenRef.current;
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
      if (gen !== sessionGenRef.current) return;
      setPayroll(payRes);
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      setApiError(formatApiError(err));
    } finally {
      if (gen === sessionGenRef.current) {
        setLoadingData(false);
      }
    }
  }, [api, sessionActor, bootstrap, payrollEmployeeId, payrollMonth, handleAuthFailure]);

  const verifyAndFlushOutbox = useCallback(
    async (
      actorToVerify: BootstrapActor,
      options?: { assumeOnline?: boolean; expectedGen?: number },
    ) => {
      const gen = options?.expectedGen ?? sessionGenRef.current;
      const onlineNow =
        options?.assumeOnline ??
        (typeof navigator !== 'undefined' ? navigator.onLine : isOnline);
      if (!onlineNow) return;

      setSyncingOutbox(true);
      try {
        const meRes = await api.me();
        if (gen !== sessionGenRef.current) return;

        const verifiedScope: OutboxScope = {
          companyId: meRes.actor.companyId,
          actorId: meRes.actor.id,
          apiOrigin: resolvedOrigin,
        };

        if (
          meRes.actor.id !== actorToVerify.id ||
          meRes.actor.companyId !== actorToVerify.companyId
        ) {
          // Session switched on the server; advance generation, clear old view, and never replay prior user's outbox.
          const switchedGen = bumpSessionGeneration({ preserveCsrf: 'active' });
          clearUiMemoryState();
          setSessionActor(meRes.actor);
          await refreshOutbox(verifiedScope, switchedGen);
          if (switchedGen !== sessionGenRef.current) return;
          await loadProtectedData(meRes.actor, switchedGen);
          if (switchedGen !== sessionGenRef.current) return;
          setStatusNotice('تم اكتشاف تبديل الجلسة على الخادم؛ تم تحديث العرض للمستخدم الحالي فقط.');
          return;
        }

        const summary = await outbox.flushPending(api, verifiedScope, {
          includeFailed: true,
          shouldContinue: () => gen === sessionGenRef.current,
        });
        if (gen !== sessionGenRef.current || summary.cancelled) return;

        await refreshOutbox(verifiedScope, gen);
        if (gen !== sessionGenRef.current) return;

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
          await loadProtectedData(meRes.actor, gen);
        }
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        setStatusNotice(`تعذر التحقق من الجلسة للمزامنة: ${formatApiError(err)}`);
      } finally {
        if (gen === sessionGenRef.current) {
          setSyncingOutbox(false);
        }
      }
    },
    [
      isOnline,
      api,
      resolvedOrigin,
      bumpSessionGeneration,
      clearUiMemoryState,
      refreshOutbox,
      loadProtectedData,
      handleAuthFailure,
      outbox,
    ],
  );

  const checkInitialSession = useCallback(async () => {
    const gen = bumpSessionGeneration({ preserveCsrf: 'active' });
    clearUiMemoryState();
    setLoginError(null);

    const markerState = readPendingLogoutMarker();
    if (markerState === 'present') {
      setLogoutLockDurable(true);
      setAuthStatus('offline_logout_locked');
      return;
    }
    if (markerState === 'error') {
      setLogoutLockDurable(false);
      setOfflineLogoutError(
        'تعذر الوصول إلى التخزين المحلي للتحقق من حالة القفل؛ تم قفل الواجهة في الذاكرة احتياطياً (غير مضمون الاستمرار بعد إعادة التحميل).',
      );
      setAuthStatus('offline_logout_locked');
      return;
    }

    setAuthStatus('checking');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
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
      if (gen !== sessionGenRef.current) return;
      setSessionActor(meRes.actor);
      setAuthStatus('authenticated');
      const scope: OutboxScope = {
        companyId: meRes.actor.companyId,
        actorId: meRes.actor.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope, gen);
      if (gen !== sessionGenRef.current) return;
      await loadProtectedData(meRes.actor, gen);
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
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
  }, [
    api,
    bumpSessionGeneration,
    clearUiMemoryState,
    clearSensitiveMemoryState,
    resolvedOrigin,
    refreshOutbox,
    loadProtectedData,
  ]);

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

    const gen = bumpSessionGeneration({ preserveCsrf: 'none' });
    clearUiMemoryState();
    setAuthBusy(true);
    setLoginError(null);
    setLoginNotice(null);

    try {
      const res = await api.login({ username, password });
      if (gen !== sessionGenRef.current) return;

      setSessionActor(res.actor);
      setAuthStatus('authenticated');

      const scope: OutboxScope = {
        companyId: res.actor.companyId,
        actorId: res.actor.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope, gen);
      if (gen !== sessionGenRef.current) return;

      await loadProtectedData(res.actor, gen);
      if (gen !== sessionGenRef.current) return;

      const pending = await outbox.list(scope);
      if (gen !== sessionGenRef.current) return;

      if (pending.some((i) => i.status === 'pending' || i.status === 'failed' || i.status === 'syncing')) {
        await verifyAndFlushOutbox(res.actor, { expectedGen: gen });
      }
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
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
      if (gen === sessionGenRef.current) {
        setAuthBusy(false);
      }
    }
  }

  async function handleLogout() {
    // Persist non-sensitive pending-logout marker BEFORE attempting logout.
    const markerSaved = setPendingLogoutMarker();
    setLogoutLockDurable(markerSaved);
    // Synchronize React and HTTP client generations; retain only logout CSRF snapshot.
    const gen = bumpSessionGeneration({ preserveCsrf: 'logout' });
    clearUiMemoryState();
    setAuthBusy(true);
    setOfflineLogoutError(null);

    if (!isOnline) {
      setAuthStatus('offline_logout_locked');
      if (!markerSaved) {
        setOfflineLogoutError(
          'تعذر حفظ علامة القفل في التخزين المحلي؛ القفل الحالي في الذاكرة فقط ولن يستمر بعد إعادة التحميل.',
        );
      }
      setAuthBusy(false);
      return;
    }

    try {
      await api.logout();
      if (gen !== sessionGenRef.current) return;
      if (markerSaved && !clearPendingLogoutMarker()) {
        setAuthStatus('offline_logout_locked');
        setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
        return;
      }
      api.advanceSessionGeneration?.({ preserveCsrf: 'none' });
      setAuthStatus('unauthenticated');
      setLoginError(null);
      setLoginNotice('تم تسجيل الخروج وإلغاء الجلسة على الخادم بنجاح.');
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      // Only HTTP 401 proves the session is already gone on the server; CSRF_INVALID (403) does NOT.
      if (isSessionRevokedError(err)) {
        if (markerSaved && !clearPendingLogoutMarker()) {
          setAuthStatus('offline_logout_locked');
          setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
          return;
        }
        api.advanceSessionGeneration?.({ preserveCsrf: 'none' });
        setAuthStatus('unauthenticated');
        setLoginError(null);
        setLoginNotice('تم إنهاء الجلسة المحلية.');
      } else {
        setAuthStatus('offline_logout_locked');
        const detail = formatApiError(err);
        setOfflineLogoutError(
          markerSaved
            ? detail
            : `${detail} — تعذر حفظ علامة القفل في التخزين المحلي (القفل غير مضمون الاستمرار بعد إعادة التحميل).`,
        );
      }
    } finally {
      if (gen === sessionGenRef.current) {
        setAuthBusy(false);
      }
    }
  }

  async function handleCompleteOfflineLogout() {
    const gen = sessionGenRef.current;
    setAuthBusy(true);
    setOfflineLogoutError(null);
    if (!isOnline) {
      setOfflineLogoutError('لا يزال المتصفح غير متصل بالشبكة. يرجى استعادة الاتصال أولاً.');
      setAuthBusy(false);
      return;
    }

    try {
      // Verify current session and obtain fresh CSRF token before attempting revocation.
      await api.me();
      if (gen !== sessionGenRef.current) return;
      await api.logout();
      if (gen !== sessionGenRef.current) return;

      if (!clearPendingLogoutMarker()) {
        setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
        return;
      }
      clearSensitiveMemoryState();
      setAuthBusy(false);
      setAuthStatus('unauthenticated');
      setLoginError(null);
      setLoginNotice('تم تأكيد إلغاء الجلسة على الخادم. يمكنك تسجيل الدخول الآن.');
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isSessionRevokedError(err)) {
        if (!clearPendingLogoutMarker()) {
          setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
          return;
        }
        clearSensitiveMemoryState();
        setAuthBusy(false);
        setAuthStatus('unauthenticated');
        setLoginError(null);
        setLoginNotice('انتهت الجلسة على الخادم بالفعل. يمكنك تسجيل الدخول الآن.');
      } else {
        setOfflineLogoutError(formatApiError(err));
      }
    } finally {
      if (gen === sessionGenRef.current) {
        setAuthBusy(false);
      }
    }
  }

  async function handleSubmitPunch(submission: PunchSubmission) {
    const gen = sessionGenRef.current;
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
    if (gen !== sessionGenRef.current) return;

    await refreshOutbox(currentScope, gen);
    if (gen !== sessionGenRef.current) return;

    if (!isOnline) {
      setStatusNotice('المتصفح غير متصل: تم حفظ الحدث محلياً في IndexedDB وسيُرسل عند عودة الاتصال.');
      return;
    }

    setSyncingOutbox(true);
    try {
      const { record: sent, authFailure, cancelled } = await outbox.sendItem(
        record.clientEventId,
        api,
        currentScope,
        { shouldContinue: () => gen === sessionGenRef.current },
      );
      if (cancelled || gen !== sessionGenRef.current) return;

      if (authFailure) {
        handleAuthFailure('انتهت الجلسة أو رمز CSRF أثناء الإرسال. يرجى إعادة تسجيل الدخول.');
        return;
      }

      await refreshOutbox(currentScope, gen);
      if (gen !== sessionGenRef.current) return;

      if (sent?.status === 'synced') {
        setStatusNotice(
          sent.serverStatus === 'REVIEW'
            ? 'تم الإرسال للخادم، وتم تصنيف الحدث للمراجعة (REVIEW).'
            : 'تم تسجيل الحدث بنجاح على الخادم (ACCEPTED).',
        );
        if (sessionActor.role !== 'kiosk') {
          await loadProtectedData(sessionActor, gen);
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
      if (gen === sessionGenRef.current) {
        setSyncingOutbox(false);
      }
    }
  }

  async function handleRetryItem(clientEventId: string) {
    const gen = sessionGenRef.current;
    if (!currentScope || !sessionActor) return;
    if (!isOnline) {
      setStatusNotice('المتصفح غير متصل بالشبكة حالياً.');
      return;
    }

    setSyncingOutbox(true);
    setStatusNotice(null);
    try {
      const meRes = await api.me();
      if (gen !== sessionGenRef.current) return;

      if (
        meRes.actor.id !== sessionActor.id ||
        meRes.actor.companyId !== sessionActor.companyId
      ) {
        const switchedGen = bumpSessionGeneration({ preserveCsrf: 'active' });
        clearUiMemoryState();
        setSessionActor(meRes.actor);
        await refreshOutbox(
          {
            companyId: meRes.actor.companyId,
            actorId: meRes.actor.id,
            apiOrigin: resolvedOrigin,
          },
          switchedGen,
        );
        if (switchedGen !== sessionGenRef.current) return;
        await loadProtectedData(meRes.actor, switchedGen);
        return;
      }

      const { record: sent, authFailure, cancelled } = await outbox.sendItem(
        clientEventId,
        api,
        currentScope,
        { shouldContinue: () => gen === sessionGenRef.current },
      );
      if (cancelled || gen !== sessionGenRef.current) return;

      if (authFailure) {
        handleAuthFailure('تتطلب إعادة المحاولة تسجيل الدخول مجدداً.');
        return;
      }
      await refreshOutbox(currentScope, gen);
      if (gen !== sessionGenRef.current) return;

      if (sent?.status === 'synced') {
        setStatusNotice('نجحت إعادة المحاولة وتمت مزامنة الحدث.');
        await loadProtectedData(sessionActor, gen);
      } else if (sent?.lastError) {
        setStatusNotice(`تعذرت إعادة المحاولة: ${sent.lastError}`);
      }
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      setStatusNotice(`تعذرت إعادة المحاولة: ${formatApiError(err)}`);
    } finally {
      if (gen === sessionGenRef.current) {
        setSyncingOutbox(false);
      }
    }
  }

  async function handleClearSynced() {
    const gen = sessionGenRef.current;
    if (!currentScope) return;
    const removed = await outbox.clearSynced(currentScope);
    if (gen !== sessionGenRef.current) return;
    await refreshOutbox(currentScope, gen);
    if (gen !== sessionGenRef.current) return;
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
              <span className="pill err">
                {logoutLockDurable ? 'إلغاء غير مؤكد (قفل محفوظ)' : 'قفل مؤقت في الذاكرة فقط'}
              </span>
            </div>
            <p>
              {logoutLockDurable
                ? 'تم مسح البيانات الحساسة ورمز الحماية من الذاكرة المحلية، لكن تعذر تأكيد إلغاء الجلسة على الخادم بسبب عدم توفر الاتصال. يرجى استعادة الاتصال وإكمال تسجيل الخروج أو إعادة المصادقة قبل تنفيذ أي طلبات محمية.'
                : 'تم مسح البيانات الحساسة من الذاكرة المحلية، لكن تعذر حفظ علامة القفل في التخزين المحلي للمتصفح (لن يستمر القفل تلقائياً بعد إعادة التحميل). يرجى استعادة الاتصال وإكمال تسجيل الخروج.'}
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
