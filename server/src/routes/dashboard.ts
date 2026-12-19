import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { getDashboardSummary } from '../services/dashboardService.js';

export function registerDashboardRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/dashboard', async () => {
    return getDashboardSummary(db);
  });
}
