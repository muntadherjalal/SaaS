import type { Principal } from '../auth.ts';
import { ApiError, isValidMaxShiftHours, isValidTimeZone } from '../domain.ts';
import type { CompanyUpdate, EmployeeListQuery, EmployeeUpdate, ListQuery, OrganizationCreate, OrganizationUpdate } from './types.ts';

const unsafeText = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;
const recordId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function invalid(): never {
  throw new ApiError(400, 'INVALID_REQUEST', 'The request does not match the Core HR contract.');
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return invalid();
  }
}

function validContextId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const decoded = decode(value);
  return decoded.length > 0 && [...decoded].length <= 128 && !unsafeText.test(decoded) && encodeURIComponent(decoded) === value;
}

export function requireHrContext(header: string | undefined, actor: Principal): void {
  if (!header || /[^\x20-\x7e]/.test(header)) invalid();
  let context: unknown;
  try {
    context = JSON.parse(header);
  } catch {
    invalid();
  }
  if (!Array.isArray(context) || context.length !== 4 || JSON.stringify(context) !== header) invalid();
  const [id, companyId, role, employeeId] = context;
  if (!validContextId(id) || !validContextId(companyId) ||
      (role !== 'admin' && role !== 'accountant' && role !== 'employee' && role !== 'kiosk') ||
      (employeeId !== null && !validContextId(employeeId))) invalid();
  const expected = JSON.stringify([
    encodeURIComponent(actor.id), encodeURIComponent(actor.companyId), actor.role,
    actor.employeeId === null ? null : encodeURIComponent(actor.employeeId),
  ]);
  if (header !== expected) {
    throw new ApiError(409, 'SESSION_SCOPE_CHANGED', 'The signed-in account context has changed.');
  }
}

function queryParams(url: string, allowed: readonly string[]): Map<string, string> {
  const start = url.indexOf('?');
  const path = start === -1 ? url : url.slice(0, start);
  if (/\\|#|%2f|%5c|%00/i.test(path) || path.includes('//')) invalid();
  const query = start === -1 ? '' : url.slice(start + 1);
  const params = new Map<string, string>();
  if (query === '') return params;
  for (const part of query.split('&')) {
    const separator = part.indexOf('=');
    const key = decode((separator === -1 ? part : part.slice(0, separator)).replaceAll('+', ' '));
    if (!allowed.includes(key) || params.has(key)) invalid();
    params.set(key, separator === -1 ? '' : decode(part.slice(separator + 1).replaceAll('+', ' ')));
  }
  return params;
}

export function requireNoQuery(url: string): void {
  queryParams(url, []);
}

export function requireOwnProfilePath(url: string): void {
  requireNoQuery(url);
  // The router decodes unreserved characters before matching static routes.
  if (url.split('?', 1)[0] !== '/api/v1/hr/employees/me') invalid();
}

function pageNumber(raw: string | undefined, fallback: number, max: number): number {
  if (raw === undefined) return fallback;
  if (!/^[1-9][0-9]*$/.test(raw)) invalid();
  const value = Number(raw);
  if (value > max) invalid();
  return value;
}

function listFields(params: Map<string, string>): ListQuery {
  const q = params.get('q');
  if (q !== undefined && (unsafeText.test(q) || [...q.trim()].length > 120)) invalid();
  return {
    page: pageNumber(params.get('page'), 1, 10_000),
    pageSize: pageNumber(params.get('pageSize'), 25, 100),
    ...(q === undefined ? {} : { q: q.trim() }),
  };
}

export function organizationQuery(url: string): ListQuery {
  return listFields(queryParams(url, ['q', 'page', 'pageSize']));
}

export function employeeQuery(url: string): EmployeeListQuery {
  const params = queryParams(url, ['q', 'page', 'pageSize', 'branchId', 'departmentId']);
  const result: EmployeeListQuery = listFields(params);
  const branchId = params.get('branchId');
  const departmentId = params.get('departmentId');
  if (branchId !== undefined) result.branchId = lookupId(branchId);
  if (departmentId !== undefined) result.departmentId = lookupId(departmentId);
  return result;
}

export function lookupId(value: unknown): string {
  if (typeof value !== 'string' || !recordId.test(value) || value === 'me') invalid();
  return value;
}

function bodyFields(body: unknown, keys: readonly string[]): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body) ||
      Object.keys(body).length !== keys.length || !keys.every((key) => Object.hasOwn(body, key))) invalid();
  return body as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || unsafeText.test(value)) invalid();
  const canonical = value.trim();
  if (canonical.length === 0 || [...canonical].length > 120) invalid();
  return canonical;
}

function version(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2_147_483_647) invalid();
  return value;
}

function optionalBodyFields(
  body: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) invalid();
  const keys = Object.keys(body);
  if (!requiredKeys.every((key) => Object.hasOwn(body, key))) invalid();
  if (!keys.every((key) => requiredKeys.includes(key) || optionalKeys.includes(key))) invalid();
  return body as Record<string, unknown>;
}

export function companyUpdate(body: unknown): CompanyUpdate {
  const fields = optionalBodyFields(
    body,
    ['displayName', 'preferredLocale', 'accent', 'version'],
    ['timezone', 'maxShiftHours'],
  );
  const { preferredLocale, accent } = fields;
  if ((preferredLocale !== 'en' && preferredLocale !== 'ar') ||
      (accent !== 'blue' && accent !== 'teal' && accent !== 'purple' && accent !== 'amber')) invalid();
  const result: CompanyUpdate = {
    displayName: text(fields.displayName),
    preferredLocale,
    accent,
    version: version(fields.version),
  };
  if (Object.hasOwn(fields, 'timezone')) {
    if (typeof fields.timezone !== 'string' || unsafeText.test(fields.timezone) || !isValidTimeZone(fields.timezone.trim())) {
      invalid();
    }
    result.timezone = fields.timezone.trim();
  }
  if (Object.hasOwn(fields, 'maxShiftHours')) {
    if (!isValidMaxShiftHours(fields.maxShiftHours)) invalid();
    result.maxShiftHours = fields.maxShiftHours;
  }
  return result;
}

export function organizationCreate(body: unknown): OrganizationCreate {
  const { id, name } = bodyFields(body, ['id', 'name']);
  if (typeof id !== 'string' || !uuidV4.test(id)) invalid();
  return { id, name: text(name) };
}

export function organizationUpdate(body: unknown): OrganizationUpdate {
  const fields = bodyFields(body, ['name', 'version']);
  return { name: text(fields.name), version: version(fields.version) };
}

export function employeeUpdate(body: unknown): EmployeeUpdate {
  const fields = bodyFields(body, ['displayName', 'departmentId', 'jobTitle', 'version']);
  return {
    displayName: text(fields.displayName), departmentId: fields.departmentId === null ? null : lookupId(fields.departmentId),
    jobTitle: fields.jobTitle === null ? null : text(fields.jobTitle), version: version(fields.version),
  };
}
