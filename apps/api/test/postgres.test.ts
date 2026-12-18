import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { createApp } from '../src/app.ts';
import { findSeedAccount } from '../src/fixtures.ts';
import { hashPassword } from '../src/password.ts';
import { createDemoPool, migrateDemoDatabase, PostgresAuthRepository, PostgresRepository } from '../src/postgres.ts';
import { testPassword } from './auth-memory.ts';
import { api, attemptLogin, capture, host, origin, punch, read, signIn } from './helpers.ts';

const url = process.env.DAWAM_TEST_DATABASE_URL;

test('PostgreSQL migration, concurrent capture, tenant constraints, and persistence', { skip: !url }, async (t) => {
  const pool = createDemoPool(url, true);
  const secondPool = createDemoPool(url, true);
  const repository = new PostgresRepository(pool);
  const secondRepository = new PostgresRepository(secondPool);
  const auth = new PostgresAuthRepository(pool);
  const app = createApp(repository, auth);
  const secondAuth = new PostgresAuthRepository(secondPool);
  const secondApp = createApp(secondRepository, secondAuth);
  t.after(async () => {
    await Promise.all([app.close(), secondApp.close()]);
    await Promise.all([pool.end(), secondPool.end()]);
  });

  const fresh = await pool.query<{ fresh: boolean }>("SELECT to_regnamespace('dawam_demo') IS NULL AS fresh");
  assert.equal(fresh.rows[0]?.fresh, true, 'Point the integration test at a fresh, disposable synthetic database.');
  await pool.query(await readFile(new URL('../migrations/001_demo.sql', import.meta.url), 'utf8'));
  await pool.query("INSERT INTO dawam_demo.companies VALUES ('company-2')");
  await pool.query("INSERT INTO dawam_demo.branches VALUES ('company-2', 'branch-2', 'Synthetic Branch 2')");
  await pool.query(
    "INSERT INTO dawam_demo.employees VALUES ('company-2', 'employee-3', 'branch-2', 'Synthetic Employee 3', 'hourly', 4000)",
  );
  const oldEmployee = (await repository.listEmployees('company-2'))[0]!;
  const legacy = await repository.capture(oldEmployee, punch({
    employeeId: oldEmployee.id, clientEventId: 'pre-002', kind: 'OUT',
  }), new Date('2026-12-10T22:00:01Z'));

  await migrateDemoDatabase(pool);
  assert.deepEqual(await repository.listEvents('company-2'), [legacy]);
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
  const restarted = createApp(new PostgresRepository(restartPool), new PostgresAuthRepository(restartPool));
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
});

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
  await pool.query("INSERT INTO dawam_demo.branches VALUES ('company-1', 'alternate-branch', 'Synthetic Alternate Branch')");
  await assert.rejects(probe(['employee-1', 'employee', 'company-1', 'alternate-branch', 'employee-1']), { code: '23503' });

  for (const username of ['admin', 'accountant', 'employee-1', 'employee-2', 'kiosk', 'employee-3', 'admin-2']) {
    assert.equal(await auth.insertAccount(findSeedAccount(username)!, verifier), true);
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
