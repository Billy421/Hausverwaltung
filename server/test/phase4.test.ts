import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

describe('Hausverwaltung API (Phase 4 – Nebenkostenabrechnung)', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-phase4-docs-'));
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

  async function seedBaseScenario() {
    // 2 Wohnungen (70 m² und 30 m² = 100 m²) + 1 Stellplatz (darf nicht an NK teilnehmen)
    const u1 = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'WE01', name: 'EG links', unitType: 'apartment', areaSqm: 70 },
      })
    ).json();
    const u2 = (
      await app.inject({
        method: 'POST',
        url: '/api/units',
        payload: { code: 'WE02', name: 'EG rechts', unitType: 'apartment', areaSqm: 30 },
      })
    ).json();
    await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'ST01', name: 'Stellplatz 1', unitType: 'parking', areaSqm: 12 },
    });

    const t1 = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { firstName: 'Anna', lastName: 'Schmidt' },
      })
    ).json();
    const t2a = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { firstName: 'Bernd', lastName: 'Alt' },
      })
    ).json();
    const t2b = (
      await app.inject({
        method: 'POST',
        url: '/api/tenants',
        payload: { firstName: 'Clara', lastName: 'Neu' },
      })
    ).json();

    // WE01: ganzjährig vermietet in 2025, 2 Personen, 100 € BK-VZ + 80 € HK-VZ
    const lease1 = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: u1.id,
          startDate: '2024-01-01',
          personCount: 2,
          status: 'active',
          tenants: [{ tenantId: t1.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 70000,
            operatingCostAdvanceCents: 10000,
            heatingAdvanceCents: 8000,
          },
        },
      })
    ).json();

    // WE02: Mieterwechsel + Leerstand in 2025
    // Bernd Alt: 01.01.2025 - 30.06.2025 (181 Tage), 1 Person
    // Leerstand: 01.07.2025 - 31.08.2025 (62 Tage)
    // Clara Neu: 01.09.2025 - 31.12.2025 (122 Tage), 2 Personen
    const lease2a = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: u2.id,
          startDate: '2023-05-01',
          endDate: '2025-06-30',
          personCount: 1,
          status: 'ended',
          tenants: [{ tenantId: t2a.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 40000,
            operatingCostAdvanceCents: 5000,
            heatingAdvanceCents: 4000,
          },
        },
      })
    ).json();

    const lease2b = (
      await app.inject({
        method: 'POST',
        url: '/api/leases',
        payload: {
          unitId: u2.id,
          startDate: '2025-09-01',
          personCount: 2,
          status: 'active',
          tenants: [{ tenantId: t2b.id, role: 'primary' }],
          initialRentSchedule: {
            coldRentCents: 45000,
            operatingCostAdvanceCents: 6000,
            heatingAdvanceCents: 5000,
          },
        },
      })
    ).json();

    const cats = (await app.inject({ method: 'GET', url: '/api/cost-categories' })).json();
    const byCode = (code: string) => cats.find((c: { code: string }) => c.code === code);

    return { u1, u2, lease1, lease2a, lease2b, byCode };
  }

  it('prorates cross-year expenses, distributes all allocation keys with exact cent sum, handles vacancy and external heating', async () => {
    const { u1, u2, lease2b, byCode } = await seedBaseScenario();

    // 1. Jahresübergreifende Ausgabe (01.07.2025 - 30.06.2026 = 365 Tage; 184 Tage in 2025)
    // 36500 Cent -> exakt 18400 Cent in 2025 (Grundsteuer -> area_sqm)
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('grundsteuer').id,
        title: 'Grundsteuer 2025/2026',
        paymentDate: '2025-07-15',
        servicePeriodStart: '2025-07-01',
        servicePeriodEnd: '2026-06-30',
        amountCents: 36500,
        allocationKey: 'area_sqm',
      },
    });

    // 2. Ausgabe nach Einheiten (units) mit ungeradem Betrag (10001 Cent -> exakte Cent-Summe)
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('strassenreinigung_muell').id,
        title: 'Müllabfuhr 2025',
        paymentDate: '2025-12-01',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 10001,
        allocationKey: 'units',
      },
    });

    // 3. Ausgabe nach Personentagen (person_days)
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('gebaeudereinigung').id,
        title: 'Treppenhausreinigung 2025',
        paymentDate: '2025-11-15',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 50000,
        allocationKey: 'person_days',
      },
    });

    // 4. Ausgabe nach Verbrauch (consumption) + Kaltwasserzähler auf WE01 (75 m³) und WE02 (25 m³)
    const m1 = (
      await app.inject({
        method: 'POST',
        url: '/api/meters',
        payload: {
          unitId: u1.id,
          meterType: 'cold_water',
          meterNumber: 'KW-01',
          measurementUnit: 'm³',
        },
      })
    ).json();
    const m2 = (
      await app.inject({
        method: 'POST',
        url: '/api/meters',
        payload: {
          unitId: u2.id,
          meterType: 'cold_water',
          meterNumber: 'KW-02',
          measurementUnit: 'm³',
        },
      })
    ).json();

    await app.inject({
      method: 'POST',
      url: `/api/meters/${m1.id}/readings`,
      payload: { readingDate: '2025-01-01', readingValue: 100, readingType: 'initial' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/meters/${m1.id}/readings`,
      payload: { readingDate: '2025-12-31', readingValue: 175, readingType: 'regular' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/meters/${m2.id}/readings`,
      payload: { readingDate: '2025-01-01', readingValue: 200, readingType: 'initial' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/meters/${m2.id}/readings`,
      payload: { readingDate: '2025-12-31', readingValue: 225, readingType: 'regular' },
    });

    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('wasserversorgung').id,
        title: 'Wasserwerk 2025',
        paymentDate: '2025-12-20',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 40000,
        allocationKey: 'consumption',
      },
    });

    // 5. Nicht umlagefähige Ausgabe darf NICHT einbezogen werden
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('instandhaltung').id,
        title: 'Dachreparatur',
        paymentDate: '2025-06-01',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 99900,
        isAllocatable: false,
      },
    });

    // Abrechnung anlegen
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/utility-settlements',
      payload: {
        title: 'Nebenkostenabrechnung 2025',
        billingYear: 2025,
        periodStart: '2025-01-01',
        periodEnd: '2025-12-31',
        settlementDate: '2026-03-15',
        paymentDueDate: '2026-04-15',
        advanceBasis: 'scheduled',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();

    // Grundsteuer muss exakt auf 18400 Cent abgegrenzt sein, Instandhaltung fehlt
    expect(created.costItems.length).toBe(4);
    const grundsteuerItem = created.costItems.find(
      (c: { costCategoryCode: string }) => c.costCategoryCode === 'grundsteuer'
    );
    expect(grundsteuerItem.totalAmountCents).toBe(18400);

    // Externe Heizkosten erfassen:
    // - WE01: 100000 Cent einheitenbezogen
    await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/external-costs`,
      payload: {
        costCategoryId: byCode('heizkosten').id,
        unitId: u1.id,
        providerName: 'Techem',
        consumptionValue: 6500,
        consumptionUnit: 'kWh',
        baseCostCents: 30000,
        consumptionCostCents: 70000,
      },
    });
    // - WE02: 36500 Cent einheitenbezogen (wird auf 181, 62, 122 Tage aufgeteilt!) + 5000 Cent direkt an Clara Neu
    await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/external-costs`,
      payload: {
        costCategoryId: byCode('heizkosten').id,
        unitId: u2.id,
        providerName: 'Techem',
        baseCostCents: 10000,
        consumptionCostCents: 26500,
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/external-costs`,
      payload: {
        costCategoryId: byCode('warmwasser').id,
        unitId: u2.id,
        leaseId: lease2b.id,
        providerName: 'Techem Zwischenablesung',
        baseCostCents: 0,
        consumptionCostCents: 5000,
      },
    });

    // Berechnen
    const calcRes = await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/calculate`,
    });
    expect(calcRes.statusCode).toBe(200);
    const calc = calcRes.json();

    expect(calc.status).toBe('calculated');
    // 1 Statement für WE01 + 3 Statements für WE02 (Bernd, Leerstand, Clara) = 4
    expect(calc.statements.length).toBe(4);
    expect(calc.tenantStatementCount).toBe(3);
    expect(calc.vacancyStatementCount).toBe(1);

    // Exakte Cent-Summe aller verteilten Kosten ohne Rundungsverlust:
    // Betriebskosten = 18400 + 10001 + 50000 + 40000 = 118401
    // Heizkosten = 100000 + 36500 + 5000 = 141500
    // Gesamt = 259901
    expect(calc.totalOperatingCostCents).toBe(118401);
    expect(calc.totalExternalCostCents).toBe(141500);
    expect(calc.totalCostCents).toBe(259901);

    const sumStatementCosts = calc.statements.reduce(
      (s: number, st: { totalCostCents: number }) => s + st.totalCostCents,
      0
    );
    expect(sumStatementCosts).toBe(259901);

    // Leerstands-Statement prüfen (62 Tage, keine Vorauszahlungen, erhält seinen Anteil an Grundsteuer/Müll/Reinigung/Wasser/Heizung)
    const vacStmt = calc.statements.find((s: { isVacancy: boolean }) => s.isVacancy);
    expect(vacStmt).toBeDefined();
    expect(vacStmt.occupancyDays).toBe(62);
    expect(vacStmt.totalAdvanceCents).toBe(0);
    expect(vacStmt.heatingCostCents).toBe(6200); // exakt 62/365 von 36500

    // Direkt zugeordnete 5000 Cent Warmwasser müssen bei Clara Neu (lease2b) liegen
    const claraStmt = calc.statements.find(
      (s: { leaseId: number | null }) => s.leaseId === lease2b.id
    );
    expect(claraStmt.heatingCostCents).toBe(12200 + 5000);
    expect(
      claraStmt.lines.some(
        (l: { lineType: string; label: string }) =>
          l.lineType === 'external_heating' && l.label.includes('(Techem)')
      )
    ).toBe(true);
    expect(
      claraStmt.lines.some(
        (l: { lineType: string; label: string }) =>
          l.lineType === 'external_heating' && l.label.includes('(Techem Zwischenablesung)')
      )
    ).toBe(true);

    // Manuelle Vorauszahlungskorrektur testen
    const we01Stmt = calc.statements.find(
      (s: { unitId: number }) => s.unitId === u1.id
    );
    // Scheduled advances WE01: 12 * (10000 + 8000) = 216000
    expect(we01Stmt.totalAdvanceCents).toBe(216000);

    const adjRes = await app.inject({
      method: 'PATCH',
      url: `/api/utility-settlements/${created.id}/statements/${we01Stmt.id}`,
      payload: { advanceAdjustmentCents: 4000, notes: 'Nachzahlung aus Vorjahr berücksichtigt' },
    });
    expect(adjRes.statusCode).toBe(200);
    const we01Updated = adjRes
      .json()
      .statements.find((s: { id: number }) => s.id === we01Stmt.id);
    expect(we01Updated.totalAdvanceCents).toBe(220000);
    expect(we01Updated.balanceCents).toBe(we01Updated.totalCostCents - 220000);

    // PDF-Erzeugung testen
    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/utility-settlements/${created.id}/statements/${we01Stmt.id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Archivierung im Belegarchiv testen
    const archRes = await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/statements/${we01Stmt.id}/archive`,
    });
    expect(archRes.statusCode).toBe(200);
    const archivedStmt = archRes
      .json()
      .statements.find((s: { id: number }) => s.id === we01Stmt.id);
    expect(archivedStmt.documentId).toBeGreaterThan(0);

    const docsRes = await app.inject({
      method: 'GET',
      url: '/api/documents?category=utility_bill',
    });
    expect(docsRes.statusCode).toBe(200);
    expect(docsRes.json().length).toBe(1);

    // Finalisieren -> sperrt Änderungen mit 409
    const finRes = await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/finalize`,
    });
    expect(finRes.statusCode).toBe(200);
    expect(finRes.json().status).toBe('finalized');

    const lockedCalc = await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/calculate`,
    });
    expect(lockedCalc.statusCode).toBe(409);

    // Wieder öffnen
    const reopenRes = await app.inject({
      method: 'POST',
      url: `/api/utility-settlements/${created.id}/reopen`,
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(reopenRes.json().status).toBe('calculated');
  });

  it('calculates paid advance basis from actual payment allocations', async () => {
    const { u1, lease1, byCode } = await seedBaseScenario();

    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('grundsteuer').id,
        title: 'Grundsteuer 2025',
        paymentDate: '2025-05-01',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 100000,
      },
    });

    // Sollstellung für 2025-01 erzeugen und als bezahlt markieren (10000 BK + 8000 HK = 18000 VZ)
    await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2025-01' },
    });
    const chargesRes = await app.inject({
      method: 'GET',
      url: '/api/rent-charges?month=2025-01',
    });
    const charge = chargesRes
      .json()
      .charges.find((c: { leaseId: number }) => c.leaseId === lease1.id);

    await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${charge.id}/payments`,
      payload: {
        paymentDate: '2025-01-05',
        amountCents: charge.totalDueCents,
      },
    });

    const settlement = (
      await app.inject({
        method: 'POST',
        url: '/api/utility-settlements',
        payload: {
          title: 'Ist-Vorauszahlungs-Test 2025',
          billingYear: 2025,
          periodStart: '2025-01-01',
          periodEnd: '2025-12-31',
          settlementDate: '2026-02-01',
          paymentDueDate: '2026-03-01',
          advanceBasis: 'paid',
        },
      })
    ).json();

    const calc = (
      await app.inject({
        method: 'POST',
        url: `/api/utility-settlements/${settlement.id}/calculate`,
      })
    ).json();

    const we01Stmt = calc.statements.find((s: { unitId: number }) => s.unitId === u1.id);
    // Nur Januar 2025 wurde bezahlt -> 10000 + 8000 = 18000 Cent
    expect(we01Stmt.operatingAdvanceCents).toBe(10000);
    expect(we01Stmt.heatingAdvanceCents).toBe(8000);
    expect(we01Stmt.totalAdvanceCents).toBe(18000);
  });

  it('does not double-prorate paid advances for mid-month move-in leases', async () => {
    const { byCode } = await seedBaseScenario();

    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE 03', name: 'EG links', unitType: 'apartment', areaSqm: 50 },
    });
    const unit3 = unitRes.json();
    const tenantRes = await app.inject({
      method: 'POST',
      url: '/api/tenants',
      payload: { firstName: 'Dora', lastName: 'Einzug' },
    });
    const leaseRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId: unit3.id,
        startDate: '2025-06-16',
        paymentDay: 3,
        personCount: 1,
        tenants: [{ tenantId: tenantRes.json().id, role: 'primary' }],
        initialRentSchedule: {
          coldRentCents: 60000,
          operatingCostAdvanceCents: 12000,
          heatingAdvanceCents: 9000,
        },
      },
    });
    const lease3 = leaseRes.json();

    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: byCode('grundsteuer').id,
        title: 'Grundsteuer 2025',
        paymentDate: '2025-05-01',
        servicePeriodStart: '2025-01-01',
        servicePeriodEnd: '2025-12-31',
        amountCents: 100000,
      },
    });

    // Juni 2025 (30 Tage), Einzug 16.06. => 15/30 Tage bereits bei Sollstellung anteilig gekürzt
    await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2025-06' },
    });
    const chargesRes = await app.inject({
      method: 'GET',
      url: '/api/rent-charges?month=2025-06',
    });
    const juneCharge = chargesRes
      .json()
      .charges.find((c: { leaseId: number }) => c.leaseId === lease3.id);

    expect(juneCharge.operatingCostAdvanceCents).toBe(6000);
    expect(juneCharge.heatingAdvanceCents).toBe(4500);

    await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${juneCharge.id}/payments`,
      payload: {
        paymentDate: '2025-06-18',
        amountCents: juneCharge.totalDueCents,
      },
    });

    const settlement = (
      await app.inject({
        method: 'POST',
        url: '/api/utility-settlements',
        payload: {
          title: 'Untermonatiger Einzug Ist-VZ 2025',
          billingYear: 2025,
          periodStart: '2025-01-01',
          periodEnd: '2025-12-31',
          settlementDate: '2026-02-01',
          paymentDueDate: '2026-03-01',
          advanceBasis: 'paid',
        },
      })
    ).json();

    const calc = (
      await app.inject({
        method: 'POST',
        url: `/api/utility-settlements/${settlement.id}/calculate`,
      })
    ).json();

    const doraStmt = calc.statements.find(
      (s: { leaseId: number | null }) => s.leaseId === lease3.id
    );
    expect(doraStmt.operatingAdvanceCents).toBe(6000);
    expect(doraStmt.heatingAdvanceCents).toBe(4500);
    expect(doraStmt.totalAdvanceCents).toBe(10500);
  });
});
