import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { upsertPropertySchema } from '@hausverwaltung/shared';
import { getProperty, upsertProperty } from '../services/propertyService.js';

export function registerPropertyRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/property', async () => {
    return getProperty(db);
  });

  app.put('/api/property', async (request) => {
    const body = upsertPropertySchema.parse(request.body);
    return upsertProperty(db, body);
  });
}
