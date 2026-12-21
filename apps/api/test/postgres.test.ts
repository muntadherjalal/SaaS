import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { createApp } from '../src/app.ts';
import { findSeedAccount } from '../src/fixtures.ts';
import { PostgresHrRepository } from '../src/hr/postgres.ts';
import { hashPassword } from '../src/password.ts';
import {
  applyDemoMigrations, assertDemoDatabase, assertRuntimeSchema, createDemoPool, migrateDemoDatabase,
  PostgresAuthRepository, PostgresRepository, transaction,
} from '../src/postgres.ts';
import { testPassword } from './auth-memory.ts';
import { api, attemptLogin, capture, host, hrHeaders, origin, punch, read, signIn } from './helpers.ts';

const url = process.env.DAWAM_TEST_DATABASE_URL;

test('PostgreSQL migration, concurrent capture, tenant constraints, and persistence', { skip: !url }, async (t) => {
  const pool = createDemoPool(url, true);
  const secondPool = createDemoPool(url, true);
  const repository = new PostgresRepository(pool);
  const secondRepository = new PostgresRepository(secondPool);
  const auth = new PostgresAuthRepository(pool);
  let testNow = new Date('2026-12-11T07:00:00Z');
  const clock = () => testNow;
  const app = createApp(repository, auth, { hr: new PostgresHrRepository(pool), now: clock });
  const secondAuth = new PostgresAuthRepository(secondPool);
  const secondApp = createApp(secondRepository, secondAuth, { hr: new PostgresHrRepository(secondPool), now: clock });
  t.after(async () => {
    await Promise.all([app.close(), secondApp.close()]);
    await Promise.all([pool.end(), secondPool.end()]);
  });

  await assertDemoDatabase(pool);
  await assertFreshDatabase(pool);
  await assert.rejects(assertRuntimeSchema(pool), { code: '42P01' });
  await t.test('fresh migration, readiness, and exact database identity', async () => {
    const otherName = new URL(url!);
    otherName.pathname += 'mismatch';
    const mismatchedPool = createDemoPool(otherName.toString(), true);
    try {
      await transaction(pool, async (client) => {
        await assert.rejects(applyDemoMigrations(mismatchedPool, client), /configured V4 database/);
      });
    } finally {
      await mismatchedPool.end();
    }
    await rollBackProbe(pool, async (client) => {
      await applyDemoMigrations(pool, client);
      const { rows } = await client.query(
        'SELECT id, display_name, preferred_locale, accent, timezone, max_shift_hours, version FROM dawam_demo.companies ORDER BY id',
      );
      assert.deepEqual(rows, [
        { id: 'company-1', display_name: 'Synthetic Company 1', preferred_locale: 'ar', accent: 'blue', timezone: 'Asia/Baghdad', max_shift_hours: 16, version: 1 },
        { id: 'company-2', display_name: 'Synthetic Company 2', preferred_locale: 'ar', accent: 'blue', timezone: 'Asia/Baghdad', max_shift_hours: 16, version: 1 },
      ]);
      await client.query('SAVEPOINT schema_probe');
      await client.query('ALTER TABLE dawam_demo.attendance_events DROP CONSTRAINT attendance_employee_client_event');
      await assert.rejects(assertRuntimeSchema(pool, client), /attendance schema is incomplete/);
      await client.query('ROLLBACK TO SAVEPOINT schema_probe');
      await client.query('ALTER TABLE dawam_demo.employees DROP CONSTRAINT hr_employee_department');
      await assert.rejects(assertRuntimeSchema(pool, client), /Core HR or attendance schema is incomplete/);
    });
    await assertFreshDatabase(pool);
  });

  for (const file of ['001_demo.sql', '002_auth.sql']) {
    await pool.query(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  await assert.rejects(assertRuntimeSchema(pool), { code: '42P01' });
  await pool.query("INSERT INTO dawam_demo.companies (id) VALUES ('company-2')");
  await pool.query(
    "INSERT INTO dawam_demo.branches (company_id, id, name) VALUES ('company-2', 'branch-2', 'Existing Branch 2')",
  );
  await pool.query(
    'INSERT INTO dawam_demo.employees (company_id, id, branch_id, display_name, pay_policy, pay_rate) ' +
    "VALUES ('company-2', 'employee-3', 'branch-2', 'Existing Employee 3', 'hourly', 4123)",
  );
  const oldEmployee = (await repository.listEmployees('company-2'))[0]!;
  const legacy = await repository.capture(oldEmployee, punch({
    employeeId: oldEmployee.id, clientEventId: 'pre-002', kind: 'OUT',
  }), new Date('2026-12-10T22:00:01Z'));

  assert.equal(await auth.insertAccount(findSeedAccount('admin-2')!, await hashPassword(testPassword)), true);
  const preMigrationSession = await signIn(app, 'admin-2');
  const sessionBefore = await pool.query(
    "SELECT * FROM dawam_demo.auth_sessions WHERE username = 'admin-2'",
  );
  await t.test('normalized legacy name collision rolls back migration and preserves rows', async () => {
    await assert.rejects(transaction(pool, async (client) => {
      await client.query(
        "INSERT INTO dawam_demo.branches (company_id, id, name) VALUES ('company-2', 'collision', '  existing branch 2  ')",
      );
      await applyDemoMigrations(pool, client);
    }), { code: '23505', message: 'Existing organization names collide within a tenant.' });
    await assert.rejects(assertRuntimeSchema(pool), { code: '42P01' });
    assert.deepEqual((await pool.query('SELECT name FROM dawam_demo.branches')).rows, [{ name: 'Existing Branch 2' }]);
  });

  await Promise.all([migrateDemoDatabase(pool), migrateDemoDatabase(secondPool)]);
  await assertRuntimeSchema(pool);
  assert.deepEqual(await repository.listEvents('company-2'), [legacy]);
  assert.deepEqual(await repository.listEmployees('company-2'), [oldEmployee]);
  assert.deepEqual((await pool.query("SELECT * FROM dawam_demo.auth_sessions WHERE username = 'admin-2'")).rows, sessionBefore.rows);
  const migratedSession = await secondApp.inject({ url: api + '/auth/me', headers: { host, cookie: preMigrationSession.cookie } });
  assert.equal(migratedSession.statusCode, 200);
  assert.equal(migratedSession.json().csrfToken, preMigrationSession.csrf);
  await assertAccountConstraints(pool, auth);
  await migrateDemoDatabase(secondPool);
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
  assert.deepEqual((await repository.listEvents('company-2')).map((event) => event.id).sort(), [legacy.id, otherEvent.id].sort());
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
  const me = (target: typeof app, cookie: string) =>
    target.inject({ url: api + '/auth/me', headers: { host, cookie } });
  const firstSession = await signIn(app, 'admin-2');
  const independent = await signIn(secondApp, 'admin-2');
  await assertSessionStorage(pool, firstSession);
  const replacement = await signIn(secondApp, 'admin-2', firstSession.cookie);
  assert.equal((await me(app, firstSession.cookie)).statusCode, 401);
  assert.equal((await me(app, independent.cookie)).statusCode, 200);

  await pool.query("UPDATE dawam_demo.auth_accounts SET role = 'accountant' WHERE username = 'admin-2'");
  assert.equal((await me(app, replacement.cookie)).json().actor.role, 'accountant');
  const credentials = (await auth.findCredentials('admin-2'))!;
  const disabling = await pool.connect();
  try {
    await disabling.query('BEGIN');
    await disabling.query("UPDATE dawam_demo.auth_accounts SET enabled = false WHERE username = 'admin-2'");
    const issuance = secondAuth.issueSession(credentials, { digest: randomBytes(32), nonce: randomBytes(32), previous: undefined });
    await disabling.query('COMMIT');
    assert.equal(await issuance, undefined);
  } finally {
    disabling.release();
  }
  assert.equal((await attemptLogin(app, 'admin-2')).statusCode, 401);
  await pool.query("UPDATE dawam_demo.auth_accounts SET enabled = true WHERE username = 'admin-2'");
  for (const cookie of [independent.cookie, replacement.cookie]) assert.equal((await me(secondApp, cookie)).statusCode, 401);

  const reenabled = await signIn(app, 'admin-2');
  assert.equal((await me(secondApp, reenabled.cookie)).statusCode, 200);
  const rollingBack = await pool.connect();
  try {
    await rollingBack.query('BEGIN');
    await rollingBack.query("UPDATE dawam_demo.auth_accounts SET enabled = false WHERE username = 'admin-2'");
    await rollingBack.query('ROLLBACK');
  } finally {
    rollingBack.release();
  }
  assert.equal((await me(secondApp, reenabled.cookie)).statusCode, 200);
  await pool.query(
    "UPDATE dawam_demo.auth_sessions SET created_at = now() - interval '31 minutes', " +
    "last_seen_at = now() - interval '30 minutes', expires_at = now() + interval '7 hours 29 minutes' " +
    "WHERE username = 'admin-2'",
  );
  assert.equal((await me(secondApp, reenabled.cookie)).statusCode, 401);
  const absolute = await signIn(app, 'admin-2');
  await pool.query(
    "UPDATE dawam_demo.auth_sessions SET created_at = now() - interval '8 hours', " +
    "last_seen_at = now() - interval '1 second', expires_at = now() WHERE username = 'admin-2'",
  );
  assert.equal((await me(secondApp, absolute.cookie)).statusCode, 401);

  const active = await signIn(app, 'employee-3');
  const restartPool = createDemoPool(url, true);
  const restarted = createApp(new PostgresRepository(restartPool), new PostgresAuthRepository(restartPool), {
    hr: new PostgresHrRepository(restartPool),
    now: clock,
  });
  t.after(async () => { await restarted.close(); await restartPool.end(); });
  const resumed = await me(restarted, active.cookie);
  assert.equal(resumed.statusCode, 200);
  assert.equal(resumed.json().csrfToken, active.csrf);
  assert.equal((await read(restarted, 'admin-2', '/attendance')).json().events.length, 2);
  assert.equal((await app.inject({
    method: 'POST', url: api + '/auth/logout',
    headers: { host, origin, cookie: active.cookie, 'x-dawam-csrf': active.csrf },
  })).statusCode, 204);
  assert.equal((await me(restarted, active.cookie)).statusCode, 401);

  await t.test('attendance migration keeps employee-local retries across reruns and bounds history and payroll reads', async () => {
    const shared = await capture(secondApp, 'employee-2', { ...input, employeeId: 'employee-2' });
    assert.equal(shared.statusCode, 200);
    assert.notEqual(shared.json().id, first.json().id);
    await migrateDemoDatabase(pool);
    assert.deepEqual((await capture(app, 'employee-1', input)).json(), first.json());
    assert.deepEqual((await capture(app, 'employee-2', { ...input, employeeId: 'employee-2' })).json(), shared.json());
    const december = '/payroll/preview?employeeId=employee-1&month=2026-12';
    const previous = (await read(app, 'admin', december)).json();
    try {
      await pool.query(
        'INSERT INTO dawam_demo.attendance_events ' +
        '(id, company_id, branch_id, employee_id, client_event_id, kind, occurred_at, occurred_at_input, source, verification, status, received_at) ' +
        "SELECT gen_random_uuid(), 'company-1', 'branch-1', 'employee-1', 'bounded-' || n, 'IN', " +
        "stamp::timestamptz, stamp, 'PHONE', 'DEMO_QR', 'REVIEW', now() " +
        "FROM generate_series(1, 5002) n CROSS JOIN LATERAL (SELECT CASE WHEN n <= 5001 " +
        "THEN '2026-12-20T00:00:00Z' ELSE '2027-01-20T00:00:00Z' END AS stamp) v",
      );
      const recent = (await read(app, 'employee-1', '/attendance')).json().events;
      assert.equal(recent.length, 500);
      assert.equal(recent.at(-1).clientEventId, 'bounded-5002');
      const limited = await read(app, 'admin', december);
      assert.equal(limited.statusCode, 422);
      assert.equal(limited.json().error.code, 'PAYROLL_EVENT_LIMIT');
      assert.equal((await read(app, 'admin', '/payroll/preview?employeeId=employee-1&month=2027-01')).statusCode, 200);
    } finally {
      await pool.query("DELETE FROM dawam_demo.attendance_events WHERE client_event_id LIKE 'bounded-%'");
    }
    assert.deepEqual((await read(app, 'admin', december)).json(), previous);
  });

  await t.test('HR mutation rechecks enabled admin authority within its transaction', async () => {
    const repository = new PostgresHrRepository(secondPool);
    const actor = { companyId: 'company-1', id: 'admin' };
    const before = await repository.getCompany(actor.companyId);
    await assert.rejects(repository.updateCompany({ ...actor, id: 'accountant' }, before), { code: 'FORBIDDEN' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("UPDATE dawam_demo.auth_accounts SET enabled = false WHERE username = 'admin'");
      const rejected = assert.rejects(
        repository.updateCompany(actor, { ...before, displayName: 'Disallowed synthetic edit' }), { code: 'FORBIDDEN' },
      );
      await client.query('COMMIT');
      await rejected;
      assert.deepEqual(await repository.getCompany(actor.companyId), before);
    } finally {
      client.release();
      await pool.query("UPDATE dawam_demo.auth_accounts SET enabled = true WHERE username = 'admin'");
    }
  });

  await t.test('Core HR tenant scope, version checks, audit, and migration rerun', async () => {
    await pool.query("UPDATE dawam_demo.auth_accounts SET role = 'admin' WHERE username = 'admin-2'");
    await assertHrRepository(pool, secondPool);
  });
  await t.test('Core HR HTTP uses PostgreSQL for bound reads, tenant writes, and atomic versioned audit', async () => {
    await assertHrHttp(pool, app, secondApp);
  });

  await t.test('MVP-003 PostgreSQL policies, daily payroll, and salary advances', async () => {
    const adminSession = await signIn(app, 'admin');
    const admin = hrHeaders(adminSession);
    const companyBefore = (await app.inject({ url: api + '/hr/company', headers: admin })).json();
    assert.equal(companyBefore.timezone, 'Asia/Baghdad');
    assert.equal(companyBefore.maxShiftHours, 16);

    const updatedCompany = await app.inject({
      method: 'POST',
      url: api + '/hr/company/update',
      headers: admin,
      payload: {
        displayName: companyBefore.displayName,
        preferredLocale: companyBefore.preferredLocale,
        accent: companyBefore.accent,
        timezone: 'Asia/Baghdad',
        maxShiftHours: 10,
        version: companyBefore.version,
      },
    });
    assert.equal(updatedCompany.statusCode, 200);
    assert.equal(updatedCompany.json().maxShiftHours, 10);

    // Set employee-2 to daily policy in DB and record an accepted shift + a >10h REVIEW shift + an >24h offline punch
    await pool.query(
      "UPDATE dawam_demo.employees SET pay_policy = 'daily', pay_rate = 35000 WHERE company_id = 'company-1' AND id = 'employee-2'",
    );
    testNow = new Date('2026-12-18T18:00:00Z');
    assert.equal((await capture(app, 'employee-2', punch({
      employeeId: 'employee-2', clientEventId: 'pg-daily-in', kind: 'IN', occurredAt: '2026-12-18T06:00:00Z',
    }))).json().status, 'ACCEPTED');
    assert.equal((await capture(app, 'employee-2', punch({
      employeeId: 'employee-2', clientEventId: 'pg-daily-out', kind: 'OUT', occurredAt: '2026-12-18T14:00:00Z',
    }))).json().status, 'ACCEPTED');
    assert.equal((await capture(app, 'employee-2', punch({
      employeeId: 'employee-2', clientEventId: 'pg-offline-25h', kind: 'IN', occurredAt: '2026-12-17T16:00:00Z',
    }))).json().status, 'REVIEW');

    const createdAdvance = await app.inject({
      method: 'POST',
      url: api + '/payroll/advances',
      headers: admin,
      payload: { employeeId: 'employee-2', month: '2026-12', amount: 12_000, note: 'سلفة ميدانية' },
    });
    assert.equal(createdAdvance.statusCode, 201);
    assert.equal(createdAdvance.json().amount, 12_000);

    const dailyPreviewResponse = await app.inject({
      url: api + '/payroll/preview?employeeId=employee-2&month=2026-12',
      headers: admin,
    });
    assert.equal(dailyPreviewResponse.statusCode, 200);
    const dailyPreview = dailyPreviewResponse.json();
    assert.equal(dailyPreview.previewOnly, true);
    assert.equal(dailyPreview.timezone, 'Asia/Baghdad');
    assert.equal(dailyPreview.policy, 'daily');
    assert.equal(dailyPreview.workedDays, 1);
    assert.equal(dailyPreview.baseAmount, 35_000);
    assert.equal(dailyPreview.advancesAmount, 12_000);
    assert.equal(dailyPreview.adjustmentsAmount, -12_000);
    assert.equal(dailyPreview.totalAmount, 23_000);
  });
});

async function assertFreshDatabase(pool: Pool): Promise<void> {
  const fresh = await pool.query<{ fresh: boolean }>("SELECT to_regnamespace('dawam_demo') IS NULL AS fresh");
  assert.equal(fresh.rows[0]?.fresh, true, 'Point the integration test at a fresh, disposable synthetic database.');
}

async function rollBackProbe(pool: Pool, run: Parameters<typeof transaction<void>>[1]): Promise<void> {
  const finished = new Error('Rollback of the successful verification transaction.');
  await assert.rejects(transaction(pool, async (client) => {
    await run(client);
    throw finished;
  }), (error) => error === finished);
}

async function assertHrRepository(pool: Pool, secondPool: Pool): Promise<void> {
  const hr = new PostgresHrRepository(pool);
  const otherConnection = new PostgresHrRepository(secondPool);
  const admin = { companyId: 'company-1', id: 'admin' };
  const otherAdmin = { companyId: 'company-2', id: 'admin-2' };
  const page = { page: 1, pageSize: 25 };
  const missing = { statusCode: 404, code: 'RESOURCE_NOT_FOUND', message: 'The requested resource was not found.' };
  assert.deepEqual(await hr.getCompany(otherAdmin.companyId), {
    id: 'company-2', displayName: 'Synthetic Company 2', preferredLocale: 'ar', accent: 'blue',
    timezone: 'Asia/Baghdad', maxShiftHours: 16, version: 1,
  });
  const changes = { displayName: 'شركة تجريبية', preferredLocale: 'en', accent: 'teal', version: 1 } as const;
  await assert.rejects(hr.updateCompany({ ...admin, id: otherAdmin.id }, changes), { code: 'FORBIDDEN' });
  const company = await hr.updateCompany(admin, changes);
  assert.deepEqual(company, {
    id: admin.companyId, ...changes, timezone: 'Asia/Baghdad', maxShiftHours: 16, version: 2,
  });
  assert.deepEqual(await hr.updateCompany(admin, { ...changes, version: 2 }), company);
  await assert.rejects(hr.updateCompany(admin, changes), { code: 'VERSION_CONFLICT' });

  const sameId = '00000000-0000-4000-8000-000000000020';
  const branch = await hr.createOrganization(admin, 'branch', { id: sameId, name: 'Shared' });
  const same = await hr.createOrganization(otherAdmin, 'branch', { id: sameId, name: 'Shared' });
  assert.deepEqual(same, branch);
  await assert.rejects(hr.createOrganization(admin, 'branch', branch), { code: 'ID_CONFLICT' });
  await assert.rejects(hr.createOrganization(admin, 'branch', {
    id: '00000000-0000-4000-8000-000000000021', name: '  sHaReD  ',
  }), { code: 'NAME_CONFLICT' });
  const renameResults = await Promise.allSettled([
    hr.updateOrganization(admin, 'branch', sameId, { name: 'Renamed A', version: 1 }),
    otherConnection.updateOrganization(admin, 'branch', sameId, { name: 'Renamed B', version: 1 }),
  ]);
  const renamed = renameResults.find((result) => result.status === 'fulfilled');
  assert.equal(renamed?.value.version, 2);
  const stale = renameResults.find((result) => result.status === 'rejected');
  assert.equal(stale?.reason.code, 'VERSION_CONFLICT');
  assert.deepEqual(await hr.getOrganization(otherAdmin.companyId, 'branch', sameId), same);
  await assert.rejects(hr.getOrganization(admin.companyId, 'branch', 'branch-2'), missing);

  await pool.query(
    "UPDATE dawam_demo.branches SET version = 2147483647 WHERE company_id = 'company-1' AND id = 'alternate-branch'",
  );
  const capped = await hr.getOrganization(admin.companyId, 'branch', 'alternate-branch');
  assert.deepEqual(await hr.updateOrganization(admin, 'branch', capped.id, capped), capped);
  await assert.rejects(hr.updateOrganization(admin, 'branch', capped.id, {
    name: 'Too Many Versions', version: capped.version,
  }), { code: 'VERSION_CONFLICT' });

  const races = await Promise.allSettled([
    hr.createOrganization(admin, 'department', { id: '00000000-0000-4000-8000-000000000030', name: 'Human % Ops' }),
    otherConnection.createOrganization(admin, 'department', { id: '00000000-0000-4000-8000-000000000031', name: 'human % ops' }),
  ]);
  const department = races.find((result) => result.status === 'fulfilled')?.value;
  assert.ok(department);
  assert.equal(races.find((result) => result.status === 'rejected')?.reason.code, 'NAME_CONFLICT');
  const foreign = await hr.createOrganization(otherAdmin, 'department', {
    id: '00000000-0000-4000-8000-000000000032', name: 'Human % Ops',
  });
  assert.deepEqual(await hr.listOrganization(admin.companyId, 'department', { ...page, q: ' % ', page: 2 }), {
    items: [], total: 1, page: 2, pageSize: 25,
  });
  assert.deepEqual(await hr.listOrganization(admin.companyId, 'department', { ...page, q: '_' }), { ...page, items: [], total: 0 });
  await assert.rejects(hr.updateOrganization(admin, 'department', foreign.id, { name: 'Denied', version: 1 }), missing);

  const employee = await hr.getEmployee(admin.companyId, 'employee-1');
  assert.deepEqual(employee, {
    id: 'employee-1', displayName: 'Synthetic Employee 1', branchId: 'branch-1',
    departmentId: null, jobTitle: null, version: 1,
  });
  await assert.rejects(hr.getEmployee(admin.companyId, 'employee-3'), missing);
  const profile = { displayName: 'موظف تجريبي', jobTitle: 'Ops_Lead', departmentId: department.id, version: 1 };
  await assert.rejects(hr.updateEmployee(admin, employee.id, { ...profile, departmentId: foreign.id }), missing);
  await assert.rejects(hr.updateEmployee(admin, employee.id, { ...profile, departmentId: 'missing-department' }), missing);
  await assert.rejects(pool.query(
    "UPDATE dawam_demo.employees SET department_id = $1 WHERE company_id = 'company-1' AND id = 'employee-1'",
    [foreign.id],
  ), { code: '23503', constraint: 'hr_employee_department' });
  for (const query of [{ branchId: 'branch-2' }, { departmentId: foreign.id }, { departmentId: 'missing-department' }]) {
    await assert.rejects(hr.listEmployees(admin.companyId, { ...page, ...query }), missing);
  }
  const assigned = await hr.updateEmployee(admin, employee.id, profile);
  assert.deepEqual(assigned, { ...employee, ...profile, version: 2 });
  assert.deepEqual(await hr.listEmployees(admin.companyId, { ...page, q: 'OPS_', branchId: 'branch-1', departmentId: department.id }),
    { ...page, items: [assigned], total: 1 });
  assert.deepEqual(await hr.listEmployees(admin.companyId, { ...page, q: '%' }), { ...page, items: [], total: 0 });
  assert.deepEqual(await hr.listEmployees(admin.companyId, { ...page, q: 'موظف' }), { ...page, items: [assigned], total: 1 });
  assert.deepEqual(await hr.updateEmployee(admin, employee.id, assigned), assigned);
  await assert.rejects(hr.updateEmployee(admin, employee.id, profile), { code: 'VERSION_CONFLICT' });

  const auditProbe = 'INSERT INTO dawam_demo.hr_audit ' +
    '(company_id, actor_username, entity_type, entity_id, action, resulting_version, changed_fields) ' +
    "VALUES ('company-1', $1, 'employee', 'employee-1', 'update', 3, $2)";
  await assert.rejects(pool.query(auditProbe, ['admin-2', ['departmentId']]), { code: '23503', constraint: 'hr_audit_actor' });
  for (const fields of [[], ['payRate'], ['departmentId', 'departmentId'], [null]]) {
    await assert.rejects(pool.query(auditProbe, ['admin', fields]), { code: '23514', constraint: 'hr_audit_fields' });
  }
  await pool.query(auditProbe, ['admin', ['departmentId']]);
  await assert.rejects(hr.updateEmployee(admin, employee.id, { ...assigned, departmentId: null }), {
    code: '23505', constraint: 'hr_audit_entity_version',
  });
  assert.deepEqual(await hr.getEmployee(admin.companyId, employee.id), assigned);
  await pool.query(
    "DELETE FROM dawam_demo.hr_audit WHERE company_id = 'company-1' AND entity_type = 'employee' " +
    "AND entity_id = 'employee-1' AND resulting_version = 3",
  );
  const cleared = await hr.updateEmployee(admin, employee.id, { ...assigned, departmentId: null, jobTitle: null });
  assert.deepEqual(cleared, { ...assigned, departmentId: null, jobTitle: null, version: 3 });
  const auditRows = () => pool.query(
    'SELECT company_id, actor_username, entity_type, entity_id, action, resulting_version, changed_fields ' +
    'FROM dawam_demo.hr_audit ORDER BY company_id, entity_type, entity_id, resulting_version',
  );
  const { rows: auditBefore } = await auditRows();
  assert.equal(auditBefore.length, 8);
  assert.deepEqual(auditBefore.filter((row) => row.entity_type === 'employee').map((row) => ({
    actor: row.actor_username, action: row.action, version: row.resulting_version, fields: row.changed_fields,
  })), [
    { actor: 'admin', action: 'update', version: 2, fields: ['displayName', 'departmentId', 'jobTitle'] },
    { actor: 'admin', action: 'update', version: 3, fields: ['departmentId', 'jobTitle'] },
  ]);
  await migrateDemoDatabase(secondPool);
  assert.deepEqual(await otherConnection.getCompany(admin.companyId), company);
  assert.deepEqual(await otherConnection.getOrganization(admin.companyId, 'branch', sameId), renamed?.value);
  assert.deepEqual(await otherConnection.getOrganization(otherAdmin.companyId, 'branch', 'branch-2'), {
    id: 'branch-2', name: 'Existing Branch 2', version: 1,
  });
  assert.deepEqual(await otherConnection.getEmployee(admin.companyId, employee.id), cleared);
  assert.deepEqual((await auditRows()).rows, auditBefore);
  const { rows: [pay] } = await pool.query(
    "SELECT pay_policy, pay_rate FROM dawam_demo.employees WHERE company_id = 'company-1' AND id = 'employee-1'",
  );
  assert.deepEqual(pay, { pay_policy: 'monthly', pay_rate: 750_000 });
  const { rows: [counts] } = await pool.query(
    'SELECT (SELECT count(*)::integer FROM dawam_demo.employees) AS employees, ' +
    '(SELECT count(*)::integer FROM dawam_demo.auth_accounts) AS accounts',
  );
  assert.deepEqual(counts, { employees: 3, accounts: 7 });
}

async function assertHrHttp(pool: Pool, app: ReturnType<typeof createApp>, secondApp: ReturnType<typeof createApp>): Promise<void> {
  const prefix = api + '/hr';
  const adminSession = await signIn(app, 'admin');
  const otherSession = await signIn(secondApp, 'admin-2');
  const admin = hrHeaders(adminSession);
  const other = hrHeaders(otherSession);
  const employee = hrHeaders(await signIn(app, 'employee-3'));
  const accountant = hrHeaders(await signIn(app, 'accountant'));
  const get = (path: string, headers = admin) => app.inject({ url: prefix + path, headers });
  const write = (path: string, payload: object, target = app) =>
    target.inject({ method: 'POST', url: prefix + path, headers: admin, payload });

  const digest = createHash('sha256').update(Buffer.from(otherSession.cookie.split('=')[1]!, 'base64url')).digest();
  const sessionClock = () => pool.query<{ last_seen_at: Date }>(
    'SELECT last_seen_at FROM dawam_demo.auth_sessions WHERE token_digest = $1', [digest],
  );
  const clockBefore = (await sessionClock()).rows[0]!.last_seen_at;
  const invalidProof = await get('/company', { ...other, 'x-dawam-csrf': adminSession.csrf });
  assert.equal(invalidProof.statusCode, 403);
  assert.equal(invalidProof.json().error.code, 'CSRF_INVALID');
  assert.deepEqual((await sessionClock()).rows[0]!.last_seen_at, clockBefore);
  const contextChanged = await get('/company', { ...other, 'x-dawam-hr-context': admin['x-dawam-hr-context'] });
  assert.equal(contextChanged.statusCode, 409);
  assert.equal(contextChanged.json().error.code, 'SESSION_SCOPE_CHANGED');
  assert.equal((await get('/company', admin)).json().id, 'company-1');
  assert.equal((await get('/company', other)).json().id, 'company-2');

  const profile = await get('/employees/me', employee);
  assert.equal(profile.statusCode, 200);
  assert.deepEqual(profile.json(), {
    id: 'employee-3', displayName: 'Existing Employee 3', branchId: 'branch-2', departmentId: null, jobTitle: null, version: 1,
  });
  const directory = await get('/employees?branchId=branch-1', accountant);
  assert.equal(directory.statusCode, 200);
  assert.equal(directory.json().total, 2);
  assert.deepEqual(Object.keys(directory.json().items[0]).sort(),
    ['branchId', 'departmentId', 'displayName', 'id', 'jobTitle', 'version']);
  const foreign = await get('/employees/employee-3');
  const missing = await get('/employees/missing');
  assert.equal(foreign.statusCode, 404);
  assert.deepEqual(foreign.json(), missing.json());
  assert.deepEqual((await get('/employees?branchId=branch-2')).json(), missing.json());
  assert.equal((await write('/employees', { displayName: 'Synthetic', payPolicy: 'hourly', payRate: 1 })).statusCode, 404);
  const { rows: [counts] } = await pool.query(
    'SELECT (SELECT count(*)::integer FROM dawam_demo.employees) AS employees, ' +
    '(SELECT count(*)::integer FROM dawam_demo.auth_accounts) AS accounts',
  );
  assert.deepEqual(counts, { employees: 3, accounts: 7 });

  const id = '00000000-0000-4000-8000-000000000050';
  const departmentPath = '/departments/' + id;
  const created = await write('/departments', { id, name: '  Route Audit  ' });
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers['cache-control'], 'no-store');
  assert.deepEqual(created.json(), { id, name: 'Route Audit', version: 1 });
  assert.equal((await get(departmentPath, other)).statusCode, 404);
  const [first, second] = await Promise.all([
    write(departmentPath + '/update', { name: 'Route Audit A', version: 1 }),
    write(departmentPath + '/update', { name: 'Route Audit B', version: 1 }, secondApp),
  ]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [200, 409]);
  const winner = first.statusCode === 200 ? first : second;
  const loser = first.statusCode === 409 ? first : second;
  assert.equal(loser.json().error.code, 'VERSION_CONFLICT');
  const updated = await get(departmentPath, accountant);
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(updated.json(), winner.json());
  const unchanged = await write(departmentPath + '/update', { name: winner.json().name, version: 2 }, secondApp);
  assert.equal(unchanged.statusCode, 200);
  assert.deepEqual(unchanged.json(), winner.json());
  const { rows: audit } = await pool.query(
    "SELECT actor_username, action, resulting_version, changed_fields FROM dawam_demo.hr_audit " +
    "WHERE company_id = 'company-1' AND entity_type = 'department' AND entity_id = $1 ORDER BY resulting_version", [id],
  );
  assert.deepEqual(audit, [
    { actor_username: 'admin', action: 'create', resulting_version: 1, changed_fields: ['name'] },
    { actor_username: 'admin', action: 'update', resulting_version: 2, changed_fields: ['name'] },
  ]);
}

async function assertAccountConstraints(pool: Pool, auth: PostgresAuthRepository): Promise<void> {
  const verifier = await hashPassword(testPassword);
  const insert =
    'INSERT INTO dawam_demo.auth_accounts ' +
    '(username, role, company_id, branch_id, employee_id, password_version, password_salt, password_verifier) ' +
    'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)';
  const probe = (identity: (string | null)[]) =>
    pool.query(insert, [...identity, verifier.version, verifier.salt, verifier.verifier]);
  await assert.rejects(probe(['employee-1', 'employee', 'company-1', 'branch-1', null]), { code: '23514' });
  await assert.rejects(probe(['employee-1', 'employee', 'company-1', 'branch-1', 'employee-2']), { code: '23514' });
  for (const role of ['admin', 'accountant', 'kiosk']) {
    await assert.rejects(probe(['non-employee', role, 'company-1', 'branch-1', 'employee-1']), { code: '23514' });
  }
  await assert.rejects(probe(['employee-1', 'employee', 'company-2', 'branch-2', 'employee-1']), { code: '23503' });
  await assert.rejects(probe(['employee-1', 'employee', 'company-1', 'branch-2', 'employee-1']), { code: '23503' });
  await pool.query(
    "INSERT INTO dawam_demo.branches (company_id, id, name) VALUES ('company-1', 'alternate-branch', 'Synthetic Alternate Branch')",
  );
  await assert.rejects(probe(['employee-1', 'employee', 'company-1', 'alternate-branch', 'employee-1']), { code: '23503' });

  for (const username of ['admin', 'accountant', 'employee-1', 'employee-2', 'kiosk', 'employee-3', 'admin-2']) {
    assert.equal(await auth.insertAccount(findSeedAccount(username)!, verifier), username !== 'admin-2');
  }
  const replacement = await hashPassword('synthetic-replacement-only');
  assert.equal(await auth.insertAccount(findSeedAccount('employee-1')!, replacement), false);
  await assert.rejects(pool.query("UPDATE dawam_demo.auth_accounts SET employee_id = NULL WHERE username = 'employee-1'"), { code: '23514' });
  await assert.rejects(pool.query("UPDATE dawam_demo.auth_accounts SET employee_id = 'employee-2' WHERE username = 'employee-1'"), { code: '23514' });
  await assert.rejects(pool.query("UPDATE dawam_demo.auth_accounts SET employee_id = 'employee-1' WHERE username = 'admin'"), { code: '23514' });
}

async function assertSessionStorage(pool: Pool, session: { cookie: string; csrf: string }): Promise<void> {
  const token = Buffer.from(session.cookie.split('=')[1]!, 'base64url');
  const digest = createHash('sha256').update(token).digest();
  const stored = await pool.query<{ digest: Buffer; nonce: Buffer }>(
    'SELECT token_digest AS digest, csrf_nonce AS nonce FROM dawam_demo.auth_sessions WHERE token_digest = $1', [digest],
  );
  assert.deepEqual(stored.rows[0]?.digest, digest);
  assert.notDeepEqual(stored.rows[0]?.digest, token);
  assert.notDeepEqual(stored.rows[0]?.nonce, Buffer.from(session.csrf, 'base64url'));
  const accounts = await pool.query<{ salt: Buffer; verifier: Buffer; version: number }>(
    'SELECT password_salt AS salt, password_verifier AS verifier, password_version AS version FROM dawam_demo.auth_accounts',
  );
  assert.equal(accounts.rows.length, 7);
  for (const row of accounts.rows) {
    assert.equal(row.version, 1);
    assert.ok(row.salt.length >= 16);
    assert.equal(row.verifier.length, 32);
    assert.notDeepEqual(row.verifier, Buffer.from(testPassword));
  }
  const badSession =
    'INSERT INTO dawam_demo.auth_sessions (token_digest, username, csrf_nonce, created_at, last_seen_at, expires_at) ' +
    "VALUES ($1, 'admin-2', $2, now(), now(), now() + interval '8 hours')";
  await assert.rejects(pool.query(badSession, [Buffer.alloc(31), Buffer.alloc(32)]), { code: '23514' });
  await assert.rejects(pool.query(badSession, [Buffer.alloc(32), Buffer.alloc(31)]), { code: '23514' });
}
