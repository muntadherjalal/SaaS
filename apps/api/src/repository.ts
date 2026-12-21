import { ApiError, compareEvents, recordEvent, replayEvent } from './domain.ts';
import type { AttendanceEvent, EventInput } from './domain.ts';
import { employees } from './fixtures.ts';
import type { Employee } from './fixtures.ts';

export interface AttendanceRepository {
  listEmployees(companyId: string): Promise<Employee[]>;
  findEmployee(companyId: string, employeeId: string): Promise<Employee | undefined>;
  listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]>;
  listPayrollEvents(companyId: string, employeeId: string, start: Date, end: Date): Promise<AttendanceEvent[]>;
  capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent>;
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

  async listEmployees(companyId: string): Promise<Employee[]> {
    return employees.filter((employee) => employee.companyId === companyId);
  }

  async findEmployee(companyId: string, employeeId: string): Promise<Employee | undefined> {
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
    const event = recordEvent(input, latestAccepted, receivedAt);
    employeeEvents.set(input.clientEventId, event);
    return event;
  }
}
