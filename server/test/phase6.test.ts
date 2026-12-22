import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loginWithPassword, resetAuthRateLimiter, setupPassword } from '../src/services/authService.js';
import { buildZipBuffer } from '../src/services/zipBuilder.js';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';

function parseZipEntries(buffer: Buffer): Map<string, Buffer> {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP EOCD nicht gefunden');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  const result = new Map<string, Buffer>();

  for (let i = 0; i < totalEntries; i++) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);

    expect(buffer.readUInt32LE(localOffset)).toBe(0x04034b50);
    const lhNameLen = buffer.readUInt16LE(localOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);
    result.set(name, method === 8 ? inflateRawSync(raw) : raw);

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return result;
}

function decryptAe2ZipEntries(buffer: Buffer, password: string): Map<string, Buffer> {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP EOCD nicht gefunden');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  const result = new Map<string, Buffer>();

  for (let i = 0; i < totalEntries; i++) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);

    expect(flags).toBe(0x0801);
    expect(method).toBe(99);
    expect(crc).toBe(0);
    expect(extraLen).toBe(11);

    const cdExtra = buffer.subarray(cursor + 46 + nameLen, cursor + 46 + nameLen + extraLen);
    expect(cdExtra.readUInt16LE(0)).toBe(0x9901);
    expect(cdExtra.readUInt16LE(2)).toBe(7);
    expect(cdExtra.readUInt16LE(4)).toBe(2);
    expect(cdExtra.toString('ascii', 6, 8)).toBe('AE');
    expect(cdExtra.readUInt8(8)).toBe(3); // AES-256
    const actualMethod = cdExtra.readUInt16LE(9);

    expect(buffer.readUInt32LE(localOffset)).toBe(0x04034b50);
    const lhFlags = buffer.readUInt16LE(localOffset + 6);
    const lhMethod = buffer.readUInt16LE(localOffset + 8);
    const lhCrc = buffer.readUInt32LE(localOffset + 14);
    const lhNameLen = buffer.readUInt16LE(localOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localOffset + 28);
    expect(lhFlags).toBe(0x0801);
    expect(lhMethod).toBe(99);
    expect(lhCrc).toBe(0);
    expect(lhExtraLen).toBe(11);

    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const payload = buffer.subarray(dataStart, dataStart + compressedSize);
    const salt = payload.subarray(0, 16);
    const pwVerify = payload.subarray(16, 18);
    const ciphertext = payload.subarray(18, payload.length - 10);
    const authCode = payload.subarray(payload.length - 10);

    const derived = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, 66, 'sha1');
    const encKey = derived.subarray(0, 32);
    const authKey = derived.subarray(32, 64);
    const expectedPwVerify = derived.subarray(64, 66);
    if (!pwVerify.equals(expectedPwVerify)) {
      throw new Error('Falsches Backup-Passwort (pwVerify stimmt nicht überein).');
    }

    const expectedMac = crypto.createHmac('sha1', authKey).update(ciphertext).digest().subarray(0, 10);
    if (!authCode.equals(expectedMac)) {
      throw new Error('Integritätsprüfung fehlgeschlagen (HMAC stimmt nicht überein).');
    }

    const plaintext = Buffer.allocUnsafe(ciphertext.length);
    if (ciphertext.length > 0) {
      const numBlocks = Math.ceil(ciphertext.length / 16);
      const counterBlocks = Buffer.alloc(numBlocks * 16);
      for (let b = 0; b < numBlocks; b += 1) {
        counterBlocks.writeBigUInt64LE(BigInt(b + 1), b * 16);
      }
      const cipher = crypto.createCipheriv('aes-256-ecb', encKey, null);
      cipher.setAutoPadding(false);
      const keystream = Buffer.concat([cipher.update(counterBlocks), cipher.final()]);
      for (let j = 0; j < ciphertext.length; j += 1) {
        plaintext[j] = ciphertext[j] ^ keystream[j];
      }
    }

    result.set(name, actualMethod === 8 ? inflateRawSync(plaintext) : plaintext);
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return result;
}

describe('Hausverwaltung API (Phase 6 – Steuer Anlage V, Backup & Passwortschutz)', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    resetAuthRateLimiter();
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-phase6-docs-'));
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: tmpDocsDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    resetAuthRateLimiter();
    await app.close();
    fs.rmSync(tmpDocsDir, { recursive: true, force: true });
  });

  async function seedTaxScenario() {
    await app.inject({
      method: 'PUT',
      url: '/api/property',
      payload: {
        name: 'Musterhaus Berlin',
        street: 'Musterstraße 12',
        postalCode: '10115',
        city: 'Berlin',
        landlordName: 'Max Mustermann',
        taxNumber: '12/345/67890',
      },
    });

    const apt = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'WE 01', name: '1. OG links', unitType: 'apartment', areaSqm: 70 },
      })
    ).json();

    const parking = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'ST 01', name: 'Stellplatz Hof', unitType: 'parking', areaSqm: 12 },
      })
    ).json();

    const tenant = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { salutation: 'Frau', firstName: 'Anna', lastName: 'Schmidt' },
      })
    ).json();

    const aptLease = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: apt.id,
          startDate: '2025-01-01',
          status: 'active',
          personCount: 1,
          tenants: [{ tenantId: tenant.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 80000,
            operatingCostAdvanceCents: 15000,
            heatingAdvanceCents: 5000,
          },
        },
      })
    ).json();

    const parkingLease = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: parking.id,
          startDate: '2025-01-01',
          status: 'active',
          personCount: 1,
          tenants: [{ tenantId: tenant.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 6000,
            operatingCostAdvanceCents: 0,
            heatingAdvanceCents: 0,
          },
        },
      })
    ).json();

    const genRes = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2025-03' },
    });
    expect(genRes.statusCode).toBe(200);

    const chargesOverview = (
      await app.inject({ method: 'GET', url: '/api/rent-charges?month=2025-03' })
    ).json();
    const aptCharge = chargesOverview.charges.find(
      (c: { leaseId: number }) => c.leaseId === aptLease.id
    );
    const parkingCharge = chargesOverview.charges.find(
      (c: { leaseId: number }) => c.leaseId === parkingLease.id
    );

    // Partial payment for apartment (500,00 EUR of 1000,00 EUR -> 400,00 EUR cold, 100,00 EUR utilities)
    const p1 = await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${aptCharge.id}/payments`,
      payload: {
        paymentDate: '2025-03-05',
        amountCents: 50000,
        notes: 'Teilzahlung März',
      },
    });
    expect(p1.statusCode).toBe(201);

    // Full payment for parking (60,00 EUR)
    const p2 = await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${parkingCharge.id}/payments`,
      payload: {
        paymentDate: '2025-03-06',
        amountCents: 6000,
        notes: 'Stellplatz März',
      },
    });
    expect(p2.statusCode).toBe(201);

    // Unassigned positive bank transaction in 2025 -> should trigger plausibility warning
    await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: {
        csvText: 'Buchungstag;Betrag;Auftraggeber;Verwendungszweck\n10.04.2025;125,00;Unbekannt;Unklare Gutschrift',
      },
    });

    const categories = (
      await app.inject({ method: 'GET', url: '/api/cost-categories' })
    ).json();
    const maintenanceCat = categories.find((c: { code: string }) => c.code === 'instandhaltung');
    const grundsteuerCat = categories.find((c: { code: string }) => c.code === 'grundsteuer');

    // Expense paid in 2025 (belongs to 2025 under § 11 EStG)
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: maintenanceCat.id,
        unitId: apt.id,
        title: 'Rohrreparatur Bad',
        vendorName: 'Sanitär GmbH',
        invoiceNumber: 'RE-2025-11',
        paymentDate: '2025-05-15',
        servicePeriodStart: '2025-05-10',
        servicePeriodEnd: '2025-05-10',
        amountCents: 20000,
      },
    });

    // Expense for 2025 service period, but paid in 2026 -> must NOT appear in 2025 (§ 11 EStG)
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: grundsteuerCat.id,
        title: 'Grundsteuer Q4 2025 (spät bezahlt)',
        paymentDate: '2026-01-08',
        servicePeriodStart: '2025-10-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 15000,
      },
    });
  }

  it('calculates Anlage V (§ 11 EStG Zufluss/Abfluss), persists year settings, and generates PDF/CSV/Archive', async () => {
    await seedTaxScenario();

    const yearsRes = await app.inject({ method: 'GET', url: '/api/tax/years' });
    expect(yearsRes.statusCode).toBe(200);
    expect(yearsRes.json()).toContain(2025);

    // Update tax year settings (AfA, other income, utility refunds)
    const settingsRes = await app.inject({
      method: 'PUT',
      url: '/api/tax/anlage-v/2025/settings',
      payload: {
        afaCents: 120000,
        otherIncomeCents: 5000,
        otherIncomeNote: 'NK-Nachzahlung 2024',
        utilityRefundsCents: 3000,
        notes: 'Prüfung abgeschlossen',
      },
    });
    expect(settingsRes.statusCode).toBe(200);

    const reportRes = await app.inject({ method: 'GET', url: '/api/tax/anlage-v?year=2025' });
    expect(reportRes.statusCode).toBe(200);
    const report = reportRes.json();

    expect(report.year).toBe(2025);
    expect(report.income.coldRentApartmentsCents).toBe(40000);
    expect(report.income.coldRentOtherUnitsCents).toBe(6000);
    expect(report.income.utilityAdvancesReceivedCents).toBe(10000);
    expect(report.income.utilityRefundsCents).toBe(3000);
    expect(report.income.otherIncomeCents).toBe(5000);
    // 40000 + 6000 + 10000 - 3000 + 5000 = 58000
    expect(report.income.totalIncomeCents).toBe(58000);

    // Only 2025 payment_date expense (20000) + AfA (120000) = 140000
    expect(report.expenses.expenseCount).toBe(1);
    expect(report.expenses.totalOperatingAndOtherExpensesCents).toBe(20000);
    expect(report.expenses.afaCents).toBe(120000);
    expect(report.expenses.totalExpensesCents).toBe(140000);

    // Net: 58000 - 140000 = -82000
    expect(report.netResultCents).toBe(-82000);

    // Plausibility warning for unassigned positive bank tx
    expect(report.plausibility.unassignedIncomeCount).toBe(1);
    expect(report.plausibility.unassignedIncomeCents).toBe(12500);
    expect(report.plausibility.missingTaxNumber).toBe(false);

    // Monthly cashflow has 12 entries, March has 56000 income
    expect(report.monthlyCashflow).toHaveLength(12);
    const march = report.monthlyCashflow.find((m: { month: string }) => m.month === '2025-03');
    expect(march.incomeCents).toBe(56000);
    expect(march.billedRentCents).toBe(106000);

    // PDF generation
    const pdfRes = await app.inject({ method: 'GET', url: '/api/tax/anlage-v/2025/pdf' });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Archive PDF to documents
    const archiveRes = await app.inject({
      method: 'POST',
      url: '/api/tax/anlage-v/2025/archive',
    });
    expect(archiveRes.statusCode).toBe(201);
    expect(archiveRes.json().category).toBe('tax');

    // CSV export with BOM & semicolon separator
    const csvRes = await app.inject({ method: 'GET', url: '/api/tax/anlage-v/2025/csv' });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    const csvText = csvRes.rawPayload.toString('utf8');
    expect(csvText.startsWith('\uFEFF')).toBe(true);
    expect(csvText).toContain('Anlage V Auswertung');
    expect(csvText).toContain('Rohrreparatur Bad');
    expect(csvText).not.toContain('Grundsteuer Q4 2025');
  });

  it('creates a valid ZIP backup containing SQLite snapshot, manifest.json, and documents', async () => {
    // Upload a sample document
    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Testbeleg',
        category: 'invoice',
        fileName: 'rechnung.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Beleginhalt Phase 6', 'utf8').toString('base64'),
      },
    });
    expect(uploadRes.statusCode).toBe(201);

    const statusBefore = (
      await app.inject({ method: 'GET', url: '/api/backup/status' })
    ).json();
    expect(statusBefore.documentCount).toBe(1);
    expect(statusBefore.lastBackupAt).toBeNull();

    const downloadRes = await app.inject({ method: 'GET', url: '/api/backup/download' });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers['content-type']).toBe('application/zip');
    expect(downloadRes.rawPayload.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    const entries = parseZipEntries(downloadRes.rawPayload);
    expect(entries.has('hausverwaltung.db')).toBe(true);
    expect(entries.has('manifest.json')).toBe(true);

    const docKeys = Array.from(entries.keys()).filter((k) => k.startsWith('documents/'));
    expect(docKeys).toHaveLength(1);
    expect(entries.get(docKeys[0])!.toString('utf8')).toBe('Beleginhalt Phase 6');

    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8'));
    expect(manifest.documentFiles).toBe(1);
    expect(manifest.documentRecords).toBe(1);

    const statusAfter = (
      await app.inject({ method: 'GET', url: '/api/backup/status' })
    ).json();
    expect(statusAfter.lastBackupAt).not.toBeNull();
  });

  it('enforces optional password protection lifecycle (setup, 401 guard, login, change, disable)', async () => {
    // Initially open
    const initialAuth = (await app.inject({ method: 'GET', url: '/api/auth/status' })).json();
    expect(initialAuth.enabled).toBe(false);
    expect(initialAuth.authenticated).toBe(true);

    // Setup password
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'GeheimPassword123' },
    });
    expect(setupRes.statusCode).toBe(201);
    const setCookieHeader = setupRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();

    // Unauthenticated request to protected route -> 401
    const unauthProp = await app.inject({ method: 'GET', url: '/api/property' });
    expect(unauthProp.statusCode).toBe(401);

    // Public routes remain accessible
    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json().phase).toBe(6);

    const authStatusUnauth = (await app.inject({ method: 'GET', url: '/api/auth/status' })).json();
    expect(authStatusUnauth.enabled).toBe(true);
    expect(authStatusUnauth.authenticated).toBe(false);

    // Wrong login -> 401
    const wrongLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'FalschesPassword' },
    });
    expect(wrongLogin.statusCode).toBe(401);

    // Valid login -> 200 + cookie
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'GeheimPassword123' },
    });
    expect(loginRes.statusCode).toBe(200);
    const cookiePair = String(loginRes.headers['set-cookie']).split(';')[0];

    const authProp = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: cookiePair },
    });
    expect(authProp.statusCode).toBe(200);

    // Change password invalidates old cookie
    const changeRes = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: cookiePair },
      payload: {
        currentPassword: 'GeheimPassword123',
        newPassword: 'NeuesPassword456',
      },
    });
    expect(changeRes.statusCode).toBe(200);
    const newCookiePair = String(changeRes.headers['set-cookie']).split(';')[0];

    const oldCookieAttempt = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: cookiePair },
    });
    expect(oldCookieAttempt.statusCode).toBe(401);

    const newCookieAttempt = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: newCookiePair },
    });
    expect(newCookieAttempt.statusCode).toBe(200);

    // Disable password restores open access
    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/auth/disable',
      headers: { cookie: newCookiePair },
      payload: { currentPassword: 'NeuesPassword456' },
    });
    expect(disableRes.statusCode).toBe(200);

    const openPropAgain = await app.inject({ method: 'GET', url: '/api/property' });
    expect(openPropAgain.statusCode).toBe(200);
  });

  it('restricts CORS to loopback origins and scrubs sensitive secrets from backup ZIP', async () => {
    const evilCors = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil.example' },
    });
    expect(evilCors.headers['access-control-allow-origin']).toBeUndefined();

    const localCors = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(localCors.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    // Enable auth and configure a Google OAuth secret
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'BackupPassword123' },
    });
    expect(setupRes.statusCode).toBe(201);
    const cookiePair = String(setupRes.headers['set-cookie']).split(';')[0];

    const configRes = await app.inject({
      method: 'PUT',
      url: '/api/contacts/google/config',
      headers: { cookie: cookiePair },
      payload: {
        clientId: 'my-client-id',
        clientSecret: 'super-secret-oauth-value',
      },
    });
    expect(configRes.statusCode).toBe(200);

    const backupRes = await app.inject({
      method: 'GET',
      url: '/api/backup/download',
      headers: { cookie: cookiePair },
    });
    expect(backupRes.statusCode).toBe(200);
    const entries = parseZipEntries(backupRes.rawPayload);
    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8'));
    expect(manifest.excludedSensitiveSettings).toContain('auth_session_secret');
    expect(manifest.excludedSensitiveSettings).toContain('google_contacts_client_secret');

    const snapshotPath = path.join(tmpDocsDir, 'restored-check.db');
    fs.writeFileSync(snapshotPath, entries.get('hausverwaltung.db')!);
    const checkDb = new DatabaseSync(snapshotPath);
    try {
      const secretRows = checkDb
        .prepare(
          `SELECT key FROM app_settings WHERE key IN ('auth_session_secret', 'google_contacts_client_secret', 'google_contacts_refresh_token', 'google_contacts_access_token')`
        )
        .all();
      expect(secretRows).toEqual([]);
      // Login after restoring a scrubbed backup must still work by regenerating auth_session_secret
      const restoredLogin = await loginWithPassword(checkDb, 'BackupPassword123', 'restore-test');
      expect(restoredLogin.token).toContain('.');
    } finally {
      checkDb.close();
    }
  });

  it('revokes session server-side on authenticated logout and rate-limits failed logins', async () => {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'StrongPassword123' },
    });
    expect(setupRes.statusCode).toBe(201);
    const cookiePair = String(setupRes.headers['set-cookie']).split(';')[0];

    // Unauthenticated logout must NOT revoke the valid session
    const unauthLogout = await app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(unauthLogout.statusCode).toBe(200);
    const stillValid = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: cookiePair },
    });
    expect(stillValid.statusCode).toBe(200);

    // Authenticated logout MUST invalidate the token server-side
    const authLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: cookiePair },
    });
    expect(authLogout.statusCode).toBe(200);
    const reusedAfterLogout = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: cookiePair },
    });
    expect(reusedAfterLogout.statusCode).toBe(401);

    // 10 failed login attempts return 401, the 11th returns 429
    for (let i = 0; i < 10; i++) {
      const fail = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password: 'WrongPassword!' },
      });
      expect(fail.statusCode).toBe(401);
    }
    const throttled = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'WrongPassword!' },
    });
    expect(throttled.statusCode).toBe(429);
  });

  it('recovers auth_session_secret cleanly via service helper', async () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      await setupPassword(db, 'ServicePw123');
      db.prepare("DELETE FROM app_settings WHERE key = 'auth_session_secret'").run();
      const loginRes = await loginWithPassword(db, 'ServicePw123', 'svc-test');
      expect(loginRes.token.length).toBeGreaterThan(20);
    } finally {
      db.close();
    }
  });

  it('enforces auth negative paths and protects backup and document file endpoints', async () => {
    // Upload a document while auth is disabled
    const docRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Geschützter Beleg',
        category: 'invoice',
        fileName: 'secret.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n', 'utf8').toString('base64'),
      },
    });
    expect(docRes.statusCode).toBe(201);
    const docId = docRes.json().id;

    // Password shorter than 6 chars -> 400
    const shortSetup = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: '12345' },
    });
    expect(shortSetup.statusCode).toBe(400);

    // Enable auth
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'ValidPassword123' },
    });
    expect(setupRes.statusCode).toBe(201);
    const cookiePair = String(setupRes.headers['set-cookie']).split(';')[0];

    // Duplicate setup -> 409
    const dupSetup = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      headers: { cookie: cookiePair },
      payload: { password: 'AnotherPassword123' },
    });
    expect(dupSetup.statusCode).toBe(409);

    // Wrong currentPassword on change/disable -> 401
    const badChange = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { cookie: cookiePair },
      payload: { currentPassword: 'WrongPassword1', newPassword: 'NewPassword456' },
    });
    expect(badChange.statusCode).toBe(401);

    const badDisable = await app.inject({
      method: 'POST',
      url: '/api/auth/disable',
      headers: { cookie: cookiePair },
      payload: { currentPassword: 'WrongPassword1' },
    });
    expect(badDisable.statusCode).toBe(401);

    // Tampered session cookie -> 401
    const tampered = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: 'hv_session=abc.def' },
    });
    expect(tampered.statusCode).toBe(401);

    // Backup download & document file protected when unauthenticated
    const backupUnauth = await app.inject({ method: 'GET', url: '/api/backup/download' });
    expect(backupUnauth.statusCode).toBe(401);

    const backupPostUnauth = await app.inject({
      method: 'POST',
      url: '/api/backup/download',
      payload: { password: 'BackupPassword123' },
    });
    expect(backupPostUnauth.statusCode).toBe(401);

    const docFileUnauth = await app.inject({ method: 'GET', url: `/api/documents/${docId}/file` });
    expect(docFileUnauth.statusCode).toBe(401);
  });

  it('supports unencrypted and WinZip AE-2 (AES-256) encrypted POST backup downloads', async () => {
    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Verschlüsselter Beleg',
        category: 'invoice',
        fileName: 'geheim.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('Geheimer Beleginhalt DSGVO', 'utf8').toString('base64'),
      },
    });
    expect(uploadRes.statusCode).toBe(201);

    // Unencrypted POST backup
    const plainRes = await app.inject({
      method: 'POST',
      url: '/api/backup/download',
      payload: {},
    });
    expect(plainRes.statusCode).toBe(200);
    expect(plainRes.headers['x-backup-encrypted']).toBe('false');
    expect(plainRes.headers['cache-control']).toBe('no-store');
    const plainEntries = parseZipEntries(plainRes.rawPayload);
    const plainManifest = JSON.parse(plainEntries.get('manifest.json')!.toString('utf8'));
    expect(plainManifest.encrypted).toBe(false);
    expect(plainManifest.encryptionMethod).toBeNull();

    // Too short password rejected
    const shortRes = await app.inject({
      method: 'POST',
      url: '/api/backup/download',
      payload: { password: 'kurz' },
    });
    expect(shortRes.statusCode).toBe(400);

    // Encrypted POST backup
    const password = 'SehrSicheresBackupPasswort!2026';
    const encRes = await app.inject({
      method: 'POST',
      url: '/api/backup/download',
      payload: { password },
    });
    expect(encRes.statusCode).toBe(200);
    expect(encRes.headers['content-type']).toBe('application/zip');
    expect(encRes.headers['x-backup-encrypted']).toBe('true');
    expect(encRes.headers['cache-control']).toBe('no-store');
    expect(String(encRes.headers['content-disposition'])).toContain('-aes256.zip');

    // Wrong password fails verification
    expect(() => decryptAe2ZipEntries(encRes.rawPayload, 'FalschesPasswort!123')).toThrow();

    // Correct password decrypts all entries
    const entries = decryptAe2ZipEntries(encRes.rawPayload, password);
    expect(entries.has('hausverwaltung.db')).toBe(true);
    expect(entries.has('manifest.json')).toBe(true);
    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8'));
    expect(manifest.encrypted).toBe(true);
    expect(manifest.encryptionMethod).toBe('WinZip AES-256 (AE-2)');

    const docKeys = Array.from(entries.keys()).filter((k) => k.startsWith('documents/'));
    expect(docKeys).toHaveLength(1);
    expect(entries.get(docKeys[0])!.toString('utf8')).toBe('Geheimer Beleginhalt DSGVO');

    // 0-byte file edge case in AE-2 mode
    const emptyZip = buildZipBuffer([{ name: 'empty.txt', data: Buffer.alloc(0) }], new Date(), {
      password,
    });
    const emptyEntries = decryptAe2ZipEntries(emptyZip, password);
    expect(emptyEntries.get('empty.txt')!.length).toBe(0);
  });
});
