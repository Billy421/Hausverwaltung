import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createUnitSchema,
  unitStatusSchema,
  unitTypeSchema,
  updateUnitSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createUnit,
  deleteUnit,
  getUnitDetail,
  listUnits,
  updateUnit,
} from '../services/unitService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  unitType: unitTypeSchema.optional(),
  status: unitStatusSchema.optional(),
  search: z.string().optional(),
});

export function registerUnitRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/units', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listUnits(db, query);
  });

  app.get('/api/units/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getUnitDetail(db, parseId(id));
  });

  app.post('/api/units', async (request, reply) => {
    const body = createUnitSchema.parse(request.body);
    const created = createUnit(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/units/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateUnitSchema.parse(request.body);
    return updateUnit(db, parseId(id), body);
  });

  app.delete('/api/units/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteUnit(db, parseId(id));
    return reply.status(204).send();
  });
}
