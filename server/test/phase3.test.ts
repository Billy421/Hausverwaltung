import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { addDaysIso, todayIsoDate } from '@hausverwaltung/shared';
import { buildApp } from '../src/app.js';

describe('Hausverwaltung API (Phase 3)', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-phase3-docs-'));
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: tmpDocsDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tmpDocsDir, { recursive: true, force: true });
  });

  it('lists pre-seeded § 2 BetrKV cost categories, supports custom CRUD, and protects used categories', async () => {
    const listRes = await app.inject({ method: 'GET', url: '/api/cost-categories' });
    expect(listRes.statusCode).toBe(200);
    const categories = listRes.json();
    expect(categories.length).toBeGreaterThanOrEqual(22);
    expect(categories.some((c: { code: string }) => c.code === 'grundsteuer')).toBe(true);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/cost-categories',
      payload: {
        name: 'Aufzugswartung Spezial',
        betrkvParagraph: '§ 2 Nr. 7 BetrKV',
        isAllocatable: true,
        defaultAllocationKey: 'area_sqm',
        anlageVCategory: 'betriebskosten',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.code).toBe('aufzugswartung_spezial');

    // Create an expense using this category
    const expRes = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: created.id,
        title: 'Wartungsvertrag Q1',
        paymentDate: '2026-03-10',
        servicePeriodStart: '2026-01-01',
        servicePeriodEnd: '2026-03-31',
        amountCents: 45000,
      },
    });
    expect(expRes.statusCode).toBe(201);

    // Deleting used category must fail with 409
    const delFail = await app.inject({
      method: 'DELETE',
      url: `/api/cost-categories/${created.id}`,
    });
    expect(delFail.statusCode).toBe(409);

    // Create another unused category and delete it
    const unusedRes = await app.inject({
      method: 'POST',
      url: '/api/cost-categories',
      payload: { name: 'Temporäre Kostenart', isAllocatable: false },
    });
    expect(unusedRes.statusCode).toBe(201);
    const delOk = await app.inject({
      method: 'DELETE',
      url: `/api/cost-categories/${unusedRes.json().id}`,
    });
    expect(delOk.statusCode).toBe(204);
  });

  it('creates expenses with category defaults, validates periods, filters, and updates linked bank transaction status', async () => {
    const catsRes = await app.inject({ method: 'GET', url: '/api/cost-categories' });
    const cats = catsRes.json();
    const grundsteuer = cats.find((c: { code: string }) => c.code === 'grundsteuer');
    const instandhaltung = cats.find((c: { code: string }) => c.code === 'instandhaltung');

    // Invalid service period must return 400
    const badPeriod = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: grundsteuer.id,
        title: 'Ungültig',
        paymentDate: '2026-02-15',
        servicePeriodStart: '2026-12-31',
        servicePeriodEnd: '2026-01-01',
        amountCents: 10000,
      },
    });
    expect(badPeriod.statusCode).toBe(400);

    // Import an outgoing bank transaction via CSV
    const csvText = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '15.02.2026;15.02.2026;Stadtkasse Musterstadt;DE11370400440532013000;Grundsteuer 2026;-1.200,00',
    ].join('\n');
    const importRes = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText },
    });
    expect(importRes.statusCode).toBe(201);
    const bankTx = importRes.json().transactions[0];
    expect(bankTx.status).toBe('unassigned');

    // Create allocatable expense linked to bankTx
    const exp1Res = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: grundsteuer.id,
        bankTransactionId: bankTx.id,
        title: 'Grundsteuer 2026',
        paymentDate: '2026-02-15',
        servicePeriodStart: '2026-01-01',
        servicePeriodEnd: '2026-12-31',
        amountCents: 120000,
      },
    });
    expect(exp1Res.statusCode).toBe(201);
    const exp1 = exp1Res.json();
    expect(exp1.isAllocatable).toBe(true);
    expect(exp1.allocationKey).toBe('area_sqm');

    // Bank transaction must now be 'assigned'
    const txList1 = await app.inject({ method: 'GET', url: '/api/bank-transactions' });
    expect(txList1.json()[0].status).toBe('assigned');

    // Create non-allocatable expense
    const exp2Res = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: instandhaltung.id,
        title: 'Dachreparatur',
        paymentDate: '2026-06-01',
        servicePeriodStart: '2026-06-01',
        servicePeriodEnd: '2026-06-01',
        amountCents: 50000,
      },
    });
    expect(exp2Res.statusCode).toBe(201);
    expect(exp2Res.json().isAllocatable).toBe(false);

    // Filter summary
    const listAll = await app.inject({ method: 'GET', url: '/api/expenses?year=2026' });
    expect(listAll.statusCode).toBe(200);
    expect(listAll.json().summary.totalCents).toBe(170000);
    expect(listAll.json().summary.allocatableCents).toBe(120000);
    expect(listAll.json().summary.nonAllocatableCents).toBe(50000);

    // Delete exp1 -> bankTx reverts to 'unassigned'
    const delExp1 = await app.inject({ method: 'DELETE', url: `/api/expenses/${exp1.id}` });
    expect(delExp1.statusCode).toBe(204);
    const txList2 = await app.inject({ method: 'GET', url: '/api/bank-transactions' });
    expect(txList2.json()[0].status).toBe('unassigned');

    // Partial PATCH must preserve invoiceDate when omitted and clear it when empty string
    const expWithDateRes = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: instandhaltung.id,
        title: 'Fensterwartung',
        invoiceDate: '2026-03-10',
        paymentDate: '2026-03-20',
        servicePeriodStart: '2026-03-10',
        servicePeriodEnd: '2026-03-10',
        amountCents: 15000,
      },
    });
    expect(expWithDateRes.statusCode).toBe(201);
    const expWithDateId = expWithDateRes.json().id;

    const patchTitleOnly = await app.inject({
      method: 'PATCH',
      url: `/api/expenses/${expWithDateId}`,
      payload: { title: 'Fensterwartung aktualisiert' },
    });
    expect(patchTitleOnly.statusCode).toBe(200);
    expect(patchTitleOnly.json().title).toBe('Fensterwartung aktualisiert');
    expect(patchTitleOnly.json().invoiceDate).toBe('2026-03-10');

    const patchClearDate = await app.inject({
      method: 'PATCH',
      url: `/api/expenses/${expWithDateId}`,
      payload: { invoiceDate: '' },
    });
    expect(patchClearDate.statusCode).toBe(200);
    expect(patchClearDate.json().invoiceDate).toBeNull();
  });

  it('uploads, serves inline/attachment, updates metadata, and deletes documents on disk', async () => {
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 01', name: 'EG links', unitType: 'apartment', areaSqm: 60 },
    });
    const unit = unitRes.json();

    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf-8');
    const expectedSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');

    const badMimeRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Bad MIME',
        category: 'other',
        fileName: 'bad.pdf',
        mimeType: 'application/pdf\r\nX-Injected: 1',
        contentBase64: pdfBytes.toString('base64'),
      },
    });
    expect(badMimeRes.statusCode).toBe(400);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Übergabeprotokoll WE 01',
        category: 'protocol',
        fileName: 'protokoll.pdf',
        mimeType: 'application/pdf',
        contentBase64: pdfBytes.toString('base64'),
        documentDate: '2026-04-01',
        unitId: unit.id,
      },
    });
    expect(uploadRes.statusCode).toBe(201);
    const doc = uploadRes.json();
    expect(doc.sha256).toBe(expectedSha);
    expect(doc.fileSizeBytes).toBe(pdfBytes.length);
    expect(doc.unitCode).toBe('WE 01');

    // Verify file exists on disk in tmpDocsDir
    const filesOnDisk = fs.readdirSync(tmpDocsDir);
    expect(filesOnDisk.length).toBe(1);

    // Inline preview
    const inlineRes = await app.inject({
      method: 'GET',
      url: `/api/documents/${doc.id}/file`,
    });
    expect(inlineRes.statusCode).toBe(200);
    expect(inlineRes.headers['x-content-type-options']).toBe('nosniff');
    expect(inlineRes.headers['content-type']).toContain('application/pdf');
    expect(inlineRes.headers['content-disposition']).toContain('inline;');
    expect(Buffer.compare(inlineRes.rawPayload, pdfBytes)).toBe(0);

    // Forced download
    const dlRes = await app.inject({
      method: 'GET',
      url: `/api/documents/${doc.id}/file?download=1`,
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['content-disposition']).toContain('attachment;');

    // Update metadata
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${doc.id}`,
      payload: { title: 'Übergabeprotokoll WE 01 (korrigiert)' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().title).toBe('Übergabeprotokoll WE 01 (korrigiert)');

    // Delete removes DB row AND file on disk
    const delRes = await app.inject({ method: 'DELETE', url: `/api/documents/${doc.id}` });
    expect(delRes.statusCode).toBe(204);
    expect(fs.readdirSync(tmpDocsDir).length).toBe(0);
  });

  it('tracks meters, calculates consumption, validates chronological readings, and surfaces dashboard calibration alerts', async () => {
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 02', name: 'EG rechts', unitType: 'apartment', areaSqm: 72 },
    });
    const unit = unitRes.json();

    const soonDate = addDaysIso(todayIsoDate(), 15);
    const meterRes = await app.inject({
      method: 'POST',
      url: '/api/meters',
      payload: {
        unitId: unit.id,
        meterType: 'cold_water',
        meterNumber: 'KW-998877',
        location: 'Bad',
        measurementUnit: 'm³',
        calibrationValidUntil: soonDate,
      },
    });
    expect(meterRes.statusCode).toBe(201);
    const meter = meterRes.json();

    // Initial reading
    const r1Res = await app.inject({
      method: 'POST',
      url: `/api/meters/${meter.id}/readings`,
      payload: {
        readingDate: '2026-01-01',
        readingValue: 100.5,
        readingType: 'initial',
      },
    });
    expect(r1Res.statusCode).toBe(201);
    expect(r1Res.json().latestReading.consumptionSincePrevious).toBeNull();

    // Subsequent reading
    const r2Res = await app.inject({
      method: 'POST',
      url: `/api/meters/${meter.id}/readings`,
      payload: {
        readingDate: '2026-06-30',
        readingValue: 125.75,
        readingType: 'regular',
      },
    });
    expect(r2Res.statusCode).toBe(201);
    expect(r2Res.json().lastConsumption).toBe(25.25);

    // Lower non-initial reading must fail with 400
    const badReadingRes = await app.inject({
      method: 'POST',
      url: `/api/meters/${meter.id}/readings`,
      payload: {
        readingDate: '2026-12-01',
        readingValue: 120.0,
        readingType: 'regular',
      },
    });
    expect(badReadingRes.statusCode).toBe(400);

    // Dashboard should report calibration alert & currentYearExpenses
    const dashRes = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dashRes.statusCode).toBe(200);
    const dash = dashRes.json();
    expect(dash.currentYearExpenses).toBeDefined();
    expect(
      dash.alerts.some((a: { type: string }) => a.type === 'meter_calibration')
    ).toBe(true);
  });
});
