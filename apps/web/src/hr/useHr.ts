import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  isAuthFailureError,
  isSessionScopeChangedError,
} from '../api/client';
import {
  AuthSessionResponse,
  BootstrapActor,
  DawamApi,
  ProtectedRequestOptions,
  isSameActorTuple,
  normalizeActor,
} from '../api/types';
import { createHrClient } from './client';
import {
  DEFAULT_HR_PAGE_SIZE,
  HrBranch,
  HrCompany,
  HrCompanyUpdateInput,
  HrDepartment,
  HrEmployee,
  HrEmployeeListQuery,
  HrEmployeeUpdateInput,
  HrListQuery,
  HrListResponse,
  HrNamedCreateInput,
  HrNamedUpdateInput,
} from './types';

export type PendingWriteEntity = 'company' | 'branch' | 'department' | 'employee';
export type PendingWriteAction = 'create' | 'update';
export type HrReconciledRecord = HrCompany | HrBranch | HrDepartment | HrEmployee;

/**
 * Minimal non-sensitive recovery metadata retained across connectivity loss.
 * Sensitive server records (reconciledRecord) are stored separately and ALWAYS cleared on lock.
 */
export interface PendingWriteRecovery {
  readonly dispatchId: string;
  readonly entityType: PendingWriteEntity;
  readonly action: PendingWriteAction;
  readonly id: string;
  readonly previousVersion?: number;
  readonly actorTuple: BootstrapActor;
  readonly generation: number;
  readonly status: 'in_flight' | 'unknown' | 'found' | 'not_found';
}

export interface HrOverviewTotals {
  branchesTotal: number | null;
  departmentsTotal: number | null;
  employeesTotal: number | null;
}

export interface HrActionResult<T> {
  ok: boolean;
  data?: T;
  error?: ApiClientError;
  aborted?: boolean;
  unknownOutcome?: boolean;
}

export interface AcceptedUiSession {
  readonly uiGen: number;
  readonly apiGen: number;
  readonly actor: BootstrapActor;
  readonly csrfToken: string;
}

export interface UseHrOptions {
  api: DawamApi;
  sessionActor: BootstrapActor | null;
  authStatus: 'checking' | 'unauthenticated' | 'authenticated' | 'offline_logout_locked';
  isOnline: boolean;
  sessionGenRef: MutableRefObject<number>;
  acceptedSessionRef: MutableRefObject<AcceptedUiSession | null>;
  onAuthFailure: (message?: string) => void;
  onScopeChanged: (freshSession?: AuthSessionResponse) => Promise<void>;
  onCompanyLoaded: (company: HrCompany | null) => void;
}

export interface HrController {
  company: HrCompany | null;
  companyLoading: boolean;
  companyError: ApiClientError | null;

  branches: HrListResponse<HrBranch> | null;
  branchesLoading: boolean;
  branchesError: ApiClientError | null;

  departments: HrListResponse<HrDepartment> | null;
  departmentsLoading: boolean;
  departmentsError: ApiClientError | null;

  employees: HrListResponse<HrEmployee> | null;
  employeesLoading: boolean;
  employeesError: ApiClientError | null;

  ownProfile: HrEmployee | null;
  ownProfileLoading: boolean;
  ownProfileError: ApiClientError | null;

  overviewTotals: HrOverviewTotals;
  overviewLoading: boolean;

  branchLookup: HrBranch[];
  departmentLookup: HrDepartment[];

  connectivityLocked: boolean;
  reconnecting: boolean;
  pendingWrite: PendingWriteRecovery | null;
  /** Volatile server record shown only while unlocked after explicit /me + authorized read. */
  reconciledRecord: HrReconciledRecord | null;
  hasUnresolvedWrite: boolean;
  sessionEndedWriteNotice: boolean;

  getHrEpoch: () => number;
  lockConnectivity: () => void;
  clearHrState: (options?: { preservePendingWrite?: boolean; markSessionEnded?: boolean }) => void;
  reconnectAndVerify: () => Promise<boolean>;

  loadCompany: () => Promise<HrCompany | null>;
  loadOverviewTotals: () => Promise<void>;
  loadBranches: (query?: HrListQuery) => Promise<HrListResponse<HrBranch> | null>;
  loadDepartments: (query?: HrListQuery) => Promise<HrListResponse<HrDepartment> | null>;
  loadEmployees: (query?: HrEmployeeListQuery) => Promise<HrListResponse<HrEmployee> | null>;
  loadOwnProfile: () => Promise<HrEmployee | null>;
  loadReferenceLookups: () => Promise<void>;
  getEmployeeDetail: (id: string) => Promise<HrActionResult<HrEmployee>>;

  updateCompany: (input: HrCompanyUpdateInput) => Promise<HrActionResult<HrCompany>>;
  createBranch: (input: HrNamedCreateInput) => Promise<HrActionResult<HrBranch>>;
  updateBranch: (id: string, input: HrNamedUpdateInput) => Promise<HrActionResult<HrBranch>>;
  createDepartment: (input: HrNamedCreateInput) => Promise<HrActionResult<HrDepartment>>;
  updateDepartment: (id: string, input: HrNamedUpdateInput) => Promise<HrActionResult<HrDepartment>>;
  updateEmployee: (id: string, input: HrEmployeeUpdateInput) => Promise<HrActionResult<HrEmployee>>;

  verifyPendingWriteOutcome: () => Promise<void>;
  clearPendingWrite: () => void;
}

const EMPTY_OVERVIEW_TOTALS: HrOverviewTotals = {
  branchesTotal: null,
  departmentsTotal: null,
  employeesTotal: null,
};

function toApiError(err: unknown): ApiClientError {
  if (err instanceof ApiClientError) return err;
  return new ApiClientError(err instanceof Error ? err.message : 'Unexpected error', {
    status: 0,
    code: 'UNKNOWN_ERROR',
  });
}

export function useHr({
  api,
  sessionActor,
  authStatus,
  isOnline,
  sessionGenRef,
  acceptedSessionRef,
  onAuthFailure,
  onScopeChanged,
  onCompanyLoaded,
}: UseHrOptions): HrController {
  const hrClient = useMemo(() => createHrClient(api), [api]);
  const hrEpochRef = useRef<number>(0);
  const companySeqRef = useRef<number>(0);
  const overviewSeqRef = useRef<number>(0);
  const branchesSeqRef = useRef<number>(0);
  const departmentsSeqRef = useRef<number>(0);
  const employeesSeqRef = useRef<number>(0);
  const ownProfileSeqRef = useRef<number>(0);
  const lookupsSeqRef = useRef<number>(0);
  const reconnectSeqRef = useRef<number>(0);
  const writeDispatchSeqRef = useRef<number>(0);

  /** Synchronous global single-flight lock + active write identity (prevents overlapping writes). */
  const writeLockDispatchIdRef = useRef<string | null>(null);
  const activeWriteRef = useRef<PendingWriteRecovery | null>(null);

  const [company, setCompany] = useState<HrCompany | null>(null);
  const [companyLoading, setCompanyLoading] = useState<boolean>(false);
  const [companyError, setCompanyError] = useState<ApiClientError | null>(null);

  const [overviewTotals, setOverviewTotals] = useState<HrOverviewTotals>(EMPTY_OVERVIEW_TOTALS);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(false);

  const [branches, setBranches] = useState<HrListResponse<HrBranch> | null>(null);
  const [branchesLoading, setBranchesLoading] = useState<boolean>(false);
  const [branchesError, setBranchesError] = useState<ApiClientError | null>(null);

  const [departments, setDepartments] = useState<HrListResponse<HrDepartment> | null>(null);
  const [departmentsLoading, setDepartmentsLoading] = useState<boolean>(false);
  const [departmentsError, setDepartmentsError] = useState<ApiClientError | null>(null);

  const [employees, setEmployees] = useState<HrListResponse<HrEmployee> | null>(null);
  const [employeesLoading, setEmployeesLoading] = useState<boolean>(false);
  const [employeesError, setEmployeesError] = useState<ApiClientError | null>(null);

  const [ownProfile, setOwnProfile] = useState<HrEmployee | null>(null);
  const [ownProfileLoading, setOwnProfileLoading] = useState<boolean>(false);
  const [ownProfileError, setOwnProfileError] = useState<ApiClientError | null>(null);

  const [branchLookup, setBranchLookup] = useState<HrBranch[]>([]);
  const [departmentLookup, setDepartmentLookup] = useState<HrDepartment[]>([]);

  const [connectivityLocked, setConnectivityLocked] = useState<boolean>(false);
  const [reconnecting, setReconnecting] = useState<boolean>(false);
  const [pendingWrite, setPendingWriteState] = useState<PendingWriteRecovery | null>(null);
  const [reconciledRecord, setReconciledRecord] = useState<HrReconciledRecord | null>(null);
  const [sessionEndedWriteNotice, setSessionEndedWriteNotice] = useState<boolean>(false);

  const setPendingWrite = useCallback((next: PendingWriteRecovery | null) => {
    activeWriteRef.current = next;
    setPendingWriteState(next);
  }, []);

  const isCurrent = useCallback(
    (gen: number, epoch: number): boolean =>
      gen === sessionGenRef.current && epoch === hrEpochRef.current,
    [sessionGenRef],
  );

  const getHrEpoch = useCallback(() => hrEpochRef.current, []);

  const clearHrState = useCallback(
    (options?: { preservePendingWrite?: boolean; markSessionEnded?: boolean }) => {
      hrEpochRef.current += 1;
      setCompany(null);
      setCompanyLoading(false);
      setCompanyError(null);
      setOverviewTotals(EMPTY_OVERVIEW_TOTALS);
      setOverviewLoading(false);
      setBranches(null);
      setBranchesLoading(false);
      setBranchesError(null);
      setDepartments(null);
      setDepartmentsLoading(false);
      setDepartmentsError(null);
      setEmployees(null);
      setEmployeesLoading(false);
      setEmployeesError(null);
      setOwnProfile(null);
      setOwnProfileLoading(false);
      setOwnProfileError(null);
      setBranchLookup([]);
      setDepartmentLookup([]);
      // ALWAYS clear volatile reconciled server record so zero sensitive records survive lock/clear.
      setReconciledRecord(null);
      onCompanyLoaded(null);

      const currentWrite = activeWriteRef.current;
      if (options?.preservePendingWrite) {
        if (currentWrite && currentWrite.generation === sessionGenRef.current) {
          // Retain minimal recovery metadata only; transition in_flight, found, or not_found
          // back to 'unknown' so a second offline transition requires fresh /me + read.
          if (currentWrite.status !== 'unknown') {
            setPendingWrite({ ...currentWrite, status: 'unknown' });
          }
        } else {
          writeLockDispatchIdRef.current = null;
          setPendingWrite(null);
        }
      } else {
        if (
          options?.markSessionEnded &&
          currentWrite &&
          (currentWrite.status === 'in_flight' || currentWrite.status === 'unknown')
        ) {
          setSessionEndedWriteNotice(true);
        }
        writeLockDispatchIdRef.current = null;
        setPendingWrite(null);
      }
    },
    [onCompanyLoaded, sessionGenRef, setPendingWrite],
  );

  const lockConnectivity = useCallback(() => {
    clearHrState({ preservePendingWrite: true });
    setConnectivityLocked(true);
  }, [clearHrState]);

  // Clear protected HR records whenever browser goes offline or leaves authenticated state.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !sessionActor) {
      clearHrState({ preservePendingWrite: false, markSessionEnded: true });
      setConnectivityLocked(false);
      setReconnecting(false);
      return;
    }
    if (!isOnline) {
      lockConnectivity();
    }
  }, [authStatus, sessionActor, isOnline, clearHrState, lockConnectivity]);

  const handleHrError = useCallback(
    (err: unknown, gen: number, epoch: number): ApiClientError | null => {
      if (!isCurrent(gen, epoch)) return null;
      const apiErr = toApiError(err);

      if (apiErr.isNetworkError) {
        lockConnectivity();
        return apiErr;
      }
      if (isSessionScopeChangedError(apiErr)) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        void onScopeChanged();
        return apiErr;
      }
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        onAuthFailure();
        return apiErr;
      }
      return apiErr;
    },
    [isCurrent, lockConnectivity, clearHrState, onScopeChanged, onAuthFailure],
  );

  const canRunHrRequest = useCallback((): boolean => {
    if (authStatus !== 'authenticated' || !sessionActor) return false;
    if (!isOnline || connectivityLocked) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    if (typeof api.requestHr !== 'function') return false;
    return true;
  }, [authStatus, sessionActor, isOnline, connectivityLocked, api]);

  /**
   * Resolves ProtectedRequestOptions strictly from the calling UI's accepted session binding
   * (never borrowing mutable api.getActiveProof() after concurrent /me responses).
   */
  const resolveUiRequestOptions = useCallback(
    (expectedUiGen: number): ProtectedRequestOptions | null => {
      const accepted = acceptedSessionRef.current;
      if (!accepted || !sessionActor) return null;
      if (accepted.uiGen !== expectedUiGen) return null;
      if (!isSameActorTuple(accepted.actor, sessionActor)) return null;
      return {
        generation: accepted.apiGen,
        expectedActor: normalizeActor(accepted.actor),
        csrfToken: accepted.csrfToken,
      };
    },
    [acceptedSessionRef, sessionActor],
  );

  const verifyBeforeWrite = useCallback(
    async (gen: number, epoch: number): Promise<ProtectedRequestOptions | null> => {
      const bound = resolveUiRequestOptions(gen);
      if (!bound || !sessionActor) return null;
      try {
        const meRes = await api.me();
        if (!isCurrent(gen, epoch)) return null;
        if (
          !isSameActorTuple(meRes.actor, bound.expectedActor) ||
          meRes.csrfToken !== bound.csrfToken
        ) {
          clearHrState({ preservePendingWrite: false, markSessionEnded: true });
          await onScopeChanged(meRes);
          return null;
        }
        return bound;
      } catch (err) {
        handleHrError(err, gen, epoch);
        return null;
      }
    },
    [resolveUiRequestOptions, sessionActor, api, isCurrent, clearHrState, onScopeChanged, handleHrError],
  );

  const loadCompany = useCallback(async (): Promise<HrCompany | null> => {
    if (!canRunHrRequest()) return null;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const reqOpts = resolveUiRequestOptions(gen);
    if (!reqOpts) return null;
    const seq = ++companySeqRef.current;

    setCompanyLoading(true);
    setCompanyError(null);
    try {
      const data = await hrClient.getCompany(reqOpts);
      if (!isCurrent(gen, epoch) || seq !== companySeqRef.current) return null;
      setCompany(data);
      onCompanyLoaded(data);
      return data;
    } catch (err) {
      const handled = handleHrError(err, gen, epoch);
      if (handled && isCurrent(gen, epoch) && seq === companySeqRef.current) {
        setCompanyError(handled);
      }
      return null;
    } finally {
      if (isCurrent(gen, epoch) && seq === companySeqRef.current) {
        setCompanyLoading(false);
      }
    }
  }, [
    canRunHrRequest,
    sessionGenRef,
    resolveUiRequestOptions,
    hrClient,
    isCurrent,
    onCompanyLoaded,
    handleHrError,
  ]);

  /**
   * Dedicated unfiltered overview totals query (independent of filtered People/Organization list state).
   */
  const loadOverviewTotals = useCallback(async (): Promise<void> => {
    if (!canRunHrRequest()) return;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const reqOpts = resolveUiRequestOptions(gen);
    if (!reqOpts) return;
    const seq = ++overviewSeqRef.current;

    setOverviewLoading(true);
    try {
      const [br, dep, emp] = await Promise.all([
        hrClient.listBranches({ page: 1, pageSize: 1 }, reqOpts),
        hrClient.listDepartments({ page: 1, pageSize: 1 }, reqOpts),
        hrClient.listEmployees({ page: 1, pageSize: 1 }, reqOpts),
      ]);
      if (!isCurrent(gen, epoch) || seq !== overviewSeqRef.current) return;
      setOverviewTotals({
        branchesTotal: br.total,
        departmentsTotal: dep.total,
        employeesTotal: emp.total,
      });
    } catch (err) {
      handleHrError(err, gen, epoch);
    } finally {
      if (isCurrent(gen, epoch) && seq === overviewSeqRef.current) {
        setOverviewLoading(false);
      }
    }
  }, [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError]);

  const loadBranches = useCallback(
    async (query?: HrListQuery): Promise<HrListResponse<HrBranch> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const reqOpts = resolveUiRequestOptions(gen);
      if (!reqOpts) return null;
      const seq = ++branchesSeqRef.current;

      setBranchesLoading(true);
      setBranchesError(null);
      try {
        const data = await hrClient.listBranches(
          {
            page: query?.page ?? 1,
            pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
            q: query?.q,
          },
          reqOpts,
        );
        if (!isCurrent(gen, epoch) || seq !== branchesSeqRef.current) return null;
        setBranches(data);
        return data;
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (handled && isCurrent(gen, epoch) && seq === branchesSeqRef.current) {
          setBranchesError(handled);
        }
        return null;
      } finally {
        if (isCurrent(gen, epoch) && seq === branchesSeqRef.current) {
          setBranchesLoading(false);
        }
      }
    },
    [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError],
  );

  const loadDepartments = useCallback(
    async (query?: HrListQuery): Promise<HrListResponse<HrDepartment> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const reqOpts = resolveUiRequestOptions(gen);
      if (!reqOpts) return null;
      const seq = ++departmentsSeqRef.current;

      setDepartmentsLoading(true);
      setDepartmentsError(null);
      try {
        const data = await hrClient.listDepartments(
          {
            page: query?.page ?? 1,
            pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
            q: query?.q,
          },
          reqOpts,
        );
        if (!isCurrent(gen, epoch) || seq !== departmentsSeqRef.current) return null;
        setDepartments(data);
        return data;
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (handled && isCurrent(gen, epoch) && seq === departmentsSeqRef.current) {
          setDepartmentsError(handled);
        }
        return null;
      } finally {
        if (isCurrent(gen, epoch) && seq === departmentsSeqRef.current) {
          setDepartmentsLoading(false);
        }
      }
    },
    [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError],
  );

  const loadEmployees = useCallback(
    async (query?: HrEmployeeListQuery): Promise<HrListResponse<HrEmployee> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const reqOpts = resolveUiRequestOptions(gen);
      if (!reqOpts) return null;
      const seq = ++employeesSeqRef.current;

      setEmployeesLoading(true);
      setEmployeesError(null);
      try {
        const data = await hrClient.listEmployees(
          {
            page: query?.page ?? 1,
            pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
            q: query?.q,
            branchId: query?.branchId,
            departmentId: query?.departmentId,
          },
          reqOpts,
        );
        if (!isCurrent(gen, epoch) || seq !== employeesSeqRef.current) return null;
        setEmployees(data);
        return data;
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (handled && isCurrent(gen, epoch) && seq === employeesSeqRef.current) {
          setEmployeesError(handled);
        }
        return null;
      } finally {
        if (isCurrent(gen, epoch) && seq === employeesSeqRef.current) {
          setEmployeesLoading(false);
        }
      }
    },
    [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError],
  );

  const loadOwnProfile = useCallback(async (): Promise<HrEmployee | null> => {
    if (!canRunHrRequest()) return null;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const reqOpts = resolveUiRequestOptions(gen);
    if (!reqOpts) return null;
    const seq = ++ownProfileSeqRef.current;

    setOwnProfileLoading(true);
    setOwnProfileError(null);
    try {
      const data = await hrClient.getMyProfile(reqOpts);
      if (!isCurrent(gen, epoch) || seq !== ownProfileSeqRef.current) return null;
      setOwnProfile(data);
      return data;
    } catch (err) {
      const handled = handleHrError(err, gen, epoch);
      if (handled && isCurrent(gen, epoch) && seq === ownProfileSeqRef.current) {
        setOwnProfileError(handled);
      }
      return null;
    } finally {
      if (isCurrent(gen, epoch) && seq === ownProfileSeqRef.current) {
        setOwnProfileLoading(false);
      }
    }
  }, [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError]);

  const loadReferenceLookups = useCallback(async () => {
    if (!canRunHrRequest()) return;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const reqOpts = resolveUiRequestOptions(gen);
    if (!reqOpts) return;
    const seq = ++lookupsSeqRef.current;

    try {
      const [br, dep] = await Promise.all([
        hrClient.listBranches({ page: 1, pageSize: 100 }, reqOpts),
        hrClient.listDepartments({ page: 1, pageSize: 100 }, reqOpts),
      ]);
      if (!isCurrent(gen, epoch) || seq !== lookupsSeqRef.current) return;
      setBranchLookup(br.items);
      setDepartmentLookup(dep.items);
    } catch (err) {
      handleHrError(err, gen, epoch);
    }
  }, [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError]);

  const getEmployeeDetail = useCallback(
    async (id: string): Promise<HrActionResult<HrEmployee>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const reqOpts = resolveUiRequestOptions(gen);
      if (!reqOpts) return { ok: false, aborted: true };
      try {
        const data = await hrClient.getEmployee(id, reqOpts);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        return { ok: true, data };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled };
      }
    },
    [canRunHrRequest, sessionGenRef, resolveUiRequestOptions, hrClient, isCurrent, handleHrError],
  );

  /**
   * Global single-flight HR write executor (r2-A1 F02-F03):
   * - Assigns a unique dispatchId and acquires synchronous single-flight lock before any await.
   * - Rejects any overlapping write while another write is in-flight or unresolved (never replaces or clears).
   * - Binds every write to the calling UI's accepted ProtectedRequestOptions (actor, CSRF, generation).
   * - Preserves minimal scoped recovery metadata BEFORE network dispatch.
   * - Only matching dispatchId may update or clear active tracking; dismissed/late settlements are ignored.
   */
  const executeTrackedWrite = useCallback(
    async <T extends HrReconciledRecord>(
      meta: {
        entityType: PendingWriteEntity;
        action: PendingWriteAction;
        id: string;
        previousVersion?: number;
      },
      dispatch: (reqOpts: ProtectedRequestOptions) => Promise<T>,
      onSuccess?: (result: T) => void,
    ): Promise<HrActionResult<T>> => {
      if (!canRunHrRequest() || !sessionActor) return { ok: false, aborted: true };

      // Global single-flight guard: block overlapping or unresolved HR writes synchronously.
      if (writeLockDispatchIdRef.current !== null || activeWriteRef.current !== null) {
        return {
          ok: false,
          aborted: true,
          error: new ApiClientError(
            'يوجد طلب تعديل موارد بشرية قيد التنفيذ أو غير محسوم النتيجة.',
            { status: 409, code: 'WRITE_IN_PROGRESS' },
          ),
        };
      }

      const dispatchId = `hr-write-${++writeDispatchSeqRef.current}`;
      writeLockDispatchIdRef.current = dispatchId;

      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;

      const boundOpts = await verifyBeforeWrite(gen, epoch);
      if (!boundOpts || !isCurrent(gen, epoch) || writeLockDispatchIdRef.current !== dispatchId) {
        if (writeLockDispatchIdRef.current === dispatchId && activeWriteRef.current === null) {
          writeLockDispatchIdRef.current = null;
        }
        return { ok: false, aborted: true };
      }

      const tracked: PendingWriteRecovery = {
        dispatchId,
        entityType: meta.entityType,
        action: meta.action,
        id: meta.id,
        previousVersion: meta.previousVersion,
        actorTuple: normalizeActor(sessionActor),
        generation: gen,
        status: 'in_flight',
      };
      // Record minimal scoped recovery metadata BEFORE network dispatch.
      setReconciledRecord(null);
      setPendingWrite(tracked);
      setSessionEndedWriteNotice(false);
      const isSameDispatch = () => activeWriteRef.current?.dispatchId === dispatchId;

      try {
        const result = await dispatch(boundOpts);
        // Never allow late/dismissed/foreign dispatch settlement to touch tracking.
        if (gen !== sessionGenRef.current || !isSameDispatch()) {
          return { ok: false, aborted: true };
        }
        if (epoch !== hrEpochRef.current) {
          // Connectivity dropped / epoch invalidated before settlement: remain locked & uncertain.
          setReconciledRecord(null);
          setPendingWrite({ ...tracked, status: 'unknown' });
          return { ok: false, aborted: true, unknownOutcome: true };
        }
        writeLockDispatchIdRef.current = null;
        setPendingWrite(null);
        setReconciledRecord(null);
        onSuccess?.(result);
        return { ok: true, data: result };
      } catch (err) {
        const apiErr = toApiError(err);
        if (gen !== sessionGenRef.current || !isSameDispatch()) {
          // Authority terminated or user already explicitly dismissed; never restore or clear newer tracking.
          return { ok: false, aborted: true };
        }
        if (epoch !== hrEpochRef.current) {
          if (isAuthFailureError(apiErr) || isSessionScopeChangedError(apiErr)) {
            clearHrState({ preservePendingWrite: false, markSessionEnded: true });
            if (isSessionScopeChangedError(apiErr)) {
              void onScopeChanged();
            } else {
              onAuthFailure();
            }
            return { ok: false, error: apiErr, aborted: true };
          }
          setReconciledRecord(null);
          setPendingWrite({ ...tracked, status: 'unknown' });
          return { ok: false, error: apiErr, unknownOutcome: true };
        }

        if (apiErr.isNetworkError) {
          setReconciledRecord(null);
          setPendingWrite({ ...tracked, status: 'unknown' });
          lockConnectivity();
          return { ok: false, error: apiErr, unknownOutcome: true };
        }

        if (isAuthFailureError(apiErr) || isSessionScopeChangedError(apiErr)) {
          handleHrError(apiErr, gen, epoch);
          return { ok: false, error: apiErr, aborted: true };
        }

        // Definitive server 4xx/5xx (e.g. 400, 403, 404, 409 NAME/VERSION/ID conflict): clear this dispatch.
        writeLockDispatchIdRef.current = null;
        setPendingWrite(null);
        setReconciledRecord(null);
        const handled = handleHrError(apiErr, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled };
      }
    },
    [
      canRunHrRequest,
      sessionActor,
      sessionGenRef,
      verifyBeforeWrite,
      isCurrent,
      setPendingWrite,
      clearHrState,
      onScopeChanged,
      onAuthFailure,
      lockConnectivity,
      handleHrError,
    ],
  );

  const updateCompany = useCallback(
    async (input: HrCompanyUpdateInput): Promise<HrActionResult<HrCompany>> => {
      const companyId = company?.id ?? sessionActor?.companyId ?? 'company';
      return executeTrackedWrite(
        {
          entityType: 'company',
          action: 'update',
          id: companyId,
          previousVersion: input.version,
        },
        (reqOpts) => hrClient.updateCompany(input, reqOpts),
        (updated) => {
          setCompany(updated);
          onCompanyLoaded(updated);
        },
      );
    },
    [company?.id, sessionActor?.companyId, executeTrackedWrite, hrClient, onCompanyLoaded],
  );

  const createBranch = useCallback(
    async (input: HrNamedCreateInput): Promise<HrActionResult<HrBranch>> =>
      executeTrackedWrite(
        { entityType: 'branch', action: 'create', id: input.id },
        (reqOpts) => hrClient.createBranch(input, reqOpts),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateBranch = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrBranch>> =>
      executeTrackedWrite(
        { entityType: 'branch', action: 'update', id, previousVersion: input.version },
        (reqOpts) => hrClient.updateBranch(id, input, reqOpts),
      ),
    [executeTrackedWrite, hrClient],
  );

  const createDepartment = useCallback(
    async (input: HrNamedCreateInput): Promise<HrActionResult<HrDepartment>> =>
      executeTrackedWrite(
        { entityType: 'department', action: 'create', id: input.id },
        (reqOpts) => hrClient.createDepartment(input, reqOpts),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateDepartment = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrDepartment>> =>
      executeTrackedWrite(
        { entityType: 'department', action: 'update', id, previousVersion: input.version },
        (reqOpts) => hrClient.updateDepartment(id, input, reqOpts),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateEmployee = useCallback(
    async (id: string, input: HrEmployeeUpdateInput): Promise<HrActionResult<HrEmployee>> =>
      executeTrackedWrite(
        { entityType: 'employee', action: 'update', id, previousVersion: input.version },
        (reqOpts) => hrClient.updateEmployee(id, input, reqOpts),
      ),
    [executeTrackedWrite, hrClient],
  );

  const reconnectAndVerify = useCallback(async (): Promise<boolean> => {
    if (authStatus !== 'authenticated' || !sessionActor) return false;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;

    const gen = sessionGenRef.current;
    const startEpoch = hrEpochRef.current;
    const seq = ++reconnectSeqRef.current;
    const bound = resolveUiRequestOptions(gen);
    if (!bound) return false;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      if (!isCurrent(gen, startEpoch) || seq !== reconnectSeqRef.current) return false;
      if (
        !isSameActorTuple(meRes.actor, bound.expectedActor) ||
        meRes.csrfToken !== bound.csrfToken
      ) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        await onScopeChanged(meRes);
        return false;
      }
      hrEpochRef.current += 1;
      setConnectivityLocked(false);
      return true;
    } catch (err) {
      if (!isCurrent(gen, startEpoch) || seq !== reconnectSeqRef.current) return false;
      const apiErr = toApiError(err);
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        onAuthFailure();
      } else {
        lockConnectivity();
      }
      return false;
    } finally {
      if (gen === sessionGenRef.current && seq === reconnectSeqRef.current) {
        setReconnecting(false);
      }
    }
  }, [
    authStatus,
    sessionActor,
    isOnline,
    sessionGenRef,
    resolveUiRequestOptions,
    api,
    isCurrent,
    clearHrState,
    onScopeChanged,
    onAuthFailure,
    lockConnectivity,
  ]);

  const verifyPendingWriteOutcome = useCallback(async () => {
    const pending = activeWriteRef.current;
    if (!pending || pending.status !== 'unknown') return;
    if (authStatus !== 'authenticated' || !sessionActor) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    const gen = sessionGenRef.current;
    const startEpoch = hrEpochRef.current;
    const seq = ++reconnectSeqRef.current;
    const bound = resolveUiRequestOptions(gen);
    if (!bound) return;
    const isSameDispatch = () => activeWriteRef.current?.dispatchId === pending.dispatchId;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      if (
        !isCurrent(gen, startEpoch) ||
        seq !== reconnectSeqRef.current ||
        !isSameDispatch()
      ) {
        return;
      }
      if (
        !isSameActorTuple(meRes.actor, bound.expectedActor) ||
        !isSameActorTuple(meRes.actor, pending.actorTuple) ||
        pending.generation !== gen ||
        meRes.csrfToken !== bound.csrfToken
      ) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        await onScopeChanged(meRes);
        return;
      }

      // Unlock HR epoch ONLY after current /me confirms identical principal & accepted session token.
      const nextEpoch = ++hrEpochRef.current;
      setConnectivityLocked(false);

      try {
        let record: HrReconciledRecord;
        if (pending.entityType === 'company') {
          const comp = await hrClient.getCompany(bound);
          record = comp;
          if (isCurrent(gen, nextEpoch)) {
            setCompany(comp);
            onCompanyLoaded(comp);
          }
        } else if (pending.entityType === 'branch') {
          record = await hrClient.getBranch(pending.id, bound);
        } else if (pending.entityType === 'department') {
          record = await hrClient.getDepartment(pending.id, bound);
        } else {
          record = await hrClient.getEmployee(pending.id, bound);
        }

        if (
          !isCurrent(gen, nextEpoch) ||
          seq !== reconnectSeqRef.current ||
          !isSameDispatch()
        ) {
          return;
        }
        setReconciledRecord(record);
        setPendingWrite({ ...pending, status: 'found' });
      } catch (fetchErr) {
        if (
          !isCurrent(gen, nextEpoch) ||
          seq !== reconnectSeqRef.current ||
          !isSameDispatch()
        ) {
          return;
        }
        const apiErr = toApiError(fetchErr);
        if (apiErr.status === 404) {
          setReconciledRecord(null);
          setPendingWrite({ ...pending, status: 'not_found' });
        } else {
          handleHrError(apiErr, gen, nextEpoch);
        }
      }
    } catch (err) {
      if (!isCurrent(gen, startEpoch) || seq !== reconnectSeqRef.current) return;
      const apiErr = toApiError(err);
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        onAuthFailure();
      } else {
        lockConnectivity();
      }
    } finally {
      if (gen === sessionGenRef.current && seq === reconnectSeqRef.current) {
        setReconnecting(false);
      }
    }
  }, [
    authStatus,
    sessionActor,
    isOnline,
    sessionGenRef,
    api,
    isCurrent,
    clearHrState,
    onScopeChanged,
    hrClient,
    onCompanyLoaded,
    setPendingWrite,
    handleHrError,
    onAuthFailure,
    lockConnectivity,
  ]);

  const clearPendingWrite = useCallback(() => {
    const current = activeWriteRef.current;
    // Do not allow dismissing an actively in-flight write before it settles or loses connectivity.
    if (current && current.status === 'in_flight') {
      return;
    }
    writeLockDispatchIdRef.current = null;
    setPendingWrite(null);
    setReconciledRecord(null);
    setSessionEndedWriteNotice(false);
  }, [setPendingWrite]);

  return {
    company,
    companyLoading,
    companyError,
    overviewTotals,
    overviewLoading,
    branches,
    branchesLoading,
    branchesError,
    departments,
    departmentsLoading,
    departmentsError,
    employees,
    employeesLoading,
    employeesError,
    ownProfile,
    ownProfileLoading,
    ownProfileError,
    branchLookup,
    departmentLookup,
    connectivityLocked,
    reconnecting,
    pendingWrite,
    reconciledRecord,
    hasUnresolvedWrite: pendingWrite !== null,
    sessionEndedWriteNotice,
    getHrEpoch,
    lockConnectivity,
    clearHrState,
    reconnectAndVerify,
    loadCompany,
    loadOverviewTotals,
    loadBranches,
    loadDepartments,
    loadEmployees,
    loadOwnProfile,
    loadReferenceLookups,
    getEmployeeDetail,
    updateCompany,
    createBranch,
    updateBranch,
    createDepartment,
    updateDepartment,
    updateEmployee,
    verifyPendingWriteOutcome,
    clearPendingWrite,
  };
}
