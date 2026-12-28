import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { getSeaAssetKeys, getSeaAssetText, isSeaRuntime } from '../sea.js';
import { toPlainRows, withTransaction } from './connection.js';

export function listAvailableMigrations(): string[] {
  if (isSeaRuntime()) {
    return getSeaAssetKeys()
      .filter((key) => key.startsWith('migrations/') && key.endsWith('.sql'))
      .map((key) => key.slice('migrations/'.length))
      .sort((a, b) => a.localeCompare(b));
  }

  const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrationsverzeichnis nicht gefunden: ${migrationsDir}`);
  }

  return fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

function applyMigration(db: DatabaseSync, filename: string, sql: string): void {
  // PRAGMA foreign_keys = OFF muss außerhalb einer Transaktion ausgeführt werden,
  // damit Tabellen-Rebuilds (z. B. documents / letters) keine abhängigen FK-Spalten
  // wie document_id durch ON DELETE SET NULL leeren oder fehlschlagen lassen.
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    withTransaction(db, () => {
      db.exec(sql);
      db.prepare(
        "INSERT INTO schema_migrations (filename, applied_at) VALUES (?, datetime('now'))"
      ).run(filename);
    });
    const fkIssues = db.prepare('PRAGMA foreign_key_check;').all();
    if (fkIssues.length > 0) {
      throw new Error(
        `Fremdschlüssel-Prüfung nach Migration "${filename}" fehlgeschlagen: ${JSON.stringify(fkIssues)}`
      );
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function runMigrations(db: DatabaseSync): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = toPlainRows<{ filename: string }>(
    db.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all()
  );
  const applied = new Set(appliedRows.map((r) => r.filename));

  const newlyApplied: string[] = [];
  const available = listAvailableMigrations();

  if (isSeaRuntime()) {
    for (const filename of available) {
      if (applied.has(filename)) continue;
      const sql = getSeaAssetText(`migrations/${filename}`);
      applyMigration(db, filename, sql);
      newlyApplied.push(filename);
    }

    return newlyApplied;
  }

  const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  for (const filename of available) {
    if (applied.has(filename)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf-8');
    applyMigration(db, filename, sql);
    newlyApplied.push(filename);
  }

  return newlyApplied;
}
