import type {
  Company, CompanyUpdate, EmployeeListQuery, EmployeeUpdate, HrActor, HrEmployee, HrList,
  ListQuery, OrganizationCreate, OrganizationKind, OrganizationUnit, OrganizationUpdate,
} from './types.ts';

export interface HrRepository {
  getCompany(companyId: string): Promise<Company>;
  updateCompany(actor: HrActor, update: CompanyUpdate): Promise<Company>;
  listOrganization(companyId: string, kind: OrganizationKind, query: ListQuery): Promise<HrList<OrganizationUnit>>;
  getOrganization(companyId: string, kind: OrganizationKind, id: string): Promise<OrganizationUnit>;
  createOrganization(actor: HrActor, kind: OrganizationKind, input: OrganizationCreate): Promise<OrganizationUnit>;
  updateOrganization(actor: HrActor, kind: OrganizationKind, id: string, update: OrganizationUpdate): Promise<OrganizationUnit>;
  listEmployees(companyId: string, query: EmployeeListQuery): Promise<HrList<HrEmployee>>;
  getEmployee(companyId: string, id: string): Promise<HrEmployee>;
  updateEmployee(actor: HrActor, id: string, update: EmployeeUpdate): Promise<HrEmployee>;
}
