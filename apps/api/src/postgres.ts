import type { AuthRepository, Credentials, NewSession, Principal, Session } from './auth.ts';
import { runtimeDatabase, testDatabasePattern } from './config.ts';
import type { SeedAccount } from './fixtures.ts';
import type { PasswordVerifier } from './password.ts';

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import type { Pool, PoolClient } from 'pg';
import {
  ApiError,
  DEFAULT_COMPANY_TIMEZONE,
  DEFAULT_MAX_SHIFT_HOURS,
  recordEventDecision,
  replayEvent,
} from './domain.ts';
import type {
  AttendanceEvent,
  CompanyAttendancePolicy,
  EventInput,
  PayPolicy,
  SalaryAdvance,
  SalaryAdvanceInput,
} from './domain.ts';
import { employees, tenants } from './fixtures.ts';
import type { Employee } from './fixtures.ts';
import type { AttendanceRepository } from './repository.ts';
import { attendanceHistoryLimit, checkPayrollEventCount, payrollMonthEventLimit } from './repository.ts';

type EventRow = Omit<AttendanceEvent, 'receivedAt'> & { receivedAt: Date };
type EmployeeRow = Omit<Employee, 'payPolicy'> & { payKind: PayPolicy['kind']; payRate: number };
type SalaryAdvanceRow = Omit<SalaryAdvance, 'createdAt'> & { createdAt: Date };

const employeeSelect = 'SELECT id, company_id AS "companyId", branch_id AS "branchId", display_name AS "displayName", ' +
  'pay_policy AS "payKind", pay_rate AS "payRate" FROM dawam_demo.employees WHERE company_id = $1';
const eventColumns =
  'id, client_event_id AS "clientEventId", employee_id AS "employeeId", kind, ' +
  'occurred_at_input AS "occurredAt", source, verification, status, received_at AS "receivedAt"';
const advanceColumns =
  'id, employee_id AS "employeeId", payroll_month AS month, amount, note, ' +
  'created_by AS "createdBy", created_at AS "createdAt"';

function toEvent(row: EventRow): AttendanceEvent {
  return { ...row, receivedAt: row.receivedAt.toISOString() };
}

function toEmployee({ payKind, payRate, ...employee }: EmployeeRow): Employee {
  return { ...employee, payPolicy: { kind: payKind, rate: payRate } };
}

function toAdvance(row: SalaryAdvanceRow): SalaryAdvance {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function transaction<T>(
  pool: Pool, run: (client: PoolClient) => Promise<T>, readOnlySnapshot = false,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(readOnlySnapshot
      ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
      : 'BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

const poolDatabases = new WeakMap<Pool, string>();

export function createDemoPool(connectionString: string | undefined, test = false): Pool {
  let url: URL | undefined;
  try {
    if (connectionString) url = new URL(connectionString);
  } catch {
    // URL parser errors can contain the entire connection string.
  }
  const database = url?.pathname.slice(1);
  if (
    !url || !connectionString || !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !database || (test ? !testDatabasePattern.test(database) : database !== runtimeDatabase) ||
    /[?#]/.test(connectionString)
  ) {
    throw new Error('Use an approved dedicated loopback PostgreSQL database without URL options.');
  }
  try {
    const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3_000, max: 5 });
    poolDatabases.set(pool, database);
    pool.on('error', () => console.error('Local V4 PostgreSQL connection failed.'));
    return pool;
  } catch {
    throw new Error('Local V4 PostgreSQL configuration is invalid.');
  }
}

export async function assertDemoDatabase(pool: Pool, client: PoolClient | Pool = pool): Promise<void> {
  const expected = poolDatabases.get(pool);
  if (!expected) throw new Error('Use an approved dedicated V4 PostgreSQL pool.');
  const { rows: [row] } = await client.query<{ database: string; superuser: boolean }>(
    'SELECT current_database() AS database, rolsuper AS superuser FROM pg_roles WHERE rolname = current_user',
  );
  if (row?.database !== expected || (expected === runtimeDatabase && row.superuser)) {
    throw new Error('PostgreSQL did not confirm the configured V4 database and runtime role.');
  }
}

export async function assertRuntimeSchema(pool: Pool, client: PoolClient | Pool = pool): Promise<void> {
  await assertDemoDatabase(pool, client);
  await client.query(
    'SELECT a.username, s.token_digest, c.display_name, c.preferred_locale, c.accent, c.timezone, c.max_shift_hours, c.version, b.version, ' +
    'd.id, d.company_id, d.name, d.version, e.department_id, e.job_title, e.version, ' +
    'h.id, h.company_id, h.actor_username, h.entity_type, h.entity_id, h.action, ' +
    'h.occurred_at, h.resulting_version, h.changed_fields, ' +
    'sa.id, sa.company_id, sa.employee_id, sa.payroll_month, sa.amount, sa.note, sa.created_by, sa.created_at ' +
    'FROM dawam_demo.auth_accounts a CROSS JOIN dawam_demo.auth_sessions s CROSS JOIN dawam_demo.companies c ' +
    'CROSS JOIN dawam_demo.branches b CROSS JOIN dawam_demo.departments d CROSS JOIN dawam_demo.employees e ' +
    'CROSS JOIN dawam_demo.hr_audit h CROSS JOIN dawam_demo.salary_advances sa LIMIT 0',
  );
  const { rows: [row] } = await client.query<{ ready: boolean }>(`
    SELECT NOT EXISTS (
      SELECT 1 FROM (VALUES
        ('companies', 'hr_company_locale', 'c'), ('companies', 'hr_company_accent', 'c'),
        ('companies', 'hr_company_version', 'c'), ('companies', 'company_timezone_valid', 'c'),
        ('companies', 'company_max_shift_hours', 'c'), ('branches', 'hr_branch_version', 'c'),
        ('departments', 'hr_department_version', 'c'), ('departments', 'departments_pkey', 'p'),
        ('departments', 'departments_company_id_fkey', 'f'),
        ('employees', 'hr_employee_version', 'c'), ('employees', 'hr_employee_department', 'f'),
        ('employees', 'employees_pay_policy_check', 'c'),
        ('auth_accounts', 'hr_account_actor', 'u'), ('hr_audit', 'hr_audit_actor', 'f'),
        ('hr_audit', 'hr_audit_entity_version', 'u'), ('hr_audit', 'hr_audit_entity', 'c'),
        ('hr_audit', 'hr_audit_action', 'c'), ('hr_audit', 'hr_audit_version', 'c'),
        ('hr_audit', 'hr_audit_fields', 'c'),
        ('attendance_events', 'attendance_employee_client_event', 'u'),
        ('salary_advances', 'salary_advances_pkey', 'p'),
        ('salary_advances', 'salary_advances_month_check', 'c'),
        ('salary_advances', 'salary_advances_amount_check', 'c'),
        ('salary_advances', 'salary_advances_note_check', 'c'),
        ('salary_advances', 'salary_advances_employee_fkey', 'f'),
        ('salary_advances', 'salary_advances_actor_fkey', 'f')
      ) AS required(table_name, constraint_name, kind)
      WHERE NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = to_regclass('dawam_demo.' || table_name)
          AND conname = constraint_name AND contype::text = kind AND convalidated
      )
    ) AND NOT EXISTS (
      SELECT 1 FROM (VALUES ('branches', 'hr_branch_normalized_name'), ('departments', 'hr_department_normalized_name'))
        AS required(table_name, index_name)
      WHERE NOT EXISTS (
        SELECT 1 FROM pg_index
        WHERE indrelid = to_regclass('dawam_demo.' || table_name)
          AND indexrelid = to_regclass('dawam_demo.' || index_name) AND indisunique AND indisvalid
      )
    ) AND EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid = 'dawam_demo.companies'::regclass
        AND attname = 'display_name' AND attnotnull AND NOT attisdropped
    ) AS ready
  `);
  if (!row?.ready) throw new Error('The V4 Core HR or attendance schema is incomplete. Apply the local migration.');
}

export async function migrateDemoDatabase(pool: Pool): Promise<void> {
  await transaction(pool, (client) => applyDemoMigrations(pool, client));
}

// The caller owns the open transaction, including rollback on any failure.
export async function applyDemoMigrations(pool: Pool, client: PoolClient): Promise<void> {
  await assertDemoDatabase(pool, client);
  await client.query('SELECT pg_advisory_xact_lock(118005713)');
  for (const file of [
    '001_demo.sql',
    '002_auth.sql',
    '003_core_hr.sql',
    '004_attendance_scope.sql',
    '005_mvp_003_policies_and_payroll.sql',
  ]) {
    await client.query(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  for (const tenant of tenants) {
    const displayName = tenant.id === 'company-1' ? 'Synthetic Company 1' : 'Synthetic Company 2';
    await client.query(
      'INSERT INTO dawam_demo.companies (id, display_name, preferred_locale, accent, timezone, max_shift_hours, version) ' +
      "VALUES ($1, $2, 'ar', 'blue', 'Asia/Baghdad', 16, 1) ON CONFLICT (id) DO NOTHING",
      [tenant.id, displayName],
    );
    await client.query(
      'INSERT INTO dawam_demo.branches (company_id, id, name) VALUES ($1, $2, $3) ON CONFLICT (company_id, id) DO NOTHING',
      [tenant.id, tenant.branch.id, tenant.branch.name],
    );
  }
  for (const employee of employees) {
    await client.query(
      'INSERT INTO dawam_demo.employees (company_id, id, branch_id, display_name, pay_policy, pay_rate) ' +
      'VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (company_id, id) DO NOTHING',
      [employee.companyId, employee.id, employee.branchId, employee.displayName, employee.payPolicy.kind, employee.payPolicy.rate],
    );
  }
  await assertRuntimeSchema(pool, client);
}

export class PostgresRepository implements AttendanceRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  private async readCompanyPolicy(queryable: Pool | PoolClient, companyId: string): Promise<CompanyAttendancePolicy> {
    const { rows: [row] } = await queryable.query<{ data: { timezone?: string; max_shift_hours?: number } }>(
      'SELECT to_jsonb(c) AS data FROM dawam_demo.companies c WHERE id = $1',
      [companyId],
    );
    return {
      timezone: typeof row?.data?.timezone === 'string' ? row.data.timezone : DEFAULT_COMPANY_TIMEZONE,
      maxShiftHours: typeof row?.data?.max_shift_hours === 'number' ? row.data.max_shift_hours : DEFAULT_MAX_SHIFT_HOURS,
    };
  }

  async getCompanyPolicy(companyId: string): Promise<CompanyAttendancePolicy> {
    return this.readCompanyPolicy(this.pool, companyId);
  }

  async listEmployees(companyId: string): Promise<Employee[]> {
    const result = await this.pool.query<EmployeeRow>(
      employeeSelect + ' ORDER BY id', [companyId],
    );
    return result.rows.map(toEmployee);
  }

  async findEmployee(companyId: string, employeeId: string): Promise<Employee | undefined> {
    const { rows: [row] } = await this.pool.query<EmployeeRow>(employeeSelect + ' AND id = $2', [companyId, employeeId]);
    return row && toEmployee(row);
  }

  async listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]> {
    const scoped = employeeId !== undefined;
    const result = await this.pool.query<EventRow>(
      'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events WHERE company_id = $1' +
      (scoped ? ' AND employee_id = $2' : '') +
      ' ORDER BY occurred_at DESC, id DESC LIMIT ' + (scoped ? '$3' : '$2'),
      scoped ? [companyId, employeeId, attendanceHistoryLimit] : [companyId, attendanceHistoryLimit],
    );
    return result.rows.reverse().map(toEvent);
  }

  async listPayrollEvents(companyId: string, employeeId: string, start: Date, end: Date): Promise<AttendanceEvent[]> {
    // Only the neighboring accepted events can carry an interval or warning across a month boundary.
    const fromEmployee = 'SELECT ' + eventColumns +
      ' FROM dawam_demo.attendance_events WHERE company_id = $1 AND employee_id = $2';
    const { rows } = await this.pool.query<EventRow>(
      '(' + fromEmployee + ' AND occurred_at >= $3 AND occurred_at < $4 ORDER BY occurred_at, id LIMIT $5)' +
      ' UNION ALL (' + fromEmployee + " AND status = 'ACCEPTED' AND occurred_at < $3 ORDER BY occurred_at DESC, id DESC LIMIT 1)" +
      ' UNION ALL (' + fromEmployee + " AND status = 'ACCEPTED' AND occurred_at >= $4 ORDER BY occurred_at, id LIMIT 1)",
      [companyId, employeeId, start, end, payrollMonthEventLimit + 1],
    );
    checkPayrollEventCount(rows.filter((row) => {
      const time = Date.parse(row.occurredAt);
      return time >= start.getTime() && time < end.getTime();
    }).length);
    return rows.map(toEvent);
  }

  async capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent> {
    return transaction(this.pool, async (client) => {
      // Serialize retries and sequence decisions for this employee, across API processes.
      const locked = await client.query(
        'SELECT id FROM dawam_demo.employees WHERE company_id = $1 AND id = $2 AND branch_id = $3 FOR NO KEY UPDATE',
        [employee.companyId, employee.id, employee.branchId],
      );
      if (!locked.rowCount) throw new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
      const previous = await client.query<EventRow>(
        'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events WHERE company_id = $1 AND employee_id = $2 AND client_event_id = $3',
        [employee.companyId, employee.id, input.clientEventId],
      );
      if (previous.rows[0]) return replayEvent(toEvent(previous.rows[0]), input);

      const latest = await client.query<EventRow>(
        'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events ' +
        "WHERE company_id = $1 AND employee_id = $2 AND status = 'ACCEPTED' ORDER BY occurred_at DESC, id DESC LIMIT 1",
        [employee.companyId, input.employeeId],
      );
      const latestEvent = latest.rows[0] ? toEvent(latest.rows[0]) : undefined;
      const policy = await this.readCompanyPolicy(client, employee.companyId);
      const { event, markPreviousReview } = recordEventDecision(input, latestEvent, receivedAt, policy.maxShiftHours);
      if (markPreviousReview && latestEvent) {
        await client.query(
          "UPDATE dawam_demo.attendance_events SET status = 'REVIEW' WHERE company_id = $1 AND id = $2",
          [employee.companyId, latestEvent.id],
        );
      }
      await client.query(
        'INSERT INTO dawam_demo.attendance_events ' +
        '(id, company_id, branch_id, employee_id, client_event_id, kind, occurred_at, occurred_at_input, source, verification, status, received_at) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7::text::timestamptz, $7::text, $8, $9, $10, $11)',
        [event.id, employee.companyId, employee.branchId, event.employeeId, event.clientEventId, event.kind,
          event.occurredAt, event.source, event.verification, event.status, event.receivedAt],
      );
      return event;
    });
  }

  async listSalaryAdvances(companyId: string, employeeId: string, month: string): Promise<SalaryAdvance[]> {
    const result = await this.pool.query<SalaryAdvanceRow>(
      'SELECT ' + advanceColumns +
      ' FROM dawam_demo.salary_advances WHERE company_id = $1 AND employee_id = $2 AND payroll_month = $3 ' +
      'ORDER BY created_at ASC, id ASC',
      [companyId, employeeId, month],
    );
    return result.rows.map(toAdvance);
  }

  async createSalaryAdvance(
    companyId: string,
    actorId: string,
    input: SalaryAdvanceInput,
    createdAt: Date,
  ): Promise<SalaryAdvance> {
    return transaction(this.pool, async (client) => {
      const actorCheck = await client.query(
        'SELECT username FROM dawam_demo.auth_accounts ' +
        "WHERE company_id = $1 AND username = $2 AND enabled AND role IN ('admin', 'accountant') FOR SHARE",
        [companyId, actorId],
      );
      if (actorCheck.rowCount !== 1) throw new ApiError(403, 'FORBIDDEN', 'This action is not allowed.');
      const empCheck = await client.query(
        'SELECT id FROM dawam_demo.employees WHERE company_id = $1 AND id = $2 FOR KEY SHARE',
        [companyId, input.employeeId],
      );
      if (empCheck.rowCount !== 1) throw new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
      const { rows: [row] } = await client.query<SalaryAdvanceRow>(
        'INSERT INTO dawam_demo.salary_advances ' +
        '(id, company_id, employee_id, payroll_month, amount, note, created_by, created_at) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ' + advanceColumns,
        [randomUUID(), companyId, input.employeeId, input.month, input.amount, input.note, actorId, createdAt.toISOString()],
      );
      if (!row) throw new Error('Expected one salary advance insert result.');
      return toAdvance(row);
    });
  }
}

type PrincipalRow = {
  id: string;
  role: Principal['role'];
  companyId: string;
  branchId: string;
  branchName: string;
  branchCompany: string;
  employeeId: string | null;
  matchingEmployee: string | null;
  employeeCompany: string;
  employeeBranch: string;
};

type PasswordRow = PrincipalRow & { enabled: boolean; version: number; salt: Buffer; verifier: Buffer };
type SessionRow = PrincipalRow & { nonce: Buffer; deadline: Date };

const principalColumns =
  'a.username AS id, a.role, a.company_id AS "companyId", b.id AS "branchId", b.name AS "branchName", ' +
  'b.company_id AS "branchCompany", a.employee_id AS "employeeId", e.id AS "matchingEmployee", ' +
  'e.company_id AS "employeeCompany", e.branch_id AS "employeeBranch"';
const principalJoins =
  ' JOIN dawam_demo.branches b ON (b.company_id, b.id) = (a.company_id, a.branch_id)' +
  ' LEFT JOIN dawam_demo.employees e ON (e.company_id, e.branch_id, e.id) = (a.company_id, a.branch_id, a.employee_id)';
const sessionActive =
  "s.expires_at > statement_timestamp() AND s.last_seen_at > statement_timestamp() - interval '30 minutes'";
const sessionColumns = ", s.csrf_nonce AS nonce, LEAST(s.expires_at, s.last_seen_at + interval '30 minutes') AS deadline";
const credentialLookup =
  'SELECT ' + principalColumns +
  ', a.enabled, a.password_version AS version, a.password_salt AS salt, a.password_verifier AS verifier' +
  ' FROM dawam_demo.auth_accounts a' + principalJoins + ' WHERE a.username = $1';

function toPrincipal(row: PrincipalRow): Principal {
  return {
    id: row.id, role: row.role, companyId: row.companyId, employeeId: row.employeeId,
    branch: { id: row.branchId, name: row.branchName, companyId: row.branchCompany },
    employee: row.matchingEmployee === null ? null : {
      id: row.matchingEmployee, companyId: row.employeeCompany, branchId: row.employeeBranch,
    },
  };
}

function toSession(row: SessionRow | undefined): Session | undefined {
  return row && { principal: toPrincipal(row), nonce: row.nonce, deadlineMs: row.deadline.getTime() };
}

export class PostgresAuthRepository implements AuthRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  private async readCompanyPolicy(queryable: Pool | PoolClient, companyId: string): Promise<CompanyAttendancePolicy> {
    const { rows: [row] } = await queryable.query<{ data: { timezone?: string; max_shift_hours?: number } }>(
      'SELECT to_jsonb(c) AS data FROM dawam_demo.companies c WHERE id = $1',
      [companyId],
    );
    return {
      timezone: typeof row?.data?.timezone === 'string' ? row.data.timezone : DEFAULT_COMPANY_TIMEZONE,
      maxShiftHours: typeof row?.data?.max_shift_hours === 'number' ? row.data.max_shift_hours : DEFAULT_MAX_SHIFT_HOURS,
    };
  }

  async getCompanyPolicy(companyId: string): Promise<CompanyAttendancePolicy> {
    return this.readCompanyPolicy(this.pool, companyId);
  }

  async insertAccount(account: SeedAccount, password: PasswordVerifier): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      // The existing seed entry point must confirm the connected database before inserting.
      await assertDemoDatabase(this.pool, client);
      const result = await client.query(
        'INSERT INTO dawam_demo.auth_accounts ' +
        '(username, role, company_id, branch_id, employee_id, password_version, password_salt, password_verifier) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (username) DO NOTHING',
        [account.id, account.role, account.companyId, account.branchId, account.employeeId ?? null,
          password.version, password.salt, password.verifier],
      );
      return result.rowCount === 1;
    } finally {
      client.release();
    }
  }

  async findCredentials(username: string): Promise<Credentials | undefined> {
    const { rows: [row] } = await this.pool.query<PasswordRow>(credentialLookup, [username]);
    if (!row) return undefined;
    return {
      principal: toPrincipal(row), enabled: row.enabled,
      password: { version: row.version, salt: row.salt, verifier: row.verifier },
    };
  }

  async issueSession(credentials: Credentials, session: NewSession): Promise<Principal | undefined> {
    return transaction(this.pool, async (client) => {
      // Like account disable, lock the account before taking session row locks.
      const { rows: [row] } = await client.query<PasswordRow>(
        credentialLookup + ' FOR UPDATE OF a', [credentials.principal.id],
      );
      if (!row?.enabled || row.version !== credentials.password.version ||
          !row.salt.equals(credentials.password.salt) || !row.verifier.equals(credentials.password.verifier)) {
        return undefined;
      }

      if (session.previous) {
        await client.query('DELETE FROM dawam_demo.auth_sessions WHERE token_digest = $1', [session.previous]);
      }
      await client.query(
        'DELETE FROM dawam_demo.auth_sessions WHERE token_digest IN (' +
        'SELECT token_digest FROM dawam_demo.auth_sessions WHERE expires_at <= statement_timestamp() ' +
        'ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)',
      );
      await client.query(
        'INSERT INTO dawam_demo.auth_sessions (token_digest, username, csrf_nonce, created_at, last_seen_at, expires_at) ' +
        "VALUES ($1, $2, $3, statement_timestamp(), statement_timestamp(), statement_timestamp() + interval '8 hours')",
        [session.digest, row.id, session.nonce],
      );
      return toPrincipal(row);
    });
  }

  async findSession(digest: Buffer): Promise<Session | undefined> {
    const result = await this.pool.query<SessionRow>(
      'SELECT ' + principalColumns + sessionColumns + ' FROM dawam_demo.auth_sessions s' +
      ' JOIN dawam_demo.auth_accounts a ON a.username = s.username' + principalJoins +
      ' WHERE s.token_digest = $1 AND a.enabled AND ' + sessionActive, [digest],
    );
    return toSession(result.rows[0]);
  }

  async touchSession(digest: Buffer, expected: Principal): Promise<Session | undefined> {
    const result = await this.pool.query<SessionRow>(
      'WITH touched AS (' +
      'UPDATE dawam_demo.auth_sessions s SET last_seen_at = GREATEST(s.last_seen_at, statement_timestamp()) ' +
      'FROM dawam_demo.auth_accounts a WHERE a.username = s.username AND a.enabled AND s.token_digest = $1 AND ' +
      sessionActive + ' AND (a.username, a.company_id, a.role, a.branch_id) = ($2, $3, $4, $5)' +
      ' AND a.employee_id IS NOT DISTINCT FROM $6 RETURNING s.*)' +
      ' SELECT ' + principalColumns + sessionColumns + ' FROM touched s' +
      ' JOIN dawam_demo.auth_accounts a ON a.username = s.username' + principalJoins, [digest, expected.id, expected.companyId, expected.role, expected.branch.id, expected.employeeId],
    );
    return toSession(result.rows[0]);
  }

  async revokeSession(digest: Buffer): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM dawam_demo.auth_sessions s USING dawam_demo.auth_accounts a ' +
      'WHERE a.username = s.username AND a.enabled AND s.token_digest = $1 AND ' + sessionActive, [digest],
    );
    return result.rowCount === 1;
  }
}
