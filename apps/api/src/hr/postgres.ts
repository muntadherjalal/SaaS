import type { Pool, PoolClient } from 'pg';
import { ApiError } from '../domain.ts';
import { transaction } from '../postgres.ts';
import type { HrRepository } from './repository.ts';
import type {
  Company, CompanyUpdate, EmployeeListQuery, EmployeeUpdate, HrActor, HrEmployee, HrList,
  ListQuery, OrganizationCreate, OrganizationKind, OrganizationUnit, OrganizationUpdate,
} from './types.ts';

const companyColumns = 'id, display_name AS "displayName", preferred_locale AS "preferredLocale", accent, ' +
  'timezone, max_shift_hours AS "maxShiftHours", version';
const organizationColumns = 'id, name, version';
const employeeColumns = 'id, display_name AS "displayName", branch_id AS "branchId", ' +
  'department_id AS "departmentId", job_title AS "jobTitle", version';
const organizationTables = {
  branch: 'dawam_demo.branches',
  department: 'dawam_demo.departments',
} as const;

function required<T>(row: T | undefined): T {
  if (row === undefined) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'The requested resource was not found.');
  return row;
}

function versionConflict(): never {
  throw new ApiError(409, 'VERSION_CONFLICT', 'The record version has changed or cannot be advanced.');
}

function changedFields<T extends { version: number }>(current: T, version: number, changes: Partial<T>): string[] {
  if (current.version !== version) versionConflict();
  const changed = (Object.keys(changes) as (keyof T & string)[]).filter((key) => current[key] !== changes[key]);
  if (changed.length && version === 2_147_483_647) versionConflict();
  return changed;
}

type EntityKind = OrganizationKind | 'company' | 'employee';
type Versioned = { id: string; version: number };

async function audit<T extends Versioned>(
  client: PoolClient, actor: HrActor, entity: EntityKind, action: 'create' | 'update',
  row: T | undefined, changed: string[],
): Promise<T> {
  if (!row) throw new Error('Expected one Core HR mutation result.');
  const result = await client.query(
    'INSERT INTO dawam_demo.hr_audit (company_id, actor_username, entity_type, entity_id, action, resulting_version, changed_fields) ' +
    'VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [actor.companyId, actor.id, entity, row.id, action, row.version, changed],
  );
  if (result.rowCount !== 1) throw new Error('Expected one Core HR audit result.');
  return row;
}

async function requireReference(
  client: PoolClient, companyId: string, kind: OrganizationKind, id: string, lock = false,
): Promise<void> {
  const { rows: [row] } = await client.query(
    `SELECT id FROM ${organizationTables[kind]} WHERE company_id = $1 AND id = $2` + (lock ? ' FOR KEY SHARE' : ''),
    [companyId, id],
  );
  required(row);
}

async function listPage<T extends Versioned>(
  client: PoolClient, columns: string, fromWhere: string, params: (string | null)[], query: ListQuery,
): Promise<HrList<T>> {
  const { rows: [count] } = await client.query<{ total: number }>('SELECT count(*)::integer AS total ' + fromWhere, params);
  const { page, pageSize } = query;
  const { rows: items } = await client.query<T>(
    `SELECT ${columns} ${fromWhere} ORDER BY id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items, total: count!.total, page, pageSize };
}

export class PostgresHrRepository implements HrRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  private async mutate<T>(actor: HrActor, run: (client: PoolClient, company: Company) => Promise<T>): Promise<T> {
    try {
      return await transaction(this.pool, async (client) => {
        const { rows: [company] } = await client.query<Company>(
          `SELECT ${companyColumns} FROM dawam_demo.companies WHERE id = $1 FOR UPDATE`, [actor.companyId],
        );
        const current = required(company);
        const { rowCount } = await client.query(
          'SELECT username FROM dawam_demo.auth_accounts WHERE company_id = $1 AND username = $2 ' +
          "AND enabled AND role = 'admin' FOR SHARE",
          [actor.companyId, actor.id],
        );
        if (rowCount !== 1) throw new ApiError(403, 'FORBIDDEN', 'This action is not allowed.');
        return run(client, current);
      });
    } catch (error) {
      const failure = error as { code?: string; constraint?: string };
      if (failure.code === '23505' &&
          (failure.constraint === 'hr_branch_normalized_name' || failure.constraint === 'hr_department_normalized_name')) {
        throw new ApiError(409, 'NAME_CONFLICT', 'This name is already in use.');
      }
      throw error;
    }
  }

  async getCompany(companyId: string): Promise<Company> {
    const { rows: [row] } = await this.pool.query<Company>(
      `SELECT ${companyColumns} FROM dawam_demo.companies WHERE id = $1`, [companyId],
    );
    return required(row);
  }

  updateCompany(actor: HrActor, update: CompanyUpdate): Promise<Company> {
    return this.mutate(actor, async (client, current) => {
      const { displayName, preferredLocale, accent, version } = update;
      const timezone = update.timezone ?? current.timezone;
      const maxShiftHours = update.maxShiftHours ?? current.maxShiftHours;
      const fields = changedFields(current, version, { displayName, preferredLocale, accent, timezone, maxShiftHours });
      if (!fields.length) return current;
      const { rows: [row] } = await client.query<Company>(
        `UPDATE dawam_demo.companies
         SET display_name = $2, preferred_locale = $3, accent = $4, timezone = $5, max_shift_hours = $6, version = version + 1
         WHERE id = $1 AND version = $7 RETURNING ${companyColumns}`,
        [actor.companyId, displayName, preferredLocale, accent, timezone, maxShiftHours, version],
      );
      return audit(client, actor, 'company', 'update', row, fields);
    });
  }

  listOrganization(companyId: string, kind: OrganizationKind, query: ListQuery): Promise<HrList<OrganizationUnit>> {
    return transaction(this.pool, (client) => listPage<OrganizationUnit>(
      client, organizationColumns, `FROM ${organizationTables[kind]} WHERE company_id = $1
      AND (strpos(lower(name), lower($2)) > 0 OR strpos(lower(id), lower($2)) > 0)`,
      [companyId, query.q?.trim() ?? ''], query,
    ), true);
  }

  async getOrganization(companyId: string, kind: OrganizationKind, id: string): Promise<OrganizationUnit> {
    const { rows: [row] } = await this.pool.query<OrganizationUnit>(
      `SELECT ${organizationColumns} FROM ${organizationTables[kind]} WHERE company_id = $1 AND id = $2`,
      [companyId, id],
    );
    return required(row);
  }

  createOrganization(actor: HrActor, kind: OrganizationKind, input: OrganizationCreate): Promise<OrganizationUnit> {
    return this.mutate(actor, async (client) => {
      const { rows: [row] } = await client.query<OrganizationUnit>(
        `INSERT INTO ${organizationTables[kind]} (company_id, id, name) VALUES ($1, $2, $3)
         ON CONFLICT (company_id, id) DO NOTHING RETURNING ${organizationColumns}`,
        [actor.companyId, input.id, input.name],
      );
      if (!row) throw new ApiError(409, 'ID_CONFLICT', 'This identifier is already in use.');
      return audit(client, actor, kind, 'create', row, ['name']);
    });
  }

  updateOrganization(actor: HrActor, kind: OrganizationKind, id: string, update: OrganizationUpdate): Promise<OrganizationUnit> {
    return this.mutate(actor, async (client) => {
      const { rows: [target] } = await client.query<OrganizationUnit>(
        `SELECT ${organizationColumns} FROM ${organizationTables[kind]}
         WHERE company_id = $1 AND id = $2 FOR UPDATE`, [actor.companyId, id],
      );
      const current = required(target);
      const { name, version } = update;
      const fields = changedFields(current, version, { name });
      if (!fields.length) return current;
      const { rows: [row] } = await client.query<OrganizationUnit>(
        `UPDATE ${organizationTables[kind]} SET name = $3, version = version + 1
         WHERE company_id = $1 AND id = $2 AND version = $4 RETURNING ${organizationColumns}`,
        [actor.companyId, id, name, version],
      );
      return audit(client, actor, kind, 'update', row, fields);
    });
  }

  listEmployees(companyId: string, query: EmployeeListQuery): Promise<HrList<HrEmployee>> {
    return transaction(this.pool, async (client) => {
      const { branchId, departmentId } = query;
      if (branchId !== undefined) await requireReference(client, companyId, 'branch', branchId);
      if (departmentId !== undefined) await requireReference(client, companyId, 'department', departmentId);
      return listPage<HrEmployee>(client, employeeColumns, `
        FROM dawam_demo.employees WHERE company_id = $1
          AND (strpos(lower(display_name), lower($2)) > 0 OR strpos(lower(id), lower($2)) > 0
               OR strpos(lower(coalesce(job_title, '')), lower($2)) > 0)
          AND ($3::text IS NULL OR branch_id = $3) AND ($4::text IS NULL OR department_id = $4)`,
      [companyId, query.q?.trim() ?? '', branchId ?? null, departmentId ?? null], query);
    }, true);
  }

  async getEmployee(companyId: string, id: string): Promise<HrEmployee> {
    const { rows: [row] } = await this.pool.query<HrEmployee>(
      `SELECT ${employeeColumns} FROM dawam_demo.employees WHERE company_id = $1 AND id = $2`, [companyId, id],
    );
    return required(row);
  }

  updateEmployee(actor: HrActor, id: string, update: EmployeeUpdate): Promise<HrEmployee> {
    return this.mutate(actor, async (client) => {
      const { rows: [target] } = await client.query<HrEmployee>(
        `SELECT ${employeeColumns} FROM dawam_demo.employees WHERE company_id = $1 AND id = $2 FOR UPDATE`,
        [actor.companyId, id],
      );
      const current = required(target);
      const { displayName, departmentId, jobTitle, version } = update;
      if (current.version !== version) versionConflict();
      if (departmentId !== null) await requireReference(client, actor.companyId, 'department', departmentId, true);
      const fields = changedFields(current, version, { displayName, departmentId, jobTitle });
      if (!fields.length) return current;
      const { rows: [row] } = await client.query<HrEmployee>(
        `UPDATE dawam_demo.employees SET display_name = $3, department_id = $4, job_title = $5, version = version + 1
         WHERE company_id = $1 AND id = $2 AND version = $6 RETURNING ${employeeColumns}`,
        [actor.companyId, id, displayName, departmentId, jobTitle, version],
      );
      return audit(client, actor, 'employee', 'update', row, fields);
    });
  }
}
