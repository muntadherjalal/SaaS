import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import { AuthService } from '../src/auth.ts';
import { assertAuthRuntime } from '../src/config.ts';
import { LoginLimits } from '../src/login-limits.ts';
import { hashPassword, verifyPassword } from '../src/password.ts';
import { createDemoPool } from '../src/postgres.ts';
import { MemoryRepository } from '../src/repository.ts';
import { MemoryAuthRepository, testPassword } from './auth-memory.ts';
import { api, attemptLogin, createTestApp, host, hrHeaders, origin, punch, signIn } from './helpers.ts';

const loginUrl = api + '/auth/login';
const meUrl = api + '/auth/me';
const logoutUrl = api + '/auth/logout';
const eventsUrl = api + '/attendance/events';
const thirtyMinutes = 30 * 60_000;
const legacyRoutes = [
  { method: 'GET', url: api + '/demo/bootstrap' },
  { method: 'GET', url: api + '/attendance' },
  { method: 'GET', url: api + '/payroll/preview?employeeId=employee-1&month=2026-12' },
  { method: 'POST', url: eventsUrl, payload: punch() },
] as const;

test('login issues a fresh host-only cookie, /me returns the same actor and CSRF, logout revokes it', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const loggedIn = await attemptLogin(app, ' EMPLOYEE-3 ');
  assert.equal(loggedIn.statusCode, 200);
  assert.match(String(loggedIn.headers['set-cookie']), /^dawam_v4_session=[A-Za-z0-9_-]{43}; Max-Age=28800; HttpOnly; SameSite=Strict; Path=\/$/);
  assert.equal(loggedIn.headers['cache-control'], 'no-store');
  assert.equal(loggedIn.headers['access-control-allow-credentials'], undefined);
  assert.equal(loggedIn.headers['access-control-allow-origin'], undefined);
  const cookie = String(loggedIn.headers['set-cookie']).split(';', 1)[0]!;
  const body = loggedIn.json();
  assert.deepEqual(Object.keys(body).sort(), ['actor', 'csrfToken', 'deadlineMs', 'sessionRef']);
  assert.deepEqual(body.actor, { id: 'employee-3', role: 'employee', companyId: 'company-2', employeeId: 'employee-3' });
  assert.match(body.csrfToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(loggedIn.body.includes(cookie.split('=')[1]!), false);
  assert.equal(loggedIn.body.includes(testPassword), false);

  const me = await app.inject({ url: meUrl, headers: { host, cookie, 'x-dawam-demo-actor': 'admin' } });
  assert.equal(me.statusCode, 200);
  assert.deepEqual(me.json(), body);
  const replacement = await signIn(app, 'employee-3', cookie);
  const independent = await signIn(app, 'employee-3');
  assert.notEqual(replacement.cookie, cookie);
  assert.notEqual(replacement.csrf, body.csrfToken);
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie } })).statusCode, 401);

  const logout = await app.inject({
    method: 'POST', url: logoutUrl,
    headers: { host, origin, cookie: replacement.cookie, 'x-dawam-csrf': replacement.csrf },
  });
  assert.equal(logout.statusCode, 204);
  assert.equal(logout.headers['set-cookie'], 'dawam_v4_session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/');
  assert.equal(logout.headers['cache-control'], 'no-store');
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie: replacement.cookie } })).statusCode, 401);
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie: independent.cookie } })).statusCode, 200);
});

test('public health stays loopback-only and protected endpoints fail closed without one valid cookie', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  assert.deepEqual((await app.inject({ url: '/health', headers: { host } })).json(), { status: 'ok' });
  assert.equal((await app.inject({ url: '/health', headers: { host: new URL(origin).host } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/health', headers: { host: '127.0.0.1:3002' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/health', headers: { host: '127.0.0.1:5174' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/health', headers: { host: 'unapproved.invalid' } })).statusCode, 403);
  const { cookie } = await signIn(app, 'employee-1');
  const routes = [
    ['GET', meUrl], ['GET', api + '/demo/bootstrap'], ['GET', api + '/attendance'],
    ['GET', api + '/payroll/preview?month=2026-12&employeeId=employee-1'],
    ['POST', eventsUrl], ['POST', logoutUrl],
  ] as const;
  for (const [method, url] of routes) {
    for (const candidate of [undefined, 'dawam_v4_session=malformed', cookie + '; ' + cookie,
      'dawam_v4_session=' + randomBytes(32).toString('base64url'), cookie.replace(/^dawam_v4_session=/, 'dawam_session=')]) {
      const response = await app.inject({
        method, url,
        headers: { host, origin, 'x-dawam-demo-actor': 'admin', ...(candidate ? { cookie: candidate } : {}) },
        ...(url === eventsUrl ? { payload: punch() } : {}),
      });
      assert.equal(response.statusCode, 401, url);
      assert.equal(response.json().error.code, 'AUTH_REQUIRED');
      assert.equal(response.headers['cache-control'], 'no-store');
    }
  }
});

test('writes require exact Origin, JSON where applicable, and a session-bound CSRF token', async (t) => {
  const app = createTestApp();
  t.after(() => app.close());
  const first = await signIn(app, 'employee-1');
  const second = await signIn(app, 'employee-2');
  const { origin: _validOrigin, ...validHeaders } = hrHeaders(first);
  for (const url of [loginUrl, logoutUrl, eventsUrl]) {
    const payload = url === loginUrl ? { username: 'employee-1', password: testPassword } : url === eventsUrl ? punch() : undefined;
    for (const supplied of [undefined, 'null', 'http://localhost:5175', 'http://127.0.0.1:5174', origin + '/', origin + ', ' + origin]) {
      const response = await app.inject({
        method: 'POST', url, headers: { ...validHeaders, ...(supplied ? { origin: supplied } : {}) },
        ...(payload ? { payload } : {}),
      });
      assert.equal(response.statusCode, 403, url);
      assert.equal(response.json().error.code, 'ORIGIN_DENIED');
      assert.equal(response.headers['access-control-allow-origin'], undefined);
      assert.equal(response.headers['set-cookie'], undefined);
    }
  }
  for (const url of [logoutUrl, eventsUrl]) {
    for (const supplied of [undefined, 'malformed', second.csrf, first.csrf + ', ' + first.csrf]) {
      const response = await app.inject({
        method: 'POST', url,
        headers: { host, origin, cookie: first.cookie, ...(supplied ? { 'x-dawam-csrf': supplied } : {}) },
        ...(url === eventsUrl ? { payload: punch() } : {}),
      });
      assert.equal(response.statusCode, 403);
      assert.equal(response.json().error.code, 'CSRF_INVALID');
    }
  }
  for (const url of [loginUrl, eventsUrl]) {
    const response = await app.inject({
      method: 'POST', url, headers: { ...validHeaders, origin, 'content-type': 'text/plain' }, payload: '{}',
    });
    assert.equal(response.statusCode, 415);
  }
  const result = await app.inject({ url: api + '/attendance', headers: validHeaders });
  assert.deepEqual(result.json(), { events: [] });
});

test('each legacy route requires distinct current CSRF and canonical context before repository access', async (t) => {
  const accounts = new MemoryAuthRepository();
  const attendance = new MemoryRepository();
  const auth = new AuthService(accounts);
  const app = createApp(attendance, accounts, { auth });
  t.after(() => app.close());
  const inspect = t.mock.method(auth, 'inspectSession');
  const touch = t.mock.method(accounts, 'touchSession');
  const employees = t.mock.method(attendance, 'listEmployees');
  const lookup = t.mock.method(attendance, 'findEmployee');
  const payroll = t.mock.method(attendance, 'listPayrollEvents');
  const events = t.mock.method(attendance, 'listEvents');
  const writes = t.mock.method(attendance, 'capture');
  const first = hrHeaders(await signIn(app, 'employee-1'));
  const other = hrHeaders(await signIn(app, 'employee-3'));
  const { 'x-dawam-csrf': csrf, 'x-dawam-hr-context': context, ...base } = first;

  for (const route of legacyRoutes) {
    const reject = async (headers: Record<string, string | string[]>, status: number, code: string) => {
      const previous = inspect.mock.callCount();
      const response = await app.inject({ ...route, headers });
      assert.equal(response.statusCode, status, route.url);
      assert.equal(response.json().error.code, code, route.url);
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(inspect.mock.callCount() - previous, 1, route.url);
    };
    const previousTouches = touch.mock.callCount();
    await reject({ ...base, 'x-dawam-hr-context': context }, 403, 'CSRF_INVALID');
    for (const proof of [[csrf, csrf], 'invalid', other['x-dawam-csrf']]) {
      await reject({ ...base, 'x-dawam-csrf': proof, 'x-dawam-hr-context': context }, 403, 'CSRF_INVALID');
    }
    assert.equal(touch.mock.callCount(), previousTouches, route.url);
    await reject({ ...base, 'x-dawam-csrf': csrf }, 400, 'INVALID_REQUEST');
    for (const value of [[context, context], '[]', '["%65mployee-1","company-1","employee","employee-1"]']) {
      await reject({ ...base, 'x-dawam-csrf': csrf, 'x-dawam-hr-context': value }, 400, 'INVALID_REQUEST');
    }
    await reject({ ...first, 'x-dawam-hr-context': other['x-dawam-hr-context'] }, 409, 'SESSION_SCOPE_CHANGED');
    assert.equal(touch.mock.callCount(), previousTouches, route.url);
  }
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(payroll.mock.callCount(), 0);
  assert.equal(employees.mock.callCount(), 0);
  assert.equal(events.mock.callCount(), 0);
  assert.equal(writes.mock.callCount(), 0);
});

test('A-to-B-to-A cookie replacement rejects stale tab proof on every legacy route and preserves replay', async (t) => {
  const attendance = new MemoryRepository();
  const app = createTestApp(attendance);
  t.after(() => app.close());
  const writes = t.mock.method(attendance, 'capture');
  const firstA = hrHeaders(await signIn(app, 'employee-1'));
  const b = hrHeaders(await signIn(app, 'employee-3', firstA.cookie));
  for (const route of legacyRoutes) {
    for (const [headers, status, code] of [
      [firstA, 401, 'AUTH_REQUIRED'],
      [{ ...firstA, cookie: b.cookie }, 403, 'CSRF_INVALID'],
      [{ ...b, 'x-dawam-hr-context': firstA['x-dawam-hr-context'] }, 409, 'SESSION_SCOPE_CHANGED'],
    ] as const) {
      const response = await app.inject({ ...route, headers });
      assert.equal(response.statusCode, status, route.url);
      assert.equal(response.json().error.code, code, route.url);
    }
  }
  const restoredA = hrHeaders(await signIn(app, 'employee-1', b.cookie));
  for (const route of legacyRoutes) {
    for (const [headers, status, code] of [
      [firstA, 401, 'AUTH_REQUIRED'],
      [b, 401, 'AUTH_REQUIRED'],
      [{ ...firstA, cookie: restoredA.cookie }, 403, 'CSRF_INVALID'],
      [{ ...b, cookie: restoredA.cookie }, 403, 'CSRF_INVALID'],
      [{ ...restoredA, 'x-dawam-hr-context': b['x-dawam-hr-context'] }, 409, 'SESSION_SCOPE_CHANGED'],
    ] as const) {
      const response = await app.inject({ ...route, headers });
      assert.equal(response.statusCode, status, route.url);
      assert.equal(response.json().error.code, code, route.url);
    }
  }
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(await attendance.listEvents('company-1'), []);
  assert.deepEqual(await attendance.listEvents('company-2'), []);
  for (const route of legacyRoutes) {
    assert.equal((await app.inject({ ...route, headers: restoredA })).statusCode, 200, route.url);
  }
  const accepted = await attendance.listEvents('company-1');
  assert.equal(accepted.length, 1);
  const retry = await app.inject({ method: 'POST', url: eventsUrl, payload: punch(), headers: restoredA });
  assert.equal(retry.statusCode, 200);
  assert.deepEqual(retry.json(), accepted[0]);
  assert.deepEqual(await attendance.listEvents('company-1'), accepted);
  assert.deepEqual(await attendance.listEvents('company-2'), []);
});

test('legacy proof binds the principal returned by authentication and retains role denials', async (t) => {
  const accounts = new MemoryAuthRepository();
  const attendance = new MemoryRepository();
  const app = createApp(attendance, accounts);
  t.after(() => app.close());
  const writes = t.mock.method(attendance, 'capture');
  const admin = hrHeaders(await signIn(app, 'admin'));
  const kiosk = hrHeaders(await signIn(app, 'kiosk'));
  const employee = hrHeaders(await signIn(app, 'employee-2'));
  for (const [route, headers] of [[legacyRoutes[3], admin], [legacyRoutes[1], kiosk], [legacyRoutes[2], employee]] as const) {
    const response = await app.inject({ ...route, headers });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error.code, 'FORBIDDEN');
  }
  const originalTouch = accounts.touchSession.bind(accounts);
  t.mock.method(accounts, 'touchSession', async (...args: Parameters<typeof originalTouch>) => {
    const session = await originalTouch(...args);
    return session && { ...session, principal: { ...session.principal, role: 'accountant' as const } };
  });
  for (const route of legacyRoutes) {
    const response = route.method === 'POST'
      ? await app.inject({ ...route, headers: kiosk, payload: punch({ source: 'KIOSK', verification: 'DEMO_PIN' }) })
      : await app.inject({ ...route, headers: admin });
    assert.equal(response.statusCode, 409, route.url);
    assert.equal(response.json().error.code, 'SESSION_SCOPE_CHANGED');
  }
  assert.equal(writes.mock.callCount(), 0);
});

test('unknown, wrong-password and disabled accounts have a generic failure with equivalent verification work', async (t) => {
  const repository = new MemoryAuthRepository();
  repository.setEnabled('employee-2', false);
  const calls: Buffer[] = [];
  const auth = new AuthService(repository, new LoginLimits(), async (password, verifier) => {
    calls.push(verifier.salt);
    return verifyPassword(password, verifier);
  });
  const app = createApp(new MemoryRepository(), repository, { auth });
  t.after(() => app.close());

  const wrong = await attemptLogin(app, 'employee-1', 'wrong-synthetic-input');
  const unknown = await attemptLogin(app, 'unknown');
  const disabled = await attemptLogin(app, 'employee-2');
  for (const response of [wrong, unknown, disabled]) {
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json(), { error: { code: 'AUTH_INVALID', message: 'Invalid username or password.' } });
    assert.equal(response.headers['set-cookie'], undefined);
  }
  assert.equal(calls.length, 3);
  assert.notDeepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[1], calls[2]);

  const first = await hashPassword(testPassword);
  const second = await hashPassword(testPassword);
  assert.equal(first.version, 1);
  assert.ok(first.salt.length >= 16);
  assert.notDeepEqual(first.salt, second.salt);
  assert.equal(await verifyPassword(testPassword, first), true);
  assert.equal(await verifyPassword(testPassword + ' ', first), false);
});

test('idle and absolute expiry reject at the boundary and invalid CSRF does not refresh idle time', async (t) => {
  let now = 1_000_000;
  const app = createApp(new MemoryRepository(), new MemoryAuthRepository(() => now));
  t.after(() => app.close());
  const idle = await signIn(app, 'employee-1');
  now += thirtyMinutes - 1;
  const bad = await app.inject({
    method: 'POST', url: eventsUrl, headers: { host, origin, cookie: idle.cookie }, payload: punch(),
  });
  assert.equal(bad.statusCode, 403);
  const inspected = await app.inject({ url: meUrl, headers: { host, cookie: idle.cookie } });
  assert.equal(inspected.statusCode, 200);
  assert.equal(inspected.json().deadlineMs, now + 1);
  now++;
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie: idle.cookie } })).statusCode, 401);

  const absolute = await signIn(app, 'employee-1');
  const deadline = now + 8 * 60 * 60_000;
  for (; now < deadline - 60_000; now += 29 * 60_000) {
    assert.equal((await app.inject({ url: '/api/v1/demo/bootstrap', headers: hrHeaders(absolute) })).statusCode, 200);
  }
  now = deadline - 1;
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie: absolute.cookie } })).statusCode, 200);
  now++;
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie: absolute.cookie } })).statusCode, 401);
});

test('malformed persisted principals never reach attendance or payroll repositories', async (t) => {
  const auth = new MemoryAuthRepository();
  const attendance = new MemoryRepository();
  let calls = 0;
  attendance.listEmployees = async () => { calls++; return []; };
  attendance.listEvents = async () => { calls++; return []; };
  const app = createApp(attendance, auth);
  t.after(() => app.close());
  const headers = hrHeaders(await signIn(app, 'employee-1'));
  const original = auth.findSession.bind(auth);
  for (const alteration of [
    { role: 'unsupported' }, { employeeId: null }, { employeeId: undefined }, { employeeId: 'employee-2' },
    { employee: null }, { companyId: 'company-2' },
    { branch: { id: 'branch-2', name: 'Other', companyId: 'company-1' } },
    { branch: { id: 'branch-1', name: 'Other', companyId: 'company-2' } },
  ]) {
    auth.findSession = async (digest) => {
      const session = (await original(digest))!;
      return { ...session, principal: { ...session.principal, ...alteration } } as typeof session;
    };
    const paths = [api + '/attendance', api + '/payroll/preview?month=2026-12&employeeId=employee-1', api + '/demo/bootstrap'];
    for (const url of paths) {
      assert.equal((await app.inject({ url, headers })).statusCode, 401);
    }
    assert.equal((await app.inject({
      method: 'POST', url: eventsUrl, headers, payload: punch(),
    })).statusCode, 401);
  }
  assert.equal(calls, 0);
});

test('username rate limit normalizes input, resets on success and expires without extending blocked attempts', async (t) => {
  let now = 0;
  const repository = new MemoryAuthRepository();
  const auth = new AuthService(repository, new LoginLimits(() => now), async (password) => password === testPassword);
  const app = createApp(new MemoryRepository(), repository, { auth });
  t.after(() => app.close());
  for (let attempt = 0; attempt < 4; attempt++) {
    assert.equal((await attemptLogin(app, '  EMPLOYEE-1 ', 'wrong')).statusCode, 401);
  }
  assert.equal((await attemptLogin(app, 'employee-1')).statusCode, 200);
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await attemptLogin(app, 'employee-1', 'wrong')).statusCode, 401);
  }
  now = 15 * 60_000 - 1;
  const blocked = await attemptLogin(app, 'employee-1');
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().error.code, 'AUTH_RATE_LIMIT');
  now++;
  assert.equal((await attemptLogin(app, 'employee-1')).statusCode, 200);
});

test('malformed legacy requests are denied in role and validation order without renewing idle time', async (t) => {
  const accounts = new MemoryAuthRepository();
  const app = createApp(new MemoryRepository(), accounts);
  t.after(() => app.close());
  const admin = hrHeaders(await signIn(app, 'admin'));
  const kiosk = hrHeaders(await signIn(app, 'kiosk'));
  const employee = hrHeaders(await signIn(app, 'employee-1'));
  const refresh = t.mock.method(accounts, 'touchSession');
  for (const [request, status] of [
    [{ method: 'POST', url: eventsUrl, headers: { ...admin, 'content-type': 'application/json' }, payload: '{' }, 403],
    [{ method: 'GET', url: api + '/payroll/preview?month=bad', headers: kiosk }, 403],
    [{ method: 'GET', url: api + '/payroll/preview?month=bad', headers: admin }, 400],
    [{ method: 'POST', url: eventsUrl, headers: employee, payload: punch({ occurredAt: 'invalid' }) }, 400],
  ] as const) {
    assert.equal((await app.inject(request)).statusCode, status);
  }
  assert.equal(refresh.mock.callCount(), 0);
});

test('expired logout clears the cookie without clearing an active session on invalid proof', async (t) => {
  let now = 0;
  const accounts = new MemoryAuthRepository(() => now);
  const app = createApp(new MemoryRepository(), accounts);
  t.after(() => app.close());
  const session = await signIn(app, 'employee-1');
  const logout = (csrf: string) => app.inject({
    method: 'POST', url: logoutUrl,
    headers: { host, origin, cookie: session.cookie, 'x-dawam-csrf': csrf },
  });
  const rejected = await logout('invalid');
  assert.equal(rejected.statusCode, 403);
  assert.equal(rejected.headers['set-cookie'], undefined);
  now = 30 * 60_000;
  const expired = await logout(session.csrf);
  assert.equal(expired.statusCode, 401);
  assert.equal(expired.headers['set-cookie'], 'dawam_v4_session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/');
});

test('login IP budget ignores forwarding headers and limits admitted attempts', async (t) => {
  const repository = new MemoryAuthRepository();
  const auth = new AuthService(repository, new LoginLimits(), async () => false);
  const app = createApp(new MemoryRepository(), repository, { auth });
  t.after(() => app.close());
  for (let attempt = 0; attempt <= 30; attempt++) {
    const response = await app.inject({
      method: 'POST', url: loginUrl, headers: { host, origin, 'x-forwarded-for': '192.0.2.' + (attempt + 1) },
      payload: { username: 'unknown-' + attempt, password: 'wrong' },
    });
    assert.equal(response.statusCode, attempt === 30 ? 429 : 401);
  }
});

test('login budgets isolate IPs, retain pending work, and make room for new clients', () => {
  let now = 0;
  const limits = new LoginLimits(() => now, 2);
  for (let index = 0; index < 5; index++) limits.reserve('employee-1', 'client-a')!('invalid');
  assert.equal(limits.reserve('employee-1', 'client-a'), undefined);
  const pending = limits.reserve('employee-1', 'client-b')!;
  limits.reserve('employee-2', 'client-c')!('success');
  limits.reserve('employee-2', 'client-b')!('success');
  now = 15 * 60_000;
  for (let index = 0; index < 29; index++) limits.reserve('attempt-' + index, 'client-b')!('invalid');
  assert.equal(limits.reserve('employee-1', 'client-b'), undefined);
  pending('invalid');
  assert.equal(limits.reserve('employee-1', 'client-b'), undefined);
  now += 15 * 60_000;
  limits.reserve('employee-1', 'client-b')!('success');
});

test('KDF admission isolates concurrent clients and releases capacity even on exceptions', async (t) => {
  const repo = new MemoryAuthRepository();
  let entered!: () => void;
  let release!: () => void;
  let enterOther!: () => void;
  const otherEntered = new Promise<void>((resolve) => { enterOther = resolve; });
  const bothEntered = new Promise<void>((resolve) => { entered = resolve; });
  const released = new Promise<void>((resolve) => { release = resolve; });
  let active = 0;
  let calls = 0;
  const auth = new AuthService(repo, new LoginLimits(), async () => {
    active++;
    calls++;
    if (active === 2) entered();
    if (active === 3) enterOther();
    try {
      await released;
      throw new Error('synthetic private KDF failure');
    } finally {
      active--;
    }
  });
  const app = createApp(new MemoryRepository(), repo, { auth });
  t.after(() => app.close());
  const first = attemptLogin(app, 'employee-1');
  const second = attemptLogin(app, 'employee-2');
  await bothEntered;
  const other = attemptLogin(app, 'employee-3');
  await otherEntered;
  assert.equal(calls, 3);
  release();
  for (const result of await Promise.all([first, second, other])) {
    assert.equal(result.statusCode, 500);
    assert.doesNotMatch(result.body, /synthetic private/);
  }
  assert.equal((await attemptLogin(app, 'employee-3')).statusCode, 500);
  assert.equal(calls, 4);
});

test('startup configuration rejects legacy and production settings and sanitizes invalid database URLs', async () => {
  assert.throws(() => assertAuthRuntime({}), /DAWAM_DEMO/);
  assert.throws(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', NODE_ENV: 'production' }), /non-production/);
  assert.throws(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', DAWAM_STORAGE: 'memory' }), /PostgreSQL/);
  assert.throws(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', PORT: '3001' }), /fixed loopback/);
  assert.throws(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', PORT: '3002' }), /fixed loopback/);
  assert.throws(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', DAWAM_WEB_ORIGIN: 'http://127.0.0.1:5174' }), /fixed loopback/);
  assert.doesNotThrow(() => assertAuthRuntime({ DAWAM_DEMO: 'synthetic', DAWAM_STORAGE: 'postgres' }));
  const invalid = [
    'invalid-synthetic-secret', 'postgresql://user:synthetic-secret@localhost/dawam_demo',
    'postgresql://user:synthetic-secret@localhost/dawam_demo_auth',
    'postgresql://user:synthetic-secret@localhost/dawam_demo_test_auth',
    'postgresql://user:synthetic-secret@unapproved.invalid/dawam_demo_v4',
    'postgresql://user:synthetic-secret@localhost/dawam_demo_v4?host=unapproved.invalid',
    'postgresql://user:synthetic-secret@localhost/dawam_demo_test',
  ];
  for (const url of invalid) {
    for (const testMode of [false, true]) {
      assert.throws(() => createDemoPool(url, testMode), (error: Error) =>
        error.message.includes('loopback PostgreSQL') && !error.message.includes('synthetic-secret'));
    }
  }
  const loopback = 'postgresql://user:synthetic-secret@localhost/';
  const runtime = loopback + 'dawam_demo_v4';
  const disposable = loopback + 'dawam_demo_test_v4_A1';
  assert.throws(() => createDemoPool(runtime, true), /approved dedicated loopback/);
  assert.throws(() => createDemoPool(disposable), /approved dedicated loopback/);
  await Promise.all([createDemoPool(runtime).end(), createDemoPool(disposable, true).end()]);

  for (const script of ['main', 'migrate', 'auth-seed']) {
    const args = ['--experimental-strip-types', 'src/' + script + '.ts'];
    if (script === 'auth-seed') args.push('employee-1');
    const result = spawnSync(process.execPath, args, {
      encoding: 'utf8',
      env: { DAWAM_DEMO: 'synthetic', DATABASE_URL: invalid[0]!, DAWAM_AUTH_SEED_PASSWORD: testPassword },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /failed/i);
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-secret|synthetic-login-test-only|postgresql:\/\//);
  }
});

test('repository outages neither reveal database values nor report successful revocation', async (t) => {
  const auth = new MemoryAuthRepository();
  const app = createApp(new MemoryRepository(), auth);
  t.after(() => app.close());
  const { cookie, csrf } = await signIn(app, 'employee-1');
  const fail = async () => { throw new Error('postgresql://synthetic:secret@localhost/dawam_demo_auth'); };
  auth.findCredentials = fail;
  auth.revokeSession = fail;
  const responses = [
    await attemptLogin(app, 'employee-1'),
    await app.inject({ method: 'POST', url: logoutUrl, headers: { host, origin, cookie, 'x-dawam-csrf': csrf } }),
  ];
  for (const response of responses) {
    assert.equal(response.statusCode, 500);
    assert.equal(response.json().error.code, 'INTERNAL_ERROR');
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.doesNotMatch(response.body, /postgresql|synthetic:secret/);
  }
  assert.equal((await app.inject({ url: meUrl, headers: { host, cookie } })).statusCode, 200);
});

test('disabling a user invalidates its existing sessions after re-enablement', async (t) => {
  const repository = new MemoryAuthRepository();
  const app = createApp(new MemoryRepository(), repository);
  t.after(() => app.close());
  const first = await signIn(app, 'employee-1');
  const second = await signIn(app, 'employee-1');
  const me = (cookie: string) => app.inject({ url: meUrl, headers: { host, cookie } });
  repository.setEnabled('employee-1', false);
  assert.equal((await me(first.cookie)).statusCode, 401);
  repository.setEnabled('employee-1', true);
  for (const { cookie } of [first, second]) assert.equal((await me(cookie)).statusCode, 401);
  assert.equal((await me((await signIn(app, 'employee-1')).cookie)).statusCode, 200);
});
