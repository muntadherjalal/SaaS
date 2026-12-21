import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculatePayroll, payrollMonthBounds } from '../src/domain.ts';
import { attendanceHistoryLimit, MemoryRepository } from '../src/repository.ts';
import { api, capture, createTestApp, headers, hrHeaders, punch, read, signIn } from './helpers.ts';

test('bootstrap exposes only scoped demo fields', async (t) => {
  const repo = new MemoryRepository();
  const otherBranch = { ...(await repo.findEmployee('company-1', 'employee-1'))!, id: 'employee-4', branchId: 'alternate' };
  const list = repo.listEmployees.bind(repo);
  repo.listEmployees = async (companyId) => {
    const found = await list(companyId);
    return companyId === 'company-1' ? [...found, otherBranch] : found;
  };
  const app = createTestApp(repo);
  t.after(() => app.close());
  const admin = (await read(app, 'admin', '/demo/bootstrap')).json();
  assert.deepEqual(admin.actor, { id: 'admin', role: 'admin', companyId: 'company-1' });
  assert.equal(admin.branch.id, 'branch-1');
  assert.deepEqual(admin.employees.map((employee: { id: string }) => employee.id), ['employee-1', 'employee-2', 'employee-4']);
  assert.deepEqual((await read(app, 'accountant', '/demo/bootstrap')).json().employees, admin.employees);
  assert.deepEqual((await read(app, 'admin-2', '/demo/bootstrap')).json().employees.map(
    (employee: { id: string }) => employee.id,
  ), ['employee-3']);
  assert.deepEqual(Object.keys(admin.employees[0]).sort(), ['branchId', 'companyId', 'displayName', 'id']);
  const employee = (await read(app, 'employee-2', '/demo/bootstrap')).json();
  assert.equal(employee.actor.employeeId, 'employee-2');
  assert.deepEqual(employee.employees, [admin.employees[1]]);
  assert.equal((await read(app, 'kiosk', '/demo/bootstrap')).json().employees.length, 2);
});

test('capture, reads, and payroll enforce tenant, employee, branch, role, and source', async (t) => {
  const repo = new MemoryRepository();
  const other = (await repo.listEmployees('company-2'))[0]!;
  const otherEvent = await repo.capture(other, punch({ employeeId: other.id }), new Date('2026-12-10T22:00:01Z'));
  const app = createTestApp(repo);
  t.after(() => app.close());
  const outsideBranch = { ...other, id: 'employee-4', companyId: 'company-1' };
  const find = repo.findEmployee.bind(repo);
  repo.findEmployee = async (companyId, employeeId) => {
    if (companyId === 'company-1' && employeeId === outsideBranch.id) return outsideBranch;
    return find(companyId, employeeId);
  };

  for (const [actor, body] of [
    ['employee-1', punch({ employeeId: 'employee-2' })],
    ['employee-1', punch({ source: 'KIOSK' })],
    ['kiosk', punch()],
    ['kiosk', punch({ employeeId: other.id, source: 'KIOSK' })],
    ['kiosk', punch({ employeeId: outsideBranch.id, source: 'KIOSK' })],
    ['admin', punch()],
    ['accountant', punch()],
  ] as const) {
    assert.equal((await capture(app, actor, body)).statusCode, 403, actor);
  }

  const self = await capture(app, 'employee-1', punch());
  assert.equal(self.statusCode, 200);
  assert.notEqual(self.json().id, otherEvent.id);
  assert.equal((await capture(app, 'kiosk', punch({ employeeId: 'employee-2', clientEventId: 'kiosk-1', source: 'KIOSK', verification: 'DEMO_PIN' }))).statusCode, 200);
  assert.equal((await read(app, 'kiosk', '/attendance')).statusCode, 403);
  assert.equal((await read(app, 'accountant', '/attendance')).json().events.length, 2);
  assert.deepEqual((await read(app, 'employee-1', '/attendance')).json(), { events: [self.json()] });
  const preview = '/payroll/preview?month=2026-12&employeeId=';
  for (const actor of ['employee-1', 'admin', 'accountant']) {
    assert.equal((await read(app, actor, preview + 'employee-1')).statusCode, 200);
    assert.equal((await read(app, actor, preview + other.id)).statusCode, 403);
  }
  assert.equal((await read(app, 'employee-1', preview + 'employee-2')).statusCode, 403);
  assert.equal((await read(app, 'kiosk', preview + 'employee-1')).statusCode, 403);
});

test('capture rejects mismatched source and verification without recording an event', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());

  const phone = await capture(app, 'employee-1', punch({ verification: 'DEMO_PIN' }));
  const kiosk = await capture(app, 'kiosk', punch({ source: 'KIOSK', verification: 'DEMO_QR' }));
  for (const response of [phone, kiosk]) {
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, 'INVALID_REQUEST');
  }
  assert.deepEqual((await read(app, 'admin', '/attendance')).json(), { events: [] });
});

test('identical retries return the original event and changed payloads conflict', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const [first, retry] = await Promise.all([
    capture(app, 'employee-1', punch()),
    capture(app, 'employee-1', punch()),
  ]);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json(), retry.json());
  assert.deepEqual(Object.keys(first.json()).sort(), [
    'clientEventId', 'employeeId', 'id', 'kind', 'occurredAt', 'receivedAt', 'source', 'status', 'verification',
  ]);
  assert.equal(first.json().status, 'ACCEPTED');
  assert.equal(new Date(first.json().receivedAt).toISOString(), first.json().receivedAt);
  const changed = await capture(app, 'employee-1', punch({ verification: 'DEMO_PIN' }));
  assert.equal(changed.statusCode, 409);
  assert.equal(changed.json().error.code, 'EVENT_CONFLICT');
  const otherEmployee = await capture(app, 'employee-2', punch({ employeeId: 'employee-2' }));
  assert.equal(otherEmployee.statusCode, 200);
  assert.notEqual(otherEmployee.json().id, first.json().id);
  assert.equal((await read(app, 'admin', '/attendance')).json().events.length, 2);
});

test('attendance submission limit follows the actor across sessions and isolates other actors', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const input = punch();
  const first = await capture(app, 'employee-1', input);
  assert.equal(first.statusCode, 200);
  for (let attempt = 1; attempt < 60; attempt++) {
    assert.deepEqual((await capture(app, 'employee-1', input)).json(), first.json());
  }
  const newSession = await headers(app, 'employee-1');
  const throttled = await app.inject({
    method: 'POST', url: api + '/attendance/events',
    headers: hrHeaders(await signIn(app, 'employee-1', newSession.cookie)), payload: input,
  });
  assert.equal(throttled.statusCode, 429);
  assert.equal(throttled.json().error.code, 'ATTENDANCE_RATE_LIMIT');
  assert.match(String(throttled.headers['retry-after']), /^[1-9]\d*$/);
  assert.equal((await capture(app, 'employee-2', punch({ employeeId: 'employee-2' }))).statusCode, 200);
});

test('bounded attendance history keeps the newest events and payroll keeps month-boundary context', async () => {
  const repository = new MemoryRepository();
  const employee = (await repository.findEmployee('company-1', 'employee-2'))!;
  const inputs = [
    ['2026-10-31T20:00:00Z', 'IN'], ['2026-11-01T01:00:00Z', 'OUT'],
    ['2026-11-30T22:00:00Z', 'IN'], ['2026-12-01T03:00:00Z', 'OUT'],
  ] as const;
  const events = [];
  for (const [occurredAt, kind] of inputs) {
    events.push(await repository.capture(employee, punch({
      employeeId: employee.id, clientEventId: occurredAt, occurredAt, kind,
    }), new Date(occurredAt)));
  }
  for (let index = 0; index < attendanceHistoryLimit; index++) {
    const time = new Date(Date.UTC(2027, 0, 1, 0, index));
    await repository.capture(employee, punch({
      employeeId: employee.id, clientEventId: 'later-' + index, occurredAt: time.toISOString(),
    }), time);
  }
  const recent = await repository.listEvents(employee.companyId, employee.id);
  assert.equal(recent.length, attendanceHistoryLimit);
  assert.equal(recent[0]!.clientEventId, 'later-0');
  assert.equal(recent.at(-1)!.clientEventId, 'later-' + (attendanceHistoryLimit - 1));
  const month = '2026-11';
  const { start, end } = payrollMonthBounds(month);
  const selected = await repository.listPayrollEvents(employee.companyId, employee.id, start, end);
  assert.deepEqual(calculatePayroll(employee.id, month, employee.payPolicy, selected),
    calculatePayroll(employee.id, month, employee.payPolicy, events));
});

test('input validation rejects malformed requests, timestamps, and payroll months', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const submit = async (payload: object | string) => app.inject({
    method: 'POST', url: api + '/attendance/events',
    headers: { ...await headers(app, 'employee-1'), 'content-type': 'application/json' }, payload,
  });
  for (const payload of [
    '{', {}, { ...punch(), companyId: 'company-2' }, { ...punch(), clientEventId: 1 },
    { ...punch(), clientEventId: ' ' }, { ...punch(), kind: 'LUNCH' }, { ...punch(), verification: 'PIN' },
  ]) {
    const response = await submit(payload);
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, 'INVALID_REQUEST');
  }
  for (const occurredAt of [
    'not-a-time', '2026-02-29T00:00:00Z', '2026-12-01T24:00:00Z',
    '2026-12-01T00:00:00+03:00', '2026-12-01T00:00:00', '0000-01-01T00:00:00Z',
  ]) {
    const response = await capture(app, 'employee-1', punch({ occurredAt }));
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, occurredAt.length > 24 ? 'INVALID_REQUEST' : 'INVALID_TIMESTAMP');
  }
  assert.equal((await capture(app, 'employee-1', punch({ occurredAt: '2028-02-29T00:00:00.01Z' }))).statusCode, 200);
  for (const query of ['month=2026-13', 'month=2026-12&month=2027-01', 'month=0000-12', '']) {
    assert.equal((await read(app, 'admin', '/payroll/preview?employeeId=employee-1&' + query)).statusCode, 400);
  }
});

test('raw unmatched, duplicate, and late events are retained for review while overnight pairing works', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const events = [
    punch({ clientEventId: 'unmatched', kind: 'OUT', occurredAt: '2026-12-10T21:50:00Z' }),
    punch({ clientEventId: 'in' }),
    punch({ clientEventId: 'duplicate', occurredAt: '2026-12-10T22:10:00Z' }),
    punch({ clientEventId: 'out', kind: 'OUT', occurredAt: '2026-12-11T06:00:00Z' }),
    punch({ clientEventId: 'late', occurredAt: '2026-12-11T00:00:00Z' }),
    punch({ clientEventId: 'equal', occurredAt: '2026-12-11T06:00:00Z' }),
  ];
  const statuses = [];
  for (const event of events) {
    const response = await capture(app, 'employee-1', event);
    assert.equal(response.statusCode, 200);
    statuses.push(response.json().status);
    assert.equal(response.json().occurredAt, event.occurredAt);
  }
  assert.deepEqual(statuses, ['REVIEW', 'ACCEPTED', 'REVIEW', 'ACCEPTED', 'REVIEW', 'REVIEW']);
  assert.equal((await capture(app, 'employee-1', events[0]!)).json().status, 'REVIEW');
  assert.equal((await read(app, 'admin', '/attendance')).json().events.length, 6);

  const preview = (await read(app, 'employee-1', '/payroll/preview?employeeId=employee-1&month=2026-12')).json();
  assert.deepEqual(preview, {
    employeeId: 'employee-1', month: '2026-12', timezone: 'Asia/Baghdad', previewOnly: true,
    currency: 'IQD', policy: 'monthly',
    baseAmount: 750_000, advancesAmount: 0, adjustmentsAmount: 0, totalAmount: 750_000,
    workedMinutes: 480, workedDays: 1,
    warnings: ['Attendance events marked REVIEW were excluded.'],
  });
});

test('hourly payroll clips cross-month pairs in Asia/Baghdad timezone, excludes open punches, and rounds whole IQD', async (t) => {
  // In Asia/Baghdad (UTC+3), 2027-01 starts at 2026-12-31T21:00:00Z.
  let currentNow = new Date('2026-12-31T22:00:00Z');
  const app = createTestApp(new MemoryRepository(), { now: () => currentNow });
  t.after(() => app.close());
  for (const [id, kind, occurredAt, received] of [
    ['in-dec', 'IN', '2026-12-31T20:59:00Z', '2026-12-31T21:00:00Z'],
    ['out-jan', 'OUT', '2026-12-31T21:30:30Z', '2026-12-31T22:00:00Z'],
    ['open-jan', 'IN', '2027-01-01T20:00:00Z', '2027-01-02T00:00:00Z'],
  ] as const) {
    currentNow = new Date(received);
    const result = await capture(app, 'employee-2', punch({ clientEventId: id, employeeId: 'employee-2', kind, occurredAt }));
    assert.equal(result.json().status, 'ACCEPTED');
  }
  const preview = '/payroll/preview?employeeId=employee-2&month=';
  const december = (await read(app, 'accountant', preview + '2026-12')).json();
  assert.deepEqual(
    [december.timezone, december.previewOnly, december.workedMinutes, december.workedDays, december.baseAmount, december.totalAmount, december.warnings],
    ['Asia/Baghdad', true, 1, 1, 75, 75, []],
  );
  const january = (await read(app, 'accountant', preview + '2027-01')).json();
  assert.deepEqual(january, {
    employeeId: 'employee-2', month: '2027-01', timezone: 'Asia/Baghdad', previewOnly: true,
    currency: 'IQD', policy: 'hourly',
    baseAmount: 2251, advancesAmount: 0, adjustmentsAmount: 0, totalAmount: 2251,
    workedMinutes: 30, workedDays: 1,
    warnings: ['An open check-in was excluded.'],
  });
});

test('sessions keep company-specific attendance, payroll, and replay namespaces separate', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const companyOne = await capture(app, 'employee-1', punch());
  const companyTwo = await capture(app, 'employee-3', punch({ employeeId: 'employee-3' }));
  assert.equal(companyOne.statusCode, 200);
  assert.equal(companyTwo.statusCode, 200);
  assert.notEqual(companyOne.json().id, companyTwo.json().id);
  assert.deepEqual((await read(app, 'admin', '/attendance')).json(), { events: [companyOne.json()] });
  assert.deepEqual((await read(app, 'admin-2', '/attendance')).json(), { events: [companyTwo.json()] });
  assert.deepEqual((await read(app, 'employee-3', '/attendance')).json(), { events: [companyTwo.json()] });
  assert.equal((await capture(app, 'employee-3', punch())).statusCode, 403);
  const payroll = '/payroll/preview?month=2026-12&employeeId=';
  assert.equal((await read(app, 'admin-2', payroll + 'employee-1')).statusCode, 403);
  assert.equal((await read(app, 'admin-2', payroll + 'employee-3')).statusCode, 200);
  assert.equal((await read(app, 'accountant', payroll + 'employee-3')).statusCode, 403);
});

test('configurable max shift, >24h offline punches, and missing check-outs go to REVIEW and are never discarded', async (t) => {
  let currentNow = new Date('2026-12-12T08:00:00Z');
  const repo = new MemoryRepository();
  const app = createTestApp(repo, { now: () => currentNow });
  t.after(() => app.close());

  // 1. Offline punch > 24h old goes to REVIEW (never discarded), while <= 24h is ACCEPTED.
  const staleOffline = await capture(app, 'employee-1', punch({
    clientEventId: 'offline-25h',
    kind: 'IN',
    occurredAt: '2026-12-11T07:59:59Z', // 24h + 1s before currentNow
  }));
  assert.equal(staleOffline.statusCode, 200);
  assert.equal(staleOffline.json().status, 'REVIEW');

  const within24h = await capture(app, 'employee-1', punch({
    clientEventId: 'offline-24h-exact',
    kind: 'IN',
    occurredAt: '2026-12-11T08:00:00Z', // exactly 24h
  }));
  assert.equal(within24h.statusCode, 200);
  assert.equal(within24h.json().status, 'ACCEPTED');

  // 2. Default 16h max shift: OUT after 16h + 1m goes to REVIEW (and marks open IN as REVIEW).
  currentNow = new Date('2026-12-12T01:00:00Z');
  const overMaxOut = await capture(app, 'employee-1', punch({
    clientEventId: 'out-16h01m',
    kind: 'OUT',
    occurredAt: '2026-12-12T00:01:00Z',
  }));
  assert.equal(overMaxOut.statusCode, 200);
  assert.equal(overMaxOut.json().status, 'REVIEW');
  const afterOverMax = (await read(app, 'admin', '/attendance')).json().events;
  assert.equal(afterOverMax.length, 3);
  assert.deepEqual(afterOverMax.map((e: { status: string }) => e.status), ['REVIEW', 'REVIEW', 'REVIEW']);

  // 3. Configurable max shift: raise to 20h -> 18h shift is ACCEPTED; lower to 8h -> 9h shift is REVIEW.
  repo.setCompanyPolicy('company-1', { maxShiftHours: 20 });
  currentNow = new Date('2026-12-13T10:00:00Z');
  assert.equal((await capture(app, 'employee-1', punch({
    clientEventId: 'in-18h', kind: 'IN', occurredAt: '2026-12-12T15:00:00Z',
  }))).json().status, 'ACCEPTED');
  assert.equal((await capture(app, 'employee-1', punch({
    clientEventId: 'out-18h', kind: 'OUT', occurredAt: '2026-12-13T09:00:00Z',
  }))).json().status, 'ACCEPTED');

  repo.setCompanyPolicy('company-1', { maxShiftHours: 8 });
  currentNow = new Date('2026-12-14T18:00:00Z');
  assert.equal((await capture(app, 'employee-1', punch({
    clientEventId: 'in-9h', kind: 'IN', occurredAt: '2026-12-14T08:00:00Z',
  }))).json().status, 'ACCEPTED');
  assert.equal((await capture(app, 'employee-1', punch({
    clientEventId: 'out-9h', kind: 'OUT', occurredAt: '2026-12-14T17:00:00Z',
  }))).json().status, 'REVIEW');

  // 4. Missing check-out: unclosed IN past maxShiftHours surfaces as REVIEW on read and moves to REVIEW when next shift starts.
  currentNow = new Date('2026-12-15T08:00:00Z');
  const openIn = await capture(app, 'employee-2', punch({
    employeeId: 'employee-2', clientEventId: 'missing-out-in', kind: 'IN', occurredAt: '2026-12-15T06:00:00Z',
  }));
  assert.equal(openIn.json().status, 'ACCEPTED');

  // Advance clock past 8h max shift -> missing check-out appears as REVIEW in /attendance and payroll preview!
  currentNow = new Date('2026-12-15T15:00:00Z');
  const emp2Events = (await read(app, 'employee-2', '/attendance')).json().events;
  assert.equal(emp2Events.length, 1);
  assert.equal(emp2Events[0].clientEventId, 'missing-out-in');
  assert.equal(emp2Events[0].status, 'REVIEW');
  const emp2Preview = (await read(app, 'employee-2', '/payroll/preview?employeeId=employee-2&month=2026-12')).json();
  assert.equal(emp2Preview.workedMinutes, 0);
  assert.ok(emp2Preview.warnings.includes('Missing check-out marked for REVIEW and excluded.'));

  // Next day IN persists the previous missing check-out as REVIEW and starts a fresh ACCEPTED shift.
  currentNow = new Date('2026-12-16T06:30:00Z');
  const nextShiftIn = await capture(app, 'employee-2', punch({
    employeeId: 'employee-2', clientEventId: 'fresh-in', kind: 'IN', occurredAt: '2026-12-16T06:00:00Z',
  }));
  assert.equal(nextShiftIn.json().status, 'ACCEPTED');
  const emp2EventsAfter = (await read(app, 'employee-2', '/attendance')).json().events;
  assert.deepEqual(
    emp2EventsAfter.map((e: { clientEventId: string; status: string }) => [e.clientEventId, e.status]),
    [['missing-out-in', 'REVIEW'], ['fresh-in', 'ACCEPTED']],
  );
});

test('daily payroll preview counts distinct company-timezone worked days and deducts salary advances with role checks', async (t) => {
  const repo = new MemoryRepository();
  repo.setEmployeeForTest({
    id: 'employee-2',
    displayName: 'Synthetic Daily Employee',
    companyId: 'company-1',
    branchId: 'branch-1',
    payPolicy: { kind: 'daily', rate: 40_000 },
  });
  let currentNow = new Date('2026-12-15T20:00:00Z');
  const app = createTestApp(repo, { now: () => currentNow });
  t.after(() => app.close());

  // Two shifts on same Baghdad date (Dec 15) + one overnight shift starting Dec 16 -> 2 distinct days!
  for (const [id, kind, occurredAt] of [
    ['d1-in-1', 'IN', '2026-12-15T05:00:00Z'],  // Dec 15 08:00 Baghdad
    ['d1-out-1', 'OUT', '2026-12-15T09:00:00Z'], // Dec 15 12:00 Baghdad
    ['d1-in-2', 'IN', '2026-12-15T10:00:00Z'],  // Dec 15 13:00 Baghdad
    ['d1-out-2', 'OUT', '2026-12-15T14:00:00Z'], // Dec 15 17:00 Baghdad
  ] as const) {
    assert.equal((await capture(app, 'employee-2', punch({
      employeeId: 'employee-2', clientEventId: id, kind, occurredAt,
    }))).json().status, 'ACCEPTED');
  }
  currentNow = new Date('2026-12-17T06:00:00Z');
  for (const [id, kind, occurredAt] of [
    ['d2-in', 'IN', '2026-12-16T19:00:00Z'],   // Dec 16 22:00 Baghdad
    ['d2-out', 'OUT', '2026-12-17T03:00:00Z'], // Dec 17 06:00 Baghdad (1 overnight shift = 1 day)
  ] as const) {
    assert.equal((await capture(app, 'employee-2', punch({
      employeeId: 'employee-2', clientEventId: id, kind, occurredAt,
    }))).json().status, 'ACCEPTED');
  }

  // Role & tenant checks on salary advances
  const postAdvance = async (actor: string, payload: object) => app.inject({
    method: 'POST', url: api + '/payroll/advances', headers: await headers(app, actor), payload,
  });
  assert.equal((await postAdvance('employee-2', { employeeId: 'employee-2', month: '2026-12', amount: 10_000 })).statusCode, 403);
  assert.equal((await postAdvance('kiosk', { employeeId: 'employee-2', month: '2026-12', amount: 10_000 })).statusCode, 403);
  assert.equal((await postAdvance('admin', { employeeId: 'employee-3', month: '2026-12', amount: 10_000 })).statusCode, 403);
  assert.equal((await postAdvance('admin', { employeeId: 'employee-2', month: '2026-12', amount: 0 })).statusCode, 400);
  assert.equal((await postAdvance('admin', { employeeId: 'employee-2', month: '2026-12', amount: 10_000, note: '   ' })).statusCode, 400);

  const adv1 = await postAdvance('admin', { employeeId: 'employee-2', month: '2026-12', amount: 15_000, note: '  سلفة أولى  ' });
  assert.equal(adv1.statusCode, 201);
  assert.equal(adv1.json().note, 'سلفة أولى');
  const adv2 = await postAdvance('accountant', { employeeId: 'employee-2', month: '2026-12', amount: 10_000, note: null });
  assert.equal(adv2.statusCode, 201);

  assert.equal((await read(app, 'employee-1', '/payroll/advances?employeeId=employee-2&month=2026-12')).statusCode, 403);
  assert.equal((await read(app, 'kiosk', '/payroll/advances?employeeId=employee-2&month=2026-12')).statusCode, 403);
  const listed = (await read(app, 'employee-2', '/payroll/advances?employeeId=employee-2&month=2026-12')).json();
  assert.equal(listed.advances.length, 2);
  assert.equal(listed.totalAmount, 25_000);

  // Daily preview: 2 days * 40,000 = 80,000 base - 25,000 advances = 55,000 total
  const preview = (await read(app, 'employee-2', '/payroll/preview?employeeId=employee-2&month=2026-12')).json();
  assert.deepEqual(preview, {
    employeeId: 'employee-2',
    month: '2026-12',
    timezone: 'Asia/Baghdad',
    previewOnly: true,
    currency: 'IQD',
    policy: 'daily',
    baseAmount: 80_000,
    advancesAmount: 25_000,
    adjustmentsAmount: -25_000,
    totalAmount: 55_000,
    workedMinutes: 960,
    workedDays: 2,
    warnings: [],
  });

  // Excess advance warns transparently
  assert.equal((await postAdvance('admin', { employeeId: 'employee-2', month: '2026-12', amount: 70_000 })).statusCode, 201);
  const overDeducted = (await read(app, 'accountant', '/payroll/preview?employeeId=employee-2&month=2026-12')).json();
  assert.equal(overDeducted.advancesAmount, 95_000);
  assert.equal(overDeducted.adjustmentsAmount, -95_000);
  assert.equal(overDeducted.totalAmount, -15_000);
  assert.ok(overDeducted.warnings.includes('Salary advances exceed base preview amount.'));
});
