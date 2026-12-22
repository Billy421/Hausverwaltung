import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { backupDownloadSchema } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import {
  createBackupZip,
  deleteSafetyBackup,
  getBackupStatus,
  getSafetyBackupFile,
  inspectBackupZip,
  listSafetyBackups,
  restoreBackupZip,
  restoreSafetyBackup,
} from '../services/backupService.js';

const MAX_BACKUP_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB

function readBackupPasswordHeader(raw: string | string[] | undefined): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || value.trim() === '') {
    return undefined;
  }
  if (value.length > 1024) {
    throw new AppError(400, 'Das übermittelte Backup-Passwort ist zu lang.');
  }
  try {
    const decoded = Buffer.from(value.trim(), 'base64').toString('utf8');
    return decoded.length > 0 ? decoded : undefined;
  } catch {
    throw new AppError(400, 'Das übermittelte Backup-Passwort konnte nicht dekodiert werden.');
  }
}

export function registerBackupRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  dbPath: string,
  documentsDir: string,
  safetyBackupsDir: string
): void {
  app.get('/api/backup/status', async () => {
    return getBackupStatus(db, dbPath, documentsDir);
  });

  app.get('/api/backup/download', async (_request, reply) => {
    const { buffer, filename } = createBackupZip(db, documentsDir);
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'no-store')
      .header('X-Backup-Encrypted', 'false')
      .send(buffer);
  });

  app.post('/api/backup/download', async (request, reply) => {
    const body = backupDownloadSchema.parse(request.body ?? {});
    const { buffer, filename, encrypted } = createBackupZip(db, documentsDir, {
      password: body.password,
    });
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'no-store')
      .header('X-Backup-Encrypted', encrypted ? 'true' : 'false')
      .send(buffer);
  });

  // Sicherheitsbackups verwalten
  app.get('/api/backup/safety-backups', async (_request, reply) => {
    return reply
      .header('Cache-Control', 'no-store')
      .send(listSafetyBackups(safetyBackupsDir));
  });

  app.get('/api/backup/safety-backups/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    const file = getSafetyBackupFile(safetyBackupsDir, filename);
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Cache-Control', 'no-store')
      .send(file.buffer);
  });

  app.post('/api/backup/safety-backups/:filename/restore', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    const result = restoreSafetyBackup(db, dbPath, documentsDir, safetyBackupsDir, filename);
    return reply.header('Cache-Control', 'no-store').send(result);
  });

  app.delete('/api/backup/safety-backups/:filename', async (request, reply) => {
    const { filename } = request.params as { filename: string };
    deleteSafetyBackup(safetyBackupsDir, filename);
    return reply.status(204).send();
  });

  // Gekapseltes Plugin für binäre ZIP-Uploads (bis 250 MB)
  app.register(async (restoreScope) => {
    restoreScope.addContentTypeParser(
      ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      { parseAs: 'buffer', bodyLimit: MAX_BACKUP_UPLOAD_BYTES },
      (_req, body, done) => {
        done(null, body);
      }
    );

    restoreScope.post('/api/backup/restore/inspect', async (request, reply) => {
      const body = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppError(400, 'Bitte wählen Sie eine gültige ZIP-Backup-Datei aus.');
      }
      const password = readBackupPasswordHeader(request.headers['x-backup-password-b64']);
      const result = inspectBackupZip(body, { password });
      return reply.header('Cache-Control', 'no-store').send(result);
    });

    restoreScope.post('/api/backup/restore', async (request, reply) => {
      const body = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppError(400, 'Bitte wählen Sie eine gültige ZIP-Backup-Datei aus.');
      }
      const password = readBackupPasswordHeader(request.headers['x-backup-password-b64']);
      const result = restoreBackupZip(db, dbPath, documentsDir, safetyBackupsDir, body, {
        password,
      });
      return reply.header('Cache-Control', 'no-store').send(result);
    });
  });
}
