import Fastify from 'fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService, cookieAttributes, cookieName, cookieToken, publicActor } from './auth.ts';
import type { AuthenticatedSession, AuthRepository, Principal } from './auth.ts';
import { apiHost, apiPort, browserOrigin } from './config.ts';
import {
  ApiError,
  applyMissingCheckoutReview,
  calculatePayroll,
  MAX_SALARY_ADVANCE_IQD,
  parseOccurredAt,
  payrollMonthBounds,
} from './domain.ts';
import type { EventInput } from './domain.ts';
import type { Employee } from './fixtures.ts';
import type { HrRepository } from './hr/repository.ts';
import { registerHrRoutes } from './hr/routes.ts';
import { requireHrContext } from './hr/validation.ts';
import type { AttendanceRepository } from './repository.ts';

declare module 'fastify' {
  interface FastifyRequest {
    authSession: AuthenticatedSession | null;
  }
}

const identifier = { type: 'string', minLength: 1, maxLength: 128, pattern: '^(?=.*\\S)[^\\u0000-\\u001f]+$' };
const eventBody = {
  type: 'object',
  additionalProperties: false,
  required: ['clientEventId', 'employeeId', 'kind', 'occurredAt', 'source', 'verification'],
  properties: {
    clientEventId: identifier,
    employeeId: identifier,
    kind: { enum: ['IN', 'OUT'] },
    occurredAt: { type: 'string', maxLength: 24 },
    source: { enum: ['KIOSK', 'PHONE'] },
    verification: { enum: ['DEMO_PIN', 'DEMO_QR'] },
  },
};
const monthPattern = '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$';
const monthQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['employeeId', 'month'],
  properties: {
    employeeId: identifier,
    month: { type: 'string', pattern: monthPattern },
  },
};
type SalaryAdvanceBody = { employeeId: string; month: string; amount: number; note?: string | null };
const salaryAdvanceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['employeeId', 'month', 'amount'],
  properties: {
    employeeId: identifier,
    month: { type: 'string', pattern: monthPattern },
    amount: { type: 'integer', minimum: 1, maximum: MAX_SALARY_ADVANCE_IQD },
    note: { type: ['string', 'null'], maxLength: 400 },
  },
};
const unsafeAdvanceText = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;

function normalizeAdvanceNote(note: string | null | undefined): string | null {
  if (note === undefined || note === null) return null;
  if (unsafeAdvanceText.test(note)) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The advance note contains disallowed control characters.');
  }
  const trimmed = note.trim();
  if (trimmed.length === 0 || [...trimmed].length > 200) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The advance note must be 1 to 200 characters or null.');
  }
  return trimmed;
}
type LoginBody = { username: string; password: string };
const loginBody = {
  type: 'object',
  additionalProperties: false,
  required: ['username', 'password'],
  properties: {
    username: { type: 'string', minLength: 1, maxLength: 128 },
    password: { type: 'string', minLength: 1, maxLength: 128 },
  },
};

const allowedHosts = new Set([apiHost + ':' + apiPort, new URL(browserOrigin).host]);

function requireOrigin(request: FastifyRequest): void {
  if (request.headers.origin !== browserOrigin || distinctHeader(request, 'origin') !== browserOrigin) {
    throw new ApiError(403, 'ORIGIN_DENIED', 'This origin cannot access the local demo API.');
  }
}

function distinctHeader(request: FastifyRequest, name: string): string | undefined {
  const raw = request.raw.rawHeaders;
  let match: string | undefined;
  for (let index = 0; index < raw.length; index += 2) {
    if (raw[index]?.toLowerCase() !== name) continue;
    if (match !== undefined) return undefined;
    match = raw[index + 1];
  }
  return match;
}

function requireJson(request: FastifyRequest): void {
  const mediaType = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new ApiError(415, 'INVALID_REQUEST', 'Use an application/json request body.');
  }
}

function sessionOf(request: FastifyRequest): AuthenticatedSession {
  if (!request.authSession) throw new ApiError(401, 'AUTH_REQUIRED', 'Sign in to continue.');
  return request.authSession;
}

function denied(): ApiError {
  return new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
}

async function findEmployee(repository: AttendanceRepository, actor: Principal, employeeId: string): Promise<Employee> {
  const employee = await repository.findEmployee(actor.companyId, employeeId);
  if (employee?.companyId !== actor.companyId || employee.id !== employeeId) throw denied();
  return employee;
}

function allowRoles(...roles: Principal['role'][]) {
  return async (request: FastifyRequest) => {
    if (!roles.includes(sessionOf(request).principal.role)) throw denied();
  };
}

export function createApp(
  repository: AttendanceRepository,
  authRepository: AuthRepository,
  { auth = new AuthService(authRepository), hr, now = () => new Date() }: {
    auth?: AuthService;
    hr?: HrRepository;
    now?: () => Date;
  } = {},
) {
  const app = Fastify({
    bodyLimit: 16 * 1024,
    trustProxy: false,
    routerOptions: { maxParamLength: 1024 },
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
    frameworkErrors(error, request, response) {
      // Malformed URL components can fail in the router before request hooks run.
      const reply = response as FastifyReply;
      if (!hr || !/^\/api\/v1\/hr(?:[/?#%\\]|$)/.test(request.url)) return reply.send(error);
      return reply.header('Cache-Control', 'no-store').code(400).send({
        error: { code: 'INVALID_REQUEST', message: 'The request does not match the API contract.' },
      });
    },
  });
  app.decorateRequest('authSession', null);
  const submissions = new Map<string, number>();
  let submissionWindow = 0;

  async function bindSessionProof(request: FastifyRequest): Promise<void> {
    const session = await auth.inspectSession(
      cookieToken(request.headers.cookie), { header: distinctHeader(request, 'x-dawam-csrf') },
    );
    requireHrContext(distinctHeader(request, 'x-dawam-hr-context'), session.principal);
    request.authSession = session;
  }

  async function refreshProvedSession(request: FastifyRequest): Promise<void> {
    const previous = sessionOf(request);
    const session = await auth.refreshSession(cookieToken(request.headers.cookie), previous);
    requireHrContext(distinctHeader(request, 'x-dawam-hr-context'), session.principal);
    if (previous.principal.branch.id !== session.principal.branch.id || previous.csrfToken !== session.csrfToken) {
      throw new ApiError(409, 'SESSION_SCOPE_CHANGED', 'The signed-in account context has changed.');
    }
    request.authSession = session;
  }

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    const status = typeof error === 'object' && error !== null && 'statusCode' in error &&
      typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ error: { code: 'INVALID_REQUEST', message: 'The request does not match the API contract.' } });
    }
    request.log.error('V4 API request failed');
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'The demo API could not complete this request.' } });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!allowedHosts.has(request.headers.host ?? '')) {
      throw new ApiError(403, 'HOST_DENIED', 'Use the loopback demo API address.');
    }
    if (request.headers.origin !== undefined) requireOrigin(request);
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (reply.statusCode < 400 && request.authSession) {
      reply.header('X-Dawam-Session-Remaining-Ms', Math.max(0, request.authSession.deadlineMs - Date.now()));
    }
    return payload;
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.register(async (api) => {
    api.post<{ Body: LoginBody }>('/auth/login', {
      onRequest: async (request) => {
        requireOrigin(request);
        requireJson(request);
      },
      schema: { body: loginBody },
    }, async (request, reply) => {
      const { username, password } = request.body;
      const session = await auth.login(username, password, request.ip, cookieToken(request.headers.cookie));
      request.authSession = session;
      reply.header('Set-Cookie', cookieName + '=' + session.cookie + '; Max-Age=28800; ' + cookieAttributes);
      return { actor: publicActor(session.principal), csrfToken: session.csrfToken, deadlineMs: session.deadlineMs, sessionRef: session.sessionRef };
    });

    api.get('/auth/me', async (request) => {
      const token = cookieToken(request.headers.cookie);
      const session = await auth.inspectSession(token);
      request.authSession = session;
      return { actor: publicActor(session.principal), csrfToken: session.csrfToken, deadlineMs: session.deadlineMs, sessionRef: session.sessionRef };
    });

    api.post('/auth/logout', { onRequest: async (request) => requireOrigin(request) }, async (request, reply) => {
      const clearCookie = cookieName + '=; Max-Age=0; ' + cookieAttributes;
      try {
        await auth.logout(cookieToken(request.headers.cookie), distinctHeader(request, 'x-dawam-csrf'));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') reply.header('Set-Cookie', clearCookie);
        throw error;
      }
      return reply.header('Set-Cookie', clearCookie).code(204).send();
    });

    if (hr) api.register(async (hrApi) => {
      hrApi.addHook('onRequest', async (request) => {
        if (request.method === 'POST') {
          requireOrigin(request);
          requireJson(request);
        }
        await bindSessionProof(request);
      });
      hrApi.addHook('preHandler', refreshProvedSession);
      registerHrRoutes(hrApi, hr, (request) => sessionOf(request).principal);
    }, { prefix: '/hr' });

    api.register(async (protectedApi) => {
      protectedApi.addHook('onRequest', async (request) => {
        const write = request.method === 'POST';
        if (write) requireOrigin(request);
        await bindSessionProof(request);
      });

      protectedApi.get('/demo/bootstrap', async (request) => {
        await refreshProvedSession(request);
        const { principal: actor } = sessionOf(request);
        const branch = { id: actor.branch.id, name: actor.branch.name };
        const employees = (await repository.listEmployees(actor.companyId))
          .filter((employee) => employee.companyId === actor.companyId &&
            (actor.role !== 'kiosk' || employee.branchId === branch.id) &&
            (actor.role !== 'employee' || actor.employeeId === employee.id))
          .map(({ id, displayName, companyId, branchId }) => ({ id, displayName, companyId, branchId }));
        return { actor: publicActor(actor), branch, employees };
      });

      protectedApi.post<{ Body: EventInput }>('/attendance/events', {
        onRequest: [allowRoles('employee', 'kiosk'), async (request) => requireJson(request)],
        schema: { body: eventBody },
      }, async (request, reply) => {
        const { principal: actor } = sessionOf(request);
        const input = request.body;
        if (
          !((actor.role === 'employee' && actor.employeeId === input.employeeId && input.source === 'PHONE') ||
            (actor.role === 'kiosk' && input.source === 'KIOSK'))
        ) throw denied();

        parseOccurredAt(input.occurredAt);
        const nowPerf = performance.now();
        if (nowPerf >= submissionWindow) {
          submissions.clear();
          submissionWindow = nowPerf + 60_000;
        }
        const key = JSON.stringify([actor.companyId, actor.id]);
        const attempts = submissions.get(key) ?? 0;
        if (attempts >= 60) {
          reply.header('Retry-After', String(Math.ceil((submissionWindow - nowPerf) / 1000)));
          throw new ApiError(429, 'ATTENDANCE_RATE_LIMIT', 'Too many attendance submissions. Try again later.');
        }
        submissions.set(key, attempts + 1);
        const employee = await findEmployee(repository, actor, input.employeeId);
        if (actor.role === 'kiosk' && employee.branchId !== actor.branch.id) throw denied();
        await refreshProvedSession(request);
        return repository.capture(employee, input, now());
      });

      protectedApi.get('/attendance', { onRequest: allowRoles('admin', 'accountant', 'employee') }, async (request) => {
        await refreshProvedSession(request);
        const { principal: actor } = sessionOf(request);
        const policy = await repository.getCompanyPolicy(actor.companyId);
        if (actor.role === 'admin' || actor.role === 'accountant') {
          const events = await repository.listEvents(actor.companyId);
          return { events: applyMissingCheckoutReview(events, now(), policy.maxShiftHours) };
        }
        if (actor.role === 'employee' && actor.employeeId) {
          const events = await repository.listEvents(actor.companyId, actor.employeeId);
          return { events: applyMissingCheckoutReview(events, now(), policy.maxShiftHours) };
        }
        throw denied();
      });

      protectedApi.get<{ Querystring: { employeeId: string; month: string } }>(
        '/payroll/preview', {
          onRequest: allowRoles('admin', 'accountant', 'employee'),
          schema: { querystring: monthQuery },
        }, async (request) => {
          const { principal: actor } = sessionOf(request);
          const { employeeId, month } = request.query;
          if (!(actor.role === 'admin' || actor.role === 'accountant' ||
            (actor.role === 'employee' && actor.employeeId === employeeId))) throw denied();
          const employee = await findEmployee(repository, actor, employeeId);
          await refreshProvedSession(request);
          const policy = await repository.getCompanyPolicy(actor.companyId);
          const { start, end } = payrollMonthBounds(month, policy.timezone);
          const [events, advances] = await Promise.all([
            repository.listPayrollEvents(actor.companyId, employee.id, start, end),
            repository.listSalaryAdvances(actor.companyId, employee.id, month),
          ]);
          return calculatePayroll(employee.id, month, employee.payPolicy, events, {
            timeZone: policy.timezone,
            maxShiftHours: policy.maxShiftHours,
            now: now(),
            advances,
          });
        },
      );

      protectedApi.get<{ Querystring: { employeeId: string; month: string } }>(
        '/payroll/advances', {
          onRequest: allowRoles('admin', 'accountant', 'employee'),
          schema: { querystring: monthQuery },
        }, async (request) => {
          const { principal: actor } = sessionOf(request);
          const { employeeId, month } = request.query;
          if (!(actor.role === 'admin' || actor.role === 'accountant' ||
            (actor.role === 'employee' && actor.employeeId === employeeId))) throw denied();
          const employee = await findEmployee(repository, actor, employeeId);
          await refreshProvedSession(request);
          const advances = await repository.listSalaryAdvances(actor.companyId, employee.id, month);
          const totalAmount = advances.reduce((sum, item) => sum + item.amount, 0);
          return { advances, totalAmount };
        },
      );

      protectedApi.post<{ Body: SalaryAdvanceBody }>(
        '/payroll/advances', {
          onRequest: [allowRoles('admin', 'accountant'), async (request) => requireJson(request)],
          schema: { body: salaryAdvanceBody },
        }, async (request, reply) => {
          const { principal: actor } = sessionOf(request);
          const { employeeId, month, amount, note } = request.body;
          const normalizedNote = normalizeAdvanceNote(note);
          const employee = await findEmployee(repository, actor, employeeId);
          await refreshProvedSession(request);
          const created = await repository.createSalaryAdvance(
            actor.companyId,
            actor.id,
            { employeeId: employee.id, month, amount, note: normalizedNote },
            now(),
          );
          return reply.code(201).send(created);
        },
      );
    });
  }, { prefix: '/api/v1' });

  return app;
}
