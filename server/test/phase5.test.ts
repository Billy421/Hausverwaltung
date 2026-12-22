import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

describe('Hausverwaltung API (Phase 5 – Instandhaltung, Termine, Protokolle & Schreiben)', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-phase5-docs-'));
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
    const unit = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'WE 01', name: 'EG links', unitType: 'apartment', areaSqm: 72 },
      })
    ).json();

    const tenant = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { salutation: 'Frau', firstName: 'Lena', lastName: 'Weber' },
      })
    ).json();

    const lease = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: unit.id,
          startDate: '2024-01-01',
          endDate: '2027-02-28',
          status: 'terminated',
          personCount: 2,
          tenants: [{ tenantId: tenant.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 75000,
            operatingCostAdvanceCents: 16000,
            heatingAdvanceCents: 11000,
          },
        },
      })
    ).json();

    const contact = (
      await app.inject({
        method: 'POST',
        url: '/api/contacts',
        payload: {
          category: 'craftsman',
          contactType: 'company',
          companyName: 'Sanitär Meier GmbH',
          trade: 'Sanitär & Heizung',
          phone: '0251 123456',
        },
      })
    ).json();

    const meter = (
      await app.inject({
        method: 'POST',
        url: '/api/meters',
        payload: {
          unitId: unit.id,
          meterType: 'cold_water',
          meterNumber: 'KW-1001',
          measurementUnit: 'm³',
          calibrationValidUntil: '2027-06-30',
        },
      })
    ).json();

    return { unit, tenant, lease, contact, meter };
  }

  it('manages maintenance tickets, links contacts with openTicketsCount, and auto-sets completedDate', async () => {
    const { unit, tenant, contact } = await seedBase();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/maintenance-tickets',
      payload: {
        title: 'Heizkörper im Bad entlüften / Ventil tauschen',
        category: 'repair',
        priority: 'urgent',
        status: 'open',
        unitId: unit.id,
        tenantId: tenant.id,
        contactId: contact.id,
        reportedDate: '2026-12-10',
        dueDate: '2026-12-12',
        estimatedCostCents: 18000,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const ticket = createRes.json();
    expect(ticket.contactName).toBe('Sanitär Meier GmbH');
    expect(ticket.unitCode).toBe('WE 01');
    expect(ticket.completedDate).toBeNull();

    // Kontakt muss 1 offenes Ticket ausweisen
    const contactsRes = await app.inject({ method: 'GET', url: '/api/contacts' });
    expect(contactsRes.statusCode).toBe(200);
    const foundContact = contactsRes.json().find((c: { id: number }) => c.id === contact.id);
    expect(foundContact.openTicketsCount).toBe(1);
    expect(foundContact.totalTicketsCount).toBe(1);

    // Dashboard muss urgent ticket & alert ausweisen
    const dashBefore = (await app.inject({ method: 'GET', url: '/api/dashboard' })).json();
    expect(dashBefore.maintenance.openTicketsCount).toBe(1);
    expect(dashBefore.maintenance.urgentTicketsCount).toBe(1);
    expect(dashBefore.alerts.some((a: { type: string }) => a.type === 'maintenance_urgent')).toBe(
      true
    );

    // Status auf completed setzen -> completedDate wird automatisch gesetzt, openTicketsCount sinkt auf 0
    const completeRes = await app.inject({
      method: 'PUT',
      url: `/api/maintenance-tickets/${ticket.id}`,
      payload: {
        status: 'completed',
        actualCostCents: 16500,
      },
    });
    expect(completeRes.statusCode).toBe(200);
    const completedTicket = completeRes.json();
    expect(completedTicket.status).toBe('completed');
    expect(completedTicket.completedDate).toBeTruthy();
    expect(completedTicket.actualCostCents).toBe(16500);

    const contactsAfter = (await app.inject({ method: 'GET', url: '/api/contacts' })).json();
    const foundAfter = contactsAfter.find((c: { id: number }) => c.id === contact.id);
    expect(foundAfter.openTicketsCount).toBe(0);
    expect(foundAfter.totalTicketsCount).toBe(1);
  });

  it('handles recurring calendar events and combines manual + automatic deadlines in timeline', async () => {
    const { unit, contact } = await seedBase();

    // Überfälliges Ticket anlegen für Auto-Frist
    await app.inject({
      method: 'POST',
      url: '/api/maintenance-tickets',
      payload: {
        title: 'Dachrinne reinigen',
        priority: 'normal',
        status: 'open',
        unitId: unit.id,
        reportedDate: '2026-12-01',
        dueDate: '2026-12-20',
      },
    });

    // Jährlich wiederkehrenden Termin anlegen
    const evRes = await app.inject({
      method: 'POST',
      url: '/api/calendar-events',
      payload: {
        title: 'Heizungswartung jährlich',
        eventType: 'maintenance',
        eventDate: '2026-12-15',
        eventTime: '09:30',
        reminderDays: 14,
        recurrence: 'yearly',
        contactId: contact.id,
      },
    });
    expect(evRes.statusCode).toBe(201);
    const event = evRes.json();

    // Dashboard zeigt überfälligen Termin
    const dash = (await app.inject({ method: 'GET', url: '/api/dashboard' })).json();
    expect(dash.maintenance.overdueEventsCount).toBe(1);
    expect(dash.alerts.some((a: { type: string }) => a.type === 'calendar_due')).toBe(true);

    // Termin abschließen -> legt automatisch Folgetermin in 2027 an
    const completeRes = await app.inject({
      method: 'POST',
      url: `/api/calendar-events/${event.id}/complete`,
    });
    expect(completeRes.statusCode).toBe(200);
    const completedPayload = completeRes.json();
    expect(completedPayload.completed.status).toBe('done');
    expect(completedPayload.nextEvent).toBeTruthy();
    expect(completedPayload.nextEvent.eventDate).toBe('2027-12-15');
    expect(completedPayload.nextEvent.status).toBe('open');

    // Timeline enthält manuelle Termine + Auto-Fristen (Zähler, gekündigter Vertrag, Ticket, NK-Frist)
    const timelineRes = await app.inject({
      method: 'GET',
      url: '/api/calendar-events/timeline?includeAuto=true',
    });
    expect(timelineRes.statusCode).toBe(200);
    const timeline = timelineRes.json() as Array<{ id: string; source: string }>;

    expect(timeline.some((i) => i.source === 'manual' && i.id === `manual-${completedPayload.nextEvent.id}`)).toBe(true);
    expect(timeline.some((i) => i.source === 'auto' && i.id.startsWith('auto-meter-'))).toBe(true);
    expect(timeline.some((i) => i.source === 'auto' && i.id.startsWith('auto-lease-'))).toBe(true);
    expect(timeline.some((i) => i.source === 'auto' && i.id.startsWith('auto-ticket-'))).toBe(true);
    expect(timeline.some((i) => i.source === 'auto' && i.id.startsWith('auto-utility-'))).toBe(true);
  });

  it('creates handover protocol, syncs meter readings, generates PDF, and archives to documents', async () => {
    const { unit, lease, meter } = await seedBase();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/handover-protocols',
      payload: {
        unitId: unit.id,
        leaseId: lease.id,
        protocolType: 'move_out',
        protocolDate: '2026-12-18',
        landlordRepresentative: 'Max Mustermann',
        tenantNames: 'Lena Weber',
        keys: [{ label: 'Wohnungstürschlüssel', count: 2, keyNumber: 'A12' }],
        meters: [
          {
            meterId: meter.id,
            meterType: 'cold_water',
            meterNumber: 'KW-1001',
            readingValue: 145.6,
            measurementUnit: 'm³',
            location: 'Bad',
          },
        ],
        rooms: [
          { roomName: 'Wohnzimmer', condition: 'good', defects: null },
          { roomName: 'Bad', condition: 'defects', defects: 'Silikonfuge erneuern' },
        ],
        syncMeterReadings: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const protocol = createRes.json();
    expect(protocol.keys).toHaveLength(1);
    expect(protocol.meters).toHaveLength(1);
    expect(protocol.rooms).toHaveLength(2);

    // Zählerablesung muss automatisch angelegt worden sein
    const meterDetail = (
      await app.inject({ method: 'GET', url: `/api/meters/${meter.id}` })
    ).json();
    expect(meterDetail.readings).toHaveLength(1);
    expect(meterDetail.readings[0].readingValue).toBe(145.6);
    expect(meterDetail.readings[0].readingType).toBe('move_out');

    // PDF-Erzeugung prüfen
    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/handover-protocols/${protocol.id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Archivierung in Dokumentenablage prüfen
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/handover-protocols/${protocol.id}/archive`,
    });
    expect(archiveRes.statusCode).toBe(200);
    const archived = archiveRes.json();
    expect(archived.documentId).toBeGreaterThan(0);

    const docRes = await app.inject({
      method: 'GET',
      url: `/api/documents/${archived.documentId}`,
    });
    expect(docRes.statusCode).toBe(200);
    expect(docRes.json().category).toBe('protocol');
  });

  it('creates rent increase letter, generates DIN 5008 PDF, archives it, and applies rent schedule idempotently', async () => {
    const { unit, tenant, lease } = await seedBase();

    const letterRes = await app.inject({
      method: 'POST',
      url: '/api/letters',
      payload: {
        letterType: 'rent_increase',
        status: 'draft',
        unitId: unit.id,
        leaseId: lease.id,
        tenantId: tenant.id,
        letterDate: '2026-12-18',
        recipientName: 'Lena Weber',
        recipientAddress: 'Musterstraße 1\n48143 Münster',
        subject: 'Mieterhöhungsverlangen gemäß § 558 BGB – WE 01',
        salutation: 'Sehr geehrte Frau Weber,',
        body: 'hiermit bitten wir um Zustimmung zur Erhöhung der Nettokaltmiete auf 825,00 € ab 01.03.2027.',
        metadata: {
          currentColdRentCents: 75000,
          newColdRentCents: 82500,
          increaseCents: 7500,
          increasePercent: 10,
          effectiveDate: '2027-03-01',
          consentDeadline: '2027-02-28',
        },
      },
    });
    expect(letterRes.statusCode).toBe(201);
    const letter = letterRes.json();

    // PDF prüfen
    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/letters/${letter.id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Archivieren prüfen
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/letters/${letter.id}/archive`,
    });
    expect(archiveRes.statusCode).toBe(200);
    const archivedLetter = archiveRes.json();
    expect(archivedLetter.documentId).toBeGreaterThan(0);
    const doc = (
      await app.inject({ method: 'GET', url: `/api/documents/${archivedLetter.documentId}` })
    ).json();
    expect(doc.category).toBe('correspondence');

    // Mieterhöhung in Vertrag übernehmen
    const applyRes = await app.inject({
      method: 'POST',
      url: `/api/letters/${letter.id}/apply-rent-increase`,
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = applyRes.json();
    expect(applied.rentSchedule.coldRentCents).toBe(82500);
    expect(applied.rentSchedule.validFrom).toBe('2027-03-01');
    expect(applied.rentSchedule.operatingCostAdvanceCents).toBe(16000);
    expect(applied.letter.status).toBe('sent');
    expect(applied.letter.metadata.appliedRentScheduleId).toBe(applied.rentSchedule.id);

    // Doppelte Anwendung muss mit 409 abgelehnt werden
    const duplicateRes = await app.inject({
      method: 'POST',
      url: `/api/letters/${letter.id}/apply-rent-increase`,
    });
    expect(duplicateRes.statusCode).toBe(409);
  });

  it('creates a privacy_notice letter, generates multi-page DIN 5008 PDF, and archives it', async () => {
    const { unit, tenant, lease } = await seedBase();

    const sections = [
      'nachfolgend informieren wir Sie gemäß Art. 13 DSGVO über die Verarbeitung Ihrer personenbezogenen Daten.',
      '1. Verantwortlicher (Art. 13 Abs. 1 lit. a DSGVO)\nMax Mustermann\nMusterstraße 1\n48143 Münster',
      '2. Verarbeitete Datenkategorien\n' +
        'Wir verarbeiten Stamm- und Kontaktdaten, Vertragsdaten, Zahlungsdaten und Korrespondenz. '.repeat(
          10
        ),
      '3. Zwecke und Rechtsgrundlagen\n' +
        'Die Verarbeitung erfolgt gemäß Art. 6 Abs. 1 lit. b, c und f DSGVO. '.repeat(12),
      '4. Empfänger personenbezogener Daten\n' +
        'Messdienstleister, Handwerker, Banken, Steuerberater, Finanzamt und Versicherungen. '.repeat(
          12
        ),
      '5. Speicherdauer\n' +
        'Gesetzliche Aufbewahrungsfristen nach § 195 BGB und § 147 AO werden eingehalten. '.repeat(
          12
        ),
      '6. Ihre Rechte als betroffene Person\n' +
        'Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch und Beschwerderecht nach Art. 77 DSGVO. '.repeat(
          10
        ),
    ].join('\n\n');

    const letterRes = await app.inject({
      method: 'POST',
      url: '/api/letters',
      payload: {
        letterType: 'privacy_notice',
        status: 'finalized',
        unitId: unit.id,
        leaseId: lease.id,
        tenantId: tenant.id,
        letterDate: '2026-12-22',
        recipientName: 'Lena Weber',
        recipientAddress: 'Musterstraße 1\n48143 Münster',
        subject: 'Informationen zur Verarbeitung personenbezogener Daten gemäß Art. 13 DSGVO',
        salutation: 'Sehr geehrte Frau Weber,',
        body: sections,
      },
    });
    expect(letterRes.statusCode).toBe(201);
    const letter = letterRes.json();
    expect(letter.letterType).toBe('privacy_notice');

    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/letters/${letter.id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Should produce a multi-page PDF with page count >= 2
    const pageMatches = pdfRes.rawPayload.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(2);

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
    expect(doc.category).toBe('correspondence');
  });
});
