import { ApiClientError } from './client';
import {
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceListResponse,
  AuthSessionResponse,
  BootstrapActor,
  BootstrapResponse,
  DawamApi,
  DemoActor,
  EmployeeSummary,
  HealthResponse,
  LoginRequest,
  PayrollPolicy,
  PayrollPreview,
  ProtectedRequestOptions,
  SalaryAdvance,
  SalaryAdvanceInput,
  SalaryAdvanceListResponse,
  SessionProofSnapshot,
  buildHrContextHeader,
  isCompatibleVerification,
  isDemoActor,
  isSameActorTuple,
  normalizeActor,
} from './types';
import {
  DEFAULT_COMPANY_TIMEZONE,
  DEFAULT_MAX_SHIFT_HOURS,
  HrBranch,
  HrCompany,
  HrDepartment,
  HrEmployee,
  isValidLookupId,
  isValidMaxShiftHours,
  isValidTimeZone,
  isValidUuidV4,
  validateOptionalJobTitle,
  validateRequiredText,
} from '../hr/types';

const SYNTHETIC_BRANCH = {
  id: 'branch-1',
  name: 'الفرع التجريبي الأول (بيانات اصطناعية)',
};

const SYNTHETIC_EMPLOYEES: EmployeeSummary[] = [
  {
    id: 'employee-1',
    displayName: 'موظف تجريبي ١ (اصطناعي)',
    companyId: 'company-1',
    branchId: 'branch-1',
  },
  {
    id: 'employee-2',
    displayName: 'موظف تجريبي ٢ (اصطناعي)',
    companyId: 'company-1',
    branchId: 'branch-1',
  },
];

const ACTOR_PROFILES: Record<DemoActor, BootstrapActor> = {
  admin: { id: 'admin', role: 'admin', companyId: 'company-1' },
  accountant: { id: 'accountant', role: 'accountant', companyId: 'company-1' },
  'employee-1': {
    id: 'employee-1',
    role: 'employee',
    companyId: 'company-1',
    employeeId: 'employee-1',
  },
  'employee-2': {
    id: 'employee-2',
    role: 'employee',
    companyId: 'company-1',
    employeeId: 'employee-2',
  },
  kiosk: { id: 'kiosk', role: 'kiosk', companyId: 'company-1' },
};

const SEEDED_EVENTS: AttendanceEvent[] = [
  {
    id: 'evt-seed-1',
    clientEventId: 'seed-1-in',
    employeeId: 'employee-1',
    kind: 'IN',
    occurredAt: '2026-12-17T06:00:00.000Z',
    source: 'PHONE',
    verification: 'DEMO_QR',
    status: 'ACCEPTED',
    receivedAt: '2026-12-17T06:00:05.000Z',
  },
  {
    id: 'evt-seed-2',
    clientEventId: 'seed-1-out',
    employeeId: 'employee-1',
    kind: 'OUT',
    occurredAt: '2026-12-17T14:00:00.000Z',
    source: 'PHONE',
    verification: 'DEMO_QR',
    status: 'ACCEPTED',
    receivedAt: '2026-12-17T14:00:04.000Z',
  },
  {
    id: 'evt-seed-3',
    clientEventId: 'seed-2-in',
    employeeId: 'employee-2',
    kind: 'IN',
    occurredAt: '2026-12-17T06:15:00.000Z',
    source: 'KIOSK',
    verification: 'DEMO_PIN',
    status: 'ACCEPTED',
    receivedAt: '2026-12-17T06:15:02.000Z',
  },
];

interface TenantHrStore {
  company: HrCompany;
  branches: HrBranch[];
  departments: HrDepartment[];
  employees: HrEmployee[];
}

function createInitialHrStore(): Record<string, TenantHrStore> {
  return {
    'company-1': {
      company: {
        id: 'company-1',
        displayName: 'شركة دوام التجريبية ١',
        preferredLocale: 'ar',
        accent: 'blue',
        timezone: DEFAULT_COMPANY_TIMEZONE,
        maxShiftHours: DEFAULT_MAX_SHIFT_HOURS,
        version: 1,
      },
      branches: [
        { id: 'branch-1', name: 'الفرع التجريبي الأول', version: 1 },
      ],
      departments: [
        { id: 'dept-ops', name: 'العمليات', version: 1 },
        { id: 'dept-fin', name: 'المالية', version: 1 },
      ],
      employees: [
        {
          id: 'employee-1',
          displayName: 'موظف تجريبي ١ (اصطناعي)',
          branchId: 'branch-1',
          departmentId: 'dept-ops',
          jobTitle: 'منسق عمليات',
          version: 1,
        },
        {
          id: 'employee-2',
          displayName: 'موظف تجريبي ٢ (اصطناعي)',
          branchId: 'branch-1',
          departmentId: null,
          jobTitle: null,
          version: 1,
        },
      ],
    },
    'company-2': {
      company: {
        id: 'company-2',
        displayName: 'شركة دوام التجريبية ٢',
        preferredLocale: 'en',
        accent: 'teal',
        timezone: DEFAULT_COMPANY_TIMEZONE,
        maxShiftHours: DEFAULT_MAX_SHIFT_HOURS,
        version: 1,
      },
      branches: [
        { id: 'branch-2', name: 'Second Synthetic Branch', version: 1 },
      ],
      departments: [],
      employees: [
        {
          id: 'employee-3',
          displayName: 'Synthetic Employee 3',
          branchId: 'branch-2',
          departmentId: null,
          jobTitle: null,
          version: 1,
        },
      ],
    },
  };
}

/**
 * Test-only synthetic mock implementing the V2/V4 DawamApi contract.
 * Must NEVER be imported or used as a fallback in production App code.
 */
export class FixtureDawamApi implements DawamApi {
  readonly kind = 'fixture' as const;
  private events: AttendanceEvent[] = [...SEEDED_EVENTS];
  private advances: SalaryAdvance[] = [];
  private employeePolicies = new Map<string, { kind: PayrollPolicy; rate: number }>([
    ['employee-1', { kind: 'monthly', rate: 900_000 }],
    ['employee-2', { kind: 'hourly', rate: 15_000 }],
  ]);
  private hrStore: Record<string, TenantHrStore> = createInitialHrStore();
  private seq = 100;
  private currentActor: BootstrapActor | null;
  private currentCsrf: string | null;
  private sessionGeneration = 0;

  constructor(initialActor?: DemoActor) {
    this.currentActor = initialActor ? { ...ACTOR_PROFILES[initialActor] } : null;
    this.currentCsrf = initialActor ? `fixture-csrf-${initialActor}` : null;
  }

  getSessionGeneration(): number {
    return this.sessionGeneration;
  }

  advanceSessionGeneration(
    _options: { preserveCsrf?: 'none' | 'logout' | 'active' } = {},
  ): number {
    this.sessionGeneration += 1;
    return this.sessionGeneration;
  }

  clearSession(): void {
    this.sessionGeneration += 1;
    this.currentActor = null;
    this.currentCsrf = null;
  }

  getVerifiedActor(): BootstrapActor | null {
    return this.currentActor ? { ...this.currentActor } : null;
  }

  getActiveProof(): SessionProofSnapshot | null {
    if (!this.currentActor || !this.currentCsrf) return null;
    return {
      generation: this.sessionGeneration,
      actor: normalizeActor(this.currentActor),
      csrfToken: this.currentCsrf,
    };
  }

  adoptSession(session: AuthSessionResponse, expectedGeneration?: number): boolean {
    if (expectedGeneration !== undefined && expectedGeneration !== this.sessionGeneration) {
      return false;
    }
    this.currentActor = normalizeActor(session.actor);
    this.currentCsrf = session.csrfToken;
    return true;
  }

  /** Test helper to simulate concurrent server-side edits (e.g. for 409 VERSION_CONFLICT tests). */
  bumpServerVersionForTest(entity: 'company' | 'branch' | 'department' | 'employee', id?: string): void {
    const store = this.hrStore['company-1'];
    if (entity === 'company') {
      store.company = { ...store.company, version: store.company.version + 1 };
    } else if (entity === 'branch') {
      const target = store.branches.find((b) => b.id === id);
      if (target) target.version += 1;
    } else if (entity === 'department') {
      const target = store.departments.find((d) => d.id === id);
      if (target) target.version += 1;
    } else if (entity === 'employee') {
      const target = store.employees.find((e) => e.id === id);
      if (target) target.version += 1;
    }
  }

  /** Test helper to insert a branch/department directly on the server (e.g. lost-response reconciliation). */
  seedServerOrgRecordForTest(entity: 'branch' | 'department', record: HrBranch | HrDepartment): void {
    const store = this.hrStore['company-1'];
    if (entity === 'branch') {
      store.branches.push({ ...record });
    } else {
      store.departments.push({ ...record });
    }
  }

  /** Test helper to customize company preferences on the mock server (e.g. F05 tests). */
  setCompanyDefaultsForTest(
    companyId: string,
    patch: Partial<Pick<HrCompany, 'displayName' | 'preferredLocale' | 'accent' | 'timezone' | 'maxShiftHours' | 'version'>>,
  ): void {
    const store = this.hrStore[companyId];
    if (store) {
      store.company = { ...store.company, ...patch };
    }
  }

  /** Test helper to customize an employee's pay policy on the mock server. */
  setEmployeePayPolicyForTest(employeeId: string, kind: PayrollPolicy, rate: number): void {
    this.employeePolicies.set(employeeId, { kind, rate });
  }

  /** Test helper to simulate cross-tab cookie switch on the mock server without client broadcast. */
  switchServerActorForTest(actor: BootstrapActor, csrfToken?: string): void {
    this.currentActor = { ...actor };
    this.currentCsrf = csrfToken ?? `fixture-csrf-switched-${actor.id}-${++this.seq}`;
  }

  private requireActor(options?: ProtectedRequestOptions): BootstrapActor {
    if (!this.currentActor || !this.currentCsrf) {
      throw new ApiClientError('المصادقة مطلوبة', {
        status: 401,
        code: 'AUTH_REQUIRED',
      });
    }
    if (options?.csrfToken && options.csrfToken !== this.currentCsrf) {
      throw new ApiClientError('رمز CSRF غير مطابق للجلسة الحالية', {
        status: 403,
        code: 'CSRF_INVALID',
      });
    }
    if (options?.expectedActor && !isSameActorTuple(options.expectedActor, this.currentActor)) {
      throw new ApiClientError('تغير نطاق الجلسة', {
        status: 409,
        code: 'SESSION_SCOPE_CHANGED',
      });
    }
    return this.currentActor;
  }

  async health(): Promise<HealthResponse> {
    return { status: 'ok' };
  }

  async login(input: LoginRequest): Promise<AuthSessionResponse> {
    const username = input.username.trim().toLowerCase();
    if (!isDemoActor(username) || !input.password || input.password === 'wrong-password') {
      throw new ApiClientError('اسم المستخدم أو كلمة المرور غير صحيحة', {
        status: 401,
        code: 'AUTH_INVALID',
      });
    }
    this.currentActor = { ...ACTOR_PROFILES[username] };
    this.currentCsrf = `fixture-csrf-${username}-${++this.seq}`;
    return {
      actor: { ...this.currentActor },
      csrfToken: this.currentCsrf,
      sessionRef: `fixture-session-${this.seq}`,
    };
  }

  async me(): Promise<AuthSessionResponse> {
    const actor = this.requireActor();
    return {
      actor: { ...actor },
      csrfToken: this.currentCsrf!,
      sessionRef: `fixture-session-${this.seq}`,
    };
  }

  async logout(): Promise<void> {
    this.requireActor();
    this.clearSession();
  }

  async bootstrap(options?: ProtectedRequestOptions): Promise<BootstrapResponse> {
    const profile = this.requireActor(options);
    const employees =
      profile.role === 'employee'
        ? SYNTHETIC_EMPLOYEES.filter((e) => e.id === profile.employeeId)
        : [...SYNTHETIC_EMPLOYEES];
    return {
      actor: { ...profile },
      branch: { ...SYNTHETIC_BRANCH },
      employees,
    };
  }

  async postAttendanceEvent(
    input: AttendanceEventInput,
    options?: ProtectedRequestOptions,
  ): Promise<AttendanceEvent> {
    const profile = this.requireActor(options);
    if (profile.role === 'employee' && profile.employeeId !== input.employeeId) {
      throw new ApiClientError('لا يمكن للموظف تسجيل حركة لموظف آخر (وضع المحاكاة المحلي)', {
        status: 403,
        code: 'FORBIDDEN_EMPLOYEE_SCOPE',
      });
    }
    if (profile.role === 'kiosk' && input.source !== 'KIOSK') {
      throw new ApiClientError('حساب الكشك يقبل مصدر KIOSK فقط', {
        status: 400,
        code: 'INVALID_SOURCE_FOR_ACTOR',
      });
    }
    if (!isCompatibleVerification(input.source, input.verification)) {
      throw new ApiClientError('طريقة التحقق غير متوافقة مع مصدر التسجيل', {
        status: 400,
        code: 'INVALID_VERIFICATION_PAIRING',
      });
    }
    if (!Number.isFinite(Date.parse(input.occurredAt))) {
      throw new ApiClientError('طابع الوقت غير صالح', {
        status: 400,
        code: 'INVALID_TIMESTAMP',
      });
    }

    const existing = this.events.find((e) => e.clientEventId === input.clientEventId);
    if (existing) {
      const samePayload =
        existing.employeeId === input.employeeId &&
        existing.kind === input.kind &&
        existing.occurredAt === input.occurredAt &&
        existing.source === input.source &&
        existing.verification === input.verification;
      if (!samePayload) {
        throw new ApiClientError('تعارض في معرف الحدث مع حمولة مختلفة', {
          status: 409,
          code: 'CLIENT_EVENT_CONFLICT',
        });
      }
      return { ...existing };
    }

    const company = this.hrStore[profile.companyId]?.company;
    const maxShiftMs = (company?.maxShiftHours ?? DEFAULT_MAX_SHIFT_HOURS) * 60 * 60 * 1000;
    const nowMs = Date.now();
    const occurredMs = Date.parse(input.occurredAt);
    const offlineOver24h = nowMs - occurredMs > 24 * 60 * 60 * 1000;

    const acceptedEmpEvents = this.events
      .filter((e) => e.employeeId === input.employeeId && e.status === 'ACCEPTED')
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const last = acceptedEmpEvents[acceptedEmpEvents.length - 1];

    let status: AttendanceEvent['status'];
    if (!last) {
      status = input.kind === 'IN' && !offlineOver24h ? 'ACCEPTED' : 'REVIEW';
    } else {
      const elapsedMs = occurredMs - Date.parse(last.occurredAt);
      if (last.kind === 'IN') {
        if (input.kind === 'OUT') {
          if (elapsedMs <= 0) {
            status = 'REVIEW';
          } else if (elapsedMs > maxShiftMs) {
            last.status = 'REVIEW';
            status = 'REVIEW';
          } else {
            status = offlineOver24h ? 'REVIEW' : 'ACCEPTED';
          }
        } else if (elapsedMs > maxShiftMs) {
          last.status = 'REVIEW';
          status = offlineOver24h ? 'REVIEW' : 'ACCEPTED';
        } else {
          status = 'REVIEW';
        }
      } else {
        status = input.kind === 'IN' && elapsedMs > 0 && !offlineOver24h ? 'ACCEPTED' : 'REVIEW';
      }
    }

    this.seq += 1;
    const created: AttendanceEvent = {
      ...input,
      id: `evt-fixture-${this.seq}`,
      status,
      receivedAt: new Date(nowMs).toISOString(),
    };
    this.events.push(created);
    return { ...created };
  }

  async listAttendance(options?: ProtectedRequestOptions): Promise<AttendanceListResponse> {
    const profile = this.requireActor(options);
    const filtered =
      profile.role === 'employee'
        ? this.events.filter((e) => e.employeeId === profile.employeeId)
        : profile.role === 'kiosk'
          ? []
          : this.events;
    return {
      events: filtered.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    };
  }

  async listSalaryAdvances(
    employeeId: string,
    month: string,
    options?: ProtectedRequestOptions,
  ): Promise<SalaryAdvanceListResponse> {
    const profile = this.requireActor(options);
    if (profile.role === 'kiosk') {
      throw new ApiClientError('حساب الكشك غير مخول لعرض السلف', {
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    if (profile.role === 'employee' && profile.employeeId !== employeeId) {
      throw new ApiClientError('لا يمكن للموظف عرض سلف موظف آخر', {
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    const matching = this.advances
      .filter((item) => item.employeeId === employeeId && item.month === month)
      .map((item) => ({ ...item }));
    const totalAmount = matching.reduce((sum, item) => sum + item.amount, 0);
    return { advances: matching, totalAmount };
  }

  async createSalaryAdvance(
    input: SalaryAdvanceInput,
    options?: ProtectedRequestOptions,
  ): Promise<SalaryAdvance> {
    const profile = this.requireActor(options);
    if (profile.role !== 'admin' && profile.role !== 'accountant') {
      throw new ApiClientError('صلاحية تسجيل السلفة محصورة بالمدير والمحاسب', {
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 1_000_000_000) {
      throw new ApiClientError('مبلغ السلفة غير صالح', {
        status: 400,
        code: 'INVALID_REQUEST',
      });
    }
    const trimmedNote =
      input.note === undefined || input.note === null ? null : input.note.trim() || null;
    this.seq += 1;
    const created: SalaryAdvance = {
      id: `adv-fixture-${this.seq}`,
      employeeId: input.employeeId,
      month: input.month,
      amount: input.amount,
      note: trimmedNote,
      createdBy: profile.id,
      createdAt: new Date().toISOString(),
    };
    this.advances.push(created);
    return { ...created };
  }

  async payrollPreview(
    employeeId: string,
    month: string,
    options?: ProtectedRequestOptions,
  ): Promise<PayrollPreview> {
    const profile = this.requireActor(options);
    if (profile.role === 'kiosk') {
      throw new ApiClientError('حساب الكشك غير مخول لعرض معاينة الرواتب', {
        status: 403,
        code: 'FORBIDDEN_KIOSK_PAYROLL',
      });
    }
    if (profile.role === 'employee' && profile.employeeId !== employeeId) {
      throw new ApiClientError('لا يمكن للموظف عرض معاينة راتب موظف آخر', {
        status: 403,
        code: 'FORBIDDEN_EMPLOYEE_PAYROLL',
      });
    }

    const company = this.hrStore[profile.companyId]?.company;
    const timezone = company?.timezone ?? DEFAULT_COMPANY_TIMEZONE;

    const acceptedMonthEvents = this.events
      .filter(
        (e) =>
          e.employeeId === employeeId &&
          e.status === 'ACCEPTED' &&
          e.occurredAt.startsWith(month),
      )
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

    let workedMinutes = 0;
    const workedDaysSet = new Set<string>();
    let openIn: Date | null = null;
    for (const ev of acceptedMonthEvents) {
      if (ev.kind === 'IN') {
        openIn = new Date(ev.occurredAt);
      } else if (ev.kind === 'OUT' && openIn) {
        const diff = Math.round((new Date(ev.occurredAt).getTime() - openIn.getTime()) / 60000);
        if (diff > 0) {
          workedMinutes += diff;
          workedDaysSet.add(
            new Intl.DateTimeFormat('en-CA', {
              timeZone: timezone,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(openIn),
          );
        }
        openIn = null;
      }
    }

    const policyConfig = this.employeePolicies.get(employeeId) ?? { kind: 'monthly' as PayrollPolicy, rate: 900_000 };
    const workedDays = workedDaysSet.size;
    const baseAmount =
      policyConfig.kind === 'monthly'
        ? policyConfig.rate
        : policyConfig.kind === 'daily'
          ? workedDays * policyConfig.rate
          : Math.round((workedMinutes / 60) * policyConfig.rate);
    const advancesAmount = this.advances
      .filter((item) => item.employeeId === employeeId && item.month === month)
      .reduce((sum, item) => sum + item.amount, 0);
    const adjustmentsAmount = advancesAmount === 0 ? 0 : -advancesAmount;
    const totalAmount = baseAmount + adjustmentsAmount;

    return {
      employeeId,
      month,
      timezone,
      previewOnly: true,
      currency: 'IQD',
      policy: policyConfig.kind,
      baseAmount,
      advancesAmount,
      adjustmentsAmount,
      totalAmount,
      workedMinutes,
      workedDays,
      warnings: [
        'أرقام اصطناعية تجريبية فقط — لا تمثل استحقاقاً فعلياً أو التزاماً قانونياً.',
        ...(openIn ? ['يوجد تسجيل دخول غير مقترن بتسجيل خروج ضمن الشهر المحدد.'] : []),
        ...(totalAmount < 0 ? ['مجموع السلف يتجاوز المبلغ الأساسي في المعاينة.'] : []),
      ],
    };
  }

  /**
   * Test-only V4 Core HR mock mirroring the r2 contract (prefix /api/v1/hr).
   * Enforces role checks, tenant scoping, version/name/id conflicts, and omits salary fields.
   */
  async requestHr<T>(
    path: string,
    init: RequestInit = {},
    options?: ProtectedRequestOptions,
  ): Promise<T> {
    const actor = this.requireActor(options);
    // Ensure canonical context header helper works identically for actor
    buildHrContextHeader(actor);

    const method = (init.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(path, 'http://127.0.0.1:5175');
    const pathname = parsedUrl.pathname;
    const tenant = this.hrStore[actor.companyId];
    if (!tenant) {
      throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
    }

    const parseBody = () => {
      if (typeof init.body !== 'string') {
        throw new ApiClientError('Invalid JSON body', { status: 400, code: 'INVALID_REQUEST' });
      }
      return JSON.parse(init.body) as Record<string, unknown>;
    };

    const paginate = <U extends { id: string }>(items: U[]) => {
      const page = Number(parsedUrl.searchParams.get('page') ?? '1');
      const pageSize = Number(parsedUrl.searchParams.get('pageSize') ?? '25');
      const sorted = items.slice().sort((a, b) => a.id.localeCompare(b.id));
      const start = (page - 1) * pageSize;
      return {
        items: sorted.slice(start, start + pageSize).map((item) => ({ ...item })),
        total: sorted.length,
        page,
        pageSize,
      };
    };

    // Company routes
    if (method === 'GET' && pathname === '/api/v1/hr/company') {
      return { ...tenant.company } as unknown as T;
    }

    if (method === 'POST' && pathname === '/api/v1/hr/company/update') {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const body = parseBody();
      const validName = validateRequiredText(String(body.displayName ?? ''));
      if (!validName.ok) {
        throw new ApiClientError('Invalid displayName', { status: 400, code: 'INVALID_REQUEST' });
      }
      if (body.version !== tenant.company.version) {
        throw new ApiClientError('Version conflict', { status: 409, code: 'VERSION_CONFLICT' });
      }
      const nextTimezone =
        body.timezone === undefined ? tenant.company.timezone : String(body.timezone).trim();
      const nextMaxShift =
        body.maxShiftHours === undefined ? tenant.company.maxShiftHours : Number(body.maxShiftHours);
      if (!isValidTimeZone(nextTimezone) || !isValidMaxShiftHours(nextMaxShift)) {
        throw new ApiClientError('Invalid company policy', { status: 400, code: 'INVALID_REQUEST' });
      }
      const changed =
        tenant.company.displayName !== validName.value ||
        tenant.company.preferredLocale !== body.preferredLocale ||
        tenant.company.accent !== body.accent ||
        tenant.company.timezone !== nextTimezone ||
        tenant.company.maxShiftHours !== nextMaxShift;
      if (changed) {
        tenant.company = {
          ...tenant.company,
          displayName: validName.value,
          preferredLocale: body.preferredLocale as HrCompany['preferredLocale'],
          accent: body.accent as HrCompany['accent'],
          timezone: nextTimezone,
          maxShiftHours: nextMaxShift,
          version: tenant.company.version + 1,
        };
      }
      return { ...tenant.company } as unknown as T;
    }

    // Employee own profile
    if (method === 'GET' && pathname === '/api/v1/hr/employees/me') {
      if (actor.role !== 'employee') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const emp = tenant.employees.find((e) => e.id === actor.employeeId);
      if (!emp) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      return { ...emp } as unknown as T;
    }

    // Branches
    if (method === 'GET' && pathname === '/api/v1/hr/branches') {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const q = (parsedUrl.searchParams.get('q') ?? '').trim().toLowerCase();
      const filtered = q
        ? tenant.branches.filter(
            (b) => b.name.toLowerCase().includes(q) || b.id.toLowerCase().includes(q),
          )
        : tenant.branches;
      return paginate(filtered) as unknown as T;
    }

    if (method === 'POST' && pathname === '/api/v1/hr/branches') {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const body = parseBody();
      const id = String(body.id ?? '');
      const validName = validateRequiredText(String(body.name ?? ''));
      if (!isValidUuidV4(id) || !validName.ok) {
        throw new ApiClientError('Invalid branch input', { status: 400, code: 'INVALID_REQUEST' });
      }
      if (tenant.branches.some((b) => b.id === id)) {
        throw new ApiClientError('ID conflict', { status: 409, code: 'ID_CONFLICT' });
      }
      if (tenant.branches.some((b) => b.name.trim().toLowerCase() === validName.value.toLowerCase())) {
        throw new ApiClientError('Name conflict', { status: 409, code: 'NAME_CONFLICT' });
      }
      const created: HrBranch = { id, name: validName.value, version: 1 };
      tenant.branches.push(created);
      return { ...created } as unknown as T;
    }

    const branchMatch = /^\/api\/v1\/hr\/branches\/([^/]+)$/.exec(pathname);
    if (method === 'GET' && branchMatch) {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(branchMatch[1]);
      if (!isValidLookupId(id)) {
        throw new ApiClientError('Invalid id', { status: 400, code: 'INVALID_REQUEST' });
      }
      const branch = tenant.branches.find((b) => b.id === id);
      if (!branch) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      return { ...branch } as unknown as T;
    }

    const branchUpdateMatch = /^\/api\/v1\/hr\/branches\/([^/]+)\/update$/.exec(pathname);
    if (method === 'POST' && branchUpdateMatch) {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(branchUpdateMatch[1]);
      const branch = tenant.branches.find((b) => b.id === id);
      if (!branch) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      const body = parseBody();
      const validName = validateRequiredText(String(body.name ?? ''));
      if (!validName.ok) {
        throw new ApiClientError('Invalid name', { status: 400, code: 'INVALID_REQUEST' });
      }
      if (body.version !== branch.version) {
        throw new ApiClientError('Version conflict', { status: 409, code: 'VERSION_CONFLICT' });
      }
      if (
        tenant.branches.some(
          (b) => b.id !== id && b.name.trim().toLowerCase() === validName.value.toLowerCase(),
        )
      ) {
        throw new ApiClientError('Name conflict', { status: 409, code: 'NAME_CONFLICT' });
      }
      if (branch.name !== validName.value) {
        branch.name = validName.value;
        branch.version += 1;
      }
      return { ...branch } as unknown as T;
    }

    // Departments
    if (method === 'GET' && pathname === '/api/v1/hr/departments') {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const q = (parsedUrl.searchParams.get('q') ?? '').trim().toLowerCase();
      const filtered = q
        ? tenant.departments.filter(
            (d) => d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q),
          )
        : tenant.departments;
      return paginate(filtered) as unknown as T;
    }

    if (method === 'POST' && pathname === '/api/v1/hr/departments') {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const body = parseBody();
      const id = String(body.id ?? '');
      const validName = validateRequiredText(String(body.name ?? ''));
      if (!isValidUuidV4(id) || !validName.ok) {
        throw new ApiClientError('Invalid department input', { status: 400, code: 'INVALID_REQUEST' });
      }
      if (tenant.departments.some((d) => d.id === id)) {
        throw new ApiClientError('ID conflict', { status: 409, code: 'ID_CONFLICT' });
      }
      if (
        tenant.departments.some((d) => d.name.trim().toLowerCase() === validName.value.toLowerCase())
      ) {
        throw new ApiClientError('Name conflict', { status: 409, code: 'NAME_CONFLICT' });
      }
      const created: HrDepartment = { id, name: validName.value, version: 1 };
      tenant.departments.push(created);
      return { ...created } as unknown as T;
    }

    const deptMatch = /^\/api\/v1\/hr\/departments\/([^/]+)$/.exec(pathname);
    if (method === 'GET' && deptMatch) {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(deptMatch[1]);
      const dept = tenant.departments.find((d) => d.id === id);
      if (!dept) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      return { ...dept } as unknown as T;
    }

    const deptUpdateMatch = /^\/api\/v1\/hr\/departments\/([^/]+)\/update$/.exec(pathname);
    if (method === 'POST' && deptUpdateMatch) {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(deptUpdateMatch[1]);
      const dept = tenant.departments.find((d) => d.id === id);
      if (!dept) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      const body = parseBody();
      const validName = validateRequiredText(String(body.name ?? ''));
      if (!validName.ok) {
        throw new ApiClientError('Invalid name', { status: 400, code: 'INVALID_REQUEST' });
      }
      if (body.version !== dept.version) {
        throw new ApiClientError('Version conflict', { status: 409, code: 'VERSION_CONFLICT' });
      }
      if (
        tenant.departments.some(
          (d) => d.id !== id && d.name.trim().toLowerCase() === validName.value.toLowerCase(),
        )
      ) {
        throw new ApiClientError('Name conflict', { status: 409, code: 'NAME_CONFLICT' });
      }
      if (dept.name !== validName.value) {
        dept.name = validName.value;
        dept.version += 1;
      }
      return { ...dept } as unknown as T;
    }

    // Employees list/detail/update (NO POST /employees create!)
    if (method === 'GET' && pathname === '/api/v1/hr/employees') {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const q = (parsedUrl.searchParams.get('q') ?? '').trim().toLowerCase();
      const branchId = parsedUrl.searchParams.get('branchId');
      const departmentId = parsedUrl.searchParams.get('departmentId');

      if (branchId && !tenant.branches.some((b) => b.id === branchId)) {
        throw new ApiClientError('Branch not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      if (departmentId && !tenant.departments.some((d) => d.id === departmentId)) {
        throw new ApiClientError('Department not found', {
          status: 404,
          code: 'RESOURCE_NOT_FOUND',
        });
      }

      const filtered = tenant.employees.filter((e) => {
        if (branchId && e.branchId !== branchId) return false;
        if (departmentId && e.departmentId !== departmentId) return false;
        if (q) {
          const hay = `${e.displayName} ${e.id} ${e.jobTitle ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      return paginate(filtered) as unknown as T;
    }

    const empMatch = /^\/api\/v1\/hr\/employees\/([^/]+)$/.exec(pathname);
    if (method === 'GET' && empMatch) {
      if (actor.role !== 'admin' && actor.role !== 'accountant') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(empMatch[1]);
      const emp = tenant.employees.find((e) => e.id === id);
      if (!emp) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      return { ...emp } as unknown as T;
    }

    const empUpdateMatch = /^\/api\/v1\/hr\/employees\/([^/]+)\/update$/.exec(pathname);
    if (method === 'POST' && empUpdateMatch) {
      if (actor.role !== 'admin') {
        throw new ApiClientError('Forbidden', { status: 403, code: 'FORBIDDEN' });
      }
      const id = decodeURIComponent(empUpdateMatch[1]);
      const emp = tenant.employees.find((e) => e.id === id);
      if (!emp) {
        throw new ApiClientError('Not found', { status: 404, code: 'RESOURCE_NOT_FOUND' });
      }
      const body = parseBody();
      const validName = validateRequiredText(String(body.displayName ?? ''));
      const validJob = validateOptionalJobTitle(
        body.jobTitle === null || body.jobTitle === undefined ? '' : String(body.jobTitle),
      );
      if (!validName.ok || !validJob.ok) {
        throw new ApiClientError('Invalid employee update', {
          status: 400,
          code: 'INVALID_REQUEST',
        });
      }
      if (body.version !== emp.version) {
        throw new ApiClientError('Version conflict', { status: 409, code: 'VERSION_CONFLICT' });
      }
      const nextDeptId = body.departmentId === null ? null : String(body.departmentId);
      if (nextDeptId !== null && !tenant.departments.some((d) => d.id === nextDeptId)) {
        throw new ApiClientError('Department not found', {
          status: 404,
          code: 'RESOURCE_NOT_FOUND',
        });
      }
      const changed =
        emp.displayName !== validName.value ||
        emp.departmentId !== nextDeptId ||
        emp.jobTitle !== validJob.value;
      if (changed) {
        emp.displayName = validName.value;
        emp.departmentId = nextDeptId;
        emp.jobTitle = validJob.value;
        emp.version += 1;
      }
      return { ...emp } as unknown as T;
    }

    throw new ApiClientError('Not found', { status: 404, code: 'NOT_FOUND' });
  }
}
