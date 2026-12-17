import { readFile } from 'node:fs/promises';
import pg from 'pg';
import type { Pool, PoolClient } from 'pg';
import { recordEvent, replayEvent } from './domain.ts';
import type { AttendanceEvent, EventInput, PayPolicy } from './domain.ts';
import { employees, tenants } from './fixtures.ts';
import type { Employee } from './fixtures.ts';
import type { AttendanceRepository } from './repository.ts';

type EventRow = Omit<AttendanceEvent, 'receivedAt'> & { receivedAt: Date };
type EmployeeRow = Omit<Employee, 'payPolicy'> & { payKind: PayPolicy['kind']; payRate: number };

const eventColumns =
  'id, client_event_id AS "clientEventId", employee_id AS "employeeId", kind, ' +
  'occurred_at_input AS "occurredAt", source, verification, status, received_at AS "receivedAt"';

function toEvent(row: EventRow): AttendanceEvent {
  return { ...row, receivedAt: row.receivedAt.toISOString() };
}

async function transaction<T>(pool: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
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

export function createDemoPool(connectionString: string | undefined, test = false): Pool {
  const url = connectionString ? new URL(connectionString) : undefined;
  const database = test ? /^\/dawam_demo_test(?:_[a-z0-9]+)?$/ : /^\/dawam_demo(?:_[a-z0-9]+)*$/;
  if (
    !url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !database.test(url.pathname) || url.search || url.hash
  ) {
    throw new Error('Use a loopback PostgreSQL URL for a dedicated dawam_demo database without URL options.');
  }
  return new pg.Pool({ connectionString, connectionTimeoutMillis: 3_000, max: 5 });
}

export async function migrateDemoDatabase(pool: Pool): Promise<void> {
  const migration = await readFile(new URL('../migrations/001_demo.sql', import.meta.url), 'utf8');
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(118005713)');
    await client.query(migration);
    for (const tenant of tenants) {
      await client.query('INSERT INTO dawam_demo.companies (id) VALUES ($1) ON CONFLICT DO NOTHING', [tenant.id]);
      await client.query(
        'INSERT INTO dawam_demo.branches (company_id, id, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [tenant.id, tenant.branch.id, tenant.branch.name],
      );
    }
    for (const employee of employees) {
      await client.query(
        'INSERT INTO dawam_demo.employees (company_id, id, branch_id, display_name, pay_policy, pay_rate) ' +
        'VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING',
        [employee.companyId, employee.id, employee.branchId, employee.displayName, employee.payPolicy.kind, employee.payPolicy.rate],
      );
    }
  });
}

export class PostgresRepository implements AttendanceRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async listEmployees(companyId: string): Promise<Employee[]> {
    const result = await this.pool.query<EmployeeRow>(
      'SELECT id, company_id AS "companyId", branch_id AS "branchId", display_name AS "displayName", ' +
      'pay_policy AS "payKind", pay_rate AS "payRate" FROM dawam_demo.employees WHERE company_id = $1 ORDER BY id',
      [companyId],
    );
    return result.rows.map(({ payKind, payRate, ...employee }) => ({
      ...employee, payPolicy: { kind: payKind, rate: payRate },
    }));
  }

  async listEvents(companyId: string, employeeId?: string): Promise<AttendanceEvent[]> {
    const scoped = employeeId !== undefined;
    const result = await this.pool.query<EventRow>(
      'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events WHERE company_id = $1' +
      (scoped ? ' AND employee_id = $2' : '') + ' ORDER BY occurred_at, id',
      scoped ? [companyId, employeeId] : [companyId],
    );
    return result.rows.map(toEvent);
  }

  async capture(employee: Employee, input: EventInput, receivedAt: Date): Promise<AttendanceEvent> {
    return transaction(this.pool, async (client) => {
      // Each tenant has one ID namespace. Lock it before checking both retry and sequence state.
      const locked = await client.query('SELECT id FROM dawam_demo.companies WHERE id = $1 FOR UPDATE', [employee.companyId]);
      if (!locked.rowCount) throw new Error('Demo tenant is missing. Apply the local migration.');
      const previous = await client.query<EventRow>(
        'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events WHERE company_id = $1 AND client_event_id = $2',
        [employee.companyId, input.clientEventId],
      );
      if (previous.rows[0]) return replayEvent(toEvent(previous.rows[0]), input);

      const latest = await client.query<EventRow>(
        'SELECT ' + eventColumns + ' FROM dawam_demo.attendance_events ' +
        "WHERE company_id = $1 AND employee_id = $2 AND status = 'ACCEPTED' ORDER BY occurred_at DESC, id LIMIT 1",
        [employee.companyId, input.employeeId],
      );
      const event = recordEvent(input, latest.rows[0] ? toEvent(latest.rows[0]) : undefined, receivedAt);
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
}
