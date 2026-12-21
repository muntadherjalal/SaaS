/**
 * Types for Shared API contract v0 (prototype only), V1-000.
 * Synthetic demo data only. These types mirror the contract in TASK_PACKET.md.
 */

export const DEMO_ACTORS = ['admin', 'accountant', 'employee-1', 'employee-2', 'kiosk'] as const;
export type DemoActor = (typeof DEMO_ACTORS)[number];

export type Role = 'admin' | 'accountant' | 'employee' | 'kiosk';

export type AttendanceKind = 'IN' | 'OUT';
export type AttendanceSource = 'KIOSK' | 'PHONE';
export type AttendanceVerification = 'DEMO_PIN' | 'DEMO_QR';
export type AttendanceStatus = 'ACCEPTED' | 'REVIEW';

export interface HealthResponse {
  status: 'ok';
}

export interface BootstrapActor {
  id: string;
  role: Role;
  companyId: string;
  employeeId?: string;
}

export interface Branch {
  id: string;
  name: string;
}

export interface EmployeeSummary {
  id: string;
  displayName: string;
  companyId: string;
  branchId: string;
}

export interface BootstrapResponse {
  actor: BootstrapActor;
  branch: Branch;
  employees: EmployeeSummary[];
}

/** Request body for POST /api/v1/attendance/events. */
export interface AttendanceEventInput {
  clientEventId: string;
  employeeId: string;
  kind: AttendanceKind;
  /** ISO 8601 UTC timestamp. */
  occurredAt: string;
  source: AttendanceSource;
  verification: AttendanceVerification;
}

export interface AttendanceEvent extends AttendanceEventInput {
  id: string;
  /** ACCEPTED means accepted into the prototype record, not verified real presence. */
  status: AttendanceStatus;
  /** ISO 8601 UTC timestamp. */
  receivedAt: string;
}

export interface AttendanceListResponse {
  events: AttendanceEvent[];
}

export type PayrollPolicy = 'monthly' | 'daily' | 'hourly';

export interface SalaryAdvance {
  id: string;
  employeeId: string;
  month: string;
  amount: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export interface SalaryAdvanceInput {
  employeeId: string;
  month: string;
  amount: number;
  note?: string | null;
}

export interface SalaryAdvanceListResponse {
  advances: SalaryAdvance[];
  totalAmount: number;
}

export interface PayrollPreview {
  employeeId: string;
  /** YYYY-MM */
  month: string;
  timezone?: string;
  previewOnly?: true;
  currency: 'IQD';
  policy: PayrollPolicy;
  /** Integer whole IQD, synthetic. */
  baseAmount: number;
  /** Integer whole IQD deducted for salary advances. */
  advancesAmount?: number;
  /** Integer whole IQD, synthetic. */
  adjustmentsAmount: number;
  /** Integer whole IQD, synthetic. */
  totalAmount: number;
  workedMinutes: number;
  workedDays?: number;
  warnings: string[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthSessionResponse {
  deadlineMs?: number;
  deadlineMonotonicMs?: number;
  sessionRef?: string;
  actor: BootstrapActor;
  csrfToken: string;
}

export interface SessionProofSnapshot {
  readonly generation: number;
  readonly actor: BootstrapActor;
  readonly csrfToken: string;
}

export interface ProtectedRequestOptions {
  generation?: number;
  expectedActor?: BootstrapActor;
  csrfToken?: string;
}

/** The operations the UI needs. Implemented by the real HTTP client and test-only mocks. */
export interface DawamApi {
  readonly kind: 'api' | 'fixture';
  health(): Promise<HealthResponse>;
  login(input: LoginRequest): Promise<AuthSessionResponse>;
  me(): Promise<AuthSessionResponse>;
  logout(): Promise<void>;
  bootstrap(options?: ProtectedRequestOptions): Promise<BootstrapResponse>;
  postAttendanceEvent(
    input: AttendanceEventInput,
    options?: ProtectedRequestOptions,
  ): Promise<AttendanceEvent>;
  listAttendance(options?: ProtectedRequestOptions): Promise<AttendanceListResponse>;
  payrollPreview(
    employeeId: string,
    month: string,
    options?: ProtectedRequestOptions,
  ): Promise<PayrollPreview>;
  listSalaryAdvances?(
    employeeId: string,
    month: string,
    options?: ProtectedRequestOptions,
  ): Promise<SalaryAdvanceListResponse>;
  createSalaryAdvance?(
    input: SalaryAdvanceInput,
    options?: ProtectedRequestOptions,
  ): Promise<SalaryAdvance>;
  clearSession?(): void;
  advanceSessionGeneration?(options?: { preserveCsrf?: 'none' | 'logout' | 'active' }): number;
  getSessionGeneration?(): number;
  getVerifiedActor?(): BootstrapActor | null;
  getActiveProof?(): SessionProofSnapshot | null;
  subscribeSessionDeadline?(listener: (deadline: number) => void): () => void;
  adoptSession?(session: AuthSessionResponse, expectedGeneration?: number): boolean;
  requestHr?<T>(
    path: string,
    init?: RequestInit,
    options?: ProtectedRequestOptions,
  ): Promise<T>;
}

export function normalizeActor(actor: BootstrapActor): BootstrapActor {
  const normalized: BootstrapActor = {
    id: actor.id,
    role: actor.role,
    companyId: actor.companyId,
  };
  if (actor.employeeId !== undefined && actor.employeeId !== null) {
    normalized.employeeId = actor.employeeId;
  }
  return normalized;
}

export function isSameActorTuple(
  a: BootstrapActor | null | undefined,
  b: BootstrapActor | null | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.companyId === b.companyId &&
    a.role === b.role &&
    (a.employeeId ?? null) === (b.employeeId ?? null)
  );
}

/**
 * Canonical ASCII-only actor context binding header for V4 HR routes.
 * Exact format: JSON.stringify([encodeURIComponent(id), encodeURIComponent(companyId), role, employeeId == null ? null : encodeURIComponent(employeeId)])
 */
export function buildHrContextHeader(actor: BootstrapActor): string {
  const tuple: [string, string, Role, string | null] = [
    encodeURIComponent(actor.id),
    encodeURIComponent(actor.companyId),
    actor.role,
    actor.employeeId == null ? null : encodeURIComponent(actor.employeeId),
  ];
  return JSON.stringify(tuple);
}

export function isDemoActor(value: unknown): value is DemoActor {
  return typeof value === 'string' && (DEMO_ACTORS as readonly string[]).includes(value);
}

export function expectedVerificationForSource(source: AttendanceSource): AttendanceVerification {
  return source === 'KIOSK' ? 'DEMO_PIN' : 'DEMO_QR';
}

export function isCompatibleVerification(
  source: AttendanceSource,
  verification: AttendanceVerification,
): boolean {
  return expectedVerificationForSource(source) === verification;
}
