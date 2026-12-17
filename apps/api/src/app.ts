import cors from '@fastify/cors';
import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import { ApiError, calculatePayroll, parseOccurredAt } from './domain.ts';
import type { EventInput } from './domain.ts';
import { getDemoActor, getDemoTenant } from './fixtures.ts';
import type { Actor, Employee } from './fixtures.ts';
import type { AttendanceRepository } from './repository.ts';

declare module 'fastify' {
  interface FastifyRequest {
    demoActor: Actor;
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
const monthQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['employeeId', 'month'],
  properties: {
    employeeId: identifier,
    month: { type: 'string', pattern: '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$' },
  },
};

const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;

export function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && url.origin === origin && localHost.test(url.host);
  } catch {
    return false;
  }
}

function denied(): ApiError {
  return new ApiError(403, 'FORBIDDEN', 'The demo actor cannot access this resource.');
}

function canReadEmployee(actor: Actor, employee: Employee): boolean {
  return actor.role === 'admin' || actor.role === 'accountant' || actor.employeeId === employee.id;
}

async function findEmployee(repository: AttendanceRepository, actor: Actor, employeeId: string): Promise<Employee> {
  const matches = await repository.listEmployees(actor.companyId);
  const employee = matches.find((item) => item.id === employeeId);
  if (!employee) throw denied();
  return employee;
}

export function createApp(repository: AttendanceRepository, allowedOrigins: readonly string[] = [
  'http://localhost:5173', 'http://127.0.0.1:5173',
]) {
  if (allowedOrigins.some((origin) => !isLocalOrigin(origin))) {
    throw new Error('The demo API only allows exact loopback HTTP origins.');
  }

  const app = Fastify({
    bodyLimit: 16 * 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
  });
  app.decorateRequest('demoActor');

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    const status = typeof error === 'object' && error !== null && 'statusCode' in error &&
      typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ error: { code: 'INVALID_REQUEST', message: 'The request does not match the API contract.' } });
    }
    request.log.error('Demo API request failed');
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'The demo API could not complete this request.' } });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!localHost.test(request.headers.host ?? '')) {
      throw new ApiError(403, 'HOST_DENIED', 'Use the loopback demo API address.');
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      throw new ApiError(403, 'ORIGIN_DENIED', 'This origin cannot access the local demo API.');
    }
  });

  app.register(cors, {
    origin: [...allowedOrigins],
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'X-Dawam-Demo-Actor'],
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.register(async (api) => {
    api.addHook('onRequest', async (request: FastifyRequest) => {
      const actor = getDemoActor(request.headers['x-dawam-demo-actor']);
      if (!actor) throw new ApiError(401, 'UNKNOWN_ACTOR', 'Provide a supported X-Dawam-Demo-Actor.');
      request.demoActor = actor;
    });

    api.get('/demo/bootstrap', async (request) => {
      const actor = request.demoActor;
      const { branch } = getDemoTenant(actor.companyId);
      const employees = (await repository.listEmployees(actor.companyId))
        .filter((employee) => employee.branchId === branch.id && (actor.role !== 'employee' || actor.employeeId === employee.id))
        .map(({ id, displayName, companyId, branchId }) => ({ id, displayName, companyId, branchId }));
      return { actor, branch, employees };
    });

    api.post<{ Body: EventInput }>('/attendance/events', { schema: { body: eventBody } }, async (request) => {
      const actor = request.demoActor;
      const input = request.body;
      if (
        !((actor.role === 'employee' && actor.employeeId === input.employeeId && input.source === 'PHONE') ||
          (actor.role === 'kiosk' && input.source === 'KIOSK'))
      ) throw denied();

      const employee = await findEmployee(repository, actor, input.employeeId);
      if (actor.role === 'kiosk' && employee.branchId !== getDemoTenant(actor.companyId).branch.id) throw denied();
      parseOccurredAt(input.occurredAt);
      return repository.capture(employee, input, new Date());
    });

    api.get('/attendance', async (request) => {
      const actor = request.demoActor;
      if (actor.role === 'kiosk') throw denied();
      return { events: await repository.listEvents(actor.companyId, actor.employeeId) };
    });

    api.get<{ Querystring: { employeeId: string; month: string } }>(
      '/payroll/preview', { schema: { querystring: monthQuery } }, async (request) => {
        const actor = request.demoActor;
        if (actor.role === 'kiosk') throw denied();
        const { employeeId, month } = request.query;
        const employee = await findEmployee(repository, actor, employeeId);
        if (!canReadEmployee(actor, employee)) throw denied();
        const events = await repository.listEvents(actor.companyId, employee.id);
        return calculatePayroll(employee.id, month, employee.payPolicy, events);
      },
    );
  }, { prefix: '/api/v1' });

  return app;
}
