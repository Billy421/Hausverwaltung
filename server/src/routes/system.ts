import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { seedDemoData } from '../db/seed.js';

export function registerSystemRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/health', async () => {
    return { status: 'ok', phase: 6, timestamp: new Date().toISOString() };
  });

  app.post('/api/system/seed-demo', async (_request, reply) => {
    const result = seedDemoData(db);
    return reply.status(201).send(result);
  });
}
