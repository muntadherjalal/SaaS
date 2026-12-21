import { randomUUID } from 'node:crypto';

export type EventInput = {
  clientEventId: string;
  employeeId: string;
  kind: 'IN' | 'OUT';
  occurredAt: string;
  source: 'KIOSK' | 'PHONE';
  verification: 'DEMO_PIN' | 'DEMO_QR';
};

export type AttendanceEvent = EventInput & {
  id: string;
  status: 'ACCEPTED' | 'REVIEW';
  receivedAt: string;
};

export type PayPolicy = { kind: 'monthly' | 'hourly'; rate: number };

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function parseOccurredAt(value: string): number {
  const parts = /^((?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  const millis = Date.parse(value);
  if (
    !parts || !Number.isFinite(millis) ||
    new Date(millis).toISOString() !== parts[1] + '.' + (parts[2] ?? '').padEnd(3, '0') + 'Z'
  ) {
    throw new ApiError(400, 'INVALID_TIMESTAMP', 'Use a valid ISO UTC timestamp with up to millisecond precision.');
  }
  return millis;
}

export function replayEvent(existing: AttendanceEvent, input: EventInput): AttendanceEvent {
  if (
    existing.employeeId !== input.employeeId || existing.kind !== input.kind ||
    existing.occurredAt !== input.occurredAt || existing.source !== input.source ||
    existing.verification !== input.verification
  ) {
    throw new ApiError(409, 'EVENT_CONFLICT', 'This client event ID was already used with a different payload.');
  }
  return existing;
}

export function recordEvent(
  input: EventInput,
  latestAccepted: AttendanceEvent | undefined,
  receivedAt: Date,
): AttendanceEvent {
  const expectedVerification = input.source === 'KIOSK' ? 'DEMO_PIN' : 'DEMO_QR';
  if (input.verification !== expectedVerification) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The verification method does not match the attendance source.');
  }
  const nextKind = latestAccepted?.kind === 'IN' ? 'OUT' : 'IN';
  const inOrder = !latestAccepted || Date.parse(input.occurredAt) > Date.parse(latestAccepted.occurredAt);
  return {
    ...input,
    id: randomUUID(),
    status: input.kind === nextKind && inOrder ? 'ACCEPTED' : 'REVIEW',
    receivedAt: receivedAt.toISOString(),
  };
}

export function compareEvents(a: AttendanceEvent, b: AttendanceEvent): number {
  return Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id);
}

export function payrollMonthBounds(month: string): { start: Date; end: Date } {
  const start = new Date(month + '-01T00:00:00Z');
  const end = new Date(start);
  end.setUTCMonth(start.getUTCMonth() + 1);
  return { start, end };
}

export function calculatePayroll(
  employeeId: string,
  month: string,
  payPolicy: PayPolicy,
  events: readonly AttendanceEvent[],
) {
  const { start, end } = payrollMonthBounds(month);
  const startMillis = start.getTime();
  const endMillis = end.getTime();
  let workedMillis = 0;
  let checkIn: number | undefined;
  let hasReview = false;

  for (const event of [...events].sort(compareEvents)) {
    const occurredAt = Date.parse(event.occurredAt);
    if (event.status === 'REVIEW') {
      hasReview ||= occurredAt >= startMillis && occurredAt < endMillis;
      continue;
    }
    if (event.kind === 'IN') {
      checkIn = occurredAt;
    } else if (checkIn !== undefined) {
      workedMillis += Math.max(0, Math.min(occurredAt, endMillis) - Math.max(checkIn, startMillis));
      checkIn = undefined;
    }
  }

  const workedMinutes = Math.floor(workedMillis / 60_000);
  const baseAmount = payPolicy.kind === 'monthly' ? payPolicy.rate : Math.round(workedMinutes * payPolicy.rate / 60);
  const warnings: string[] = [];
  if (hasReview) warnings.push('Attendance events marked REVIEW were excluded.');
  if (checkIn !== undefined && checkIn < endMillis) warnings.push('An open check-in was excluded.');

  return {
    employeeId,
    month,
    currency: 'IQD',
    policy: payPolicy.kind,
    baseAmount,
    adjustmentsAmount: 0,
    totalAmount: baseAmount,
    workedMinutes,
    warnings,
  };
}
