import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createHandoverProtocolSchema,
  handoverProtocolTypeSchema,
  updateHandoverProtocolSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { generateHandoverProtocolPdfBuffer } from '../services/handoverProtocolPdfService.js';
import {
  archiveHandoverProtocolPdf,
  createHandoverProtocol,
  deleteHandoverProtocol,
  getHandoverProtocol,
  listHandoverProtocols,
  updateHandoverProtocol,
} from '../services/handoverProtocolService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  unitId: z.coerce.number().int().positive().optional(),
  leaseId: z.coerce.number().int().positive().optional(),
  protocolType: handoverProtocolTypeSchema.optional(),
});

export function registerHandoverProtocolRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  documentsDir: string
): void {
  app.get('/api/handover-protocols', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listHandoverProtocols(db, query);
  });

  app.get('/api/handover-protocols/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getHandoverProtocol(db, parseId(id));
  });

  app.post('/api/handover-protocols', async (request, reply) => {
    const body = createHandoverProtocolSchema.parse(request.body);
    const created = createHandoverProtocol(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/handover-protocols/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateHandoverProtocolSchema.parse(request.body);
    return updateHandoverProtocol(db, parseId(id), body);
  });

  app.delete('/api/handover-protocols/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteHandoverProtocol(db, parseId(id));
    return reply.status(204).send();
  });

  app.get('/api/handover-protocols/:id/pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { download?: string };
    const { buffer, filename } = await generateHandoverProtocolPdfBuffer(db, parseId(id));
    const disposition = query.download === '1' ? 'attachment' : 'inline';

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `${disposition}; filename="${filename}"`)
      .send(buffer);
  });

  app.post('/api/handover-protocols/:id/archive', async (request) => {
    const { id } = request.params as { id: string };
    return archiveHandoverProtocolPdf(db, documentsDir, parseId(id));
  });
}
