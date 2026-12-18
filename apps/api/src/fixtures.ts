import type { PayPolicy } from './domain.ts';

export type Actor = {
  id: string;
  role: 'admin' | 'accountant' | 'employee' | 'kiosk';
  companyId: string;
  employeeId?: string;
};

export type Employee = {
  id: string;
  displayName: string;
  companyId: string;
  branchId: string;
  payPolicy: PayPolicy;
};

export type DemoTenant = {
  id: string;
  branch: { id: string; name: string };
};

export const tenants: readonly DemoTenant[] = [
  { id: 'company-1', branch: { id: 'branch-1', name: 'Synthetic Branch 1' } },
  { id: 'company-2', branch: { id: 'branch-2', name: 'Synthetic Branch 2' } },
];

export const employees: readonly Employee[] = [
  {
    id: 'employee-1',
    displayName: 'Synthetic Employee 1',
    companyId: 'company-1',
    branchId: 'branch-1',
    payPolicy: { kind: 'monthly', rate: 750_000 },
  },
  {
    id: 'employee-2',
    displayName: 'Synthetic Employee 2',
    companyId: 'company-1',
    branchId: 'branch-1',
    payPolicy: { kind: 'hourly', rate: 4_501 },
  },
  {
    id: 'employee-3',
    displayName: 'Synthetic Employee 3',
    companyId: 'company-2',
    branchId: 'branch-2',
    payPolicy: { kind: 'hourly', rate: 4_000 },
  },
];

export type SeedAccount = Actor & { branchId: string };

const seedAccounts: readonly SeedAccount[] = [
  { id: 'admin', role: 'admin', companyId: 'company-1', branchId: 'branch-1' },
  { id: 'accountant', role: 'accountant', companyId: 'company-1', branchId: 'branch-1' },
  { id: 'employee-1', role: 'employee', companyId: 'company-1', branchId: 'branch-1', employeeId: 'employee-1' },
  { id: 'employee-2', role: 'employee', companyId: 'company-1', branchId: 'branch-1', employeeId: 'employee-2' },
  { id: 'kiosk', role: 'kiosk', companyId: 'company-1', branchId: 'branch-1' },
  { id: 'employee-3', role: 'employee', companyId: 'company-2', branchId: 'branch-2', employeeId: 'employee-3' },
  { id: 'admin-2', role: 'admin', companyId: 'company-2', branchId: 'branch-2' },
];

export function findSeedAccount(username: string | undefined): SeedAccount | undefined {
  return seedAccounts.find((account) => account.id === username);
}
