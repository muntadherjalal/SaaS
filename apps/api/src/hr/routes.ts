import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Principal } from '../auth.ts';
import { ApiError } from '../domain.ts';
import type { HrRepository } from './repository.ts';
import {
  companyUpdate, employeeQuery, employeeUpdate, lookupId, organizationCreate, organizationQuery,
  organizationUpdate, requireNoQuery, requireOwnProfilePath,
} from './validation.ts';

type IdParams = { Params: { id: string } };

export function registerHrRoutes(
  api: FastifyInstance, repository: HrRepository, actorOf: (request: FastifyRequest) => Principal,
): void {
  const roleGuard = (...roles: Principal['role'][]) => async (request: FastifyRequest) => {
    if (!roles.includes(actorOf(request).role)) {
      throw new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
    }
  };
  const mutationActorOf = (request: FastifyRequest) => {
    const { id, companyId } = actorOf(request);
    return { id, companyId };
  };
  const admin = { onRequest: roleGuard('admin') };
  const directory = { exposeHeadRoute: false, onRequest: roleGuard('admin', 'accountant') };

  api.get('/company', { exposeHeadRoute: false }, async (request) => {
    requireNoQuery(request.url);
    return repository.getCompany(actorOf(request).companyId);
  });
  api.post('/company/update', admin, async (request) => {
    requireNoQuery(request.url);
    return repository.updateCompany(mutationActorOf(request), companyUpdate(request.body));
  });

  for (const [kind, path] of [['branch', '/branches'], ['department', '/departments']] as const) {
    api.get(path, directory, async (request) =>
      repository.listOrganization(actorOf(request).companyId, kind, organizationQuery(request.url)));
    api.get<IdParams>(path + '/:id', directory, async (request) => {
      requireNoQuery(request.url);
      return repository.getOrganization(actorOf(request).companyId, kind, lookupId(request.params.id));
    });
    api.post(path, admin, async (request, reply) => {
      requireNoQuery(request.url);
      const result = await repository.createOrganization(mutationActorOf(request), kind, organizationCreate(request.body));
      return reply.code(201).send(result);
    });
    api.post<IdParams>(path + '/:id/update', admin, async (request) => {
      requireNoQuery(request.url);
      return repository.updateOrganization(mutationActorOf(request), kind, lookupId(request.params.id), organizationUpdate(request.body));
    });
  }

  api.get('/employees', directory, async (request) =>
    repository.listEmployees(actorOf(request).companyId, employeeQuery(request.url)));
  api.get('/employees/me', { exposeHeadRoute: false, onRequest: roleGuard('employee') }, async (request) => {
    requireOwnProfilePath(request.url);
    const actor = actorOf(request);
    if (actor.employeeId === null) throw new ApiError(403, 'FORBIDDEN', 'This account cannot access this resource.');
    return repository.getEmployee(actor.companyId, actor.employeeId);
  });
  api.get<IdParams>('/employees/:id', directory, async (request) => {
    requireNoQuery(request.url);
    return repository.getEmployee(actorOf(request).companyId, lookupId(request.params.id));
  });
  api.post<IdParams>('/employees/:id/update', admin, async (request) => {
    requireNoQuery(request.url);
    return repository.updateEmployee(mutationActorOf(request), lookupId(request.params.id), employeeUpdate(request.body));
  });
}
