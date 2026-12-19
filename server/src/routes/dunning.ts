import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createDunningNoticeSchema, updateDunningNoticeSchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { generateDunningPdfBuffer } from '../services/dunningPdfService.js';
import {
  createDunningNotice,
  deleteDunningNotice,
  listDunningNotices,
  listOverdueLeases,
  updateDunningNotice,
} from '../services/dunningService.js';

function parsePositiveId(raw: string, label = 'ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerDunningRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/dunning/overdue', async () => {
    return listOverdueLeases(db);
  });

  app.get('/api/dunning', async (request) => {
    const query = request.query as { leaseId?: string };
    const leaseId = query.leaseId ? parsePositiveId(query.leaseId, 'Vertrags-ID') : undefined;
    return listDunningNotices(db, leaseId);
  });

  app.post('/api/dunning', async (request, reply) => {
    const input = createDunningNoticeSchema.parse(request.body);
    const created = createDunningNotice(db, input);
    return reply.status(201).send(created);
  });

  app.patch('/api/dunning/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateDunningNoticeSchema.parse(request.body);
    return updateDunningNotice(db, parsePositiveId(id, 'Mahnungs-ID'), input);
  });

  app.delete('/api/dunning/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteDunningNotice(db, parsePositiveId(id, 'Mahnungs-ID'));
    return reply.status(204).send();
  });

  app.get('/api/dunning/:id/pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { buffer, filename } = await generateDunningPdfBuffer(
      db,
      parsePositiveId(id, 'Mahnungs-ID')
    );
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `inline; filename="${filename}"`)
      .send(buffer);
  });
}
