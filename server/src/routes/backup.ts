import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createBackupZip, getBackupStatus } from '../services/backupService.js';

export function registerBackupRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  dbPath: string,
  documentsDir: string
): void {
  app.get('/api/backup/status', async () => {
    return getBackupStatus(db, dbPath, documentsDir);
  });

  app.get('/api/backup/download', async (_request, reply) => {
    const { buffer, filename } = createBackupZip(db, documentsDir);
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(buffer);
  });
}
