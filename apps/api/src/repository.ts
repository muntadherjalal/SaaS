import { randomUUID } from 'node:crypto';
import {
  ApiError,
  compareEvents,
  DEFAULT_COMPANY_TIMEZONE,
  DEFAULT_MAX_SHIFT_HOURS,
  recordEventDecision,
  replayEvent,
} from './domain.ts';
import type {
  AttendanceEvent,
  CompanyAttendancePolicy,
  EventInput,
  SalaryAdvance,
  SalaryAdvanceInput,
} from './domain.ts';
import { employees } from './fixtures.ts';
import type { Employee } from './fixtures.ts';

export interface AttendanceRepository {
  getCompanyPolicy(companyId: string): Promise<CompanyAttendancePolicy>;
  listEmployees(companyId: string): Promise<Employee[]>;
  findEmployee(companyId: string, employeeId: string): Promise<Employee | undefined>;
  listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]>;
  listPayrollEvents(companyId: string, employeeId: string, start: Date, end: Date): Promise<AttendanceEvent[]>;
  capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent>;
  listSalaryAdvances(companyId: string, employeeId: string, month: string): Promise<SalaryAdvance[]>;
  createSalaryAdvance(
    companyId: string,
    actorId: string,
    input: SalaryAdvanceInput,
    createdAt: Date,
  ): Promise<SalaryAdvance>;
}

export const attendanceHistoryLimit = 500;
export const payrollMonthEventLimit = 5_000;

export function checkPayrollEventCount(count: number): void {
  if (count > payrollMonthEventLimit) {
    throw new ApiError(422, 'PAYROLL_EVENT_LIMIT', 'Too many attendance events to calculate this payroll preview.');
  }
}

export class MemoryRepository implements AttendanceRepository {
  private readonly events = new Map<string, Map<string, Map<string, AttendanceEvent>>>();
  private readonly policies = new Map<string, CompanyAttendancePolicy>();
  private readonly advances = new Map<string, SalaryAdvance[]>();
  private readonly employeeOverrides = new Map<string, Employee>();

  setCompanyPolicy(companyId: string, policy: Partial<CompanyAttendancePolicy>): void {
    const current = this.policies.get(companyId) ?? {
      timezone: DEFAULT_COMPANY_TIMEZONE,
      maxShiftHours: DEFAULT_MAX_SHIFT_HOURS,
    };
    this.policies.set(companyId, {
      timezone: policy.timezone ?? current.timezone,
      maxShiftHours: policy.maxShiftHours ?? current.maxShiftHours,
    });
  }

  setEmployeeForTest(employee: Employee): void {
    this.employeeOverrides.set(`${employee.companyId}:${employee.id}`, employee);
  }

  async getCompanyPolicy(companyId: string): Promise<CompanyAttendancePolicy> {
    return this.policies.get(companyId) ?? {
      timezone: DEFAULT_COMPANY_TIMEZONE,
      maxShiftHours: DEFAULT_MAX_SHIFT_HOURS,
    };
  }

  async listEmployees(companyId: string): Promise<Employee[]> {
    const merged = new Map<string, Employee>();
    for (const employee of employees) {
      if (employee.companyId === companyId) merged.set(employee.id, employee);
    }
    for (const employee of this.employeeOverrides.values()) {
      if (employee.companyId === companyId) merged.set(employee.id, employee);
    }
    return [...merged.values()];
  }

  async findEmployee(companyId: string, employeeId: string): Promise<Employee | undefined> {
    const override = this.employeeOverrides.get(`${companyId}:${employeeId}`);
    if (override) return override;
    return employees.find((employee) => employee.companyId === companyId && employee.id === employeeId);
  }

  async listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]> {
    const company = this.events.get(companyId);
    const scoped = employeeId === undefined
      ? [...(company?.values() ?? [])].flatMap((events) => [...events.values()])
      : [...(company?.get(employeeId)?.values() ?? [])];
    return scoped.sort(compareEvents).slice(-attendanceHistoryLimit);
  }

  async listPayrollEvents(companyId: string, employeeId: string, start: Date, end: Date): Promise<AttendanceEvent[]> {
    let previous: AttendanceEvent | undefined;
    let next: AttendanceEvent | undefined;
    const month: AttendanceEvent[] = [];
    for (const event of this.events.get(companyId)?.get(employeeId)?.values() ?? []) {
      const time = Date.parse(event.occurredAt);
      if (time >= start.getTime() && time < end.getTime()) {
        month.push(event);
        checkPayrollEventCount(month.length);
      } else if (event.status === 'ACCEPTED') {
        if (time < start.getTime() && (!previous || compareEvents(previous, event) < 0)) previous = event;
        if (time >= end.getTime() && (!next || compareEvents(event, next) < 0)) next = event;
      }
    }
    if (previous) month.push(previous);
    if (next) month.push(next);
    return month;
  }

  async capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent> {
    let companyEvents = this.events.get(employee.companyId);
    if (!companyEvents) {
      companyEvents = new Map();
      this.events.set(employee.companyId, companyEvents);
    }
    let employeeEvents = companyEvents.get(employee.id);
    if (!employeeEvents) {
      employeeEvents = new Map();
      companyEvents.set(employee.id, employeeEvents);
    }
    const existing = employeeEvents.get(input.clientEventId);
    if (existing) return replayEvent(existing, input);
    let latestAccepted: AttendanceEvent | undefined;
    for (const event of employeeEvents.values()) {
      if (
        event.status === 'ACCEPTED' &&
        (!latestAccepted || compareEvents(event, latestAccepted) > 0)
      ) {
        latestAccepted = event;
      }
    }
    const policy = await this.getCompanyPolicy(employee.companyId);
    const { event, markPreviousReview } = recordEventDecision(input, latestAccepted, receivedAt, policy.maxShiftHours);
    if (markPreviousReview && latestAccepted) {
      employeeEvents.set(latestAccepted.clientEventId, { ...latestAccepted, status: 'REVIEW' });
    }
    employeeEvents.set(input.clientEventId, event);
    return event;
  }

  async listSalaryAdvances(companyId: string, employeeId: string, month: string): Promise<SalaryAdvance[]> {
    const key = `${companyId}:${employeeId}:${month}`;
    return [...(this.advances.get(key) ?? [])];
  }

  async createSalaryAdvance(
    companyId: string,
    actorId: string,
    input: SalaryAdvanceInput,
    createdAt: Date,
  ): Promise<SalaryAdvance> {
    const employee = await this.findEmployee(companyId, input.employeeId);
    if (!employee) throw new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
    const advance: SalaryAdvance = {
      id: randomUUID(),
      employeeId: input.employeeId,
      month: input.month,
      amount: input.amount,
      note: input.note,
      createdBy: actorId,
      createdAt: createdAt.toISOString(),
    };
    const key = `${companyId}:${input.employeeId}:${input.month}`;
    const existing = this.advances.get(key) ?? [];
    existing.push(advance);
    this.advances.set(key, existing);
    return advance;
  }
}
