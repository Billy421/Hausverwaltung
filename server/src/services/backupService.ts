import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BackupInspectResult,
  BackupRestoreResult,
  BackupStatus,
  SafetyBackupItem,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { listAvailableMigrations, runMigrations } from '../db/migrations.js';
import { AppError } from '../errors.js';
import { isAuthEnabled } from './authService.js';
import { buildZipBuffer, type ZipEntryInput } from './zipBuilder.js';
import { extractZipEntries, inspectZipArchive } from './zipReader.js';

const LAST_BACKUP_KEY = 'last_backup_at';

const SENSITIVE_BACKUP_SETTING_KEYS = [
  'auth_session_secret',
  'google_contacts_client_secret',
  'google_contacts_refresh_token',
  'google_contacts_access_token',
  'google_contacts_access_token_expires_at',
  'ai_vision_api_key',
] as const;

const REQUIRED_BACKUP_TABLES = [
  'schema_migrations',
  'properties',
  'units',
  'tenants',
  'leases',
  'documents',
  'app_settings',
] as const;

const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');

const SAFETY_BACKUP_FILENAME_REGEX =
  /^hausverwaltung-vor-wiederherstellung-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)?\.zip$/;

const WINDOWS_RESERVED_BASENAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

type ExtendedDatabaseSync = DatabaseSync & {
  deserialize?: (buffer: Uint8Array) => void;
  serialize?: () => Uint8Array;
};

let restoreInProgress = false;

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildSafetyBackupFilename(date: Date, counter = 0): string {
  const base = `hausverwaltung-vor-wiederherstellung-${date.getFullYear()}-${pad2(
    date.getMonth() + 1
  )}-${pad2(date.getDate())}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(
    date.getSeconds()
  )}`;
  return counter > 0 ? `${base}-${counter}.zip` : `${base}.zip`;
}

function resolveSafeSafetyBackupPath(safetyBackupsDir: string, filename: string): string {
  if (!SAFETY_BACKUP_FILENAME_REGEX.test(filename)) {
    throw new AppError(400, 'Ungültiger Sicherheitsbackup-Dateiname.');
  }
  const resolvedDir = path.resolve(safetyBackupsDir);
  const resolvedFile = path.resolve(resolvedDir, filename);
  if (!resolvedFile.startsWith(resolvedDir + path.sep)) {
    throw new AppError(400, 'Ungültiger Sicherheitsbackup-Dateiname.');
  }
  return resolvedFile;
}

function validateDocumentEntryName(entryName: string): string {
  const prefix = 'documents/';
  if (!entryName.startsWith(prefix)) {
    throw new AppError(400, `Ungültiger Dokumenteneintrag im Backup: ${entryName}`);
  }
  const filename = entryName.slice(prefix.length);
  if (!filename || filename.includes('/') || filename.includes('\\')) {
    throw new AppError(400, `Ungültiger Dokumentenpfad im Backup: ${entryName}`);
  }
  if (filename.startsWith('.') || filename === '..') {
    throw new AppError(400, `Unzulässiger Dokumentenname im Backup: ${filename}`);
  }
  if (/[<>:"|?*\x00-\x1f]/.test(filename)) {
    throw new AppError(400, `Unzulässige Zeichen im Dokumentennamen: ${filename}`);
  }
  const dotIdx = filename.indexOf('.');
  const baseName = (dotIdx >= 0 ? filename.slice(0, dotIdx) : filename).toUpperCase();
  if (WINDOWS_RESERVED_BASENAMES.has(baseName)) {
    throw new AppError(400, `Reservierter Dateiname im Backup unzulässig: ${filename}`);
  }
  return filename;
}

interface StagedBackupData {
  stagedDbPath: string;
  dbSizeBytes: number;
  createdAt: string | null;
  propertyName: string;
  documentFiles: Map<string, Buffer>;
  documentRecordsCount: number;
  unitsCount: number;
  tenantsCount: number;
  leasesCount: number;
  expensesCount: number;
  backupAuthEnabled: boolean;
  pendingMigrations: string[];
  appliedMigrations: string[];
  warnings: string[];
}

function countTableRows(db: DatabaseSync, tableName: string): number {
  const exists = toPlainRow<{ name: string }>(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName)
  );
  if (!exists) return 0;
  const row = toPlainRow<{ cnt: number }>(
    db.prepare(`SELECT COUNT(*) AS cnt FROM "${tableName}"`).get()
  );
  return Number(row?.cnt ?? 0);
}

function validateAndStageBackup(
  zipBuffer: Buffer,
  password: string | undefined,
  tmpDir: string,
  applyMigrations: boolean
): StagedBackupData {
  const entries = extractZipEntries(zipBuffer, { password });

  const dbBuffer = entries.get('hausverwaltung.db');
  if (!dbBuffer) {
    throw new AppError(
      400,
      'Das ZIP-Archiv enthält keine Datei „hausverwaltung.db“.'
    );
  }
  if (
    dbBuffer.length < SQLITE_HEADER_MAGIC.length ||
    !dbBuffer.subarray(0, SQLITE_HEADER_MAGIC.length).equals(SQLITE_HEADER_MAGIC)
  ) {
    throw new AppError(
      400,
      'Die Datei „hausverwaltung.db“ im Backup ist keine gültige SQLite-Datenbank.'
    );
  }

  const stagedDbPath = path.join(tmpDir, 'hausverwaltung.db');
  fs.writeFileSync(stagedDbPath, dbBuffer);

  const warnings: string[] = [];
  let propertyName = 'Hausverwaltung';
  let documentRecordsCount = 0;
  let unitsCount = 0;
  let tenantsCount = 0;
  let leasesCount = 0;
  let expensesCount = 0;
  let backupAuthEnabled = false;
  let pendingMigrations: string[] = [];
  let appliedMigrations: string[] = [];

  const stagedDb = new DatabaseSync(stagedDbPath);
  try {
    let integrityRows: Array<{ integrity_check?: string }>;
    try {
      integrityRows = toPlainRows<{ integrity_check?: string }>(
        stagedDb.prepare('PRAGMA integrity_check;').all()
      );
    } catch {
      throw new AppError(
        400,
        'Die SQLite-Datenbank im Backup ist beschädigt und konnte nicht geprüft werden.'
      );
    }

    if (integrityRows.length !== 1 || integrityRows[0]?.integrity_check !== 'ok') {
      throw new AppError(
        400,
        'Die Integritätsprüfung der Backup-Datenbank ist fehlgeschlagen.'
      );
    }

    const tableRows = toPlainRows<{ name: string }>(
      stagedDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
    );
    const tableSet = new Set(tableRows.map((r) => r.name));
    const missingTables = REQUIRED_BACKUP_TABLES.filter((t) => !tableSet.has(t));
    if (missingTables.length > 0) {
      throw new AppError(
        400,
        `Die Backup-Datenbank ist unvollständig (fehlende Tabellen: ${missingTables.join(', ')}).`
      );
    }

    const availableMigrations = listAvailableMigrations();
    const availableSet = new Set(availableMigrations);
    const appliedRows = toPlainRows<{ filename: string }>(
      stagedDb.prepare('SELECT filename FROM schema_migrations ORDER BY filename').all()
    );
    const appliedSet = new Set(appliedRows.map((r) => r.filename));

    const unknownMigrations = [...appliedSet].filter((m) => !availableSet.has(m));
    if (unknownMigrations.length > 0) {
      throw new AppError(
        400,
        'Dieses Backup wurde mit einer neueren Version der Hausverwaltung erstellt und kann mit dieser Version nicht sicher wiederhergestellt werden.'
      );
    }

    pendingMigrations = availableMigrations.filter((m) => !appliedSet.has(m));

    if (applyMigrations) {
      stagedDb.exec('PRAGMA foreign_keys = ON;');
      appliedMigrations = runMigrations(stagedDb);
      stagedDb.exec('VACUUM;');
    } else if (pendingMigrations.length > 0) {
      warnings.push(
        `Das Backup hat einen älteren Datenbankstand. Bei der Wiederherstellung werden ${pendingMigrations.length} Migration(en) automatisch nachgezogen.`
      );
    }

    const propRow = toPlainRow<{ name: string }>(
      stagedDb.prepare('SELECT name FROM properties WHERE id = 1').get()
    );
    propertyName = propRow?.name ?? 'Hausverwaltung';
    unitsCount = countTableRows(stagedDb, 'units');
    tenantsCount = countTableRows(stagedDb, 'tenants');
    leasesCount = countTableRows(stagedDb, 'leases');
    expensesCount = countTableRows(stagedDb, 'expenses');
    documentRecordsCount = countTableRows(stagedDb, 'documents');

    const authEnabledRow = toPlainRow<{ value: string }>(
      stagedDb.prepare("SELECT value FROM app_settings WHERE key = 'auth_enabled'").get()
    );
    const authHashRow = toPlainRow<{ value: string }>(
      stagedDb.prepare("SELECT value FROM app_settings WHERE key = 'auth_password_hash'").get()
    );
    backupAuthEnabled = authEnabledRow?.value === 'true' && Boolean(authHashRow?.value);
    if (backupAuthEnabled) {
      warnings.push(
        'Im Backup ist der Passwortschutz aktiviert. Nach der Wiederherstellung müssen Sie sich mit dem Passwort aus dem Backup neu anmelden.'
      );
    }
  } finally {
    stagedDb.close();
  }

  let createdAt: string | null = null;
  const manifestBuf = entries.get('manifest.json');
  if (manifestBuf) {
    try {
      const parsed = JSON.parse(manifestBuf.toString('utf8')) as { createdAt?: unknown };
      if (typeof parsed.createdAt === 'string' && parsed.createdAt.trim() !== '') {
        createdAt = parsed.createdAt;
      }
    } catch {
      warnings.push('Die Datei „manifest.json“ im Backup konnte nicht gelesen werden.');
    }
  } else {
    warnings.push('Im Backup ist keine „manifest.json“-Metadatendatei enthalten.');
  }

  const documentFiles = new Map<string, Buffer>();
  const lowerNames = new Set<string>();
  for (const [entryName, data] of entries.entries()) {
    if (!entryName.startsWith('documents/')) continue;
    const filename = validateDocumentEntryName(entryName);
    const lower = filename.toLowerCase();
    if (lowerNames.has(lower)) {
      throw new AppError(
        400,
        `Das Backup enthält kollidierende Dokumentennamen: ${filename}`
      );
    }
    lowerNames.add(lower);
    documentFiles.set(filename, data);
  }

  if (documentFiles.size !== documentRecordsCount) {
    warnings.push(
      `Abweichung bei Belegen: ${documentFiles.size} Datei(en) im Archiv, ${documentRecordsCount} Eintrag/Einträge in der Datenbank.`
    );
  }

  const finalDbSizeBytes = fs.statSync(stagedDbPath).size;

  return {
    stagedDbPath,
    dbSizeBytes: finalDbSizeBytes,
    createdAt,
    propertyName,
    documentFiles,
    documentRecordsCount,
    unitsCount,
    tenantsCount,
    leasesCount,
    expensesCount,
    backupAuthEnabled,
    pendingMigrations,
    appliedMigrations,
    warnings,
  };
}

function clearTopLevelFiles(dirPath: string): void {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.isFile()) {
      fs.rmSync(path.join(dirPath, entry.name), { force: true });
    }
  }
}

function copyTopLevelFiles(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(srcDir)) return;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isFile()) {
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
    }
  }
}

function writeSafetyBackupAtomically(
  db: DatabaseSync,
  documentsDir: string,
  safetyBackupsDir: string
): SafetyBackupItem {
  try {
    const safetyZip = createBackupZip(db, documentsDir, { recordLastBackup: false });
    fs.mkdirSync(safetyBackupsDir, { recursive: true });

    const now = new Date();
    let counter = 0;
    let filename = buildSafetyBackupFilename(now, counter);
    let finalPath = path.join(safetyBackupsDir, filename);
    while (fs.existsSync(finalPath)) {
      counter += 1;
      filename = buildSafetyBackupFilename(now, counter);
      finalPath = path.join(safetyBackupsDir, filename);
    }

    const tmpPath = `${finalPath}.tmp`;
    try {
      fs.writeFileSync(tmpPath, safetyZip.buffer);
      fs.renameSync(tmpPath, finalPath);
    } finally {
      if (fs.existsSync(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
      }
    }

    const stat = fs.statSync(finalPath);
    if (stat.size <= 0) {
      throw new Error('Erzeugte Sicherheitsbackup-Datei ist leer.');
    }

    return {
      filename,
      sizeBytes: stat.size,
      createdAt: safetyZip.manifest.createdAt,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new AppError(
      500,
      `Sicherheitsbackup des aktuellen Stands konnte nicht erstellt werden. Die Wiederherstellung wurde abgebrochen. (${detail})`
    );
  }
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
  documentsDir: string,
  options?: { password?: string; recordLastBackup?: boolean }
): {
  buffer: Buffer;
  filename: string;
  encrypted: boolean;
  manifest: {
    createdAt: string;
    propertyName: string;
    documentFiles: number;
    documentRecords: number;
  };
} {
  const password = options?.password && options.password.length > 0 ? options.password : undefined;
  const encrypted = Boolean(password);
  const recordLastBackup = options?.recordLastBackup ?? true;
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
      encrypted,
      encryptionMethod: encrypted ? 'WinZip AES-256 (AE-2)' : null,
      excludedSensitiveSettings: [...SENSITIVE_BACKUP_SETTING_KEYS],
      documents: documentRows,
    };

    entries.push({
      name: 'manifest.json',
      data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
    });

    const buffer = buildZipBuffer(entries, now, password ? { password } : undefined);

    if (recordLastBackup) {
      db.prepare(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      ).run(LAST_BACKUP_KEY, createdAt, createdAt);
    }

    const suffix = encrypted ? '-aes256' : '';
    const filename = `hausverwaltung-backup-${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(
      now.getDate()
    )}_${pad2(now.getHours())}-${pad2(now.getMinutes())}${suffix}.zip`;

    return {
      buffer,
      filename,
      encrypted,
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

export function listSafetyBackups(safetyBackupsDir: string): SafetyBackupItem[] {
  if (!fs.existsSync(safetyBackupsDir)) {
    return [];
  }

  const items: SafetyBackupItem[] = [];
  for (const entry of fs.readdirSync(safetyBackupsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !SAFETY_BACKUP_FILENAME_REGEX.test(entry.name)) {
      continue;
    }
    const stat = fs.statSync(path.join(safetyBackupsDir, entry.name));
    items.push({
      filename: entry.name,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    });
  }

  return items.sort((a, b) => {
    const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return b.filename.localeCompare(a.filename);
  });
}

export function getSafetyBackupFile(
  safetyBackupsDir: string,
  filename: string
): { buffer: Buffer; filename: string } {
  const filePath = resolveSafeSafetyBackupPath(safetyBackupsDir, filename);
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'Das angeforderte Sicherheitsbackup wurde nicht gefunden.');
  }
  return {
    buffer: fs.readFileSync(filePath),
    filename,
  };
}

export function deleteSafetyBackup(safetyBackupsDir: string, filename: string): void {
  const filePath = resolveSafeSafetyBackupPath(safetyBackupsDir, filename);
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'Das angeforderte Sicherheitsbackup wurde nicht gefunden.');
  }
  fs.rmSync(filePath, { force: true });
}

export function inspectBackupZip(
  zipBuffer: Buffer,
  options?: { password?: string }
): BackupInspectResult {
  const archive = inspectZipArchive(zipBuffer);
  const password = options?.password && options.password.length > 0 ? options.password : undefined;

  if (archive.encrypted && !password) {
    return {
      encrypted: true,
      decrypted: false,
      encryptionMethod: archive.encryptionMethod,
      entryCount: archive.entryCount,
      createdAt: null,
      propertyName: null,
      dbSizeBytes: null,
      documentFilesCount: null,
      documentRecordsCount: null,
      unitsCount: null,
      tenantsCount: null,
      leasesCount: null,
      expensesCount: null,
      backupAuthEnabled: null,
      pendingMigrations: [],
      warnings: [],
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-inspect-'));
  try {
    const staged = validateAndStageBackup(zipBuffer, password, tmpDir, false);
    return {
      encrypted: archive.encrypted,
      decrypted: true,
      encryptionMethod: archive.encryptionMethod,
      entryCount: archive.entryCount,
      createdAt: staged.createdAt,
      propertyName: staged.propertyName,
      dbSizeBytes: staged.dbSizeBytes,
      documentFilesCount: staged.documentFiles.size,
      documentRecordsCount: staged.documentRecordsCount,
      unitsCount: staged.unitsCount,
      tenantsCount: staged.tenantsCount,
      leasesCount: staged.leasesCount,
      expensesCount: staged.expensesCount,
      backupAuthEnabled: staged.backupAuthEnabled,
      pendingMigrations: staged.pendingMigrations,
      warnings: staged.warnings,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function restoreBackupZip(
  db: DatabaseSync,
  dbPath: string,
  documentsDir: string,
  safetyBackupsDir: string,
  zipBuffer: Buffer,
  options?: { password?: string }
): BackupRestoreResult {
  if (restoreInProgress) {
    throw new AppError(
      409,
      'Es läuft bereits eine Wiederherstellung. Bitte warten Sie, bis diese abgeschlossen ist.'
    );
  }

  restoreInProgress = true;
  const password = options?.password && options.password.length > 0 ? options.password : undefined;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-restore-'));
  const extDb = db as ExtendedDatabaseSync;

  try {
    // Phase 1: Validieren & Staging (inkl. Test-Anwendung etwaiger Migrationen)
    const staged = validateAndStageBackup(zipBuffer, password, tmpDir, true);
    const newDocsDir = path.join(tmpDir, 'new-docs');
    fs.mkdirSync(newDocsDir, { recursive: true });
    for (const [filename, content] of staged.documentFiles.entries()) {
      fs.writeFileSync(path.join(newDocsDir, filename), content);
    }

    // Phase 2: Verbindliches Sicherheitsbackup des aktuellen Stands
    const safetyBackup = writeSafetyBackupAtomically(db, documentsDir, safetyBackupsDir);

    // Phase 3: Rollback-Sicherung & atomarer Live-Austausch
    const oldDocsDir = path.join(tmpDir, 'old-docs');
    copyTopLevelFiles(documentsDir, oldDocsDir);

    const rollbackDbPath = path.join(tmpDir, 'rollback.db');
    let rollbackMemBuf: Uint8Array | null = null;
    if (dbPath === ':memory:') {
      if (typeof extDb.serialize === 'function') {
        rollbackMemBuf = extDb.serialize();
      } else {
        const escaped = rollbackDbPath.replace(/'/g, "''");
        db.exec(`VACUUM INTO '${escaped}'`);
      }
    } else {
      const escaped = rollbackDbPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}'`);
    }

    const swapDatabaseFile = (sourceFile: string) => {
      db.close();
      fs.rmSync(`${dbPath}-wal`, { force: true });
      fs.rmSync(`${dbPath}-shm`, { force: true });
      const swapTmpPath = `${dbPath}.restore-tmp`;
      fs.copyFileSync(sourceFile, swapTmpPath);
      fs.renameSync(swapTmpPath, dbPath);
      db.open();
      db.exec('PRAGMA foreign_keys = ON;');
      db.exec('PRAGMA busy_timeout = 5000;');
      db.exec('PRAGMA journal_mode = WAL;');
    };

    try {
      if (dbPath === ':memory:') {
        if (typeof extDb.deserialize !== 'function') {
          throw new AppError(
            500,
            'Diese Node.js-Version unterstützt keine In-Memory-Datenbank-Wiederherstellung.'
          );
        }
        const stagedBuf = fs.readFileSync(staged.stagedDbPath);
        extDb.deserialize(stagedBuf);
        db.exec('PRAGMA foreign_keys = ON;');
        db.exec('PRAGMA busy_timeout = 5000;');
      } else {
        swapDatabaseFile(staged.stagedDbPath);
      }

      fs.mkdirSync(documentsDir, { recursive: true });
      clearTopLevelFiles(documentsDir);
      copyTopLevelFiles(newDocsDir, documentsDir);
    } catch (swapErr) {
      // Rollback versuchen
      try {
        if (dbPath === ':memory:') {
          if (typeof extDb.deserialize === 'function') {
            const restoreBuf = rollbackMemBuf ?? fs.readFileSync(rollbackDbPath);
            extDb.deserialize(restoreBuf);
            db.exec('PRAGMA foreign_keys = ON;');
            db.exec('PRAGMA busy_timeout = 5000;');
          }
        } else if (fs.existsSync(rollbackDbPath)) {
          swapDatabaseFile(rollbackDbPath);
        }
        fs.mkdirSync(documentsDir, { recursive: true });
        clearTopLevelFiles(documentsDir);
        copyTopLevelFiles(oldDocsDir, documentsDir);
      } catch {
        // Originalfehler bleibt maßgeblich; Sicherheitsbackup liegt bereits sicher vor.
      }
      throw swapErr;
    }

    return {
      restoredAt: new Date().toISOString(),
      propertyName: staged.propertyName,
      unitsCount: staged.unitsCount,
      tenantsCount: staged.tenantsCount,
      leasesCount: staged.leasesCount,
      expensesCount: staged.expensesCount,
      documentFilesCount: staged.documentFiles.size,
      documentRecordsCount: staged.documentRecordsCount,
      appliedMigrations: staged.appliedMigrations,
      requiresRelogin: isAuthEnabled(db),
      safetyBackup,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    restoreInProgress = false;
  }
}

export function restoreSafetyBackup(
  db: DatabaseSync,
  dbPath: string,
  documentsDir: string,
  safetyBackupsDir: string,
  filename: string
): BackupRestoreResult {
  const { buffer } = getSafetyBackupFile(safetyBackupsDir, filename);
  return restoreBackupZip(db, dbPath, documentsDir, safetyBackupsDir, buffer);
}
