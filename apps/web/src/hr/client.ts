import { ApiClientError } from '../api/client';
import { DawamApi } from '../api/types';
import {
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
  MAX_HR_PAGE,
  MAX_HR_PAGE_SIZE,
  MAX_TEXT_CODE_POINTS,
  countCodePoints,
  hasControlOrBidiChars,
  isValidLookupId,
  isValidUuidV4,
} from './types';

function assertLookupId(id: string): string {
  if (!isValidLookupId(id)) {
    throw new ApiClientError('معرف السجل غير صالح', {
      status: 400,
      code: 'INVALID_REQUEST',
    });
  }
  return encodeURIComponent(id);
}

function assertPositiveIntInRange(value: number, max: number, label: string): string {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiClientError(`قيمة غير صالحة للمعامل ${label}`, {
      status: 400,
      code: 'INVALID_REQUEST',
    });
  }
  return String(value);
}

export function buildHrQueryString(query?: HrEmployeeListQuery): string {
  if (!query) return '';
  const params = new URLSearchParams();

  if (query.page !== undefined) {
    params.set('page', assertPositiveIntInRange(query.page, MAX_HR_PAGE, 'page'));
  }
  if (query.pageSize !== undefined) {
    params.set('pageSize', assertPositiveIntInRange(query.pageSize, MAX_HR_PAGE_SIZE, 'pageSize'));
  }
  if (query.q !== undefined) {
    const trimmed = query.q.trim();
    if (trimmed.length > 0) {
      if (hasControlOrBidiChars(trimmed) || countCodePoints(trimmed) > MAX_TEXT_CODE_POINTS) {
        throw new ApiClientError('نص البحث غير صالح', {
          status: 400,
          code: 'INVALID_REQUEST',
        });
      }
      params.set('q', trimmed);
    }
  }
  if (query.branchId !== undefined && query.branchId !== '') {
    if (!isValidLookupId(query.branchId)) {
      throw new ApiClientError('معرف الفرع غير صالح', {
        status: 400,
        code: 'INVALID_REQUEST',
      });
    }
    params.set('branchId', query.branchId);
  }
  if (query.departmentId !== undefined && query.departmentId !== '') {
    if (!isValidLookupId(query.departmentId)) {
      throw new ApiClientError('معرف القسم غير صالح', {
        status: 400,
        code: 'INVALID_REQUEST',
      });
    }
    params.set('departmentId', query.departmentId);
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

export interface HrClient {
  getCompany(): Promise<HrCompany>;
  updateCompany(input: HrCompanyUpdateInput): Promise<HrCompany>;
  listBranches(query?: HrListQuery): Promise<HrListResponse<HrBranch>>;
  getBranch(id: string): Promise<HrBranch>;
  createBranch(input: HrNamedCreateInput): Promise<HrBranch>;
  updateBranch(id: string, input: HrNamedUpdateInput): Promise<HrBranch>;
  listDepartments(query?: HrListQuery): Promise<HrListResponse<HrDepartment>>;
  getDepartment(id: string): Promise<HrDepartment>;
  createDepartment(input: HrNamedCreateInput): Promise<HrDepartment>;
  updateDepartment(id: string, input: HrNamedUpdateInput): Promise<HrDepartment>;
  listEmployees(query?: HrEmployeeListQuery): Promise<HrListResponse<HrEmployee>>;
  getMyProfile(): Promise<HrEmployee>;
  getEmployee(id: string): Promise<HrEmployee>;
  updateEmployee(id: string, input: HrEmployeeUpdateInput): Promise<HrEmployee>;
}

/**
 * Core HR API client layered directly on top of the shared DawamApi session/CSRF transport.
 * Employee creation (POST /api/v1/hr/employees) is intentionally excluded while gated.
 */
export function createHrClient(api: DawamApi): HrClient {
  function exec<T>(path: string, init?: RequestInit): Promise<T> {
    if (typeof api.requestHr !== 'function') {
      return Promise.reject(
        new ApiClientError('عميل الموارد البشرية غير متاح في هذه التهيئة', {
          status: 500,
          code: 'INTERNAL_ERROR',
        }),
      );
    }
    return api.requestHr<T>(path, init);
  }

  return {
    getCompany() {
      return exec<HrCompany>('/api/v1/hr/company', { method: 'GET' });
    },

    updateCompany(input) {
      return exec<HrCompany>('/api/v1/hr/company/update', {
        method: 'POST',
        body: JSON.stringify({
          displayName: input.displayName,
          preferredLocale: input.preferredLocale,
          accent: input.accent,
          version: input.version,
        }),
      });
    },

    listBranches(query) {
      return exec<HrListResponse<HrBranch>>(`/api/v1/hr/branches${buildHrQueryString(query)}`, {
        method: 'GET',
      });
    },

    getBranch(id) {
      return exec<HrBranch>(`/api/v1/hr/branches/${assertLookupId(id)}`, { method: 'GET' });
    },

    createBranch(input) {
      if (!isValidUuidV4(input.id)) {
        return Promise.reject(
          new ApiClientError('معرف الفرع الجديد يجب أن يكون UUIDv4 صالحاً', {
            status: 400,
            code: 'INVALID_REQUEST',
          }),
        );
      }
      return exec<HrBranch>('/api/v1/hr/branches', {
        method: 'POST',
        body: JSON.stringify({ id: input.id, name: input.name }),
      });
    },

    updateBranch(id, input) {
      return exec<HrBranch>(`/api/v1/hr/branches/${assertLookupId(id)}/update`, {
        method: 'POST',
        body: JSON.stringify({ name: input.name, version: input.version }),
      });
    },

    listDepartments(query) {
      return exec<HrListResponse<HrDepartment>>(
        `/api/v1/hr/departments${buildHrQueryString(query)}`,
        { method: 'GET' },
      );
    },

    getDepartment(id) {
      return exec<HrDepartment>(`/api/v1/hr/departments/${assertLookupId(id)}`, { method: 'GET' });
    },

    createDepartment(input) {
      if (!isValidUuidV4(input.id)) {
        return Promise.reject(
          new ApiClientError('معرف القسم الجديد يجب أن يكون UUIDv4 صالحاً', {
            status: 400,
            code: 'INVALID_REQUEST',
          }),
        );
      }
      return exec<HrDepartment>('/api/v1/hr/departments', {
        method: 'POST',
        body: JSON.stringify({ id: input.id, name: input.name }),
      });
    },

    updateDepartment(id, input) {
      return exec<HrDepartment>(`/api/v1/hr/departments/${assertLookupId(id)}/update`, {
        method: 'POST',
        body: JSON.stringify({ name: input.name, version: input.version }),
      });
    },

    listEmployees(query) {
      return exec<HrListResponse<HrEmployee>>(
        `/api/v1/hr/employees${buildHrQueryString(query)}`,
        { method: 'GET' },
      );
    },

    getMyProfile() {
      return exec<HrEmployee>('/api/v1/hr/employees/me', { method: 'GET' });
    },

    getEmployee(id) {
      return exec<HrEmployee>(`/api/v1/hr/employees/${assertLookupId(id)}`, { method: 'GET' });
    },

    updateEmployee(id, input) {
      return exec<HrEmployee>(`/api/v1/hr/employees/${assertLookupId(id)}/update`, {
        method: 'POST',
        body: JSON.stringify({
          displayName: input.displayName,
          departmentId: input.departmentId,
          jobTitle: input.jobTitle,
          version: input.version,
        }),
      });
    },
  };
}
