import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  isAuthFailureError,
  isSessionScopeChangedError,
} from '../api/client';
import { BootstrapActor, DawamApi, isSameActorTuple, normalizeActor } from '../api/types';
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

export interface PendingWriteRecovery {
  entityType: PendingWriteEntity;
  action: PendingWriteAction;
  id: string;
  previousVersion?: number;
  actorTuple: BootstrapActor;
  generation: number;
  status: 'in_flight' | 'unknown' | 'found' | 'not_found';
  foundRecord?: HrCompany | HrBranch | HrDepartment | HrEmployee;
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

export interface UseHrOptions {
  api: DawamApi;
  sessionActor: BootstrapActor | null;
  authStatus: 'checking' | 'unauthenticated' | 'authenticated' | 'offline_logout_locked';
  isOnline: boolean;
  sessionGenRef: MutableRefObject<number>;
  onAuthFailure: (message?: string) => void;
  onScopeChanged: (freshActor?: BootstrapActor) => Promise<void>;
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
  const [pendingWrite, setPendingWrite] = useState<PendingWriteRecovery | null>(null);
  const [sessionEndedWriteNotice, setSessionEndedWriteNotice] = useState<boolean>(false);

  const pendingWriteRef = useRef<PendingWriteRecovery | null>(null);
  pendingWriteRef.current = pendingWrite;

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
      onCompanyLoaded(null);

      if (options?.preservePendingWrite) {
        // Any in-flight write becomes explicitly uncertain when connectivity drops before settlement.
        setPendingWrite((prev) => {
          if (!prev) return null;
          if (prev.generation !== sessionGenRef.current) return null;
          if (prev.status === 'in_flight') {
            return { ...prev, status: 'unknown' };
          }
          return prev;
        });
      } else {
        if (
          options?.markSessionEnded &&
          pendingWriteRef.current &&
          (pendingWriteRef.current.status === 'in_flight' ||
            pendingWriteRef.current.status === 'unknown')
        ) {
          setSessionEndedWriteNotice(true);
        }
        setPendingWrite(null);
      }
    },
    [onCompanyLoaded, sessionGenRef],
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

  const verifyBeforeWrite = useCallback(
    async (gen: number, epoch: number): Promise<boolean> => {
      if (!sessionActor) return false;
      try {
        const meRes = await api.me();
        if (!isCurrent(gen, epoch)) return false;
        if (!isSameActorTuple(meRes.actor, sessionActor)) {
          clearHrState({ preservePendingWrite: false, markSessionEnded: true });
          await onScopeChanged(meRes.actor);
          return false;
        }
        return true;
      } catch (err) {
        handleHrError(err, gen, epoch);
        return false;
      }
    },
    [api, sessionActor, isCurrent, clearHrState, onScopeChanged, handleHrError],
  );

  const loadCompany = useCallback(async (): Promise<HrCompany | null> => {
    if (!canRunHrRequest()) return null;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const seq = ++companySeqRef.current;

    setCompanyLoading(true);
    setCompanyError(null);
    try {
      const data = await hrClient.getCompany();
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
  }, [canRunHrRequest, sessionGenRef, hrClient, isCurrent, onCompanyLoaded, handleHrError]);

  /**
   * Dedicated unfiltered overview totals query (independent of filtered People/Organization list state).
   */
  const loadOverviewTotals = useCallback(async (): Promise<void> => {
    if (!canRunHrRequest()) return;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const seq = ++overviewSeqRef.current;

    setOverviewLoading(true);
    try {
      const [br, dep, emp] = await Promise.all([
        hrClient.listBranches({ page: 1, pageSize: 1 }),
        hrClient.listDepartments({ page: 1, pageSize: 1 }),
        hrClient.listEmployees({ page: 1, pageSize: 1 }),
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
  }, [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError]);

  const loadBranches = useCallback(
    async (query?: HrListQuery): Promise<HrListResponse<HrBranch> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const seq = ++branchesSeqRef.current;

      setBranchesLoading(true);
      setBranchesError(null);
      try {
        const data = await hrClient.listBranches({
          page: query?.page ?? 1,
          pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
          q: query?.q,
        });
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
    [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError],
  );

  const loadDepartments = useCallback(
    async (query?: HrListQuery): Promise<HrListResponse<HrDepartment> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const seq = ++departmentsSeqRef.current;

      setDepartmentsLoading(true);
      setDepartmentsError(null);
      try {
        const data = await hrClient.listDepartments({
          page: query?.page ?? 1,
          pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
          q: query?.q,
        });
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
    [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError],
  );

  const loadEmployees = useCallback(
    async (query?: HrEmployeeListQuery): Promise<HrListResponse<HrEmployee> | null> => {
      if (!canRunHrRequest()) return null;
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const seq = ++employeesSeqRef.current;

      setEmployeesLoading(true);
      setEmployeesError(null);
      try {
        const data = await hrClient.listEmployees({
          page: query?.page ?? 1,
          pageSize: query?.pageSize ?? DEFAULT_HR_PAGE_SIZE,
          q: query?.q,
          branchId: query?.branchId,
          departmentId: query?.departmentId,
        });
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
    [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError],
  );

  const loadOwnProfile = useCallback(async (): Promise<HrEmployee | null> => {
    if (!canRunHrRequest()) return null;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const seq = ++ownProfileSeqRef.current;

    setOwnProfileLoading(true);
    setOwnProfileError(null);
    try {
      const data = await hrClient.getMyProfile();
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
  }, [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError]);

  const loadReferenceLookups = useCallback(async () => {
    if (!canRunHrRequest()) return;
    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    const seq = ++lookupsSeqRef.current;

    try {
      const [br, dep] = await Promise.all([
        hrClient.listBranches({ page: 1, pageSize: 100 }),
        hrClient.listDepartments({ page: 1, pageSize: 100 }),
      ]);
      if (!isCurrent(gen, epoch) || seq !== lookupsSeqRef.current) return;
      setBranchLookup(br.items);
      setDepartmentLookup(dep.items);
    } catch (err) {
      handleHrError(err, gen, epoch);
    }
  }, [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError]);

  const getEmployeeDetail = useCallback(
    async (id: string): Promise<HrActionResult<HrEmployee>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      try {
        const data = await hrClient.getEmployee(id);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        return { ok: true, data };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled };
      }
    },
    [canRunHrRequest, sessionGenRef, hrClient, isCurrent, handleHrError],
  );

  /**
   * Shared write executor implementing F02:
   * - Verifies current principal via /me before dispatch.
   * - Preserves dispatched ID in scoped memory BEFORE dispatch (never persisted to storage).
   * - Retains uncertainty on offline-before-settlement, network/body interruption, or late settlement
   *   after epoch invalidation; clears safely on logout/auth/scope termination or definitive HTTP error.
   */
  const executeTrackedWrite = useCallback(
    async <T extends HrCompany | HrBranch | HrDepartment | HrEmployee>(
      meta: {
        entityType: PendingWriteEntity;
        action: PendingWriteAction;
        id: string;
        previousVersion?: number;
      },
      dispatch: () => Promise<T>,
      onSuccess?: (result: T) => void,
    ): Promise<HrActionResult<T>> => {
      if (!canRunHrRequest() || !sessionActor) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      const tracked: PendingWriteRecovery = {
        entityType: meta.entityType,
        action: meta.action,
        id: meta.id,
        previousVersion: meta.previousVersion,
        actorTuple: normalizeActor(sessionActor),
        generation: gen,
        status: 'in_flight',
      };
      // Record dispatched ID in scoped session memory BEFORE network dispatch.
      setPendingWrite(tracked);
      setSessionEndedWriteNotice(false);

      try {
        const result = await dispatch();
        if (gen !== sessionGenRef.current) {
          // Session ended or switched while write was in flight; discard late result.
          return { ok: false, aborted: true };
        }
        if (epoch !== hrEpochRef.current) {
          // Connectivity dropped / epoch invalidated before settlement; keep HR locked and
          // outcome uncertain until explicit /me + authorized read reconciliation.
          setPendingWrite((prev) =>
            prev && prev.generation === gen && prev.id === meta.id
              ? { ...prev, status: 'unknown' }
              : { ...tracked, status: 'unknown' },
          );
          return { ok: false, aborted: true, unknownOutcome: true };
        }
        setPendingWrite(null);
        onSuccess?.(result);
        return { ok: true, data: result };
      } catch (err) {
        const apiErr = toApiError(err);
        if (gen !== sessionGenRef.current) {
          // Authority terminated while write was in flight; never restore pending ID.
          return { ok: false, aborted: true };
        }
        if (epoch !== hrEpochRef.current) {
          // Offline / connectivity lock happened before settlement.
          if (isAuthFailureError(apiErr) || isSessionScopeChangedError(apiErr)) {
            clearHrState({ preservePendingWrite: false, markSessionEnded: true });
            if (isSessionScopeChangedError(apiErr)) {
              void onScopeChanged();
            } else {
              onAuthFailure();
            }
            return { ok: false, error: apiErr, aborted: true };
          }
          setPendingWrite((prev) =>
            prev && prev.generation === gen && prev.id === meta.id
              ? { ...prev, status: 'unknown' }
              : { ...tracked, status: 'unknown' },
          );
          return { ok: false, error: apiErr, unknownOutcome: true };
        }

        if (apiErr.isNetworkError) {
          setPendingWrite({ ...tracked, status: 'unknown' });
          lockConnectivity();
          return { ok: false, error: apiErr, unknownOutcome: true };
        }

        // Auth/scope errors clear state & mark session ended; definitive 4xx/5xx clears pendingWrite.
        if (isAuthFailureError(apiErr) || isSessionScopeChangedError(apiErr)) {
          handleHrError(apiErr, gen, epoch);
          return { ok: false, error: apiErr, aborted: true };
        }

        setPendingWrite(null);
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
        () => hrClient.updateCompany(input),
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
        () => hrClient.createBranch(input),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateBranch = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrBranch>> =>
      executeTrackedWrite(
        { entityType: 'branch', action: 'update', id, previousVersion: input.version },
        () => hrClient.updateBranch(id, input),
      ),
    [executeTrackedWrite, hrClient],
  );

  const createDepartment = useCallback(
    async (input: HrNamedCreateInput): Promise<HrActionResult<HrDepartment>> =>
      executeTrackedWrite(
        { entityType: 'department', action: 'create', id: input.id },
        () => hrClient.createDepartment(input),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateDepartment = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrDepartment>> =>
      executeTrackedWrite(
        { entityType: 'department', action: 'update', id, previousVersion: input.version },
        () => hrClient.updateDepartment(id, input),
      ),
    [executeTrackedWrite, hrClient],
  );

  const updateEmployee = useCallback(
    async (id: string, input: HrEmployeeUpdateInput): Promise<HrActionResult<HrEmployee>> =>
      executeTrackedWrite(
        { entityType: 'employee', action: 'update', id, previousVersion: input.version },
        () => hrClient.updateEmployee(id, input),
      ),
    [executeTrackedWrite, hrClient],
  );

  const reconnectAndVerify = useCallback(async (): Promise<boolean> => {
    if (authStatus !== 'authenticated' || !sessionActor) return false;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;

    const gen = sessionGenRef.current;
    const startEpoch = hrEpochRef.current;
    const seq = ++reconnectSeqRef.current;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      // Reject stale verification if session changed, another reconnect superseded it,
      // or an offline transition bumped hrEpochRef while /me was in flight.
      if (!isCurrent(gen, startEpoch) || seq !== reconnectSeqRef.current) return false;
      if (!isSameActorTuple(meRes.actor, sessionActor)) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        await onScopeChanged(meRes.actor);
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
    api,
    isCurrent,
    clearHrState,
    onScopeChanged,
    onAuthFailure,
    lockConnectivity,
  ]);

  const verifyPendingWriteOutcome = useCallback(async () => {
    const pending = pendingWriteRef.current;
    if (!pending || authStatus !== 'authenticated' || !sessionActor) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    const gen = sessionGenRef.current;
    const startEpoch = hrEpochRef.current;
    const seq = ++reconnectSeqRef.current;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      if (!isCurrent(gen, startEpoch) || seq !== reconnectSeqRef.current) return;
      if (
        !isSameActorTuple(meRes.actor, sessionActor) ||
        !isSameActorTuple(meRes.actor, pending.actorTuple) ||
        pending.generation !== gen
      ) {
        clearHrState({ preservePendingWrite: false, markSessionEnded: true });
        await onScopeChanged(meRes.actor);
        return;
      }

      // Unlock HR epoch ONLY after current /me confirms identical principal.
      const nextEpoch = ++hrEpochRef.current;
      setConnectivityLocked(false);

      try {
        let record: HrCompany | HrBranch | HrDepartment | HrEmployee;
        if (pending.entityType === 'company') {
          const comp = await hrClient.getCompany();
          record = comp;
          if (isCurrent(gen, nextEpoch)) {
            setCompany(comp);
            onCompanyLoaded(comp);
          }
        } else if (pending.entityType === 'branch') {
          record = await hrClient.getBranch(pending.id);
        } else if (pending.entityType === 'department') {
          record = await hrClient.getDepartment(pending.id);
        } else {
          record = await hrClient.getEmployee(pending.id);
        }

        if (!isCurrent(gen, nextEpoch) || seq !== reconnectSeqRef.current) return;
        setPendingWrite({
          ...pending,
          status: 'found',
          foundRecord: record,
        });
      } catch (fetchErr) {
        if (!isCurrent(gen, nextEpoch) || seq !== reconnectSeqRef.current) return;
        const apiErr = toApiError(fetchErr);
        if (apiErr.status === 404) {
          setPendingWrite({
            ...pending,
            status: 'not_found',
            foundRecord: undefined,
          });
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
    handleHrError,
    onAuthFailure,
    lockConnectivity,
  ]);

  const clearPendingWrite = useCallback(() => {
    setPendingWrite(null);
    setSessionEndedWriteNotice(false);
  }, []);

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
