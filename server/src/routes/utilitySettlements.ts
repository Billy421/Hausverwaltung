import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  createUtilityExternalCostSchema,
  createUtilitySettlementSchema,
  prefillExternalCostsSchema,
  updateUtilityCostItemSchema,
  updateUtilityExternalCostSchema,
  updateUtilitySettlementSchema,
  updateUtilityStatementSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { generateUtilityStatementPdfBuffer } from '../services/utilitySettlementPdfService.js';
import {
  archiveUtilityStatementPdf,
  calculateUtilitySettlement,
  createUtilityExternalCost,
  createUtilitySettlement,
  deleteUtilityExternalCost,
  deleteUtilitySettlement,
  finalizeUtilitySettlement,
  getUtilitySettlementById,
  listUtilitySettlements,
  prefillUtilityExternalCosts,
  reopenUtilitySettlement,
  syncUtilitySettlementCostItems,
  updateUtilityCostItem,
  updateUtilityExternalCost,
  updateUtilitySettlement,
  updateUtilityStatement,
} from '../services/utilitySettlementService.js';

function parsePositiveId(raw: string, label = 'ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerUtilitySettlementRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  documentsDir: string
): void {
  app.get('/api/utility-settlements', async () => {
    return listUtilitySettlements(db);
  });

  app.post('/api/utility-settlements', async (request, reply) => {
    const input = createUtilitySettlementSchema.parse(request.body);
    const created = createUtilitySettlement(db, input);
    return reply.status(201).send(created);
  });

  app.get('/api/utility-settlements/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getUtilitySettlementById(db, parsePositiveId(id, 'Abrechnungs-ID'));
  });

  app.put('/api/utility-settlements/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateUtilitySettlementSchema.parse(request.body);
    return updateUtilitySettlement(db, parsePositiveId(id, 'Abrechnungs-ID'), input);
  });

  app.delete('/api/utility-settlements/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteUtilitySettlement(db, parsePositiveId(id, 'Abrechnungs-ID'));
    return reply.status(204).send();
  });

  app.post('/api/utility-settlements/:id/sync-expenses', async (request) => {
    const { id } = request.params as { id: string };
    return syncUtilitySettlementCostItems(db, parsePositiveId(id, 'Abrechnungs-ID'));
  });

  app.patch('/api/utility-settlements/:id/cost-items/:itemId', async (request) => {
    const { id, itemId } = request.params as { id: string; itemId: string };
    const input = updateUtilityCostItemSchema.parse(request.body);
    return updateUtilityCostItem(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(itemId, 'Positions-ID'),
      input
    );
  });

  app.post('/api/utility-settlements/:id/external-costs', async (request, reply) => {
    const { id } = request.params as { id: string };
    const input = createUtilityExternalCostSchema.parse(request.body);
    const updated = createUtilityExternalCost(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      input
    );
    return reply.status(201).send(updated);
  });

  app.post('/api/utility-settlements/:id/external-costs/prefill', async (request) => {
    const { id } = request.params as { id: string };
    const input = prefillExternalCostsSchema.parse(request.body);
    return prefillUtilityExternalCosts(db, parsePositiveId(id, 'Abrechnungs-ID'), input);
  });

  app.put('/api/utility-settlements/:id/external-costs/:extId', async (request) => {
    const { id, extId } = request.params as { id: string; extId: string };
    const input = updateUtilityExternalCostSchema.parse(request.body);
    return updateUtilityExternalCost(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(extId, 'Kosten-ID'),
      input
    );
  });

  app.delete('/api/utility-settlements/:id/external-costs/:extId', async (request) => {
    const { id, extId } = request.params as { id: string; extId: string };
    return deleteUtilityExternalCost(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(extId, 'Kosten-ID')
    );
  });

  app.post('/api/utility-settlements/:id/calculate', async (request) => {
    const { id } = request.params as { id: string };
    return calculateUtilitySettlement(db, parsePositiveId(id, 'Abrechnungs-ID'));
  });

  app.patch('/api/utility-settlements/:id/statements/:statementId', async (request) => {
    const { id, statementId } = request.params as { id: string; statementId: string };
    const input = updateUtilityStatementSchema.parse(request.body);
    return updateUtilityStatement(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(statementId, 'Einzelabrechnungs-ID'),
      input
    );
  });

  app.post('/api/utility-settlements/:id/finalize', async (request) => {
    const { id } = request.params as { id: string };
    return finalizeUtilitySettlement(db, parsePositiveId(id, 'Abrechnungs-ID'));
  });

  app.post('/api/utility-settlements/:id/reopen', async (request) => {
    const { id } = request.params as { id: string };
    return reopenUtilitySettlement(db, parsePositiveId(id, 'Abrechnungs-ID'));
  });

  app.get('/api/utility-settlements/:id/statements/:statementId/pdf', async (request, reply) => {
    const { id, statementId } = request.params as { id: string; statementId: string };
    const { buffer, filename } = await generateUtilityStatementPdfBuffer(
      db,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(statementId, 'Einzelabrechnungs-ID')
    );
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `inline; filename="${filename}"`)
      .send(buffer);
  });

  app.post('/api/utility-settlements/:id/statements/:statementId/archive', async (request) => {
    const { id, statementId } = request.params as { id: string; statementId: string };
    return archiveUtilityStatementPdf(
      db,
      documentsDir,
      parsePositiveId(id, 'Abrechnungs-ID'),
      parsePositiveId(statementId, 'Einzelabrechnungs-ID')
    );
  });
}
