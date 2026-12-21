import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { ApiError } from '../src/domain.ts';
import type { HrRepository } from '../src/hr/repository.ts';
import { MemoryRepository } from '../src/repository.ts';
import { MemoryAuthRepository } from './auth-memory.ts';
import { api, host, hrHeaders, origin, signIn } from './helpers.ts';

const prefix = api + '/hr';
const newId = '00000000-0000-4000-8000-000000000040';
const company = {
  displayName: 'Synthetic Company',
  preferredLocale: 'ar',
  accent: 'blue',
  timezone: 'Asia/Baghdad',
  maxShiftHours: 16,
  version: 1,
} as const;
const organization = { name: 'Synthetic Unit', version: 1 };
const profile = { displayName: 'Synthetic Employee', departmentId: null, jobTitle: null, version: 1 };

function setup(t: TestContext, auth = new MemoryAuthRepository()) {
  const hr: HrRepository = {
    async getCompany(id) { return { id, ...company }; },
    async updateCompany(actor, update) {
      return {
        id: actor.companyId,
        displayName: update.displayName,
        preferredLocale: update.preferredLocale,
        accent: update.accent,
        timezone: update.timezone ?? company.timezone,
        maxShiftHours: update.maxShiftHours ?? company.maxShiftHours,
        version: update.version + 1,
      };
    },
    async listOrganization(_companyId, _kind, { page, pageSize }) { return { items: [], total: 0, page, pageSize }; },
    async getOrganization(_companyId, _kind, id) { return { id, ...organization }; },
    async createOrganization(_actor, _kind, input) { return { ...input, version: 1 }; },
    async updateOrganization(_actor, _kind, id, update) { return { id, ...update, version: update.version + 1 }; },
    async listEmployees(_companyId, { page, pageSize }) { return { items: [], total: 0, page, pageSize }; },
    async getEmployee(companyId, id) {
      if (id === 'foreign' || id === 'missing') throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'The requested resource was not found.');
      return { id, ...profile, branchId: companyId === 'company-2' ? 'branch-2' : 'branch-1' };
    },
    async updateEmployee(_actor, id, update) { return { id, ...update, branchId: 'branch-1', version: update.version + 1 }; },
  };
  const app = createApp(new MemoryRepository(), auth, { hr });
  t.after(() => app.close());
  return { app, hr };
}

function errorOf(response: { statusCode: number; headers: Record<string, unknown>; json: () => unknown }, status: number, code: string) {
  assert.equal(response.statusCode, status);
  assert.equal(response.headers['cache-control'], 'no-store');
  const body = response.json() as { error: { code: string; message: string } };
  assert.deepEqual(body, { error: { code, message: body.error.message } });
  assert.equal(typeof body.error.message, 'string');
  return body;
}

test('HR role matrix covers every registered action with verified session scope', async (t) => {
  const { app, hr } = setup(t);
  const companyRead = t.mock.method(hr, 'getCompany');
  const getEmployee = t.mock.method(hr, 'getEmployee');
  const employeeWrite = t.mock.method(hr, 'updateEmployee');
  const roles = ['admin', 'accountant', 'employee', 'kiosk'] as const;
  const directory = ['admin', 'accountant'];
  const cases: { path: string; roles: readonly string[]; payload?: object; status?: number }[] = [
    { path: '/company', roles },
    { path: '/company/update', roles: ['admin'], payload: company },
    ...['/branches', '/departments'].flatMap((path) => [
      { path, roles: directory },
      { path: path + '/existing', roles: directory },
      { path, roles: ['admin'], payload: { id: newId, name: organization.name }, status: 201 },
      { path: path + '/existing/update', roles: ['admin'], payload: organization },
    ]),
    { path: '/employees', roles: directory },
    { path: '/employees/employee-2', roles: directory },
    { path: '/employees/me', roles: ['employee'] },
    { path: '/employees/employee-2/update', roles: ['admin'], payload: profile },
  ];
  for (const [index, username] of ['admin', 'accountant', 'employee-3', 'kiosk'].entries()) {
    const headers = hrHeaders(await signIn(app, username));
    for (const route of cases) {
      const response = await app.inject({
        method: route.payload ? 'POST' : 'GET', url: prefix + route.path, headers,
        ...(route.payload ? { payload: route.payload } : {}),
      });
      if (route.roles.includes(roles[index]!)) {
        assert.equal(response.statusCode, route.status ?? 200, route.path);
        assert.equal(response.headers['cache-control'], 'no-store');
        if (route.path === '/employees/me') {
          assert.deepEqual(response.json(), { id: 'employee-3', ...profile, branchId: 'branch-2' });
        }
      } else errorOf(response, 403, 'FORBIDDEN');
    }
  }
  assert.deepEqual(companyRead.mock.calls.map(({ arguments: args }) => args),
    [['company-1'], ['company-1'], ['company-2'], ['company-1']]);
  assert.deepEqual(getEmployee.mock.calls.map(({ arguments: args }) => args),
    [['company-1', 'employee-2'], ['company-1', 'employee-2'], ['company-2', 'employee-3']]);
  assert.deepEqual(employeeWrite.mock.calls[0]?.arguments, [{ companyId: 'company-1', id: 'admin' }, 'employee-2', profile]);
  assert.equal(employeeWrite.mock.callCount(), 1);
});

test('HR proof is required for reads and writes and invalid proof leaves the idle clock untouched', async (t) => {
  let now = 0;
  const auth = new MemoryAuthRepository(() => now);
  const { app, hr } = setup(t, auth);
  const find = t.mock.method(auth, 'findSession');
  const touch = t.mock.method(auth, 'touchSession');
  const read = t.mock.method(hr, 'getCompany');
  const admin = await signIn(app, 'admin');
  const other = await signIn(app, 'admin-2');
  const { 'x-dawam-csrf': proof, ...headers } = hrHeaders(admin);
  const write = { method: 'POST', url: prefix + '/company/update', payload: company } as const;
  const get = { url: prefix + '/company' };
  errorOf(await app.inject({ ...get, headers: { host, 'x-dawam-demo-actor': 'admin' } }), 401, 'AUTH_REQUIRED');
  now = 29 * 60_000;
  for (const route of [get, write]) {
    errorOf(await app.inject({ ...route, headers }), 403, 'CSRF_INVALID');
    for (const value of ['malformed', other.csrf, [proof, proof], proof + ', ' + proof]) {
      errorOf(await app.inject({ ...route, headers: { ...headers, 'x-dawam-csrf': value } }), 403, 'CSRF_INVALID');
    }
    errorOf(await app.inject({ ...route, headers: { ...headers, cookie: other.cookie, 'x-dawam-csrf': proof } }), 403, 'CSRF_INVALID');
  }
  assert.equal(touch.mock.callCount(), 0);
  assert.equal(read.mock.callCount(), 0);
  now = 30 * 60_000;
  errorOf(await app.inject({ ...get, headers: hrHeaders(admin) }), 401, 'AUTH_REQUIRED');
  const renewed = hrHeaders(await signIn(app, 'admin'));
  const previousFinds = find.mock.callCount();
  assert.equal((await app.inject({ ...get, headers: renewed })).statusCode, 200);
  assert.equal(touch.mock.callCount(), 1);
  // The memory touch itself calls findSession. The route adds one lookup and one touch.
  assert.equal(find.mock.callCount() - previousFinds, 2);
  assert.equal(read.mock.callCount(), 1);
  errorOf(await app.inject({ url: api + '/attendance', headers: { host, cookie: renewed.cookie } }), 403, 'CSRF_INVALID');
  assert.equal((await app.inject({ url: api + '/attendance', headers: renewed })).statusCode, 200);
});

test('HR requires a distinct canonical context and detects changes under the same actor ID', async (t) => {
  const auth = new MemoryAuthRepository();
  const { app, hr } = setup(t, auth);
  const read = t.mock.method(hr, 'getCompany');
  const { 'x-dawam-hr-context': context, ...headers } = hrHeaders(await signIn(app, 'admin'));
  const request = { url: prefix + '/company' };
  errorOf(await app.inject({ ...request, headers }), 400, 'INVALID_REQUEST');
  for (const value of [
    [context, context], context + ', ' + context, '[]', '{}', '["admin","company-1","admin"]', '["", "company-1", "admin", null]',
    '["admin","company-1","admin",1]', '["admin","company-1","root",null]', '["admin","company-1","admin", null]',
    '["%61dmin","company-1","admin",null]', '["bad%GG","company-1","admin",null]', '["bad%00","company-1","admin",null]',
    '["a%2fb","company-1","admin",null]', '["\\u0061dmin","company-1","admin",null]',
  ]) {
    errorOf(await app.inject({ ...request, headers: { ...headers, 'x-dawam-hr-context': value } }), 400, 'INVALID_REQUEST');
  }
  for (const value of [
    '["other","company-1","admin",null]', '["admin","company-2","admin",null]',
    '["admin","%D8%B4%D8%B1%D9%83%D8%A9","admin",null]', '["admin","company-1","admin","someone"]',
  ]) {
    const response = await app.inject({ ...request, headers: { ...headers, 'x-dawam-hr-context': value } });
    errorOf(response, 409, 'SESSION_SCOPE_CHANGED');
    assert.doesNotMatch(response.body, /company-1|"admin"/);
  }
  const find = auth.findSession.bind(auth);
  t.mock.method(auth, 'findSession', async (digest: Buffer) => {
    const session = await find(digest);
    return session && { ...session, principal: { ...session.principal, role: 'accountant' as const } };
  });
  errorOf(await app.inject({ ...request, headers: { ...headers, 'x-dawam-hr-context': context } }), 409, 'SESSION_SCOPE_CHANGED');
  const me = await app.inject({ url: api + '/auth/me', headers: { host, cookie: headers.cookie } });
  assert.equal(me.json().actor.role, 'accountant');
  assert.equal(read.mock.callCount(), 0);
});

test('HR role denial precedes payload validation and unknown methods expose no HR handler', async (t) => {
  const { app, hr } = setup(t);
  const lookup = t.mock.method(hr, 'getEmployee');
  const update = t.mock.method(hr, 'updateEmployee');
  const accountant = hrHeaders(await signIn(app, 'accountant'));
  const employee = hrHeaders(await signIn(app, 'employee-1'));
  const admin = hrHeaders(await signIn(app, 'admin'));
  for (const id of ['missing', 'foreign', '%2F']) {
    errorOf(await app.inject({
      method: 'POST', url: prefix + '/employees/' + id + '/update?unknown=1',
      headers: { ...accountant, 'content-type': 'application/json' }, payload: '{invalid',
    }), 403, 'FORBIDDEN');
    errorOf(await app.inject({
      url: prefix + '/employees/' + id + '?unknown=1', headers: employee,
    }), 403, 'FORBIDDEN');
  }
  errorOf(await app.inject({
    method: 'POST', url: prefix + '/employees/missing/update', headers: { ...admin, 'content-type': 'application/json' },
    payload: '{invalid',
  }), 400, 'INVALID_REQUEST');
  for (const [method, path] of [
    ['HEAD', '/company'], ['HEAD', '/branches/unit'], ['HEAD', '/departments'],
    ['HEAD', '/employees/me'], ['HEAD', '/employees/employee-1'],
    ['OPTIONS', '/employees/employee-1'], ['PUT', '/employees/employee-1/update'],
    ['PATCH', '/company/update'], ['DELETE', '/departments/unit'], ['POST', '/employees'],
  ] as const) {
    const response = await app.inject({ method, url: prefix + path, headers: admin, ...(method === 'POST' ? { payload: profile } : {}) });
    assert.equal(response.statusCode, 404, method + ' ' + path);
    if (method === 'HEAD') assert.equal(response.body, '');
    else errorOf(response, 404, 'NOT_FOUND');
  }
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
});

test('HR enforces fixed origin, host, and JSON for writes and returns safe typed or internal errors', async (t) => {
  const { app, hr } = setup(t);
  const headers = hrHeaders(await signIn(app, 'admin'));
  const { origin: _origin, ...noOrigin } = headers;
  const request = { method: 'POST', url: prefix + '/company/update', payload: company } as const;
  errorOf(await app.inject({ ...request, headers: noOrigin }), 403, 'ORIGIN_DENIED');
  for (const value of ['http://127.0.0.1:5174', [origin, origin], 'null']) {
    const supplied: Record<string, string | string[]> = { ...headers, origin: value };
    errorOf(await app.inject({ ...request, headers: supplied }), 403, 'ORIGIN_DENIED');
  }
  errorOf(await app.inject({ ...request, headers: { ...headers, host: 'unapproved.invalid' } }), 403, 'HOST_DENIED');
  errorOf(await app.inject({ ...request, headers: { ...headers, 'content-type': 'text/plain' }, payload: '{}' }), 415, 'INVALID_REQUEST');
  assert.equal((await app.inject({ url: prefix + '/company', headers: noOrigin })).statusCode, 200);
  errorOf(await app.inject({ url: prefix + '/company', headers: { ...headers, origin: 'http://127.0.0.1:5174' } }), 403, 'ORIGIN_DENIED');
  const missing = errorOf(await app.inject({ url: prefix + '/employees/missing', headers }), 404, 'RESOURCE_NOT_FOUND');
  assert.deepEqual(errorOf(await app.inject({ url: prefix + '/employees/foreign', headers }), 404, 'RESOURCE_NOT_FOUND'), missing);
  t.mock.method(hr, 'getCompany', async () => { throw new Error('private SQL failure'); });
  const response = await app.inject({ url: prefix + '/company', headers });
  errorOf(response, 500, 'INTERNAL_ERROR');
  assert.doesNotMatch(response.body, /private|SQL/);
});

test('HR accepts canonical pagination and filters and rejects ambiguous queries or path IDs', async (t) => {
  const { app, hr } = setup(t);
  const list = t.mock.method(hr, 'listEmployees');
  const detail = t.mock.method(hr, 'getEmployee');
  const headers = hrHeaders(await signIn(app, 'admin'));
  const read = (path: string) => app.inject({ url: prefix + path, headers });
  assert.equal((await read('/employees')).statusCode, 200);
  assert.deepEqual(list.mock.calls[0]?.arguments, ['company-1', { page: 1, pageSize: 25 }]);
  const valid = '/employees?q=%20%25_%D8%B4%20&page=10000&pageSize=100&branchId=branch-1&departmentId=dep_1';
  assert.equal((await read(valid)).statusCode, 200);
  assert.deepEqual(list.mock.calls[1]?.arguments, ['company-1', {
    page: 10000, pageSize: 100, q: '%_ش', branchId: 'branch-1', departmentId: 'dep_1',
  }]);
  assert.equal((await read('/employees?q=%20')).statusCode, 200);
  assert.equal(list.mock.calls[2]?.arguments[1].q, '');
  for (const query of [
    'page=0', 'page=01', 'page=+1', 'page=%2b1', 'page=1.0', 'page=1e2', 'page=1%0A', 'page=10001',
    'pageSize=101', 'pageSize=', 'companyId=company-2', 'q=%00', 'q=%C2%85', 'q=%E2%80%AE', 'q=%ZZ',
    'q=' + 'x'.repeat(121), 'page=1&page=2', 'q=a&%71=b', 'pageSize=1&page%53ize=2',
    'branchId=branch-1&branch%49d=branch-2', 'departmentId=x&%64epartmentId=y',
    'departmentId=', 'branchId=me', 'branchId=x%2Fy', '__proto__=x',
  ]) errorOf(await read('/employees?' + query), 400, 'INVALID_REQUEST');
  for (const path of ['/company?q=', '/branches/unit?companyId=company-2', '/departments?branchId=branch-1']) {
    errorOf(await read(path), 400, 'INVALID_REQUEST');
  }
  const employeeHeaders = hrHeaders(await signIn(app, 'employee-1'));
  errorOf(await app.inject({ url: prefix + '/employees/me?employeeId=employee-2', headers: employeeHeaders }), 400, 'INVALID_REQUEST');
  errorOf(await app.inject({ url: prefix + '/employees/%6de', headers: employeeHeaders }), 400, 'INVALID_REQUEST');
  for (const id of ['has%2Fslash', 'has%5Cbackslash', '%00', '%252F', 'has%20space', 'x'.repeat(129)]) {
    errorOf(await read('/employees/' + id), 400, 'INVALID_REQUEST');
  }
  const malformed = await read('/employees/private%ZZ');
  errorOf(malformed, 400, 'INVALID_REQUEST');
  assert.doesNotMatch(malformed.body, /private|%ZZ/);
  errorOf(await read('/employees/' + 'a'.repeat(1025)), 400, 'INVALID_REQUEST');
  errorOf(await read('/employees%2Fme'), 404, 'NOT_FOUND');
  errorOf(await app.inject({ url: 'test://local' + prefix + '/employees/a\\b', headers }), 400, 'INVALID_REQUEST');
  errorOf(await read('/branches/me'), 400, 'INVALID_REQUEST');
  assert.equal((await read('/employees/' + 'a'.repeat(128))).statusCode, 200);
  assert.equal((await read('/employees/%65mployee-1')).statusCode, 200);
  assert.deepEqual(detail.mock.calls.map(({ arguments: args }) => args), [
    ['company-1', 'a'.repeat(128)], ['company-1', 'employee-1'],
  ]);
  assert.equal(list.mock.callCount(), 3);
});

test('HR write bodies require exact fields and preserve canonical Unicode and explicit nulls', async (t) => {
  const { app, hr } = setup(t);
  const update = t.mock.method(hr, 'updateEmployee');
  const headers = hrHeaders(await signIn(app, 'admin'));
  const write = (path: string, payload: object) => app.inject({ method: 'POST', url: prefix + path, headers, payload });
  for (const body of [
    { ...company, companyId: 'company-2' }, { ...company, accent: 'red' }, { ...company, preferredLocale: 'es' },
    { ...company, timezone: 'Invalid/Timezone' }, { ...company, timezone: '' }, { ...company, timezone: 'UTC\n' },
    { ...company, maxShiftHours: 0 }, { ...company, maxShiftHours: 25 }, { ...company, maxShiftHours: 12.5 },
    { ...company, maxShiftHours: '16' },
    { ...company, version: '1' }, { ...company, version: 0 }, { ...company, version: 1.5 },
    { ...company, version: 2147483648 }, { ...company, displayName: '' }, { ...company, displayName: '\u0085x' },
    { ...company, displayName: 'x\u202e' }, { ...company, displayName: '😀'.repeat(121) }, { ...company, displayName: '\ud800' },
  ]) errorOf(await write('/company/update', body), 400, 'INVALID_REQUEST');
  assert.equal((await write('/company/update', { ...company, displayName: '😀'.repeat(120) })).statusCode, 200);
  const policyUpdated = await write('/company/update', { ...company, timezone: 'UTC', maxShiftHours: 12 });
  assert.equal(policyUpdated.statusCode, 200);
  assert.equal(policyUpdated.json().timezone, 'UTC');
  assert.equal(policyUpdated.json().maxShiftHours, 12);
  for (const body of [
    { id: 'test-branch', name: 'branch' }, { id: 'ABCDEF00-0000-4000-8000-000000000040', name: 'branch' },
    { id: newId.replace('-4000-', '-5000-'), name: 'branch' }, { id: newId, name: false }, { id: newId, name: 'branch', version: 1 },
  ]) errorOf(await write('/branches', body), 400, 'INVALID_REQUEST');
  const created = await write('/departments', { id: newId, name: '  العمليات  ' });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.json(), { id: newId, name: 'العمليات', version: 1 });
  errorOf(await write('/branches/branch-1/update', { name: 'New' }), 400, 'INVALID_REQUEST');
  errorOf(await write('/branches/branch-1/update?unexpected=1', organization), 400, 'INVALID_REQUEST');
  const path = '/employees/employee-1/update';
  for (const body of [
    [], { displayName: 'Name', departmentId: null, version: 1 }, { displayName: 'Name', jobTitle: null, version: 1 },
    { ...profile, jobTitle: '  ' }, { ...profile, departmentId: '' }, { ...profile, departmentId: 'other/department' },
    { ...profile, payRate: 1 }, { ...profile, payPolicy: 'hourly' }, { ...profile, branchId: 'branch-2' },
    { ...profile, id: 'employee-2' }, { ...profile, role: 'admin' }, { ...profile, actor: 'admin-2' },
  ]) errorOf(await write(path, body), 400, 'INVALID_REQUEST');
  const updated = await write(path, { ...profile, displayName: '  اسم تجريبي  ' });
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(update.mock.calls[0]?.arguments, [
    { companyId: 'company-1', id: 'admin' }, 'employee-1', { ...profile, displayName: 'اسم تجريبي' },
  ]);
  assert.equal(update.mock.callCount(), 1);
});
