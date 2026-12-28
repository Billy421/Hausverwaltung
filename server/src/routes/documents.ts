import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  documentCategorySchema,
  updateDocumentSchema,
  uploadDocumentSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  deleteDocument,
  getDocumentById,
  getDocumentFilePayload,
  listDocuments,
  updateDocument,
  uploadDocument,
} from '../services/documentService.js';

function parsePositiveId(raw: string, label = 'Dokumenten-ID'): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(400, `Ungültige ${label}.`);
  }
  return id;
}

export function registerDocumentRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  documentsDir: string
): void {
  app.get('/api/documents', async (request) => {
    const query = request.query as {
      category?: string;
      expenseId?: string;
      unitId?: string;
      leaseId?: string;
      tenantId?: string;
      meterReadingId?: string;
      maintenanceTicketId?: string;
      search?: string;
    };

    const category = query.category ? documentCategorySchema.parse(query.category) : undefined;
    const expenseId = query.expenseId ? parsePositiveId(query.expenseId, 'Ausgaben-ID') : undefined;
    const unitId = query.unitId ? parsePositiveId(query.unitId, 'Einheiten-ID') : undefined;
    const leaseId = query.leaseId ? parsePositiveId(query.leaseId, 'Vertrags-ID') : undefined;
    const tenantId = query.tenantId ? parsePositiveId(query.tenantId, 'Mieter-ID') : undefined;
    const meterReadingId = query.meterReadingId
      ? parsePositiveId(query.meterReadingId, 'Ablesungs-ID')
      : undefined;
    const maintenanceTicketId = query.maintenanceTicketId
      ? parsePositiveId(query.maintenanceTicketId, 'Ticket-ID')
      : undefined;

    return listDocuments(db, {
      category,
      expenseId,
      unitId,
      leaseId,
      tenantId,
      meterReadingId,
      maintenanceTicketId,
      search: query.search,
    });
  });

  app.get('/api/documents/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getDocumentById(db, parsePositiveId(id));
  });

  app.get('/api/documents/:id/file', async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { download?: string };
    const forceDownload = query.download === '1' || query.download === 'true';

    const payload = getDocumentFilePayload(db, documentsDir, parsePositiveId(id), forceDownload);
    return reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Type', payload.mimeType)
      .header('Content-Disposition', payload.contentDisposition)
      .send(payload.buffer);
  });

  app.post('/api/documents', async (request, reply) => {
    const input = uploadDocumentSchema.parse(request.body);
    const created = uploadDocument(db, documentsDir, input);
    return reply.status(201).send(created);
  });

  app.patch('/api/documents/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateDocumentSchema.parse(request.body);
    return updateDocument(db, parsePositiveId(id), input);
  });

  app.delete('/api/documents/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteDocument(db, documentsDir, parsePositiveId(id));
    return reply.status(204).send();
  });
}
