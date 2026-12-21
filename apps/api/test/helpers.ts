import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.ts';
import { apiHost, apiPort, browserOrigin } from '../src/config.ts';
import type { EventInput } from '../src/domain.ts';
import type { Actor } from '../src/fixtures.ts';
import { MemoryRepository } from '../src/repository.ts';
import { MemoryAuthRepository, testPassword } from './auth-memory.ts';

export const api = '/api/v1';
export const host = `${apiHost}:${apiPort}`;
export const origin = browserOrigin;

export function createTestApp(
  repository = new MemoryRepository(),
  { now = () => new Date('2026-12-11T07:00:00Z') }: { now?: () => Date } = {},
) {
  return createApp(repository, new MemoryAuthRepository(), { now });
}

export function attemptLogin(app: FastifyInstance, username: string, password = testPassword, previous?: string) {
  return app.inject({
    method: 'POST', url: api + '/auth/login',
    headers: { host, origin, ...(previous ? { cookie: previous } : {}) }, payload: { username, password },
  });
}

export async function signIn(app: FastifyInstance, actor: string, previous?: string) {
  const response = await attemptLogin(app, actor, testPassword, previous);
  assert.equal(response.statusCode, 200);
  const setCookie = response.headers['set-cookie'];
  assert.equal(typeof setCookie, 'string');
  const cookie = String(setCookie).split(';', 1)[0]!;
  const { actor: principal, csrfToken: csrf } = response.json<{ actor: Actor; csrfToken: string }>();
  return { cookie, csrf, actor: principal };
}

export function hrHeaders(session: Awaited<ReturnType<typeof signIn>>) {
  const { id, companyId, role, employeeId } = session.actor;
  return {
    host, origin, cookie: session.cookie, 'x-dawam-csrf': session.csrf,
    'x-dawam-hr-context': JSON.stringify([
      encodeURIComponent(id), encodeURIComponent(companyId), role, employeeId == null ? null : encodeURIComponent(employeeId),
    ]),
  };
}

const sessions = new WeakMap<FastifyInstance, Map<string, ReturnType<typeof signIn>>>();

export async function headers(app: FastifyInstance, actor: string) {
  let clients = sessions.get(app);
  if (!clients) {
    clients = new Map();
    sessions.set(app, clients);
  }
  let login = clients.get(actor);
  if (!login) {
    login = signIn(app, actor);
    clients.set(actor, login);
  }
  return hrHeaders(await login);
}

export function punch(overrides: Partial<EventInput> = {}): EventInput {
  return {
    clientEventId: 'event-1',
    employeeId: 'employee-1',
    kind: 'IN',
    occurredAt: '2026-12-10T22:00:00Z',
    source: 'PHONE',
    verification: 'DEMO_QR',
    ...overrides,
  };
}

export async function capture(app: FastifyInstance, actor: string, payload: EventInput) {
  return app.inject({ method: 'POST', url: api + '/attendance/events', headers: await headers(app, actor), payload });
}

export async function read(app: FastifyInstance, actor: string, path: string) {
  return app.inject({ url: api + path, headers: await headers(app, actor) });
}
