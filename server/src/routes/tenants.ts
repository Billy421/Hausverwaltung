import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { createTenantSchema, updateTenantSchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createTenant,
  deleteTenant,
  getTenantDetail,
  listTenants,
  updateTenant,
} from '../services/tenantService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  search: z.string().optional(),
});

export function registerTenantRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/tenants', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listTenants(db, query.search);
  });

  app.get('/api/tenants/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getTenantDetail(db, parseId(id));
  });

  app.post('/api/tenants', async (request, reply) => {
    const body = createTenantSchema.parse(request.body);
    const created = createTenant(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/tenants/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateTenantSchema.parse(request.body);
    return updateTenant(db, parseId(id), body);
  });

  app.delete('/api/tenants/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteTenant(db, parseId(id));
    return reply.status(204).send();
  });
}
