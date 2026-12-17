import type { FastifyInstance } from 'fastify';
import type { EventInput } from '../src/domain.ts';

export const api = '/api/v1';

export function headers(actor: string) {
  return { 'x-dawam-demo-actor': actor };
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

export function capture(app: FastifyInstance, actor: string, payload: EventInput) {
  return app.inject({ method: 'POST', url: api + '/attendance/events', headers: headers(actor), payload });
}

export function read(app: FastifyInstance, actor: string, path: string) {
  return app.inject({ url: api + path, headers: headers(actor) });
}
