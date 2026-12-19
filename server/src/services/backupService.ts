import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BackupStatus } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { buildZipBuffer, type ZipEntryInput } from './zipBuilder.js';

const LAST_BACKUP_KEY = 'last_backup_at';

const SENSITIVE_BACKUP_SETTING_KEYS = [
  'auth_session_secret',
  'google_contacts_client_secret',
  'google_contacts_refresh_token',
  'google_contacts_access_token',
  'google_contacts_access_token_expires_at',
] as const;

function readDirectoryStats(dirPath: string): { fileCount: number; totalBytes: number } {
  if (!fs.existsSync(dirPath)) {
    return { fileCount: 0, totalBytes: 0 };
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  let fileCount = 0;
  let totalBytes = 0;

  for (const entry of entries) {
    if (entry.isFile()) {
      const stat = fs.statSync(path.join(dirPath, entry.name));
      fileCount += 1;
      totalBytes += stat.size;
    }
  }
  return { fileCount, totalBytes };
}

export function getBackupStatus(
  db: DatabaseSync,
  dbPath: string,
  documentsDir: string
): BackupStatus {
  const dbIsInMemory = dbPath === ':memory:';
  let dbSizeBytes = 0;
  if (!dbIsInMemory && fs.existsSync(dbPath)) {
    dbSizeBytes = fs.statSync(dbPath).size;
  }

  const { fileCount, totalBytes } = readDirectoryStats(documentsDir);

  const setting = toPlainRow<{ value: string }>(
    db.prepare('SELECT value FROM app_settings WHERE key = ?').get(LAST_BACKUP_KEY)
  );

  return {
    dbSizeBytes,
    dbIsInMemory,
    documentCount: fileCount,
    documentsTotalBytes: totalBytes,
    lastBackupAt: setting?.value ?? null,
  };
}

export function createBackupZip(
  db: DatabaseSync,
  documentsDir: string
): {
  buffer: Buffer;
  filename: string;
  manifest: {
    createdAt: string;
    propertyName: string;
    documentFiles: number;
    documentRecords: number;
  };
} {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-backup-'));
  const snapshotPath = path.join(tmpDir, 'hausverwaltung.db');

  try {
    const escapedPath = snapshotPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);

    const snapshotDb = new DatabaseSync(snapshotPath);
    try {
      const placeholders = SENSITIVE_BACKUP_SETTING_KEYS.map(() => '?').join(', ');
      snapshotDb
        .prepare(`DELETE FROM app_settings WHERE key IN (${placeholders})`)
        .run(...SENSITIVE_BACKUP_SETTING_KEYS);
      snapshotDb.exec('VACUUM;');
    } finally {
      snapshotDb.close();
    }

    const dbBuffer = fs.readFileSync(snapshotPath);

    const entries: ZipEntryInput[] = [
      {
        name: 'hausverwaltung.db',
        data: dbBuffer,
      },
    ];

    let documentFiles = 0;
    if (fs.existsSync(documentsDir)) {
      const files = fs.readdirSync(documentsDir, { withFileTypes: true });
      for (const file of files) {
        if (file.isFile()) {
          const fileBuffer = fs.readFileSync(path.join(documentsDir, file.name));
          entries.push({
            name: `documents/${file.name}`,
            data: fileBuffer,
          });
          documentFiles += 1;
        }
      }
    }

    const propertyRow = toPlainRow<{ name: string }>(
      db.prepare('SELECT name FROM properties WHERE id = 1').get()
    );
    const documentRows = toPlainRows<Record<string, unknown>>(
      db
        .prepare(
          'SELECT id, title, category, original_filename, stored_filename, mime_type, file_size_bytes, sha256, document_date, created_at FROM documents ORDER BY id ASC'
        )
        .all()
    );

    const now = new Date();
    const createdAt = now.toISOString();
    const manifest = {
      createdAt,
      app: 'Hausverwaltung',
      propertyName: propertyRow?.name ?? 'Hausverwaltung',
      documentFiles,
      documentRecords: documentRows.length,
      excludedSensitiveSettings: [...SENSITIVE_BACKUP_SETTING_KEYS],
      documents: documentRows,
    };

    entries.push({
      name: 'manifest.json',
      data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
    });

    const buffer = buildZipBuffer(entries, now);

    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(LAST_BACKUP_KEY, createdAt, createdAt);

    const pad = (n: number) => String(n).padStart(2, '0');
    const filename = `hausverwaltung-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
      now.getDate()
    )}_${pad(now.getHours())}-${pad(now.getMinutes())}.zip`;

    return {
      buffer,
      filename,
      manifest: {
        createdAt,
        propertyName: manifest.propertyName,
        documentFiles,
        documentRecords: documentRows.length,
      },
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
