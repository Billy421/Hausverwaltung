import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isSeaRuntime } from '../sea.js';

function resolveDefaultBaseDir(): string {
  return isSeaRuntime() ? path.dirname(process.execPath) : process.cwd();
}

export function resolveDefaultDbPath(): string {
  if (process.env.DB_PATH && process.env.DB_PATH.trim() !== '') {
    return process.env.DB_PATH.trim();
  }
  return path.resolve(resolveDefaultBaseDir(), 'data', 'hausverwaltung.db');
}

export function resolveDefaultDocumentsDir(): string {
  if (process.env.DOCUMENTS_DIR && process.env.DOCUMENTS_DIR.trim() !== '') {
    return process.env.DOCUMENTS_DIR.trim();
  }
  return path.resolve(resolveDefaultBaseDir(), 'data', 'documents');
}

export function resolveDefaultSafetyBackupsDir(
  dbPath?: string,
  documentsDir?: string
): string {
  if (process.env.SAFETY_BACKUPS_DIR && process.env.SAFETY_BACKUPS_DIR.trim() !== '') {
    return process.env.SAFETY_BACKUPS_DIR.trim();
  }
  if (dbPath && dbPath !== ':memory:') {
    return path.join(path.dirname(dbPath), 'pre-restore-backups');
  }
  if (documentsDir) {
    return path.join(documentsDir, '.pre-restore-backups');
  }
  return path.resolve(resolveDefaultBaseDir(), 'data', 'pre-restore-backups');
}

export function openDatabase(dbPath: string = resolveDefaultDbPath()): DatabaseSync {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction was already closed
    }
    throw err;
  }
}

export function toPlainRow<T extends Record<string, unknown>>(row: unknown): T | undefined {
  if (row === null || row === undefined) return undefined;
  return { ...(row as Record<string, unknown>) } as T;
}

export function toPlainRows<T extends Record<string, unknown>>(rows: unknown[]): T[] {
  return rows.map((row) => ({ ...(row as Record<string, unknown>) }) as T);
}
