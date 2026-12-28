import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { openDatabase, withTransaction } from '../src/db/connection.js';
import { listAvailableMigrations, runMigrations } from '../src/db/migrations.js';
import { buildApp } from '../src/app.js';
import { extractZipEntries } from '../src/services/zipReader.js';

describe('Einzugsdokumente, Vorlagen, Inventarliste, Checkliste & Einzugspaket-ZIP', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-move-in-docs-'));
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: tmpDocsDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tmpDocsDir, { recursive: true, force: true });
    vi.useRealTimers();
  });

  async function seedBase() {
    await app.inject({
      method: 'PUT',
      url: '/api/property',
      payload: {
        name: 'Musterhaus Süd',
        street: 'Musterweg 12',
        postalCode: '48143',
        city: 'Münster',
        landlordName: 'Erika Musterfrau',
        landlordAddress: 'Verwalterstraße 1, 48143 Münster',
        bankName: 'Sparkasse Münster',
        iban: 'DE89370400440532013000',
        bic: 'COBADEFFXXX',
      },
    });

    const unit = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'WE 02', name: '1. OG rechts', unitType: 'apartment', areaSqm: 68 },
      })
    ).json();

    const tenant = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: {
          salutation: 'Herr',
          firstName: 'Jonas',
          lastName: 'Becker',
          email: 'jonas@example.com',
          iban: 'DE02120300000000202051',
          bic: 'BYLADEM1001',
        },
      })
    ).json();

    const lease = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: unit.id,
          startDate: '2027-01-01',
          personCount: 1,
          depositCents: 180000,
          depositPaidCents: 180000,
          depositStatus: 'paid',
          depositAccountInfo: 'Mietkautionskonto Nr. 987654 bei Sparkasse',
          status: 'active',
          tenants: [{ tenantId: tenant.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 60000,
            operatingCostAdvanceCents: 12000,
            heatingAdvanceCents: 9000,
          },
        },
      })
    ).json();

    return { unit, tenant, lease };
  }

  it('preserves existing document_id foreign keys when migrating from 010 to 011', () => {
    const db = openDatabase(':memory:');
    const migrationsDir = path.resolve(process.cwd(), 'src', 'db', 'migrations');
    const allMigrations = listAvailableMigrations();
    const upTo010 = allMigrations.filter((f) => f < '011_');

    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    for (const filename of upTo010) {
      const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf-8');
      withTransaction(db, () => {
        db.exec(sql);
        db.prepare(
          "INSERT INTO schema_migrations (filename, applied_at) VALUES (?, datetime('now'))"
        ).run(filename);
      });
    }

    // Seed verknüpfte Datensätze auf Stand 010
    const now = '2026-12-22T10:00:00.000Z';
    const docRes = db
      .prepare(
        `INSERT INTO documents (
          title, category, original_filename, stored_filename, mime_type,
          file_size_bytes, sha256, created_at, updated_at
        ) VALUES ('Alt-Dokument', 'correspondence', 'alt.pdf', 'alt_1.pdf', 'application/pdf', 100, 'abc', ?, ?)`
      )
      .run(now, now);
    const docId = Number(docRes.lastInsertRowid);

    const letterRes = db
      .prepare(
        `INSERT INTO letters (
          property_id, letter_type, status, letter_date, recipient_name,
          subject, salutation, body, closing, document_id, created_at, updated_at
        ) VALUES (1, 'general', 'sent', '2026-12-22', 'Test', 'Betreff', 'Hallo', 'Text', 'MfG', ?, ?, ?)`
      )
      .run(docId, now, now);
    const letterId = Number(letterRes.lastInsertRowid);

    // Jetzt Migration 011 ausführen
    const newlyApplied = runMigrations(db);
    expect(newlyApplied).toContain('011_move_in_documents_checklist.sql');

    const letterAfter = db
      .prepare('SELECT document_id FROM letters WHERE id = ?')
      .get(letterId) as { document_id: number | null };
    expect(letterAfter.document_id).toBe(docId);

    const fkIssues = db.prepare('PRAGMA foreign_key_check;').all();
    expect(fkIssues).toHaveLength(0);

    // Neue Kategorien und Schreibenarten müssen akzeptiert werden
    expect(() =>
      db
        .prepare(
          `INSERT INTO documents (
            title, category, original_filename, stored_filename, mime_type,
            file_size_bytes, sha256, created_at, updated_at
          ) VALUES ('Energieausweis', 'energy_certificate', 'ea.pdf', 'ea_1.pdf', 'application/pdf', 10, 'def', ?, ?)`
        )
        .run(now, now)
    ).not.toThrow();

    expect(() =>
      db
        .prepare(
          `INSERT INTO letters (
            property_id, letter_type, status, letter_date, recipient_name,
            subject, salutation, body, closing, created_at, updated_at
          ) VALUES (1, 'deposit_confirmation', 'draft', '2026-12-23', 'Test', 'Kaution', 'Hallo', 'Text', 'MfG', ?, ?)`
        )
        .run(now, now)
    ).not.toThrow();

    db.close();
  });

  it('exposes tenant iban/bic on lease details and generates PDFs & archives for all 5 new letter types', async () => {
    const { unit, tenant, lease } = await seedBase();
    expect(lease.tenants[0].iban).toBe('DE02120300000000202051');
    expect(lease.tenants[0].bic).toBe('BYLADEM1001');

    const specs = [
      {
        letterType: 'deposit_confirmation',
        expectedArchiveCategory: 'correspondence',
        metadata: {
          depositExpectedCents: 180000,
          depositPaidCents: 180000,
          depositOpenCents: 0,
          depositPaymentDate: '2026-12-20',
          depositAccountInfo: 'Mietkautionskonto Nr. 987654',
        },
      },
      {
        letterType: 'welcome_info',
        expectedArchiveCategory: 'correspondence',
        metadata: null,
      },
      {
        letterType: 'heating_ventilation_guide',
        expectedArchiveCategory: 'guide',
        metadata: null,
      },
      {
        letterType: 'house_rules',
        expectedArchiveCategory: 'house_rules',
        metadata: null,
      },
      {
        letterType: 'sepa_mandate',
        expectedArchiveCategory: 'correspondence',
        metadata: {
          creditorId: 'DE98ZZZ09999999999',
          mandateReference: `MV-${lease.id}`,
          accountHolder: 'Jonas Becker',
          debtorIban: 'DE02120300000000202051',
          debtorBic: 'BYLADEM1001',
        },
      },
    ];

    for (const spec of specs) {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/letters',
        payload: {
          letterType: spec.letterType,
          status: 'finalized',
          unitId: unit.id,
          leaseId: lease.id,
          tenantId: tenant.id,
          letterDate: '2026-12-23',
          recipientName: 'Jonas Becker',
          recipientAddress: 'Musterweg 12\n48143 Münster',
          subject: `Test ${spec.letterType}`,
          salutation: 'Sehr geehrter Herr Becker,',
          body: 'Einleitender Text.\n\n1. Erster Punkt\nDetails zum ersten Punkt.\n\n2. Zweiter Punkt\nDetails zum zweiten Punkt.',
          metadata: spec.metadata,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const letter = createRes.json();

      const pdfRes = await app.inject({ method: 'GET', url: `/api/letters/${letter.id}/pdf` });
      expect(pdfRes.statusCode).toBe(200);
      expect(pdfRes.headers['content-type']).toBe('application/pdf');
      expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

      const archiveRes = await app.inject({
        method: 'POST',
        url: `/api/letters/${letter.id}/archive`,
      });
      expect(archiveRes.statusCode).toBe(200);
      const archived = archiveRes.json();
      expect(archived.documentId).toBeGreaterThan(0);

      const doc = (
        await app.inject({ method: 'GET', url: `/api/documents/${archived.documentId}` })
      ).json();
      expect(doc.category).toBe(spec.expectedArchiveCategory);
    }
  });

  it('persists inventory items in handover protocols and includes them in PDF export', async () => {
    const { unit, lease } = await seedBase();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/handover-protocols',
      payload: {
        unitId: unit.id,
        leaseId: lease.id,
        protocolType: 'move_in',
        protocolDate: '2027-01-01',
        landlordRepresentative: 'Erika Musterfrau',
        tenantNames: 'Jonas Becker',
        keys: [{ label: 'Haustürschlüssel', count: 2 }],
        meters: [],
        rooms: [{ roomName: 'Küche', condition: 'good' }],
        inventory: [
          {
            itemName: 'Herd / Backofen',
            quantity: 1,
            brandModel: 'Bosch HBA534',
            condition: 'good',
            notes: 'inkl. 2 Backbleche',
          },
          {
            itemName: 'Geschirrspüler',
            quantity: 1,
            brandModel: 'Siemens',
            condition: 'used',
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    expect(created.inventory).toHaveLength(2);
    expect(created.inventory[0].brandModel).toBe('Bosch HBA534');

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/handover-protocols/${created.id}`,
      payload: {
        inventory: [
          ...created.inventory,
          { itemName: 'Kühlschrank', quantity: 1, condition: 'good' },
        ],
      },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().inventory).toHaveLength(3);

    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/handover-protocols/${created.id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('tracks move-in checklist with auto-detection and exports a deduplicated ZIP package', async () => {
    const { unit, tenant, lease } = await seedBase();
    const fakePdf = Buffer.from('%PDF-1.4\n%test\n%%EOF\n', 'utf8');

    // Objektweiten Energieausweis hochladen
    const energyRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Energieausweis 2024',
        category: 'energy_certificate',
        fileName: 'energieausweis.pdf',
        mimeType: 'application/pdf',
        contentBase64: fakePdf.toString('base64'),
        documentDate: '2024-05-01',
      },
    });
    expect(energyRes.statusCode).toBe(201);

    // Filter nach neuer Dokumentkategorie prüfen
    const filterRes = await app.inject({
      method: 'GET',
      url: '/api/documents?category=energy_certificate',
    });
    expect(filterRes.statusCode).toBe(200);
    expect(filterRes.json()).toHaveLength(1);

    // Einzugs-Schreiben anlegen und archivieren (darf im ZIP nicht doppelt vorkommen!)
    const houseRulesLetter = (
      await app.inject({
        method: 'POST',
        url: '/api/letters',
        payload: {
          letterType: 'house_rules',
          status: 'finalized',
          unitId: unit.id,
          leaseId: lease.id,
          tenantId: tenant.id,
          letterDate: '2026-12-23',
          recipientName: 'Jonas Becker',
          subject: 'Hausordnung Musterhaus Süd',
          salutation: 'Sehr geehrter Herr Becker,',
          body: '1. Ruhezeiten\nVon 22:00 bis 06:00 Uhr.',
        },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/api/letters/${houseRulesLetter.id}/archive` });

    // Einzugs-Übergabeprotokoll anlegen
    await app.inject({
      method: 'POST',
      url: '/api/handover-protocols',
      payload: {
        unitId: unit.id,
        leaseId: lease.id,
        protocolType: 'move_in',
        protocolDate: '2027-01-01',
        tenantNames: 'Jonas Becker',
        keys: [{ label: 'Wohnungstür', count: 2 }],
        rooms: [{ roomName: 'Wohnzimmer', condition: 'good' }],
      },
    });

    // Checkliste laden -> Auto-Erkennung prüfen
    const checklistRes = await app.inject({
      method: 'GET',
      url: `/api/leases/${lease.id}/move-in-checklist`,
    });
    expect(checklistRes.statusCode).toBe(200);
    const checklist = checklistRes.json();
    expect(checklist.items).toHaveLength(11);
    expect(checklist.stats.totalCount).toBe(11);
    expect(checklist.stats.mandatoryCount).toBe(5);

    const energyItem = checklist.items.find(
      (i: { itemKey: string }) => i.itemKey === 'energy_certificate'
    );
    expect(energyItem.detectedSource?.kind).toBe('document');

    const rulesItem = checklist.items.find(
      (i: { itemKey: string }) => i.itemKey === 'house_rules'
    );
    expect(rulesItem.detectedSource?.kind).toBe('letter');

    const protocolItem = checklist.items.find(
      (i: { itemKey: string }) => i.itemKey === 'handover_protocol'
    );
    expect(protocolItem.detectedSource?.kind).toBe('protocol');

    // Checklisten-Punkt abhaken
    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/leases/${lease.id}/move-in-checklist/energy_certificate`,
      payload: { isDone: true, notes: 'Per E-Mail bei Vertragsschluss übergeben' },
    });
    expect(updateRes.statusCode).toBe(200);
    const updatedChecklist = updateRes.json();
    expect(updatedChecklist.stats.doneCount).toBe(1);
    expect(updatedChecklist.stats.mandatoryDoneCount).toBe(1);
    const updatedEnergy = updatedChecklist.items.find(
      (i: { itemKey: string }) => i.itemKey === 'energy_certificate'
    );
    expect(updatedEnergy.isDone).toBe(true);
    expect(updatedEnergy.doneDate).toBe('2026-12-23');
    expect(updatedEnergy.notes).toBe('Per E-Mail bei Vertragsschluss übergeben');

    // Einzugspaket-ZIP herunterladen und Inhalt prüfen
    const zipRes = await app.inject({
      method: 'GET',
      url: `/api/leases/${lease.id}/move-in-package`,
    });
    expect(zipRes.statusCode).toBe(200);
    expect(zipRes.headers['content-type']).toBe('application/zip');

    const entries = extractZipEntries(zipRes.rawPayload);
    const names = [...entries.keys()];
    expect(names).toContain('00_Einzugs_Checkliste.pdf');
    expect(entries.get('00_Einzugs_Checkliste.pdf')?.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(names.some((n) => n.startsWith('10_Schreiben_') && n.endsWith('.pdf'))).toBe(true);
    expect(names.some((n) => n.startsWith('20_Uebergabeprotokoll_') && n.endsWith('.pdf'))).toBe(true);
    expect(names.some((n) => n.startsWith('30_Energieausweis_'))).toBe(true);
    // Archivierte Hausordnung aus dem Schreiben darf nicht nochmal als 30_Hausordnung_... im ZIP liegen
    expect(names.some((n) => n.startsWith('30_Hausordnung_'))).toBe(false);
  });
});
