import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createCostCategorySchema, updateCostCategorySchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createCostCategory,
  deleteCostCategory,
  listCostCategories,
  updateCostCategory,
} from '../services/costCategoryService.js';

function parsePositiveId(raw: string, label = 'Kostenarten-ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerCostCategoryRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/cost-categories', async (request) => {
    const query = request.query as { includeInactive?: string; allocatableOnly?: string };
    return listCostCategories(db, {
      includeInactive: query.includeInactive === 'true',
      allocatableOnly: query.allocatableOnly === 'true',
    });
  });

  app.post('/api/cost-categories', async (request, reply) => {
    const input = createCostCategorySchema.parse(request.body);
    const created = createCostCategory(db, input);
    return reply.status(201).send(created);
  });

  app.patch('/api/cost-categories/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateCostCategorySchema.parse(request.body);
    return updateCostCategory(db, parsePositiveId(id), input);
  });

  app.delete('/api/cost-categories/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteCostCategory(db, parsePositiveId(id));
    return reply.status(204).send();
  });
}
