export type Company = {
  id: string;
  displayName: string;
  preferredLocale: 'ar' | 'en';
  accent: 'blue' | 'teal' | 'purple' | 'amber';
  timezone: string;
  maxShiftHours: number;
  version: number;
};

export type OrganizationKind = 'branch' | 'department';
export type OrganizationUnit = { id: string; name: string; version: number };
export type HrEmployee = {
  id: string;
  displayName: string;
  branchId: string;
  departmentId: string | null;
  jobTitle: string | null;
  version: number;
};

export type CompanyUpdate = Pick<Company, 'displayName' | 'preferredLocale' | 'accent' | 'version'> & {
  timezone?: string;
  maxShiftHours?: number;
};
export type OrganizationCreate = Pick<OrganizationUnit, 'id' | 'name'>;
export type OrganizationUpdate = Pick<OrganizationUnit, 'name' | 'version'>;
export type EmployeeUpdate = Pick<HrEmployee, 'displayName' | 'departmentId' | 'jobTitle' | 'version'>;
export type HrActor = { companyId: string; id: string };

export type ListQuery = { page: number; pageSize: number; q?: string };
export type EmployeeListQuery = ListQuery & { branchId?: string; departmentId?: string };
export type HrList<T> = { items: T[]; total: number; page: number; pageSize: number };
