import { compareEvents, recordEvent, replayEvent } from './domain.ts';
import type { AttendanceEvent, EventInput } from './domain.ts';
import { employees } from './fixtures.ts';
import type { Employee } from './fixtures.ts';

export interface AttendanceRepository {
  listEmployees(companyId: string): Promise<Employee[]>;
  listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]>;
  capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent>;
}

export class MemoryRepository implements AttendanceRepository {
  private readonly events = new Map<string, Map<string, AttendanceEvent>>();

  async listEmployees(companyId: string): Promise<Employee[]> {
    return employees.filter((employee) => employee.companyId === companyId);
  }

  async listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]> {
    return [...(this.events.get(companyId)?.values() ?? [])]
      .filter((event) => employeeId === undefined || event.employeeId === employeeId)
      .sort(compareEvents);
  }

  async capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent> {
    let companyEvents = this.events.get(employee.companyId);
    if (!companyEvents) {
      companyEvents = new Map();
      this.events.set(employee.companyId, companyEvents);
    }
    const existing = companyEvents.get(input.clientEventId);
    if (existing) return replayEvent(existing, input);
    let latestAccepted: AttendanceEvent | undefined;
    for (const event of companyEvents.values()) {
      if (
        event.employeeId === input.employeeId && event.status === 'ACCEPTED' &&
        (!latestAccepted || compareEvents(event, latestAccepted) > 0)
      ) {
        latestAccepted = event;
      }
    }
    const event = recordEvent(input, latestAccepted, receivedAt);
    companyEvents.set(input.clientEventId, event);
    return event;
  }
}
