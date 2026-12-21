import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  HttpDawamApi,
  isAuthFailureError,
  isSessionRevokedError,
  isSessionScopeChangedError,
} from './api/client';
import {
  AttendanceEvent,
  AuthSessionResponse,
  BootstrapActor,
  BootstrapResponse,
  DawamApi,
  PayrollPreview,
  ProtectedRequestOptions,
  SalaryAdvance,
  isCompatibleVerification,
  isSameActorTuple,
  normalizeActor,
} from './api/types';
import { AttendanceTable } from './components/AttendanceTable';
import { LoginErrorState, LoginForm } from './components/LoginForm';
import { OutboxPanel } from './components/OutboxPanel';
import { PayrollPanel } from './components/PayrollPanel';
import { PunchCard, PunchSubmission } from './components/PunchCard';
import { OwnEmployeeProfile } from './hr/EmployeeProfile';
import { Workspace } from './hr/Workspace';
import { DEFAULT_COMPANY_TIMEZONE, HrCompany } from './hr/types';
import { AcceptedUiSession, useHr } from './hr/useHr';
import { DEFAULT_SYNCING_STALE_MS, IndexedDbOutbox, OutboxRecord, OutboxScope } from './outbox/indexedDbOutbox';
import { AppShell, EmployeeSection, WorkspaceSection } from './ui/Shell';
import {
  Locale,
  applyDocumentLocale,
  getMessages,
  readStoredLocaleOverride,
  resolveEffectiveLocale,
  writeStoredLocaleOverride,
} from './ui/i18n';
import { AlertBanner } from './ui/primitives';
import {
  AccentPreset,
  DEFAULT_ACCENT_PRESET,
  ThemeMode,
  applyDocumentTheme,
  detectSystemTheme,
  readStoredThemeMode,
  resolveTheme,
  writeStoredThemeMode,
} from './ui/theme';

export type AuthStatus =
  | 'checking'
  | 'unauthenticated'
  | 'authenticated'
  | 'offline_logout_locked';

export const PENDING_LOGOUT_STORAGE_KEY = 'dawam_v4_pending_logout';
export const V4_TAB_SIGNAL_CHANNEL = 'dawam_v4_session_signal';
export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const SESSION_ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000;
const PAYROLL_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface AppProps {
  injectedApi?: DawamApi;
  injectedOutbox?: IndexedDbOutbox;
  apiOrigin?: string;
  sessionTimeouts?: {
    idleMs?: number;
    absoluteMs?: number;
  };
}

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
  return 'http://127.0.0.1:5175';
}

function setPendingLogoutMarker(reference: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PENDING_LOGOUT_STORAGE_KEY, reference);
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === reference;
    }
    return false;
  } catch {
    return false;
  }
}

function pendingLogoutReference(): string | null | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY);
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function readPendingLogoutMarker(): 'present' | 'absent' | 'error' {
  const reference = pendingLogoutReference();
  return reference === undefined ? 'error' : reference === null ? 'absent' : 'present';
}

function clearPendingLogoutMarker(expected?: string | null): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const current = window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY);
      if (current !== null && expected !== undefined && current !== expected) return false;
      window.localStorage.removeItem(PENDING_LOGOUT_STORAGE_KEY);
      return window.localStorage.getItem(PENDING_LOGOUT_STORAGE_KEY) === null;
    }
    return false;
  } catch {
    return false;
  }
}

export function App({ injectedApi, injectedOutbox, apiOrigin, sessionTimeouts }: AppProps) {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Theme & Locale preferences (localStorage stores ONLY enum values on explicit user override)
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readStoredThemeMode());
  const [systemTheme, setSystemTheme] = useState(() => detectSystemTheme());
  const [userLocaleOverride, setUserLocaleOverride] = useState<Locale | null>(() =>
    readStoredLocaleOverride(),
  );
  const [companyPreferredLocale, setCompanyPreferredLocale] = useState<Locale | null>(null);
  const [companyAccent, setCompanyAccent] = useState<AccentPreset | null>(DEFAULT_ACCENT_PRESET);
  const [companyDisplayName, setCompanyDisplayName] = useState<string | null>(null);
  const [companyTimezone, setCompanyTimezone] = useState<string>(DEFAULT_COMPANY_TIMEZONE);

  const effectiveLocale = useMemo(
    () => resolveEffectiveLocale(userLocaleOverride, companyPreferredLocale),
    [userLocaleOverride, companyPreferredLocale],
  );
  const resolvedTheme = useMemo(
    () => resolveTheme(themeMode, systemTheme),
    [themeMode, systemTheme],
  );
  const messages = useMemo(() => getMessages(effectiveLocale), [effectiveLocale]);

  useEffect(() => {
    applyDocumentLocale(effectiveLocale);
  }, [effectiveLocale]);

  useEffect(() => {
    applyDocumentTheme(resolvedTheme, companyAccent);
  }, [resolvedTheme, companyAccent]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const handleChangeLocale = useCallback((next: Locale) => {
    setUserLocaleOverride(next);
    writeStoredLocaleOverride(next);
  }, []);

  const handleChangeThemeMode = useCallback((next: ThemeMode) => {
    setThemeMode(next);
    writeStoredThemeMode(next);
  }, []);

  const resolvedOrigin = useMemo(() => apiOrigin ?? defaultApiOrigin(), [apiOrigin]);
  const outbox = useMemo(() => injectedOutbox ?? new IndexedDbOutbox(), [injectedOutbox]);
  const api: DawamApi = useMemo(() => injectedApi ?? new HttpDawamApi(''), [injectedApi]);

  const sessionGenRef = useRef<number>(0);
  const acceptedSessionRef = useRef<AcceptedUiSession | null>(null);
  const legacyDataSeqRef = useRef<number>(0);
  const payrollSeqRef = useRef<number>(0);
  const reverifySeqRef = useRef<number>(0);
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const hrLockRef = useRef<() => void>(() => {});
  const hrClearRef = useRef<(opts?: { preservePendingWrite?: boolean; markSessionEnded?: boolean }) => void>(() => {});
  const sessionRef = useRef<string | undefined>(undefined);
  const pendingLogoutRef = useRef<string | null>(null);
  const completingLogoutRef = useRef(false);
  const logoutLockedRef = useRef(false);
  const currentScopeRef = useRef<OutboxScope | null>(null);
  const protectedDataLockedRef = useRef<boolean>(false);
  const wasProtectedDataLockedRef = useRef<boolean>(false);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [sessionActor, setSessionActor] = useState<BootstrapActor | null>(null);
  const [sessionDeadline, setSessionDeadline] = useState(0);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<LoginErrorState | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [offlineLogoutError, setOfflineLogoutError] = useState<string | null>(null);
  const [logoutLockDurable, setLogoutLockDurable] = useState<boolean>(true);

  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSection>('overview');
  const [employeeSection, setEmployeeSection] = useState<EmployeeSection>('attendance');

  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [events, setEvents] = useState<AttendanceEvent[]>([]);
  const [payroll, setPayroll] = useState<PayrollPreview | null>(null);
  const [payrollAdvances, setPayrollAdvances] = useState<SalaryAdvance[]>([]);
  const [savingAdvance, setSavingAdvance] = useState<boolean>(false);
  const [payrollEmployeeId, setPayrollEmployeeId] = useState<string>('');
  const [payrollMonth, setPayrollMonth] = useState<string>('2026-12');
  const payrollSelection = useRef({ employeeId: payrollEmployeeId, month: payrollMonth });
  const [loadingPayroll, setLoadingPayroll] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OutboxRecord[]>([]);

  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [syncingOutbox, setSyncingOutbox] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const notifyOtherTabs = useCallback((type = 'session_changed') => {
    try {
      // Never transmit identity, role, companyId, or token — only an opaque change ping.
      broadcastRef.current?.postMessage({ type });
    } catch {
      // Best-effort only.
    }
  }, []);

  const currentScope: OutboxScope | null = useMemo(() => {
    if (!sessionActor) return null;
    return {
      companyId: sessionActor.companyId,
      actorId: sessionActor.id,
      apiOrigin: resolvedOrigin,
    };
  }, [sessionActor, resolvedOrigin]);
  currentScopeRef.current = currentScope;

  const purgeSyncedOutbox = useCallback(
    async (scopeOverride?: OutboxScope | null) => {
      try {
        if (scopeOverride) {
          await outbox.clearSynced(scopeOverride);
        } else {
          await outbox.clearSyncedForOrigin(resolvedOrigin);
        }
      } catch {
        // Best-effort cleanup; never block logout or session invalidation on storage errors.
      }
    },
    [outbox, resolvedOrigin],
  );

  const clearProtectedLegacyData = useCallback(() => {
    legacyDataSeqRef.current += 1;
    payrollSeqRef.current += 1;
    setEvents([]);
    setPayroll(null);
    setPayrollAdvances([]);
    setSavingAdvance(false);
    setLoadingPayroll(false);
    setLoadingData(false);
  }, []);

  const clearUiMemoryState = useCallback(() => {
    legacyDataSeqRef.current += 1;
    payrollSeqRef.current += 1;
    acceptedSessionRef.current = null;
    setSessionActor(null);
    setBootstrap(null);
    setEvents([]);
    setPayroll(null);
    setPayrollAdvances([]);
    setSavingAdvance(false);
    payrollSelection.current.employeeId = '';
    setPayrollEmployeeId('');
    setLoadingPayroll(false);
    setLoadingData(false);
    setSyncingOutbox(false);
    setOutboxItems([]);
    setApiError(null);
    setStatusNotice(null);
    setCompanyDisplayName(null);
    setCompanyPreferredLocale(null);
    setCompanyAccent(DEFAULT_ACCENT_PRESET);
    setCompanyTimezone(DEFAULT_COMPANY_TIMEZONE);
    setWorkspaceSection('overview');
    setEmployeeSection('attendance');
  }, []);

  const bumpSessionGeneration = useCallback(
    (options: { preserveCsrf?: 'none' | 'logout' | 'active' } = {}): number => {
      sessionGenRef.current += 1;
      legacyDataSeqRef.current += 1;
      payrollSeqRef.current += 1;
      reverifySeqRef.current += 1;
      if ((options.preserveCsrf ?? 'none') !== 'active') {
        acceptedSessionRef.current = null;
      }
      api.advanceSessionGeneration?.({ preserveCsrf: options.preserveCsrf ?? 'none' });
      return sessionGenRef.current;
    },
    [api],
  );

  const clearSensitiveMemoryState = useCallback(() => {
    bumpSessionGeneration({ preserveCsrf: 'none' });
    clearUiMemoryState();
  }, [bumpSessionGeneration, clearUiMemoryState]);

  const lockForPendingLogout = useCallback(
    (durable: boolean, errorMessage: string | null = null) => {
      if (logoutLockedRef.current) return;
      logoutLockedRef.current = true;
      pendingLogoutRef.current = durable ? pendingLogoutReference() ?? null : null;
      const scopeToPurge = currentScopeRef.current;
      bumpSessionGeneration({ preserveCsrf: 'none' });
      hrClearRef.current({ preservePendingWrite: false, markSessionEnded: true });
      clearUiMemoryState();
      void purgeSyncedOutbox(scopeToPurge);
      setLogoutLockDurable(durable);
      setOfflineLogoutError(errorMessage);
      setAuthBusy(false);
      setAuthStatus('offline_logout_locked');
    },
    [bumpSessionGeneration, clearUiMemoryState, purgeSyncedOutbox],
  );

  const enforcePendingLogoutMarker = useCallback((): boolean => {
    if (logoutLockedRef.current) return true;
    const markerState = readPendingLogoutMarker();
    if (markerState === 'present') {
      lockForPendingLogout(true, null);
      return true;
    }
    if (markerState === 'error') {
      lockForPendingLogout(
        false,
        'تعذر الوصول إلى التخزين المحلي للتحقق من حالة القفل؛ تم قفل الواجهة في الذاكرة احتياطياً (غير مضمون الاستمرار بعد إعادة التحميل).',
      );
      return true;
    }
    return false;
  }, [lockForPendingLogout]);

  const handleAuthFailure = useCallback(
    (message = 'انتهت صلاحية الجلسة أو يلزم إعادة المصادقة للمتابعة.') => {
      const scopeToPurge = currentScopeRef.current;
      hrClearRef.current({ preservePendingWrite: false, markSessionEnded: true });
      clearSensitiveMemoryState();
      void purgeSyncedOutbox(scopeToPurge);
      setAuthBusy(false);
      setAuthStatus('unauthenticated');
      setLoginNotice(null);
      setLoginError({
        kind: 'session_expired',
        message,
      });
    },
    [clearSensitiveMemoryState, purgeSyncedOutbox],
  );

  const testTimeout = Math.min(sessionTimeouts?.idleMs ?? SESSION_IDLE_TIMEOUT_MS, sessionTimeouts?.absoluteMs ?? SESSION_ABSOLUTE_TIMEOUT_MS);
  const beginSessionDeadline = useCallback((session: AuthSessionResponse) => {
    sessionRef.current = session.sessionRef;
    const remaining = session.deadlineMs === undefined ? testTimeout : session.deadlineMs - Date.now();
    setSessionDeadline(session.deadlineMonotonicMs ?? performance.now() + remaining);
  }, [testTimeout]);

  useEffect(() => api.subscribeSessionDeadline?.((deadline) => {
    if (acceptedSessionRef.current && !logoutLockedRef.current) {
      setSessionDeadline((previous) => Math.max(previous, deadline));
    }
  }), [api]);

  const checkSessionExpiry = useCallback(() => {
    if (authStatus !== 'authenticated' || !sessionActor || performance.now() < sessionDeadline) return false;
    handleAuthFailure('انتهت الجلسة. يرجى إعادة تسجيل الدخول.');
    return true;
  }, [authStatus, sessionActor, sessionDeadline, handleAuthFailure]);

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
      await outbox.recoverInterruptedSyncing(targetScope);
      if (gen !== sessionGenRef.current) return;
      const items = await outbox.list(targetScope);
      if (gen !== sessionGenRef.current) return;
      setOutboxItems(items);
    },
    [outbox, currentScope],
  );

  useEffect(() => {
    if (!currentScope) return;
    const now = Date.now();
    const nextExpiry = Math.min(...outboxItems.flatMap((item) => {
      if (item.status !== 'syncing') return [];
      const deadline = item.claimExpiresAt ? Date.parse(item.claimExpiresAt) : Date.parse(item.updatedAt) + DEFAULT_SYNCING_STALE_MS;
      return deadline > now ? [deadline] : [];
    }));
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => void refreshOutbox(), nextExpiry - now);
    return () => window.clearTimeout(timer);
  }, [currentScope, outboxItems, refreshOutbox]);

  const buildBoundRequestOptions = useCallback(
    (actor: BootstrapActor, csrfOverride?: string | null): ProtectedRequestOptions => {
      const accepted = acceptedSessionRef.current;
      const apiGen = accepted?.apiGen ?? api.getSessionGeneration?.();
      const csrf = csrfOverride ?? accepted?.csrfToken;
      return {
        ...(apiGen !== undefined ? { generation: apiGen } : {}),
        expectedActor: normalizeActor(actor),
        ...(csrf ? { csrfToken: csrf } : {}),
      };
    },
    [api],
  );

  const isMatchingActiveSession = useCallback(
    (meRes: AuthSessionResponse, expectedActor: BootstrapActor, expectedCsrf: string | null): boolean => {
      if (!isSameActorTuple(meRes.actor, expectedActor)) return false;
      if (expectedCsrf && meRes.csrfToken !== expectedCsrf) return false;
      if (expectedCsrf && meRes.deadlineMonotonicMs !== undefined) {
        const deadline = meRes.deadlineMonotonicMs;
        setSessionDeadline((previous) => Math.max(previous, deadline));
      }
      return true;
    },
    [],
  );

  const reconcileAuthorityChange = useCallback(
    async (knownSession?: AuthSessionResponse, customNotice?: string) => {
      const switchedGen = bumpSessionGeneration({ preserveCsrf: 'none' });
      hrClearRef.current({ preservePendingWrite: false, markSessionEnded: true });
      clearUiMemoryState();

      let authoritativeSession: AuthSessionResponse;
      if (knownSession) {
        authoritativeSession = {
          ...knownSession,
          actor: normalizeActor(knownSession.actor),
          csrfToken: knownSession.csrfToken,
        };
        api.adoptSession?.(authoritativeSession);
      } else {
        try {
          const freshMe = await api.me();
          if (switchedGen !== sessionGenRef.current) return;
          authoritativeSession = {
            ...freshMe,
            actor: normalizeActor(freshMe.actor),
            csrfToken: freshMe.csrfToken,
          };
          api.adoptSession?.(authoritativeSession);
        } catch (meErr) {
          if (switchedGen !== sessionGenRef.current) return;
          if (isAuthFailureError(meErr)) {
            handleAuthFailure();
          } else {
            hrLockRef.current();
            setApiError(formatApiError(meErr));
          }
          return;
        }
      }

      const adoptedApiGen = api.getSessionGeneration?.() ?? 0;
      acceptedSessionRef.current = {
        uiGen: switchedGen,
        apiGen: adoptedApiGen,
        actor: authoritativeSession.actor,
        csrfToken: authoritativeSession.csrfToken,
      };
      setSessionActor(authoritativeSession.actor);
      beginSessionDeadline(authoritativeSession);
      setAuthStatus('authenticated');
      const verifiedScope: OutboxScope = {
        companyId: authoritativeSession.actor.companyId,
        actorId: authoritativeSession.actor.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(verifiedScope, switchedGen);
      if (switchedGen !== sessionGenRef.current) return;
      setStatusNotice(
        customNotice ?? 'تم اكتشاف تغير نطاق الجلسة؛ تم تحديث العرض وفق الهوية الموثقة الحالية.',
      );
      // Reload protected data for the verified new actor (guarded by switchedGen).
      void loadProtectedDataRef.current(
        authoritativeSession.actor,
        switchedGen,
        authoritativeSession.csrfToken,
      );
    },
    [bumpSessionGeneration, clearUiMemoryState, api, handleAuthFailure, resolvedOrigin, refreshOutbox, beginSessionDeadline],
  );

  const loadProtectedData = useCallback(
    async (actorOverride?: BootstrapActor, expectedGen?: number, csrfOverride?: string | null) => {
      if (enforcePendingLogoutMarker()) return;
      const gen = expectedGen ?? sessionGenRef.current;
      const seq = ++legacyDataSeqRef.current;
      const activeActor = actorOverride ? normalizeActor(actorOverride) : sessionActor;
      if (!activeActor) return;
      if (
        !isOnline ||
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        protectedDataLockedRef.current
      ) {
        clearProtectedLegacyData();
        return;
      }

      const paySeq = ++payrollSeqRef.current;
      setLoadingPayroll(false);
      const boundCsrf = csrfOverride ?? acceptedSessionRef.current?.csrfToken ?? null;
      const reqOpts = buildBoundRequestOptions(activeActor, boundCsrf);
      const isCurrentLoad = () => gen === sessionGenRef.current && seq === legacyDataSeqRef.current;

      setLoadingData(true);
      setApiError(null);
      try {
        const boot = await api.bootstrap(reqOpts);
        if (!isCurrentLoad()) return;

        // Verify full actor tuple (id, companyId, role, normalized employeeId) before using bootstrap.
        if (!isSameActorTuple(boot.actor, activeActor)) {
          await reconcileAuthorityChange(undefined);
          return;
        }

        const { employeeId: selectedEmployee, month: selectedMonth } = payrollSelection.current;
        const role = boot.actor.role;
        const ownEmpId = boot.actor.employeeId ?? boot.actor.id;
        const targetEmpId =
          role === 'employee'
            ? ownEmpId
            : boot.employees.some((e) => e.id === selectedEmployee)
              ? selectedEmployee
              : (boot.employees[0]?.id ?? '');

        if (role === 'kiosk') {
          setBootstrap(boot);
          setEvents([]);
          setPayroll(null);
          return;
        }

        const shouldFetchPayroll =
          Boolean(targetEmpId) && PAYROLL_MONTH_RE.test(selectedMonth) && paySeq === payrollSeqRef.current;
        const [attRes, payRes, advRes] = await Promise.all([
          api.listAttendance(reqOpts),
          shouldFetchPayroll
            ? api.payrollPreview(targetEmpId, selectedMonth, reqOpts).catch((error: unknown) => {
                if (error instanceof ApiClientError && error.status === 422) return null;
                throw error;
              })
            : Promise.resolve(null),
          shouldFetchPayroll && typeof api.listSalaryAdvances === 'function'
            ? api.listSalaryAdvances(targetEmpId, selectedMonth, reqOpts)
            : Promise.resolve(null),
        ]);
        if (!isCurrentLoad()) return;

        // Guard publication against cross-tab cookie switch or A-B-A session rotation
        // while legacy GETs were in flight (even when BroadcastChannel is absent or delayed).
        const postMe = await api.me();
        if (!isCurrentLoad()) return;

        if (!isMatchingActiveSession(postMe, activeActor, boundCsrf)) {
          await reconcileAuthorityChange(postMe);
          return;
        }

        if (
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          protectedDataLockedRef.current
        ) {
          clearProtectedLegacyData();
          return;
        }

        // Defense-in-depth scope check for employee payloads.
        if (role === 'employee') {
          const attMismatch = attRes.events.some((ev) => ev.employeeId !== ownEmpId);
          const payMismatch = payRes !== null && payRes.employeeId !== ownEmpId;
          if (attMismatch || payMismatch) {
            await reconcileAuthorityChange(undefined);
            return;
          }
        }

        setBootstrap(boot);
        setEvents(attRes.events);
        if (paySeq === payrollSeqRef.current) {
          if (targetEmpId && targetEmpId !== selectedEmployee) {
            payrollSelection.current.employeeId = targetEmpId;
            setPayrollEmployeeId(targetEmpId);
          }
          setPayroll(payRes?.employeeId === targetEmpId && payRes.month === selectedMonth ? payRes : null);
          setPayrollAdvances(advRes?.advances ?? []);
        }
      } catch (err) {
        if (!isCurrentLoad()) return;
        if (isSessionScopeChangedError(err)) {
          await reconcileAuthorityChange(undefined);
          return;
        }
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        if (err instanceof ApiClientError && err.isNetworkError) {
          hrLockRef.current();
        }
        setApiError(formatApiError(err));
        setBootstrap(null);
        setEvents([]);
        setPayroll(null);
      } finally {
        if (isCurrentLoad()) {
          setLoadingData(false);
        }
      }
    },
    [
      api,
      sessionActor,
      isOnline,
      payrollEmployeeId,
      payrollMonth,
      enforcePendingLogoutMarker,
      clearProtectedLegacyData,
      buildBoundRequestOptions,
      isMatchingActiveSession,
      handleAuthFailure,
      reconcileAuthorityChange,
    ],
  );

  const loadProtectedDataRef = useRef(loadProtectedData);
  loadProtectedDataRef.current = loadProtectedData;

  const refreshPayrollOnly = useCallback(
    async (overrides?: { employeeId?: string; month?: string }) => {
      if (enforcePendingLogoutMarker()) return;
      const gen = sessionGenRef.current;
      const seq = ++payrollSeqRef.current;
      setLoadingPayroll(false);
      if (!sessionActor || !bootstrap || bootstrap.actor.role === 'kiosk') return;
      if (
        !isOnline ||
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        protectedDataLockedRef.current
      ) {
        clearProtectedLegacyData();
        return;
      }

      const activeActor = normalizeActor(sessionActor);
      const ownEmpId = activeActor.employeeId ?? activeActor.id;
      const targetId =
        activeActor.role === 'employee' ? ownEmpId : (overrides?.employeeId ?? payrollSelection.current.employeeId);
      const targetMonth = overrides?.month ?? payrollSelection.current.month;
      if (!targetId || !PAYROLL_MONTH_RE.test(targetMonth)) {
        setPayroll(null);
        return;
      }

      const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;
      const isCurrentPayroll = () => gen === sessionGenRef.current && seq === payrollSeqRef.current;

      setLoadingPayroll(true);
      setApiError(null);
      try {
        // Pre-check server authority (actor tuple + CSRF token for A-B-A detection) before dispatching.
        const preMe = await api.me();
        if (!isCurrentPayroll()) return;
        if (!isMatchingActiveSession(preMe, activeActor, startCsrf)) {
          await reconcileAuthorityChange(preMe);
          return;
        }

        const reqOpts = buildBoundRequestOptions(activeActor, preMe.csrfToken);
        const [payRes, advRes] = await Promise.all([
          api.payrollPreview(targetId, targetMonth, reqOpts),
          typeof api.listSalaryAdvances === 'function'
            ? api.listSalaryAdvances(targetId, targetMonth, reqOpts)
            : Promise.resolve(null),
        ]);
        if (!isCurrentPayroll()) return;

        // Post-check server authority before publishing payroll result.
        const postMe = await api.me();
        if (!isCurrentPayroll()) return;
        if (!isMatchingActiveSession(postMe, activeActor, preMe.csrfToken)) {
          await reconcileAuthorityChange(postMe);
          return;
        }
        if (
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          protectedDataLockedRef.current
        ) {
          clearProtectedLegacyData();
          return;
        }
        if (activeActor.role === 'employee' && payRes.employeeId !== ownEmpId) {
          await reconcileAuthorityChange(undefined);
          return;
        }
        if (payRes.employeeId !== targetId || payRes.month !== targetMonth) {
          setPayroll(null);
          setPayrollAdvances([]);
          return;
        }

        setPayroll(payRes);
        setPayrollAdvances(advRes?.advances ?? []);
      } catch (err) {
        if (!isCurrentPayroll()) return;
        if (isSessionScopeChangedError(err)) {
          await reconcileAuthorityChange(undefined);
          return;
        }
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        setPayroll(null);
        if (err instanceof ApiClientError && err.isNetworkError) {
          clearProtectedLegacyData();
          hrLockRef.current();
        }
        setApiError(formatApiError(err));
      } finally {
        if (isCurrentPayroll()) {
          setLoadingPayroll(false);
        }
      }
    },
    [
      api,
      sessionActor,
      bootstrap,
      isOnline,
      payrollEmployeeId,
      payrollMonth,
      enforcePendingLogoutMarker,
      clearProtectedLegacyData,
      isMatchingActiveSession,
      buildBoundRequestOptions,
      handleAuthFailure,
      reconcileAuthorityChange,
    ],
  );

  const handleAddAdvance = useCallback(
    async (input: { amount: number; note: string | null }): Promise<boolean> => {
      if (enforcePendingLogoutMarker()) return false;
      if (checkSessionExpiry()) return false;
      if (
        !sessionActor ||
        (sessionActor.role !== 'admin' && sessionActor.role !== 'accountant') ||
        typeof api.createSalaryAdvance !== 'function' ||
        !isOnline ||
        protectedDataLockedRef.current
      ) {
        return false;
      }
      const targetId = payrollSelection.current.employeeId;
      const targetMonth = payrollSelection.current.month;
      if (!targetId || !PAYROLL_MONTH_RE.test(targetMonth)) return false;

      const gen = sessionGenRef.current;
      const activeActor = normalizeActor(sessionActor);
      const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;

      setSavingAdvance(true);
      setApiError(null);
      try {
        const preMe = await api.me();
        if (gen !== sessionGenRef.current) return false;
        if (!isMatchingActiveSession(preMe, activeActor, startCsrf)) {
          await reconcileAuthorityChange(preMe);
          return false;
        }
        const reqOpts = buildBoundRequestOptions(activeActor, preMe.csrfToken);
        await api.createSalaryAdvance(
          { employeeId: targetId, month: targetMonth, amount: input.amount, note: input.note },
          reqOpts,
        );
        if (gen !== sessionGenRef.current) return false;
        setStatusNotice('تم تسجيل السلفة وخصمها في معاينة الراتب.');
        await refreshPayrollOnly({ employeeId: targetId, month: targetMonth });
        return true;
      } catch (err) {
        if (gen !== sessionGenRef.current) return false;
        if (isSessionScopeChangedError(err)) {
          await reconcileAuthorityChange(undefined);
          return false;
        }
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return false;
        }
        if (err instanceof ApiClientError && err.isNetworkError) {
          clearProtectedLegacyData();
          hrLockRef.current();
        }
        setApiError(formatApiError(err));
        return false;
      } finally {
        if (gen === sessionGenRef.current) {
          setSavingAdvance(false);
        }
      }
    },
    [
      api,
      sessionActor,
      isOnline,
      enforcePendingLogoutMarker,
      checkSessionExpiry,
      isMatchingActiveSession,
      buildBoundRequestOptions,
      reconcileAuthorityChange,
      refreshPayrollOnly,
      handleAuthFailure,
      clearProtectedLegacyData,
    ],
  );

  const handleChangePayrollEmployee = useCallback(
    (nextEmployeeId: string) => {
      payrollSeqRef.current += 1;
      payrollSelection.current.employeeId = nextEmployeeId;
      setLoadingPayroll(false);
      setPayrollEmployeeId(nextEmployeeId);
      setPayroll(null);
      setPayrollAdvances([]);
      if (
        authStatus === 'authenticated' &&
        sessionActor &&
        sessionActor.role !== 'kiosk' &&
        isOnline &&
        !protectedDataLockedRef.current &&
        nextEmployeeId &&
        PAYROLL_MONTH_RE.test(payrollSelection.current.month)
      ) {
        void refreshPayrollOnly({ employeeId: nextEmployeeId, month: payrollSelection.current.month });
      }
    },
    [authStatus, sessionActor, isOnline, payrollMonth, refreshPayrollOnly],
  );

  const handleChangePayrollMonth = useCallback(
    (nextMonth: string) => {
      payrollSeqRef.current += 1;
      payrollSelection.current.month = nextMonth;
      setLoadingPayroll(false);
      setPayrollMonth(nextMonth);
      setPayroll(null);
      setPayrollAdvances([]);
      const activeEmpId =
        sessionActor?.role === 'employee'
          ? (sessionActor.employeeId ?? sessionActor.id)
          : payrollSelection.current.employeeId;
      if (
        authStatus === 'authenticated' &&
        sessionActor &&
        sessionActor.role !== 'kiosk' &&
        isOnline &&
        !protectedDataLockedRef.current &&
        activeEmpId &&
        PAYROLL_MONTH_RE.test(nextMonth)
      ) {
        void refreshPayrollOnly({ employeeId: activeEmpId, month: nextMonth });
      }
    },
    [authStatus, sessionActor, isOnline, payrollEmployeeId, refreshPayrollOnly],
  );

  const handleHrScopeChanged = useCallback(
    async (freshSession?: AuthSessionResponse) => {
      await reconcileAuthorityChange(freshSession, messages.hrScopeChangedNotice);
    },
    [reconcileAuthorityChange, messages.hrScopeChangedNotice],
  );

  const handleCompanyLoaded = useCallback((loaded: HrCompany | null) => {
    if (!loaded) {
      setCompanyDisplayName(null);
      setCompanyPreferredLocale(null);
      setCompanyAccent(DEFAULT_ACCENT_PRESET);
      setCompanyTimezone(DEFAULT_COMPANY_TIMEZONE);
      return;
    }
    setCompanyDisplayName(loaded.displayName);
    setCompanyPreferredLocale(loaded.preferredLocale);
    setCompanyAccent(loaded.accent);
    setCompanyTimezone(loaded.timezone || DEFAULT_COMPANY_TIMEZONE);
  }, []);

  const hr = useHr({
    api,
    sessionActor,
    authStatus,
    isOnline,
    sessionGenRef,
    acceptedSessionRef,
    onAuthFailure: handleAuthFailure,
    onScopeChanged: handleHrScopeChanged,
    onCompanyLoaded: handleCompanyLoaded,
  });

  hrLockRef.current = hr.lockConnectivity;
  hrClearRef.current = hr.clearHrState;

  const protectedDataLocked = !isOnline || hr.connectivityLocked;
  protectedDataLockedRef.current = protectedDataLocked;

  // Clear protected attendance & payroll state whenever offline or connectivity-locked,
  // and reload from verified server session after explicit reconnect verification unlocks connectivity.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !sessionActor) {
      wasProtectedDataLockedRef.current = false;
      return;
    }
    if (protectedDataLocked) {
      clearProtectedLegacyData();
      wasProtectedDataLockedRef.current = true;
    } else if (wasProtectedDataLockedRef.current) {
      wasProtectedDataLockedRef.current = false;
      void loadProtectedDataRef.current(sessionActor);
    }
  }, [authStatus, sessionActor, protectedDataLocked, clearProtectedLegacyData]);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !sessionActor) return;
    let timer: number;
    const schedule = () => {
      if (checkSessionExpiry()) return;
      timer = window.setTimeout(schedule, Math.max(1, Math.ceil(sessionDeadline - performance.now())));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [authStatus, sessionActor, sessionDeadline, checkSessionExpiry]);

  // F05: Fetch safe company display preferences for ALL verified authorized roles
  // (admin, accountant, employee, kiosk) on authentication and after reconnect unlock.
  useEffect(() => {
    if (
      authStatus === 'authenticated' &&
      sessionActor !== null &&
      isOnline &&
      !hr.connectivityLocked &&
      typeof api.requestHr === 'function'
    ) {
      void hr.loadCompany();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authStatus,
    sessionActor?.id,
    sessionActor?.companyId,
    sessionActor?.role,
    sessionActor?.employeeId,
    isOnline,
    hr.connectivityLocked,
  ]);

  // Load own employee profile when employee switches to the Profile tab.
  useEffect(() => {
    if (
      authStatus === 'authenticated' &&
      sessionActor?.role === 'employee' &&
      employeeSection === 'profile' &&
      isOnline &&
      !hr.connectivityLocked &&
      typeof api.requestHr === 'function'
    ) {
      void hr.loadOwnProfile();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus, sessionActor?.role, employeeSection, isOnline, hr.connectivityLocked]);

  const verifyAndFlushOutbox = useCallback(
    async (
      actorToVerify: BootstrapActor,
      options?: { assumeOnline?: boolean; expectedGen?: number },
    ) => {
      if (enforcePendingLogoutMarker()) return;
      if (checkSessionExpiry()) return;
      const gen = options?.expectedGen ?? sessionGenRef.current;
      const onlineNow =
        options?.assumeOnline ??
        (typeof navigator !== 'undefined' ? navigator.onLine : isOnline);
      if (!onlineNow) return;

      const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;
      setSyncingOutbox(true);
      try {
        const meRes = await api.me();
        if (gen !== sessionGenRef.current) return;

        // Compare full actor tuple + CSRF token (catches actor change AND A-B-A rotation) before flushing.
        if (!isMatchingActiveSession(meRes, actorToVerify, startCsrf)) {
          await reconcileAuthorityChange(
            meRes,
            'تم اكتشاف تبديل الجلسة على الخادم؛ تم تحديث العرض للمستخدم الحالي فقط.',
          );
          return;
        }

        const verifiedScope: OutboxScope = {
          companyId: meRes.actor.companyId,
          actorId: meRes.actor.id,
          apiOrigin: resolvedOrigin,
        };
        const reqOpts = buildBoundRequestOptions(meRes.actor, meRes.csrfToken);

        const summary = await outbox.flushPending(api, verifiedScope, {
          includeFailed: true,
          shouldContinue: () => gen === sessionGenRef.current,
          requestOptions: reqOpts,
        });
        if (gen !== sessionGenRef.current || summary.cancelled) return;

        await refreshOutbox(verifiedScope, gen);
        if (gen !== sessionGenRef.current) return;

        if (summary.haltedScopeChanged) {
          await reconcileAuthorityChange(undefined);
          return;
        }

        if (summary.haltedAuth) {
          handleAuthFailure('توقفت المزامنة لأن الجلسة تتطلب إعادة تسجيل الدخول.');
          return;
        }

        if (summary.retryAtMs !== undefined) {
          setStatusNotice('تم إيقاف المزامنة مؤقتاً بسبب حد الطلبات. أعد المحاولة بعد انتهاء المهلة.');
        } else if (summary.attempted > 0) {
          setStatusNotice(
            `نتيجة المزامنة: ${summary.synced} متزامن (${summary.review} للمراجعة)، ${summary.conflicts} تعارض، ${summary.rejected} مرفوض، ${summary.failed} فشل.`,
          );
        }
        if (summary.synced > 0) {
          await loadProtectedData(meRes.actor, gen, meRes.csrfToken);
        }
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        if (err instanceof ApiClientError && err.isNetworkError) {
          hr.lockConnectivity();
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
      hr,
      resolvedOrigin,
      enforcePendingLogoutMarker,
      checkSessionExpiry,
      isMatchingActiveSession,
      buildBoundRequestOptions,
      reconcileAuthorityChange,
      refreshOutbox,
      loadProtectedData,
      handleAuthFailure,
      outbox,
    ],
  );

  // F03: Fail-closed session re-verification on focus/visibility/BroadcastChannel.
  // Any non-auth network/server error clears protected HR records, invalidates HR epoch,
  // and locks HR reads/writes even when navigator.onLine is true.
  const reverifyActiveSession = useCallback(
    async (options?: { clearHrFirst?: boolean }) => {
      if (enforcePendingLogoutMarker()) {
        return;
      }
      if (checkSessionExpiry()) {
        return;
      }
      const gen = sessionGenRef.current;
      const seq = ++reverifySeqRef.current;
      if (authStatus !== 'authenticated' || !sessionActor) return;
      if (options?.clearHrFirst) {
        hr.clearHrState({ preservePendingWrite: false, markSessionEnded: true });
      }
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        clearProtectedLegacyData();
        hr.lockConnectivity();
        return;
      }

      const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;
      const startEpoch = hr.getHrEpoch();
      try {
        const meRes = await api.me();
        if (gen !== sessionGenRef.current || seq !== reverifySeqRef.current) return;
        if (!isMatchingActiveSession(meRes, sessionActor, startCsrf)) {
          await reconcileAuthorityChange(meRes);
          return;
        }
        // If an offline/connectivity transition occurred while /me was in flight,
        // hrEpoch has changed: never unlock HR from a pre-offline verification.
        if (startEpoch !== hr.getHrEpoch()) {
          return;
        }
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        if (isAuthFailureError(err)) {
          handleAuthFailure();
          return;
        }
        // Fail closed on network/server errors even when navigator.onLine is true.
        clearProtectedLegacyData();
        hr.lockConnectivity();
      }
    },
    [
      authStatus,
      sessionActor,
      isOnline,
      api,
      hr,
      enforcePendingLogoutMarker,
      checkSessionExpiry,
      clearProtectedLegacyData,
      isMatchingActiveSession,
      reconcileAuthorityChange,
      handleAuthFailure,
    ],
  );

  const checkInitialSession = useCallback(async () => {
    const gen = bumpSessionGeneration({ preserveCsrf: 'active' });
    clearUiMemoryState();
    setLoginError(null);

    const markerState = readPendingLogoutMarker();
    if (markerState === 'present') {
      pendingLogoutRef.current = pendingLogoutReference() ?? null;
      setLogoutLockDurable(true);
      logoutLockedRef.current = true;
      setAuthStatus('offline_logout_locked');
      return;
    }
    if (markerState === 'error') {
      setLogoutLockDurable(false);
      setOfflineLogoutError(
        'تعذر الوصول إلى التخزين المحلي للتحقق من حالة القفل؛ تم قفل الواجهة في الذاكرة احتياطياً (غير مضمون الاستمرار بعد إعادة التحميل).',
      );
      logoutLockedRef.current = true;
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
      const normalized = normalizeActor(meRes.actor);
      acceptedSessionRef.current = {
        uiGen: gen,
        apiGen: api.getSessionGeneration?.() ?? 0,
        actor: normalized,
        csrfToken: meRes.csrfToken,
      };
      setSessionActor(normalized);
      beginSessionDeadline(meRes);
      setAuthStatus('authenticated');
      const scope: OutboxScope = {
        companyId: normalized.companyId,
        actorId: normalized.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope, gen);
      if (gen !== sessionGenRef.current) return;
      await loadProtectedData(normalized, gen, meRes.csrfToken);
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
    beginSessionDeadline,
  ]);

  useEffect(() => {
    void checkInitialSession();
    // Run initial /me gate once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unlockAfterPeerLogout = useCallback(() => {
    if (!logoutLockedRef.current) return;
    logoutLockedRef.current = false;
    pendingLogoutRef.current = null;
    completingLogoutRef.current = false;
    clearSensitiveMemoryState();
    setAuthBusy(false);
    setAuthStatus('unauthenticated');
  }, [clearSensitiveMemoryState]);

  // Best-effort same-origin V4 tab invalidation via BroadcastChannel (no identity or token transmitted).
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    try {
      const ch = new BroadcastChannel(V4_TAB_SIGNAL_CHANNEL);
      broadcastRef.current = ch;
      ch.onmessage = ({ data }) => {
        if (data?.type === 'logout_pending' || data?.type === 'logout_pending_memory') {
          const durable = readPendingLogoutMarker() === 'present';
          if (durable || data.type === 'logout_pending_memory') lockForPendingLogout(durable);
          return;
        }
        if (data?.type === 'logout_completed' && logoutLockedRef.current && readPendingLogoutMarker() !== 'present') {
          unlockAfterPeerLogout();
          return;
        }
        if (enforcePendingLogoutMarker()) {
          return;
        }
        void reverifyActiveSession({ clearHrFirst: true });
      };
      return () => {
        ch.close();
        broadcastRef.current = null;
      };
    } catch {
      return undefined;
    }
  }, [enforcePendingLogoutMarker, reverifyActiveSession, lockForPendingLogout, unlockAfterPeerLogout]);

  // Cross-tab offline logout lock via localStorage storage events (works even without BroadcastChannel).
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== PENDING_LOGOUT_STORAGE_KEY && event.key !== null) return;
      if (readPendingLogoutMarker() === 'absent') unlockAfterPeerLogout();
      else enforcePendingLogoutMarker();
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [enforcePendingLogoutMarker, unlockAfterPeerLogout]);

  // Reverify on focus/visibility return to detect cross-tab session changes or connectivity loss.
  useEffect(() => {
    function onFocus() {
      void reverifyActiveSession();
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void reverifyActiveSession();
      }
    }
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [reverifyActiveSession]);

  useEffect(() => {
    function onOnline() {
      setIsOnline(true);
      if (authStatus === 'authenticated' && sessionActor) {
        void verifyAndFlushOutbox(sessionActor, { assumeOnline: true });
      }
    }
    function onOffline() {
      protectedDataLockedRef.current = true;
      clearProtectedLegacyData();
      setIsOnline(false);
    }
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [authStatus, sessionActor, verifyAndFlushOutbox, clearProtectedLegacyData]);

  async function handleLogin(username: string, password: string) {
    if (enforcePendingLogoutMarker()) {
      return;
    }
    if (!isOnline) {
      setLoginError({
        kind: 'network',
        message: 'لا يمكن تسجيل الدخول أثناء عدم الاتصال بالشبكة.',
      });
      return;
    }

    const gen = bumpSessionGeneration({ preserveCsrf: 'none' });
    hr.clearHrState({ preservePendingWrite: false });
    clearUiMemoryState();
    setAuthBusy(true);
    setLoginError(null);
    setLoginNotice(null);

    try {
      const res = await api.login({ username, password });
      if (gen !== sessionGenRef.current) return;

      const normalized = normalizeActor(res.actor);
      acceptedSessionRef.current = {
        uiGen: gen,
        apiGen: api.getSessionGeneration?.() ?? 0,
        actor: normalized,
        csrfToken: res.csrfToken,
      };
      setSessionActor(normalized);
      beginSessionDeadline(res);
      setAuthStatus('authenticated');
      notifyOtherTabs();

      const scope: OutboxScope = {
        companyId: normalized.companyId,
        actorId: normalized.id,
        apiOrigin: resolvedOrigin,
      };
      await refreshOutbox(scope, gen);
      if (gen !== sessionGenRef.current) return;

      await loadProtectedData(normalized, gen, res.csrfToken);
      if (gen !== sessionGenRef.current) return;

      const pending = await outbox.list(scope);
      if (gen !== sessionGenRef.current) return;

      if (pending.some((i) => i.status === 'pending' || i.status === 'failed' || i.status === 'syncing')) {
        await verifyAndFlushOutbox(normalized, { expectedGen: gen });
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
    const scopeToPurge = currentScopeRef.current;
    // Persist non-sensitive pending-logout marker BEFORE attempting logout.
    const reference = sessionRef.current ?? '1';
    pendingLogoutRef.current = reference;
    logoutLockedRef.current = true;
    const markerSaved = setPendingLogoutMarker(reference);
    setLogoutLockDurable(markerSaved);
    // Synchronize React and HTTP client generations; retain only logout CSRF snapshot.
    const gen = bumpSessionGeneration({ preserveCsrf: 'logout' });
    hr.clearHrState({ preservePendingWrite: false, markSessionEnded: true });
    clearUiMemoryState();
    const purgePromise = purgeSyncedOutbox(scopeToPurge);
    setAuthBusy(true);
    setOfflineLogoutError(null);
    notifyOtherTabs(markerSaved ? 'logout_pending' : 'logout_pending_memory');

    if (!isOnline) {
      await purgePromise;
      if (gen !== sessionGenRef.current) return;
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
      await purgePromise;
      if (gen !== sessionGenRef.current) return;
      if (markerSaved && !clearPendingLogoutMarker(reference)) {
        setAuthStatus('offline_logout_locked');
        setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
        return;
      }
      unlockAfterPeerLogout();
      notifyOtherTabs('logout_completed');
      setLoginError(null);
      setLoginNotice('تم تسجيل الخروج وإلغاء الجلسة على الخادم بنجاح.');
    } catch (err) {
      await purgePromise;
      if (gen !== sessionGenRef.current) return;
      // Only HTTP 401 proves the session is already gone on the server; CSRF_INVALID (403) does NOT.
      if (isSessionRevokedError(err)) {
        if (markerSaved && !clearPendingLogoutMarker(reference)) {
          setAuthStatus('offline_logout_locked');
          setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
          return;
        }
        unlockAfterPeerLogout();
        notifyOtherTabs('logout_completed');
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
    if (completingLogoutRef.current || (!logoutLockDurable && !pendingLogoutRef.current)) return;
    setAuthBusy(true);
    setOfflineLogoutError(null);
    if (!isOnline) {
      setOfflineLogoutError('لا يزال المتصفح غير متصل بالشبكة. يرجى استعادة الاتصال أولاً.');
      setAuthBusy(false);
      return;
    }

    completingLogoutRef.current = true;
    const durableReference = pendingLogoutReference();
    if (logoutLockDurable && durableReference === undefined) {
      setOfflineLogoutError('تعذر التحقق من علامة القفل المحلية.');
      setAuthBusy(false);
      completingLogoutRef.current = false;
      return;
    }
    const reference = pendingLogoutRef.current;
    if (durableReference != null && durableReference !== reference) {
      setOfflineLogoutError('تغيرت علامة القفل المحلية.');
      setAuthBusy(false);
      completingLogoutRef.current = false;
      return;
    }
    const gen = bumpSessionGeneration({ preserveCsrf: 'none' });

    try {
      // Verify current session and obtain fresh CSRF token before attempting revocation.
      const meRes = await api.me();
      if (gen !== sessionGenRef.current) return;
      const currentReference = pendingLogoutReference();
      if (currentReference !== durableReference) {
        if (currentReference === null) unlockAfterPeerLogout();
        else setOfflineLogoutError('تغيرت علامة القفل المحلية.');
        return;
      }
      const sameSession = reference && reference === meRes.sessionRef;
      if (sameSession) {
        api.adoptSession?.(meRes);
        await api.logout();
      }
      await purgeSyncedOutbox(null);
      if (gen !== sessionGenRef.current) return;

      if (durableReference != null && !clearPendingLogoutMarker(durableReference)) {
        setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
        return;
      }
      hr.clearHrState({ preservePendingWrite: false });
      unlockAfterPeerLogout();
      notifyOtherTabs('logout_completed');
      setAuthBusy(false);
      setAuthStatus('unauthenticated');
      setLoginError(null);
      setLoginNotice(sameSession ? 'تم تأكيد إلغاء الجلسة على الخادم. يمكنك تسجيل الدخول الآن.' : 'تم إنهاء القفل المحلي. يمكنك تسجيل الدخول الآن.');
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isSessionRevokedError(err)) {
        await purgeSyncedOutbox(null);
        if (gen !== sessionGenRef.current) return;
        if (durableReference != null && !clearPendingLogoutMarker(durableReference)) {
          setOfflineLogoutError('تعذر مسح علامة القفل المحلية من المتصفح.');
          return;
        }
        hr.clearHrState({ preservePendingWrite: false });
        unlockAfterPeerLogout();
        notifyOtherTabs('logout_completed');
        setAuthBusy(false);
        setAuthStatus('unauthenticated');
        setLoginError(null);
        setLoginNotice('انتهت الجلسة على الخادم بالفعل. يمكنك تسجيل الدخول الآن.');
      } else {
        setOfflineLogoutError(formatApiError(err));
      }
    } finally {
      if (gen === sessionGenRef.current) {
        completingLogoutRef.current = false;
        setAuthBusy(false);
      }
    }
  }

  async function handleSubmitPunch(submission: PunchSubmission) {
    if (enforcePendingLogoutMarker()) return;
    if (checkSessionExpiry()) return;
    const gen = sessionGenRef.current;
    if (authStatus !== 'authenticated' || !currentScope || !sessionActor) {
      handleAuthFailure('يجب تسجيل الدخول أولاً قبل تسجيل الحضور.');
      return;
    }

    setStatusNotice(null);
    if (!submission.employeeId.trim()) {
      setStatusNotice('تم رفض الإرسال محلياً: لا يوجد موظف محدد لتسجيل الحضور.');
      return;
    }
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

    const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;
    setSyncingOutbox(true);
    try {
      // Verify complete actor tuple + active session token before dispatching online queued event.
      const preMe = await api.me();
      if (gen !== sessionGenRef.current) return;
      if (!isMatchingActiveSession(preMe, sessionActor, startCsrf)) {
        await reconcileAuthorityChange(
          preMe,
          'تم اكتشاف تبديل الجلسة على الخادم؛ تم تحديث العرض للمستخدم الحالي فقط.',
        );
        return;
      }

      const reqOpts = buildBoundRequestOptions(sessionActor, preMe.csrfToken);
      const { record: sent, authFailure, scopeChanged, cancelled } = await outbox.sendItem(
        record.clientEventId,
        api,
        currentScope,
        { shouldContinue: () => gen === sessionGenRef.current, requestOptions: reqOpts },
      );
      if (cancelled || gen !== sessionGenRef.current) return;

      if (scopeChanged) {
        await reconcileAuthorityChange(undefined);
        return;
      }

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
          await loadProtectedData(sessionActor, gen, preMe.csrfToken);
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
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      if (err instanceof ApiClientError && err.isNetworkError) {
        hr.lockConnectivity();
      }
      setStatusNotice(`تعذر التحقق من الجلسة قبل الإرسال: ${formatApiError(err)}`);
    } finally {
      if (gen === sessionGenRef.current) {
        setSyncingOutbox(false);
      }
    }
  }

  async function handleRetryItem(clientEventId: string) {
    if (enforcePendingLogoutMarker()) return;
    if (checkSessionExpiry()) return;
    const gen = sessionGenRef.current;
    if (!currentScope || !sessionActor) return;
    if (!isOnline) {
      setStatusNotice('المتصفح غير متصل بالشبكة حالياً.');
      return;
    }

    const startCsrf = acceptedSessionRef.current?.csrfToken ?? null;
    setSyncingOutbox(true);
    setStatusNotice(null);
    try {
      const meRes = await api.me();
      if (gen !== sessionGenRef.current) return;

      if (!isMatchingActiveSession(meRes, sessionActor, startCsrf)) {
        await reconcileAuthorityChange(
          meRes,
          'تم اكتشاف تبديل الجلسة على الخادم؛ تم تحديث العرض للمستخدم الحالي فقط.',
        );
        return;
      }

      const reqOpts = buildBoundRequestOptions(sessionActor, meRes.csrfToken);
      const { record: sent, authFailure, scopeChanged, cancelled } = await outbox.sendItem(
        clientEventId,
        api,
        currentScope,
        { shouldContinue: () => gen === sessionGenRef.current, requestOptions: reqOpts },
      );
      if (cancelled || gen !== sessionGenRef.current) return;

      if (scopeChanged) {
        await reconcileAuthorityChange(undefined);
        return;
      }

      if (authFailure) {
        handleAuthFailure('تتطلب إعادة المحاولة تسجيل الدخول مجدداً.');
        return;
      }
      await refreshOutbox(currentScope, gen);
      if (gen !== sessionGenRef.current) return;

      if (sent?.status === 'synced') {
        setStatusNotice('نجحت إعادة المحاولة وتمت مزامنة الحدث.');
        await loadProtectedData(sessionActor, gen, meRes.csrfToken);
      } else if (sent?.lastError) {
        setStatusNotice(`تعذرت إعادة المحاولة: ${sent.lastError}`);
      }
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      if (isAuthFailureError(err)) {
        handleAuthFailure();
        return;
      }
      if (err instanceof ApiClientError && err.isNetworkError) {
        hr.lockConnectivity();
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
  const effectivePayrollEmployeeId =
    effectiveRole === 'employee' && sessionActor
      ? (sessionActor.employeeId ?? sessionActor.id)
      : payrollEmployeeId;

  const isWorkspaceOverview =
    (effectiveRole === 'admin' || effectiveRole === 'accountant') && workspaceSection === 'overview';
  const outboxPanel = sessionActor ? (
    <OutboxPanel
          items={outboxItems}
          syncing={syncingOutbox}
          onFlushPending={() => verifyAndFlushOutbox(sessionActor)}
          onRetryItem={handleRetryItem}
          onClearSynced={handleClearSynced}
        />
  ) : null;

  const legacyAttendanceSection =
    authStatus === 'authenticated' && sessionActor && effectiveRole ? (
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

        {!isWorkspaceOverview && outboxPanel}

        {effectiveRole === 'kiosk' ? (
          <section className="card card-full" aria-label="صلاحيات الكشك">
            <div className="card-header">
              <h2>{messages.kioskScopeTitle}</h2>
              <span className="pill warn">{messages.kioskScopeBadge}</span>
            </div>
            <p className="muted">{messages.kioskScopeBody}</p>
          </section>
        ) : protectedDataLocked ? null : (
          <>
            <AttendanceTable
              role={effectiveRole}
              events={events}
              employees={employees}
              timezone={companyTimezone}
              loading={loadingData || loadingPayroll}
              onRefresh={() => loadProtectedData(sessionActor)}
            />

            <PayrollPanel
              role={effectiveRole}
              employees={employees}
              selectedEmployeeId={effectivePayrollEmployeeId}
              month={payrollMonth}
              preview={payroll}
              advances={payrollAdvances}
              loading={loadingData || loadingPayroll}
              savingAdvance={savingAdvance}
              onChangeEmployee={handleChangePayrollEmployee}
              onChangeMonth={handleChangePayrollMonth}
              onRefresh={() => refreshPayrollOnly()}
              onAddAdvance={
                effectiveRole === 'admin' || effectiveRole === 'accountant'
                  ? handleAddAdvance
                  : undefined
              }
            />
          </>
        )}
        {isWorkspaceOverview && outboxPanel}
      </main>
    ) : null;

  return (
    <AppShell
      messages={messages}
      locale={effectiveLocale}
      themeMode={themeMode}
      isOnline={isOnline}
      sessionActor={authStatus === 'authenticated' ? sessionActor : null}
      companyDisplayName={companyDisplayName}
      branchDisplayName={bootstrap?.branch.name ?? null}
      authBusy={authBusy}
      workspaceSection={workspaceSection}
      employeeSection={employeeSection}
      onChangeLocale={handleChangeLocale}
      onChangeThemeMode={handleChangeThemeMode}
      onSelectWorkspaceSection={setWorkspaceSection}
      onSelectEmployeeSection={setEmployeeSection}
      onLogout={() => void handleLogout()}
    >
      {authStatus === 'checking' && (
        <section className="card" aria-live="polite">
          <div className="card-header">
            <h2>{messages.checkingTitle}</h2>
            <span className="pill warn">{messages.checkingBadge}</span>
          </div>
          <p className="muted">{messages.checkingBody}</p>
        </section>
      )}

      {authStatus === 'unauthenticated' && (
        <LoginForm
          loading={authBusy}
          isOnline={isOnline}
          error={loginError}
          notice={loginNotice}
          messages={messages}
          onSubmit={handleLogin}
          onRetrySessionCheck={checkInitialSession}
        />
      )}

      {authStatus === 'offline_logout_locked' && (
        <section className="card" role="alert" aria-labelledby="offline-logout-title">
          <div className="card-header">
            <h2 id="offline-logout-title">{messages.offlineLockTitle}</h2>
            <span className="pill err">
              {logoutLockDurable ? messages.offlineLockDurableBadge : messages.offlineLockMemoryBadge}
            </span>
          </div>
          <p>
            {logoutLockDurable ? messages.offlineLockDurableBody : messages.offlineLockMemoryBody}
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
              disabled={authBusy || !isOnline || (!logoutLockDurable && !pendingLogoutRef.current)}
              onClick={() => void handleCompleteOfflineLogout()}
            >
              {authBusy ? messages.offlineLockBusyBtn : messages.offlineLockCompleteBtn}
            </button>
          </div>
        </section>
      )}

      {authStatus === 'authenticated' && sessionActor && effectiveRole && (
        <>
          {apiError && (
            <div className="alert err" role="alert">
              <div>
                <strong>{messages.dataLoadErrorPrefix} </strong>
                <span>{apiError}</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void loadProtectedData(sessionActor)}
              >
                {messages.retryBtn}
              </button>
            </div>
          )}

          {statusNotice && (
            <div className="alert warn" role="status" aria-live="polite">
              <span>{statusNotice}</span>
            </div>
          )}

          {effectiveRole === 'admin' || effectiveRole === 'accountant' ? (
            <Workspace
              messages={messages}
              role={effectiveRole}
              section={workspaceSection}
              hr={hr}
              isOnline={isOnline}
              onSelectSection={setWorkspaceSection}
              legacyAttendancePanel={legacyAttendanceSection}
              pendingSyncCount={outboxItems.filter((item) => item.status === 'pending' || item.status === 'failed').length}
            />
          ) : effectiveRole === 'employee' && employeeSection === 'profile' ? (
            <OwnEmployeeProfile
              messages={messages}
              profile={hr.ownProfile}
              loading={hr.ownProfileLoading}
              error={hr.ownProfileError}
              connectivityLocked={hr.connectivityLocked}
              isOnline={isOnline}
              reconnecting={hr.reconnecting}
              onRefresh={async () => {
                await hr.loadOwnProfile();
              }}
              onReconnectVerify={async () => {
                const ok = await hr.reconnectAndVerify();
                if (ok) {
                  await hr.loadOwnProfile();
                }
              }}
            />
          ) : (
            <>
              {(!isOnline || hr.connectivityLocked) && (
                <AlertBanner
                  variant="warn"
                  title={messages.hrOfflineBannerTitle}
                  action={
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!isOnline || hr.reconnecting}
                      onClick={() => void hr.reconnectAndVerify()}
                    >
                      {hr.reconnecting
                        ? messages.hrReconnectVerifying
                        : messages.hrReconnectVerifyBtn}
                    </button>
                  }
                >
                  {messages.hrOfflineBannerBody}
                </AlertBanner>
              )}
              {legacyAttendanceSection}
            </>
          )}
        </>
      )}
    </AppShell>
  );
}

export default App;
