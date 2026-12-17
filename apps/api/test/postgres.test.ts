import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { createDemoPool, migrateDemoDatabase, PostgresRepository } from '../src/postgres.ts';
import { capture, punch, read } from './helpers.ts';

const url = process.env.DAWAM_TEST_DATABASE_URL;

test('PostgreSQL migration, concurrent capture, tenant constraints, and persistence', { skip: !url }, async (t) => {
  const pool = createDemoPool(url, true);
  const secondPool = createDemoPool(url, true);
  const repository = new PostgresRepository(pool);
  const secondRepository = new PostgresRepository(secondPool);
  const app = createApp(repository);
  const secondApp = createApp(secondRepository);
  t.after(async () => {
    await Promise.all([app.close(), secondApp.close()]);
    await Promise.all([pool.end(), secondPool.end()]);
  });

  await migrateDemoDatabase(pool);
  await migrateDemoDatabase(secondPool);
  const count = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM dawam_demo.attendance_events');
  assert.equal(count.rows[0]?.count, 0, 'Point the integration test at a fresh, disposable synthetic database.');
  assert.equal((await repository.listEmployees('company-1')).length, 2);
  const other = (await repository.listEmployees('company-2'))[0]!;
  assert.equal(other.id, 'employee-3');

  const input = punch({ occurredAt: '2026-12-10T22:00:00.01Z' });
  const [first, retry] = await Promise.all([
    capture(app, 'employee-1', input),
    capture(secondApp, 'employee-1', input),
  ]);
  assert.equal(first.statusCode, 200);
  assert.equal(retry.statusCode, 200);
  assert.deepEqual(first.json(), retry.json());
  assert.equal(first.json().occurredAt, input.occurredAt);
  assert.equal((await capture(secondApp, 'employee-1', { ...input, kind: 'OUT' })).statusCode, 409);

  const otherEvent = await secondRepository.capture(other, { ...input, employeeId: other.id }, new Date('2026-12-10T22:00:01Z'));
  assert.notEqual(otherEvent.id, first.json().id);
  assert.deepEqual(await repository.listEvents('company-2'), [otherEvent]);
  assert.deepEqual((await read(secondApp, 'admin', '/attendance')).json(), { events: [first.json()] });
  assert.equal((await read(app, 'admin', '/payroll/preview?employeeId=employee-3&month=2026-12')).statusCode, 403);
  assert.equal((await capture(app, 'kiosk', punch({ employeeId: 'employee-3', source: 'KIOSK' }))).statusCode, 403);

  const [out, duplicate] = await Promise.all([
    capture(secondApp, 'employee-1', punch({ clientEventId: 'out', kind: 'OUT', occurredAt: '2026-12-11T06:00:00Z' })),
    capture(app, 'employee-1', punch({ clientEventId: 'duplicate-in', occurredAt: '2026-12-10T23:00:00Z' })),
  ]);
  assert.equal(out.json().status, 'ACCEPTED');
  assert.equal(duplicate.json().status, 'REVIEW');
  const payroll = (await read(secondApp, 'employee-1', '/payroll/preview?employeeId=employee-1&month=2026-12')).json();
  assert.equal(payroll.workedMinutes, 479);
  assert.equal(payroll.totalAmount, 750_000);
  assert.equal(payroll.warnings.length, 1);

  const foreignKeyProbe =
    'INSERT INTO dawam_demo.attendance_events ' +
    '(id, company_id, branch_id, employee_id, client_event_id, kind, occurred_at, occurred_at_input, source, verification, status, received_at) ' +
    'SELECT $1, $2, $3, employee_id, $4, kind, occurred_at, occurred_at_input, source, verification, status, received_at ' +
    'FROM dawam_demo.attendance_events WHERE id = $5';
  await assert.rejects(pool.query(foreignKeyProbe, [
    '00000000-0000-4000-8000-000000000010', 'company-2', 'branch-2', 'foreign-key-probe', first.json().id,
  ]), { code: '23503' });
  await assert.rejects(pool.query(foreignKeyProbe, [
    '00000000-0000-4000-8000-000000000011', 'company-1', 'branch-1', input.clientEventId, first.json().id,
  ]), { code: '23505' });
});
