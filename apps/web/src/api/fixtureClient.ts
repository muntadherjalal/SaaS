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
  PayrollPreview,
  isCompatibleVerification,
  isDemoActor,
} from './types';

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

/**
 * Test-only synthetic mock implementing the V2 DawamApi contract.
 * Must NEVER be imported or used as a fallback in production App code.
 */
export class FixtureDawamApi implements DawamApi {
  readonly kind = 'fixture' as const;
  private events: AttendanceEvent[] = [...SEEDED_EVENTS];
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
    options: { preserveCsrf?: 'none' | 'logout' | 'active' } = {},
  ): number {
    const mode = options.preserveCsrf ?? 'none';
    this.sessionGeneration += 1;
    if (mode === 'none') {
      this.currentActor = null;
      this.currentCsrf = null;
    }
    return this.sessionGeneration;
  }

  clearSession(): void {
    this.advanceSessionGeneration();
  }

  private requireActor(): BootstrapActor {
    if (!this.currentActor || !this.currentCsrf) {
      throw new ApiClientError('المصادقة مطلوبة', {
        status: 401,
        code: 'AUTH_REQUIRED',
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
    };
  }

  async me(): Promise<AuthSessionResponse> {
    const actor = this.requireActor();
    return {
      actor: { ...actor },
      csrfToken: this.currentCsrf!,
    };
  }

  async logout(): Promise<void> {
    this.requireActor();
    this.clearSession();
  }

  async bootstrap(): Promise<BootstrapResponse> {
    const profile = this.requireActor();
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

  async postAttendanceEvent(input: AttendanceEventInput): Promise<AttendanceEvent> {
    const profile = this.requireActor();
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

    const empEvents = this.events
      .filter((e) => e.employeeId === input.employeeId)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const last = empEvents[empEvents.length - 1];
    const isOutOfOrder =
      (last && input.occurredAt < last.occurredAt) ||
      (input.kind === 'IN' && last?.kind === 'IN') ||
      (input.kind === 'OUT' && (!last || last.kind === 'OUT'));

    this.seq += 1;
    const created: AttendanceEvent = {
      ...input,
      id: `evt-fixture-${this.seq}`,
      status: isOutOfOrder ? 'REVIEW' : 'ACCEPTED',
      receivedAt: new Date().toISOString(),
    };
    this.events.push(created);
    return { ...created };
  }

  async listAttendance(): Promise<AttendanceListResponse> {
    const profile = this.requireActor();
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

  async payrollPreview(employeeId: string, month: string): Promise<PayrollPreview> {
    const profile = this.requireActor();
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

    const acceptedMonthEvents = this.events
      .filter(
        (e) =>
          e.employeeId === employeeId &&
          e.status === 'ACCEPTED' &&
          e.occurredAt.startsWith(month),
      )
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

    let workedMinutes = 0;
    let openIn: Date | null = null;
    for (const ev of acceptedMonthEvents) {
      if (ev.kind === 'IN') {
        openIn = new Date(ev.occurredAt);
      } else if (ev.kind === 'OUT' && openIn) {
        const diff = Math.round((new Date(ev.occurredAt).getTime() - openIn.getTime()) / 60000);
        if (diff > 0) workedMinutes += diff;
        openIn = null;
      }
    }

    const isHourly = employeeId === 'employee-2';
    const baseAmount = isHourly ? Math.round((workedMinutes / 60) * 15000) : 900000;
    const adjustmentsAmount = isHourly ? 0 : 50000;
    const totalAmount = baseAmount + adjustmentsAmount;

    return {
      employeeId,
      month,
      currency: 'IQD',
      policy: isHourly ? 'hourly' : 'monthly',
      baseAmount,
      adjustmentsAmount,
      totalAmount,
      workedMinutes,
      warnings: [
        'أرقام اصطناعية تجريبية فقط — لا تمثل استحقاقاً فعلياً أو التزاماً قانونياً.',
        ...(openIn ? ['يوجد تسجيل دخول غير مقترن بتسجيل خروج ضمن الشهر المحدد.'] : []),
      ],
    };
  }
}
