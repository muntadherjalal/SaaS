import { randomUUID } from 'node:crypto';

export const DEFAULT_COMPANY_TIMEZONE = 'Asia/Baghdad';
export const DEFAULT_MAX_SHIFT_HOURS = 16;
export const MIN_MAX_SHIFT_HOURS = 1;
export const MAX_MAX_SHIFT_HOURS = 24;
export const OFFLINE_REVIEW_THRESHOLD_MS = 24 * 60 * 60 * 1000;
export const MAX_SALARY_ADVANCE_IQD = 1_000_000_000;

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

export type PayPolicy = { kind: 'monthly' | 'daily' | 'hourly'; rate: number };

export type CompanyAttendancePolicy = {
  timezone: string;
  maxShiftHours: number;
};

export type SalaryAdvance = {
  id: string;
  employeeId: string;
  month: string;
  amount: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
};

export type SalaryAdvanceInput = {
  employeeId: string;
  month: string;
  amount: number;
  note: string | null;
};

export type PayrollPreview = {
  employeeId: string;
  month: string;
  timezone: string;
  previewOnly: true;
  currency: 'IQD';
  policy: PayPolicy['kind'];
  baseAmount: number;
  advancesAmount: number;
  adjustmentsAmount: number;
  totalAmount: number;
  workedMinutes: number;
  workedDays: number;
  warnings: string[];
};

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const timeZonePattern = /^[A-Za-z0-9_/+.-]{1,64}$/;

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() !== value || !timeZonePattern.test(value)) {
    return false;
  }
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
    return typeof resolved === 'string' && resolved.length > 0;
  } catch {
    return false;
  }
}

export function isValidMaxShiftHours(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) &&
    value >= MIN_MAX_SHIFT_HOURS && value <= MAX_MAX_SHIFT_HOURS;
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

export type RecordedEventDecision = {
  event: AttendanceEvent;
  markPreviousReview: boolean;
};

export function recordEventDecision(
  input: EventInput,
  latestAccepted: AttendanceEvent | undefined,
  receivedAt: Date,
  maxShiftHours = DEFAULT_MAX_SHIFT_HOURS,
): RecordedEventDecision {
  const expectedVerification = input.source === 'KIOSK' ? 'DEMO_PIN' : 'DEMO_QR';
  if (input.verification !== expectedVerification) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The verification method does not match the attendance source.');
  }

  const occurredMs = Date.parse(input.occurredAt);
  const receivedMs = receivedAt.getTime();
  const maxShiftMs = maxShiftHours * 60 * 60 * 1000;
  const offlineOver24h = receivedMs - occurredMs > OFFLINE_REVIEW_THRESHOLD_MS;

  let status: AttendanceEvent['status'];
  let markPreviousReview = false;

  if (!latestAccepted) {
    status = input.kind === 'IN' && !offlineOver24h ? 'ACCEPTED' : 'REVIEW';
  } else {
    const elapsedMs = occurredMs - Date.parse(latestAccepted.occurredAt);
    if (latestAccepted.kind === 'IN') {
      if (input.kind === 'OUT') {
        if (elapsedMs <= 0) {
          status = 'REVIEW';
        } else if (elapsedMs > maxShiftMs) {
          // Exceeded configurable max shift: keep both punches and send to REVIEW.
          status = 'REVIEW';
          markPreviousReview = true;
        } else {
          status = offlineOver24h ? 'REVIEW' : 'ACCEPTED';
        }
      } else if (elapsedMs > maxShiftMs) {
        // Previous IN has a missing check-out beyond max shift: move it to REVIEW, never discard.
        markPreviousReview = true;
        status = offlineOver24h ? 'REVIEW' : 'ACCEPTED';
      } else {
        // Duplicate/out-of-order IN while shift is still within max shift.
        status = 'REVIEW';
      }
    } else {
      const inOrder = elapsedMs > 0;
      status = input.kind === 'IN' && inOrder && !offlineOver24h ? 'ACCEPTED' : 'REVIEW';
    }
  }

  return {
    event: {
      ...input,
      id: randomUUID(),
      status,
      receivedAt: receivedAt.toISOString(),
    },
    markPreviousReview,
  };
}

export function recordEvent(
  input: EventInput,
  latestAccepted: AttendanceEvent | undefined,
  receivedAt: Date,
  maxShiftHours = DEFAULT_MAX_SHIFT_HOURS,
): AttendanceEvent {
  return recordEventDecision(input, latestAccepted, receivedAt, maxShiftHours).event;
}

export function compareEvents(a: AttendanceEvent, b: AttendanceEvent): number {
  return Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id);
}

/**
 * Surfaces unclosed ACCEPTED IN events whose duration exceeds the company's max shift
 * as REVIEW (missing check-out) without discarding the event.
 */
export function applyMissingCheckoutReview(
  events: readonly AttendanceEvent[],
  now: Date,
  maxShiftHours = DEFAULT_MAX_SHIFT_HOURS,
): AttendanceEvent[] {
  const maxShiftMs = maxShiftHours * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const latestAcceptedByEmployee = new Map<string, AttendanceEvent>();

  for (const event of events) {
    if (event.status !== 'ACCEPTED') continue;
    const prev = latestAcceptedByEmployee.get(event.employeeId);
    if (!prev || compareEvents(event, prev) > 0) {
      latestAcceptedByEmployee.set(event.employeeId, event);
    }
  }

  const missingCheckoutIds = new Set<string>();
  for (const latest of latestAcceptedByEmployee.values()) {
    if (latest.kind === 'IN' && nowMs - Date.parse(latest.occurredAt) > maxShiftMs) {
      missingCheckoutIds.add(latest.id);
    }
  }

  if (missingCheckoutIds.size === 0) return [...events];
  return events.map((event) =>
    missingCheckoutIds.has(event.id) ? { ...event, status: 'REVIEW' } : event,
  );
}

function zonedParts(date: Date, timeZone: string): {
  year: number; month: number; day: number; hour: number; minute: number; second: number;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const hour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: hour === 24 ? 0 : hour,
    minute: pick('minute'),
    second: pick('second'),
  };
}

export function zonedMidnightUtc(year: number, month: number, day: number, timeZone: string): Date {
  const desiredUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  let candidate = desiredUtc;
  for (let pass = 0; pass < 2; pass++) {
    const p = zonedParts(new Date(candidate), timeZone);
    const seenAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const diff = seenAsUtc - desiredUtc;
    if (diff === 0) break;
    candidate -= diff;
  }
  return new Date(candidate);
}

export function localDateKey(millis: number, timeZone: string): string {
  const p = zonedParts(new Date(millis), timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function payrollMonthBounds(
  month: string,
  timeZone = DEFAULT_COMPANY_TIMEZONE,
): { start: Date; end: Date } {
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  const nextYear = monthNum === 12 ? year + 1 : year;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
  return {
    start: zonedMidnightUtc(year, monthNum, 1, timeZone),
    end: zonedMidnightUtc(nextYear, nextMonth, 1, timeZone),
  };
}

export type PayrollCalculationOptions = {
  timeZone?: string;
  maxShiftHours?: number;
  now?: Date;
  advances?: readonly Pick<SalaryAdvance, 'amount'>[];
};

export function calculatePayroll(
  employeeId: string,
  month: string,
  payPolicy: PayPolicy,
  events: readonly AttendanceEvent[],
  options: PayrollCalculationOptions = {},
): PayrollPreview {
  const timeZone = options.timeZone ?? DEFAULT_COMPANY_TIMEZONE;
  const maxShiftHours = options.maxShiftHours ?? DEFAULT_MAX_SHIFT_HOURS;
  const maxShiftMs = maxShiftHours * 60 * 60 * 1000;
  const nowMillis = (options.now ?? new Date()).getTime();
  const { start, end } = payrollMonthBounds(month, timeZone);
  const startMillis = start.getTime();
  const endMillis = end.getTime();

  let workedMillis = 0;
  const workedDateKeys = new Set<string>();
  let checkIn: number | undefined;
  let hasReview = false;
  let hasMissingCheckout = false;
  let hasOpenCheckIn = false;

  for (const event of [...events].sort(compareEvents)) {
    const occurredAt = Date.parse(event.occurredAt);
    if (event.status === 'REVIEW') {
      hasReview ||= occurredAt >= startMillis && occurredAt < endMillis;
      continue;
    }
    if (event.kind === 'IN') {
      if (checkIn !== undefined && checkIn < endMillis && checkIn >= startMillis) {
        hasMissingCheckout = true;
      }
      checkIn = occurredAt;
    } else if (checkIn !== undefined) {
      if (occurredAt - checkIn > maxShiftMs) {
        if (Math.min(occurredAt, endMillis) > Math.max(checkIn, startMillis)) {
          hasReview = true;
        }
        checkIn = undefined;
      } else {
        const clippedStart = Math.max(checkIn, startMillis);
        const clippedEnd = Math.min(occurredAt, endMillis);
        const clipped = Math.max(0, clippedEnd - clippedStart);
        if (clipped > 0) {
          workedMillis += clipped;
          workedDateKeys.add(localDateKey(clippedStart, timeZone));
        }
        checkIn = undefined;
      }
    }
  }

  if (checkIn !== undefined && checkIn < endMillis) {
    if (nowMillis - checkIn > maxShiftMs) {
      hasMissingCheckout = true;
    } else {
      hasOpenCheckIn = true;
    }
  }

  const workedMinutes = Math.floor(workedMillis / 60_000);
  const workedDays = workedDateKeys.size;
  const baseAmount =
    payPolicy.kind === 'monthly'
      ? payPolicy.rate
      : payPolicy.kind === 'daily'
        ? workedDays * payPolicy.rate
        : Math.round(workedMinutes * payPolicy.rate / 60);

  const advancesAmount = (options.advances ?? []).reduce((sum, advance) => sum + advance.amount, 0);
  const adjustmentsAmount = advancesAmount === 0 ? 0 : -advancesAmount;
  const totalAmount = baseAmount + adjustmentsAmount;

  const warnings: string[] = [];
  if (hasReview) warnings.push('Attendance events marked REVIEW were excluded.');
  if (hasMissingCheckout) warnings.push('Missing check-out marked for REVIEW and excluded.');
  if (hasOpenCheckIn) warnings.push('An open check-in was excluded.');
  if (totalAmount < 0) warnings.push('Salary advances exceed base preview amount.');

  return {
    employeeId,
    month,
    timezone: timeZone,
    previewOnly: true,
    currency: 'IQD',
    policy: payPolicy.kind,
    baseAmount,
    advancesAmount,
    adjustmentsAmount,
    totalAmount,
    workedMinutes,
    workedDays,
    warnings,
  };
}
