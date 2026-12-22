import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { resetAuthRateLimiter } from '../src/services/authService.js';
import { buildZipBuffer } from '../src/services/zipBuilder.js';
import { extractZipEntries } from '../src/services/zipReader.js';

function encodePasswordHeader(password: string): Record<string, string> {
  return {
    'x-backup-password-b64': Buffer.from(password, 'utf8').toString('base64'),
  };
}

describe('Backup-Wiederherstellung & automatische Sicherheitsbackups', () => {
  let app: FastifyInstance;
  let tmpRoot: string;
  let tmpDocsDir: string;
  let tmpSafetyDir: string;

  beforeEach(() => {
    resetAuthRateLimiter();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-restore-test-'));
    tmpDocsDir = path.join(tmpRoot, 'documents');
    tmpSafetyDir = path.join(tmpRoot, 'pre-restore-backups');
    fs.mkdirSync(tmpDocsDir, { recursive: true });
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: tmpDocsDir,
      safetyBackupsDir: tmpSafetyDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    resetAuthRateLimiter();
    await app.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  async function seedStateV1() {
    await app.inject({
      method: 'PUT',
      url: '/api/property',
      payload: { name: 'Objekt Stand 1', city: 'Berlin' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 01', name: 'EG links', unitType: 'apartment', areaSqm: 65 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Beleg Stand 1',
        category: 'invoice',
        fileName: 'stand1.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Inhalt Stand 1', 'utf8').toString('base64'),
      },
    });
  }

  async function mutateToStateV2() {
    await app.inject({
      method: 'PUT',
      url: '/api/property',
      payload: { name: 'Objekt Stand 2', city: 'Hamburg' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 02', name: '1. OG rechts', unitType: 'apartment', areaSqm: 80 },
    });
    await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Beleg Stand 2',
        category: 'invoice',
        fileName: 'stand2.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Inhalt Stand 2', 'utf8').toString('base64'),
      },
    });
  }

  it('restores an unencrypted backup and saves a complete safety backup of the prior state', async () => {
    await seedStateV1();

    const backupRes = await app.inject({ method: 'GET', url: '/api/backup/download' });
    expect(backupRes.statusCode).toBe(200);
    const v1Zip = backupRes.rawPayload;

    await mutateToStateV2();

    // Verify inspect before restore
    const inspectRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: { 'content-type': 'application/octet-stream' },
      payload: v1Zip,
    });
    expect(inspectRes.statusCode).toBe(200);
    const inspected = inspectRes.json();
    expect(inspected.encrypted).toBe(false);
    expect(inspected.decrypted).toBe(true);
    expect(inspected.propertyName).toBe('Objekt Stand 1');
    expect(inspected.unitsCount).toBe(1);
    expect(inspected.documentFilesCount).toBe(1);

    // Restore v1
    const restoreRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: { 'content-type': 'application/octet-stream' },
      payload: v1Zip,
    });
    expect(restoreRes.statusCode).toBe(200);
    const restored = restoreRes.json();
    expect(restored.propertyName).toBe('Objekt Stand 1');
    expect(restored.unitsCount).toBe(1);
    expect(restored.documentFilesCount).toBe(1);
    expect(restored.requiresRelogin).toBe(false);
    expect(restored.safetyBackup.filename).toMatch(/^hausverwaltung-vor-wiederherstellung-/);

    // Live DB and documents match v1
    const propAfter = (await app.inject({ method: 'GET', url: '/api/property' })).json();
    expect(propAfter.name).toBe('Objekt Stand 1');
    const unitsAfter = (await app.inject({ method: 'GET', url: '/api/units' })).json();
    expect(unitsAfter).toHaveLength(1);
    const docsAfter = (await app.inject({ method: 'GET', url: '/api/documents' })).json();
    expect(docsAfter).toHaveLength(1);
    expect(docsAfter[0].title).toBe('Beleg Stand 1');
    const docFileRes = await app.inject({
      method: 'GET',
      url: `/api/documents/${docsAfter[0].id}/file`,
    });
    expect(docFileRes.rawPayload.toString('utf8')).toBe('Inhalt Stand 1');

    // Safety backup contains state v2!
    const safetyList = (
      await app.inject({ method: 'GET', url: '/api/backup/safety-backups' })
    ).json();
    expect(safetyList).toHaveLength(1);
    const safetyDl = await app.inject({
      method: 'GET',
      url: `/api/backup/safety-backups/${encodeURIComponent(safetyList[0].filename)}`,
    });
    expect(safetyDl.statusCode).toBe(200);
    const safetyEntries = extractZipEntries(safetyDl.rawPayload);
    const safetyManifest = JSON.parse(safetyEntries.get('manifest.json')!.toString('utf8'));
    expect(safetyManifest.propertyName).toBe('Objekt Stand 2');
    expect(safetyManifest.documentFiles).toBe(2);

    // Restoring the safety backup brings back state v2 AND creates a new safety backup
    const restoreSafetyRes = await app.inject({
      method: 'POST',
      url: `/api/backup/safety-backups/${encodeURIComponent(safetyList[0].filename)}/restore`,
    });
    expect(restoreSafetyRes.statusCode).toBe(200);
    const propBack = (await app.inject({ method: 'GET', url: '/api/property' })).json();
    expect(propBack.name).toBe('Objekt Stand 2');
    const unitsBack = (await app.inject({ method: 'GET', url: '/api/units' })).json();
    expect(unitsBack).toHaveLength(2);
    const safetyListAfter = (
      await app.inject({ method: 'GET', url: '/api/backup/safety-backups' })
    ).json();
    expect(safetyListAfter).toHaveLength(2);

    // Delete safety backup
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/backup/safety-backups/${encodeURIComponent(safetyListAfter[0].filename)}`,
    });
    expect(delRes.statusCode).toBe(204);
  });

  it('handles AES-256 encrypted backups with UTF-8 passwords and returns 400 on wrong password', async () => {
    await seedStateV1();
    const password = 'Bäckerei-€-Geheim!2026';

    const encBackupRes = await app.inject({
      method: 'POST',
      url: '/api/backup/download',
      payload: { password },
    });
    expect(encBackupRes.statusCode).toBe(200);
    const encZip = encBackupRes.rawPayload;

    await mutateToStateV2();

    // Inspect without password -> 200 encrypted: true, decrypted: false
    const inspectNoPw = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: { 'content-type': 'application/octet-stream' },
      payload: encZip,
    });
    expect(inspectNoPw.statusCode).toBe(200);
    expect(inspectNoPw.json().encrypted).toBe(true);
    expect(inspectNoPw.json().decrypted).toBe(false);

    // Wrong password on inspect and restore -> 400 (NOT 401), no safety backup created
    const inspectWrong = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: {
        'content-type': 'application/octet-stream',
        ...encodePasswordHeader('FalschesPasswort'),
      },
      payload: encZip,
    });
    expect(inspectWrong.statusCode).toBe(400);

    const restoreWrong = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: {
        'content-type': 'application/octet-stream',
        ...encodePasswordHeader('FalschesPasswort'),
      },
      payload: encZip,
    });
    expect(restoreWrong.statusCode).toBe(400);
    const propUnchanged = (await app.inject({ method: 'GET', url: '/api/property' })).json();
    expect(propUnchanged.name).toBe('Objekt Stand 2');
    const noSafety = (
      await app.inject({ method: 'GET', url: '/api/backup/safety-backups' })
    ).json();
    expect(noSafety).toHaveLength(0);

    // Correct UTF-8 password succeeds
    const inspectOk = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: {
        'content-type': 'application/octet-stream',
        ...encodePasswordHeader(password),
      },
      payload: encZip,
    });
    expect(inspectOk.statusCode).toBe(200);
    expect(inspectOk.json().decrypted).toBe(true);
    expect(inspectOk.json().propertyName).toBe('Objekt Stand 1');

    const restoreOk = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: {
        'content-type': 'application/octet-stream',
        ...encodePasswordHeader(password),
      },
      payload: encZip,
    });
    expect(restoreOk.statusCode).toBe(200);
    const propRestored = (await app.inject({ method: 'GET', url: '/api/property' })).json();
    expect(propRestored.name).toBe('Objekt Stand 1');
  });

  it('works cleanly with a real file-backed WAL SQLite database', async () => {
    const fileDbPath = path.join(tmpRoot, 'live.db');
    const fileDocsDir = path.join(tmpRoot, 'live-docs');
    const fileSafetyDir = path.join(tmpRoot, 'live-safety');
    fs.mkdirSync(fileDocsDir, { recursive: true });

    const fileApp = buildApp({
      dbPath: fileDbPath,
      documentsDir: fileDocsDir,
      safetyBackupsDir: fileSafetyDir,
      serveStatic: false,
    });
    try {
      await fileApp.inject({
        method: 'PUT',
        url: '/api/property',
        payload: { name: 'Datei-DB Alt' },
      });
      const backupRes = await fileApp.inject({ method: 'GET', url: '/api/backup/download' });
      expect(backupRes.statusCode).toBe(200);

      await fileApp.inject({
        method: 'PUT',
        url: '/api/property',
        payload: { name: 'Datei-DB Neu' },
      });

      const restoreRes = await fileApp.inject({
        method: 'POST',
        url: '/api/backup/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: backupRes.rawPayload,
      });
      expect(restoreRes.statusCode).toBe(200);

      const propAfter = (await fileApp.inject({ method: 'GET', url: '/api/property' })).json();
      expect(propAfter.name).toBe('Datei-DB Alt');

      // Subsequent write & backup still work after db.close()/db.open()
      const writeAfter = await fileApp.inject({
        method: 'PUT',
        url: '/api/property',
        payload: { name: 'Datei-DB Nachher' },
      });
      expect(writeAfter.statusCode).toBe(200);
      expect(writeAfter.json().name).toBe('Datei-DB Nachher');

      const backupAfter = await fileApp.inject({ method: 'GET', url: '/api/backup/download' });
      expect(backupAfter.statusCode).toBe(200);
    } finally {
      await fileApp.close();
    }
  });

  it('validates migrations, rejects unknown future migrations, and blocks invalid archives', async () => {
    await seedStateV1();
    const baseZip = (await app.inject({ method: 'GET', url: '/api/backup/download' })).rawPayload;
    const baseEntries = extractZipEntries(baseZip);

    // 1. Corrupt / non-ZIP payload
    const notZip = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from('not a zip file at all'),
    });
    expect(notZip.statusCode).toBe(400);

    // 2. ZIP without hausverwaltung.db
    const missingDbZip = buildZipBuffer([
      { name: 'manifest.json', data: Buffer.from('{}', 'utf8') },
    ]);
    const missingDbRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: { 'content-type': 'application/octet-stream' },
      payload: missingDbZip,
    });
    expect(missingDbRes.statusCode).toBe(400);

    // 3. Invalid SQLite bytes inside hausverwaltung.db
    const badSqliteZip = buildZipBuffer([
      { name: 'hausverwaltung.db', data: Buffer.from('invalid sqlite content') },
    ]);
    const badSqliteRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: { 'content-type': 'application/octet-stream' },
      payload: badSqliteZip,
    });
    expect(badSqliteRes.statusCode).toBe(400);

    // 4. Path traversal inside documents/
    const traversalZip = buildZipBuffer([
      { name: 'hausverwaltung.db', data: baseEntries.get('hausverwaltung.db')! },
      { name: 'documents/../evil.txt', data: Buffer.from('boom') },
    ]);
    const traversalRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: { 'content-type': 'application/octet-stream' },
      payload: traversalZip,
    });
    expect(traversalRes.statusCode).toBe(400);

    // 5. Unknown future migration rejected
    const futureDbPath = path.join(tmpRoot, 'future.db');
    fs.writeFileSync(futureDbPath, baseEntries.get('hausverwaltung.db')!);
    const futureDb = new DatabaseSync(futureDbPath);
    try {
      futureDb
        .prepare("INSERT INTO schema_migrations (filename, applied_at) VALUES (?, datetime('now'))")
        .run('999_future.sql');
    } finally {
      futureDb.close();
    }
    const futureZip = buildZipBuffer([
      { name: 'hausverwaltung.db', data: fs.readFileSync(futureDbPath) },
    ]);
    const futureRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: { 'content-type': 'application/octet-stream' },
      payload: futureZip,
    });
    expect(futureRes.statusCode).toBe(400);

    // 6. Safety backup path traversal & 404
    const badSafetyName = await app.inject({
      method: 'GET',
      url: '/api/backup/safety-backups/..%2Fsecret.zip',
    });
    expect(badSafetyName.statusCode).toBe(400);

    const missingSafety = await app.inject({
      method: 'DELETE',
      url: '/api/backup/safety-backups/hausverwaltung-vor-wiederherstellung-2026-01-01_12-00-00.zip',
    });
    expect(missingSafety.statusCode).toBe(404);
  });

  it('requires re-login when restoring a backup with auth enabled and protects restore endpoints', async () => {
    // Enable auth and create backup with auth enabled
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'BackupAuthPassword1' },
    });
    expect(setupRes.statusCode).toBe(201);
    const cookiePair = String(setupRes.headers['set-cookie']).split(';')[0];

    const authBackupRes = await app.inject({
      method: 'GET',
      url: '/api/backup/download',
      headers: { cookie: cookiePair },
    });
    expect(authBackupRes.statusCode).toBe(200);

    // Unauthenticated access to restore/safety-backup endpoints -> 401
    const unauthList = await app.inject({ method: 'GET', url: '/api/backup/safety-backups' });
    expect(unauthList.statusCode).toBe(401);
    const unauthInspect = await app.inject({
      method: 'POST',
      url: '/api/backup/restore/inspect',
      headers: { 'content-type': 'application/octet-stream' },
      payload: authBackupRes.rawPayload,
    });
    expect(unauthInspect.statusCode).toBe(401);

    // Restore backup with auth enabled
    const restoreRes = await app.inject({
      method: 'POST',
      url: '/api/backup/restore',
      headers: {
        cookie: cookiePair,
        'content-type': 'application/octet-stream',
      },
      payload: authBackupRes.rawPayload,
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().requiresRelogin).toBe(true);

    // Login with the password from the backup still works cleanly
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'BackupAuthPassword1' },
    });
    expect(loginRes.statusCode).toBe(200);
  });
});
