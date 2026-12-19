import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { taxYearSettingsSchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { archiveAnlageVPdf, generateAnlageVPdfBuffer } from '../services/taxPdfService.js';
import {
  buildAnlageVReport,
  generateAnlageVCsv,
  listAvailableTaxYears,
  upsertTaxYearSettings,
} from '../services/taxService.js';

function parseYearParam(raw: string): number {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    throw new AppError(400, 'Ungültiges Steuerjahr.');
  }
  return year;
}

export function registerTaxRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  documentsDir: string
): void {
  app.get('/api/tax/years', async () => {
    return listAvailableTaxYears(db);
  });

  app.get<{ Querystring: { year?: string } }>('/api/tax/anlage-v', async (request) => {
    const year = request.query.year
      ? parseYearParam(request.query.year)
      : new Date().getFullYear();
    return buildAnlageVReport(db, year);
  });

  app.put<{ Params: { year: string } }>(
    '/api/tax/anlage-v/:year/settings',
    async (request) => {
      const year = parseYearParam(request.params.year);
      const input = taxYearSettingsSchema.parse(request.body);
      return upsertTaxYearSettings(db, year, input);
    }
  );

  app.get<{ Params: { year: string }; Querystring: { download?: string } }>(
    '/api/tax/anlage-v/:year/pdf',
    async (request, reply) => {
      const year = parseYearParam(request.params.year);
      const { buffer, filename } = await generateAnlageVPdfBuffer(db, year);
      const disposition = request.query.download === '1' ? 'attachment' : 'inline';
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `${disposition}; filename="${filename}"`)
        .send(buffer);
    }
  );

  app.post<{ Params: { year: string } }>(
    '/api/tax/anlage-v/:year/archive',
    async (request, reply) => {
      const year = parseYearParam(request.params.year);
      const doc = await archiveAnlageVPdf(db, documentsDir, year);
      return reply.status(201).send(doc);
    }
  );

  app.get<{ Params: { year: string } }>(
    '/api/tax/anlage-v/:year/csv',
    async (request, reply) => {
      const year = parseYearParam(request.params.year);
      const { csv, filename } = generateAnlageVCsv(db, year);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(Buffer.from(csv, 'utf8'));
    }
  );
}
