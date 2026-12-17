import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp, isLocalOrigin } from '../src/app.ts';
import { assertSyntheticDemo } from '../src/config.ts';
import { createDemoPool } from '../src/postgres.ts';
import { MemoryRepository } from '../src/repository.ts';
import { api, capture, headers, punch, read } from './helpers.ts';

test('health and loopback transport guard, including browser preflight', async (t) => {
  const app = createApp(new MemoryRepository());
  t.after(() => app.close());
  assert.deepEqual((await app.inject('/health')).json(), { status: 'ok' });
  const origin = 'http://localhost:5173';
  const preflight = await app.inject({
    method: 'OPTIONS', url: api + '/attendance/events',
    headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-dawam-demo-actor,content-type' },
  });
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], origin);
  const allowed = await app.inject({ url: api + '/demo/bootstrap', headers: { ...headers('admin'), origin } });
  assert.equal(allowed.headers['access-control-allow-origin'], origin);
  assert.equal(allowed.headers['cache-control'], 'no-store');
  const hostile = await app.inject({ url: '/health', headers: { origin: 'http://unapproved.invalid' } });
  assert.equal(hostile.statusCode, 403);
  assert.equal(hostile.json().error.code, 'ORIGIN_DENIED');
  assert.equal(hostile.headers['access-control-allow-origin'], undefined);
  assert.equal((await app.inject({ url: '/health', headers: { host: 'unapproved.invalid' } })).statusCode, 403);
  assert.equal(isLocalOrigin('http://localhost:5173/path'), false);
  assert.equal(isLocalOrigin('http://localhost:5173'), true);
});

test('startup configuration requires explicit local synthetic mode', () => {
  assert.throws(() => assertSyntheticDemo({}), /DAWAM_DEMO/);
  assert.throws(() => assertSyntheticDemo({ DAWAM_DEMO: 'synthetic', NODE_ENV: 'production' }), /non-production/);
  assert.doesNotThrow(() => assertSyntheticDemo({ DAWAM_DEMO: 'synthetic' }));
  assert.throws(() => createDemoPool('postgresql://unapproved.invalid/dawam_demo'), /loopback/);
  assert.throws(() => createDemoPool('postgresql://localhost/other'), /dedicated/);
  assert.throws(() => createDemoPool('postgresql://localhost/dawam_demo?host=unapproved.invalid'), /options/);
});

test('bootstrap rejects unknown actors and only exposes scoped demo fields', async (t) => {
  const app = createApp(new MemoryRepository());
  t.after(() => app.close());
  for (const actor of ['unknown', 'employee-3', 'constructor']) {
    const result = await read(app, actor, '/demo/bootstrap');
    assert.equal(result.statusCode, 401);
    assert.equal(result.json().error.code, 'UNKNOWN_ACTOR');
  }
  assert.equal((await app.inject(api + '/demo/bootstrap')).statusCode, 401);
  const admin = (await read(app, 'admin', '/demo/bootstrap')).json();
  assert.deepEqual(admin.actor, { id: 'admin', role: 'admin', companyId: 'company-1' });
  assert.equal(admin.branch.id, 'branch-1');
  assert.deepEqual(admin.employees.map((employee: { id: string }) => employee.id), ['employee-1', 'employee-2']);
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
  const app = createApp(repo);
  t.after(() => app.close());
  const outsideBranch = { ...other, id: 'employee-4', companyId: 'company-1' };
  const listEmployees = repo.listEmployees.bind(repo);
  repo.listEmployees = async (companyId) => {
    const result = await listEmployees(companyId);
    return companyId === 'company-1' ? [...result, outsideBranch] : result;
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
  const app = createApp(new MemoryRepository());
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
  const app = createApp(new MemoryRepository());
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
  assert.equal((await capture(app, 'employee-2', punch({ employeeId: 'employee-2' }))).statusCode, 409);
  assert.equal((await read(app, 'admin', '/attendance')).json().events.length, 1);
});

test('input validation rejects malformed requests, timestamps, and payroll months', async (t) => {
  const app = createApp(new MemoryRepository());
  t.after(() => app.close());
  const submit = (payload: object | string) => app.inject({
    method: 'POST', url: api + '/attendance/events',
    headers: { ...headers('employee-1'), 'content-type': 'application/json' }, payload,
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
  const app = createApp(new MemoryRepository());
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
    employeeId: 'employee-1', month: '2026-12', currency: 'IQD', policy: 'monthly',
    baseAmount: 750_000, adjustmentsAmount: 0, totalAmount: 750_000, workedMinutes: 480,
    warnings: ['Attendance events marked REVIEW were excluded.'],
  });
});

test('hourly payroll clips cross-month pairs, excludes open punches, and rounds whole IQD', async (t) => {
  const app = createApp(new MemoryRepository());
  t.after(() => app.close());
  for (const [id, kind, occurredAt] of [
    ['in-dec', 'IN', '2026-12-31T23:59:00Z'],
    ['out-jan', 'OUT', '2027-01-01T00:30:30Z'],
    ['open-jan', 'IN', '2027-01-01T23:00:00Z'],
  ] as const) {
    const result = await capture(app, 'employee-2', punch({ clientEventId: id, employeeId: 'employee-2', kind, occurredAt }));
    assert.equal(result.json().status, 'ACCEPTED');
  }
  const preview = '/payroll/preview?employeeId=employee-2&month=';
  const december = (await read(app, 'accountant', preview + '2026-12')).json();
  assert.deepEqual([december.workedMinutes, december.baseAmount, december.totalAmount, december.warnings], [1, 75, 75, []]);
  const january = (await read(app, 'accountant', preview + '2027-01')).json();
  assert.deepEqual(january, {
    employeeId: 'employee-2', month: '2027-01', currency: 'IQD', policy: 'hourly',
    baseAmount: 2251, adjustmentsAmount: 0, totalAmount: 2251, workedMinutes: 30,
    warnings: ['An open check-in was excluded.'],
  });
});
