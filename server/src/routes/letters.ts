import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createLetterSchema,
  letterStatusSchema,
  letterTypeSchema,
  updateLetterSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { generateLetterPdfBuffer } from '../services/letterPdfService.js';
import {
  applyRentIncreaseFromLetter,
  archiveLetterPdf,
  createLetter,
  deleteLetter,
  getLetter,
  listLetters,
  updateLetter,
} from '../services/letterService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  letterType: letterTypeSchema.optional(),
  status: letterStatusSchema.optional(),
  leaseId: z.coerce.number().int().positive().optional(),
  unitId: z.coerce.number().int().positive().optional(),
});

export function registerLetterRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  documentsDir: string
): void {
  app.get('/api/letters', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listLetters(db, query);
  });

  app.get('/api/letters/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getLetter(db, parseId(id));
  });

  app.post('/api/letters', async (request, reply) => {
    const body = createLetterSchema.parse(request.body);
    const created = createLetter(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/letters/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateLetterSchema.parse(request.body);
    return updateLetter(db, parseId(id), body);
  });

  app.delete('/api/letters/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteLetter(db, parseId(id));
    return reply.status(204).send();
  });

  app.get('/api/letters/:id/pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { download?: string };
    const { buffer, filename } = await generateLetterPdfBuffer(db, parseId(id));
    const disposition = query.download === '1' ? 'attachment' : 'inline';

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `${disposition}; filename="${filename}"`)
      .send(buffer);
  });

  app.post('/api/letters/:id/archive', async (request) => {
    const { id } = request.params as { id: string };
    return archiveLetterPdf(db, documentsDir, parseId(id));
  });

  app.post('/api/letters/:id/apply-rent-increase', async (request) => {
    const { id } = request.params as { id: string };
    return applyRentIncreaseFromLetter(db, parseId(id));
  });
}
