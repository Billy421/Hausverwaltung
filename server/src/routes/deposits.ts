import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createDepositTransactionSchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createDepositTransaction,
  deleteDepositTransaction,
  getLeaseDepositSummary,
  listDepositOverview,
} from '../services/depositService.js';

function parsePositiveId(raw: string, label = 'ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerDepositRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/deposits', async () => {
    return listDepositOverview(db);
  });

  app.get('/api/leases/:leaseId/deposits', async (request) => {
    const { leaseId } = request.params as { leaseId: string };
    return getLeaseDepositSummary(db, parsePositiveId(leaseId, 'Vertrags-ID'));
  });

  app.post('/api/leases/:leaseId/deposits', async (request, reply) => {
    const { leaseId } = request.params as { leaseId: string };
    const input = createDepositTransactionSchema.parse(request.body);
    const summary = createDepositTransaction(db, parsePositiveId(leaseId, 'Vertrags-ID'), input);
    return reply.status(201).send(summary);
  });

  app.delete('/api/deposit-transactions/:id', async (request) => {
    const { id } = request.params as { id: string };
    return deleteDepositTransaction(db, parsePositiveId(id, 'Buchungs-ID'));
  });
}
