import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  isAuthFailureError,
  isSessionScopeChangedError,
} from '../api/client';
import { BootstrapActor, DawamApi, isSameActorTuple } from '../api/types';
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

export type PendingCreateEntity = 'branch' | 'department';

export interface PendingCreateRecovery {
  entityType: PendingCreateEntity;
  id: string;
  status: 'unknown' | 'found' | 'not_found' | 'session_ended';
  foundRecord?: HrBranch | HrDepartment;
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

  branchLookup: HrBranch[];
  departmentLookup: HrDepartment[];

  connectivityLocked: boolean;
  reconnecting: boolean;
  pendingCreate: PendingCreateRecovery | null;
  sessionEndedCreateNotice: boolean;

  clearHrState: (options?: { preservePendingCreate?: boolean; markSessionEnded?: boolean }) => void;
  reconnectAndVerify: () => Promise<boolean>;

  loadCompany: () => Promise<HrCompany | null>;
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

  verifyPendingCreateOutcome: () => Promise<void>;
  clearPendingCreate: () => void;
}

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
  const branchesSeqRef = useRef<number>(0);
  const departmentsSeqRef = useRef<number>(0);
  const employeesSeqRef = useRef<number>(0);
  const ownProfileSeqRef = useRef<number>(0);
  const lookupsSeqRef = useRef<number>(0);

  const [company, setCompany] = useState<HrCompany | null>(null);
  const [companyLoading, setCompanyLoading] = useState<boolean>(false);
  const [companyError, setCompanyError] = useState<ApiClientError | null>(null);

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
  const [pendingCreate, setPendingCreate] = useState<PendingCreateRecovery | null>(null);
  const [sessionEndedCreateNotice, setSessionEndedCreateNotice] = useState<boolean>(false);

  const pendingCreateRef = useRef<PendingCreateRecovery | null>(null);
  pendingCreateRef.current = pendingCreate;

  const isCurrent = useCallback(
    (gen: number, epoch: number): boolean =>
      gen === sessionGenRef.current && epoch === hrEpochRef.current,
    [sessionGenRef],
  );

  const clearHrState = useCallback(
    (options?: { preservePendingCreate?: boolean; markSessionEnded?: boolean }) => {
      hrEpochRef.current += 1;
      setCompany(null);
      setCompanyLoading(false);
      setCompanyError(null);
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

      if (!options?.preservePendingCreate) {
        if (options?.markSessionEnded && pendingCreateRef.current) {
          setSessionEndedCreateNotice(true);
        }
        setPendingCreate(null);
      }
    },
    [onCompanyLoaded],
  );

  const lockOnNetworkLoss = useCallback(() => {
    clearHrState({ preservePendingCreate: true });
    setConnectivityLocked(true);
  }, [clearHrState]);

  // Clear protected HR records whenever browser goes offline or leaves authenticated state.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !sessionActor) {
      clearHrState({ preservePendingCreate: false, markSessionEnded: true });
      setConnectivityLocked(false);
      setReconnecting(false);
      return;
    }
    if (!isOnline) {
      lockOnNetworkLoss();
    }
  }, [authStatus, sessionActor, isOnline, clearHrState, lockOnNetworkLoss]);

  const handleHrError = useCallback(
    (err: unknown, gen: number, epoch: number): ApiClientError | null => {
      if (!isCurrent(gen, epoch)) return null;
      const apiErr = toApiError(err);

      if (apiErr.isNetworkError) {
        lockOnNetworkLoss();
        return apiErr;
      }
      if (isSessionScopeChangedError(apiErr)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        void onScopeChanged();
        return apiErr;
      }
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        onAuthFailure();
        return apiErr;
      }
      return apiErr;
    },
    [isCurrent, lockOnNetworkLoss, clearHrState, onScopeChanged, onAuthFailure],
  );

  const canRunHrRequest = useCallback((): boolean => {
    if (authStatus !== 'authenticated' || !sessionActor) return false;
    if (!isOnline || connectivityLocked) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    return true;
  }, [authStatus, sessionActor, isOnline, connectivityLocked]);

  const verifyBeforeWrite = useCallback(
    async (gen: number, epoch: number): Promise<boolean> => {
      if (!sessionActor) return false;
      try {
        const meRes = await api.me();
        if (!isCurrent(gen, epoch)) return false;
        if (!isSameActorTuple(meRes.actor, sessionActor)) {
          clearHrState({ preservePendingCreate: false, markSessionEnded: true });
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

  const updateCompany = useCallback(
    async (input: HrCompanyUpdateInput): Promise<HrActionResult<HrCompany>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const updated = await hrClient.updateCompany(input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        setCompany(updated);
        onCompanyLoaded(updated);
        return { ok: true, data: updated };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled, unknownOutcome: handled.isNetworkError };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, onCompanyLoaded, handleHrError],
  );

  const createBranch = useCallback(
    async (input: HrNamedCreateInput): Promise<HrActionResult<HrBranch>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const created = await hrClient.createBranch(input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        setPendingCreate(null);
        setSessionEndedCreateNotice(false);
        return { ok: true, data: created };
      } catch (err) {
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        const apiErr = toApiError(err);
        if (apiErr.isNetworkError) {
          // Lost response: outcome is UNKNOWN; preserve submitted ID in session memory only.
          setPendingCreate({ entityType: 'branch', id: input.id, status: 'unknown' });
          lockOnNetworkLoss();
          return { ok: false, error: apiErr, unknownOutcome: true };
        }
        const handled = handleHrError(apiErr, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, lockOnNetworkLoss, handleHrError],
  );

  const updateBranch = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrBranch>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const updated = await hrClient.updateBranch(id, input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        return { ok: true, data: updated };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled, unknownOutcome: handled.isNetworkError };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, handleHrError],
  );

  const createDepartment = useCallback(
    async (input: HrNamedCreateInput): Promise<HrActionResult<HrDepartment>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const created = await hrClient.createDepartment(input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        setPendingCreate(null);
        setSessionEndedCreateNotice(false);
        return { ok: true, data: created };
      } catch (err) {
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        const apiErr = toApiError(err);
        if (apiErr.isNetworkError) {
          setPendingCreate({ entityType: 'department', id: input.id, status: 'unknown' });
          lockOnNetworkLoss();
          return { ok: false, error: apiErr, unknownOutcome: true };
        }
        const handled = handleHrError(apiErr, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, lockOnNetworkLoss, handleHrError],
  );

  const updateDepartment = useCallback(
    async (id: string, input: HrNamedUpdateInput): Promise<HrActionResult<HrDepartment>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const updated = await hrClient.updateDepartment(id, input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        return { ok: true, data: updated };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled, unknownOutcome: handled.isNetworkError };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, handleHrError],
  );

  const updateEmployee = useCallback(
    async (id: string, input: HrEmployeeUpdateInput): Promise<HrActionResult<HrEmployee>> => {
      if (!canRunHrRequest()) return { ok: false, aborted: true };
      const gen = sessionGenRef.current;
      const epoch = hrEpochRef.current;
      const verified = await verifyBeforeWrite(gen, epoch);
      if (!verified || !isCurrent(gen, epoch)) return { ok: false, aborted: true };

      try {
        const updated = await hrClient.updateEmployee(id, input);
        if (!isCurrent(gen, epoch)) return { ok: false, aborted: true };
        return { ok: true, data: updated };
      } catch (err) {
        const handled = handleHrError(err, gen, epoch);
        if (!handled) return { ok: false, aborted: true };
        return { ok: false, error: handled, unknownOutcome: handled.isNetworkError };
      }
    },
    [canRunHrRequest, sessionGenRef, verifyBeforeWrite, isCurrent, hrClient, handleHrError],
  );

  const reconnectAndVerify = useCallback(async (): Promise<boolean> => {
    if (authStatus !== 'authenticated' || !sessionActor) return false;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return false;

    const gen = sessionGenRef.current;
    const epoch = hrEpochRef.current;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      if (!isCurrent(gen, epoch)) return false;
      if (!isSameActorTuple(meRes.actor, sessionActor)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        await onScopeChanged(meRes.actor);
        return false;
      }
      hrEpochRef.current += 1;
      setConnectivityLocked(false);
      return true;
    } catch (err) {
      if (!isCurrent(gen, epoch)) return false;
      const apiErr = toApiError(err);
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        onAuthFailure();
      }
      return false;
    } finally {
      if (gen === sessionGenRef.current) {
        setReconnecting(false);
      }
    }
  }, [authStatus, sessionActor, isOnline, sessionGenRef, api, isCurrent, clearHrState, onScopeChanged, onAuthFailure]);

  const verifyPendingCreateOutcome = useCallback(async () => {
    const pending = pendingCreateRef.current;
    if (!pending || authStatus !== 'authenticated' || !sessionActor) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    const gen = sessionGenRef.current;
    setReconnecting(true);
    try {
      const meRes = await api.me();
      if (gen !== sessionGenRef.current) return;
      if (!isSameActorTuple(meRes.actor, sessionActor)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        await onScopeChanged(meRes.actor);
        return;
      }

      // Unlock HR epoch after /me passes for the same principal, then refetch exact ID.
      const nextEpoch = ++hrEpochRef.current;
      setConnectivityLocked(false);
      try {
        const record =
          pending.entityType === 'branch'
            ? await hrClient.getBranch(pending.id)
            : await hrClient.getDepartment(pending.id);
        if (!isCurrent(gen, nextEpoch)) return;
        setPendingCreate({
          ...pending,
          status: 'found',
          foundRecord: record,
        });
      } catch (fetchErr) {
        if (!isCurrent(gen, nextEpoch)) return;
        const apiErr = toApiError(fetchErr);
        if (apiErr.status === 404) {
          setPendingCreate({
            ...pending,
            status: 'not_found',
            foundRecord: undefined,
          });
        } else {
          handleHrError(apiErr, gen, nextEpoch);
        }
      }
    } catch (err) {
      if (gen !== sessionGenRef.current) return;
      const apiErr = toApiError(err);
      if (isAuthFailureError(apiErr)) {
        clearHrState({ preservePendingCreate: false, markSessionEnded: true });
        onAuthFailure();
      }
    } finally {
      if (gen === sessionGenRef.current) {
        setReconnecting(false);
      }
    }
  }, [authStatus, sessionActor, isOnline, sessionGenRef, api, clearHrState, onScopeChanged, hrClient, isCurrent, handleHrError, onAuthFailure]);

  const clearPendingCreate = useCallback(() => {
    setPendingCreate(null);
    setSessionEndedCreateNotice(false);
  }, []);

  return {
    company,
    companyLoading,
    companyError,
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
    pendingCreate,
    sessionEndedCreateNotice,
    clearHrState,
    reconnectAndVerify,
    loadCompany,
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
    verifyPendingCreateOutcome,
    clearPendingCreate,
  };
}
