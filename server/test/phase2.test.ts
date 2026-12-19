import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

describe('Hausverwaltung API (Phase 2)', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({ dbPath: ':memory:', serveStatic: false });
  });

  afterEach(async () => {
    await app.close();
  });

  async function setupLease(opts?: {
    code?: string;
    startDate?: string;
    endDate?: string | null;
    coldRentCents?: number;
    opCents?: number;
    heatCents?: number;
    depositCents?: number;
    firstName?: string;
    lastName?: string;
    iban?: string;
  }) {
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: {
        code: opts?.code ?? 'WE 01',
        name: 'EG links',
        unitType: 'apartment',
        areaSqm: 60,
      },
    });
    const unit = unitRes.json();

    const tenantRes = await app.inject({
      method: 'POST',
      url: '/api/tenants',
      payload: {
        firstName: opts?.firstName ?? 'Sabine',
        lastName: opts?.lastName ?? 'Krämer',
        iban: opts?.iban ?? 'DE89370400440532013001',
      },
    });
    const tenant = tenantRes.json();

    const leaseRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId: unit.id,
        startDate: opts?.startDate ?? '2025-01-01',
        endDate: opts?.endDate ?? null,
        paymentDay: 3,
        depositCents: opts?.depositCents ?? 180000,
        depositPaidCents: 0,
        depositStatus: 'open',
        tenants: [{ tenantId: tenant.id, role: 'primary' }],
        initialRentSchedule: {
          coldRentCents: opts?.coldRentCents ?? 60000,
          operatingCostAdvanceCents: opts?.opCents ?? 15000,
          heatingAdvanceCents: opts?.heatCents ?? 10000,
        },
      },
    });
    return { unit, tenant, lease: leaseRes.json() };
  }

  it('generates full and prorated rent charges idempotently', async () => {
    await setupLease({ code: 'WE 01', startDate: '2025-01-01', coldRentCents: 60000 });
    // Prorated mid-month move-in: 2026-04-16 to 2026-04-30 (15 of 30 days = 50%)
    await setupLease({
      code: 'WE 02',
      startDate: '2026-04-16',
      coldRentCents: 80000,
      opCents: 20000,
      heatCents: 10000,
      firstName: 'Lukas',
      lastName: 'Weber',
      iban: 'DE12500105170648489890',
    });

    const gen1 = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2026-04' },
    });
    expect(gen1.statusCode).toBe(200);
    const body1 = gen1.json();
    expect(body1.createdCount).toBe(2);
    expect(body1.skippedCount).toBe(0);

    const we01 = body1.overview.charges.find((c: { unitCode: string }) => c.unitCode === 'WE 01');
    const we02 = body1.overview.charges.find((c: { unitCode: string }) => c.unitCode === 'WE 02');
    expect(we01.totalDueCents).toBe(85000);
    expect(we02.totalDueCents).toBe(55000); // 50% of 110000
    expect(we02.notes).toContain('Anteilig');

    // Second call skips already generated charges
    const gen2 = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2026-04' },
    });
    expect(gen2.json().createdCount).toBe(0);
    expect(gen2.json().skippedCount).toBe(2);
  });

  it('records manual partial and full payments and supports allocation deletion', async () => {
    await setupLease({ code: 'WE 01', startDate: '2025-01-01' });

    const gen = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2099-05' },
    });
    const charge = gen.json().overview.charges[0];
    expect(charge.status).toBe('open');

    // Partial payment
    const p1 = await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${charge.id}/payments`,
      payload: {
        paymentDate: '2099-05-02',
        amountCents: 50000,
        counterpartyName: 'Sabine Krämer',
      },
    });
    expect(p1.statusCode).toBe(201);
    expect(p1.json().paidCents).toBe(50000);
    expect(p1.json().openCents).toBe(35000);
    expect(p1.json().status).toBe('partial');

    // Remaining payment
    const p2 = await app.inject({
      method: 'POST',
      url: `/api/rent-charges/${charge.id}/payments`,
      payload: {
        paymentDate: '2099-05-03',
        amountCents: 35000,
      },
    });
    expect(p2.statusCode).toBe(201);
    expect(p2.json().status).toBe('paid');
    expect(p2.json().allocations).toHaveLength(2);

    // Delete one allocation
    const allocId = p2.json().allocations[1].id;
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/payment-allocations/${allocId}`,
    });
    expect(delRes.statusCode).toBe(204);

    const overview = await app.inject({
      method: 'GET',
      url: '/api/rent-charges?month=2099-05',
    });
    expect(overview.json().charges[0].status).toBe('partial');
    expect(overview.json().charges[0].paidCents).toBe(50000);
  });

  it('imports German bank CSV with metadata lines, deduplicates, suggests matches, and allocates', async () => {
    await setupLease({
      code: 'WE 01',
      startDate: '2025-01-01',
      firstName: 'Sabine',
      lastName: 'Krämer',
      iban: 'DE89370400440532013001',
    });

    await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2026-06' },
    });

    const csv = [
      '"Umsätze Girokonto";"DE001234567890"',
      '"Zeitraum";"01.06.2026 - 30.06.2026"',
      '',
      'Buchungstag;Valutadatum;Auftraggeber/Empfänger;IBAN;Verwendungszweck;Betrag',
      '03.06.2026;03.06.2026;Sabine Kraemer;DE89 3704 0044 0532 0130 01;Miete WE 01 06/2026;850,00',
      '05.06.2026;05.06.2026;Stadtwerke;DE11223344556677889900;Abschlag Strom;-120,50',
    ].join('\r\n');

    const imp1 = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText: csv },
    });
    expect(imp1.statusCode).toBe(201);
    expect(imp1.json().importedCount).toBe(2);
    expect(imp1.json().duplicateCount).toBe(0);

    const rentTx = imp1.json().transactions.find((t: { amountCents: number }) => t.amountCents > 0);
    expect(rentTx.suggestions.length).toBeGreaterThan(0);
    expect(rentTx.suggestions[0].unitCode).toBe('WE 01');
    expect(rentTx.suggestions[0].confidence).toBe('high');

    // Re-import same CSV -> deduplicated
    const imp2 = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText: csv },
    });
    expect(imp2.json().importedCount).toBe(0);
    expect(imp2.json().duplicateCount).toBe(2);

    // Allocate rentTx
    const allocRes = await app.inject({
      method: 'POST',
      url: `/api/bank-transactions/${rentTx.id}/allocate`,
      payload: {
        allocations: [
          {
            rentChargeId: rentTx.suggestions[0].rentChargeId,
            amountCents: 85000,
          },
        ],
      },
    });
    expect(allocRes.statusCode).toBe(200);
    expect(allocRes.json().status).toBe('assigned');
    expect(allocRes.json().remainingCents).toBe(0);
  });

  it('tracks deposit transactions and synchronizes lease deposit status', async () => {
    const { lease } = await setupLease({ depositCents: 180000 });

    const p1 = await app.inject({
      method: 'POST',
      url: `/api/leases/${lease.id}/deposits`,
      payload: {
        transactionType: 'payment_in',
        transactionDate: '2025-01-05',
        amountCents: 60000,
        notes: 'Rate 1/3',
      },
    });
    expect(p1.statusCode).toBe(201);
    expect(p1.json().depositStatus).toBe('partial');
    expect(p1.json().heldCents).toBe(60000);

    const p2 = await app.inject({
      method: 'POST',
      url: `/api/leases/${lease.id}/deposits`,
      payload: {
        transactionType: 'payment_in',
        transactionDate: '2025-02-05',
        amountCents: 120000,
        notes: 'Restzahlung',
      },
    });
    expect(p2.statusCode).toBe(201);
    expect(p2.json().depositStatus).toBe('paid');
    expect(p2.json().heldCents).toBe(180000);

    // Payout full deposit -> returned
    const p3 = await app.inject({
      method: 'POST',
      url: `/api/leases/${lease.id}/deposits`,
      payload: {
        transactionType: 'payout',
        transactionDate: '2026-10-01',
        amountCents: 180000,
        notes: 'Rückzahlung nach Auszug',
      },
    });
    expect(p3.statusCode).toBe(201);
    expect(p3.json().depositStatus).toBe('returned');
    expect(p3.json().heldCents).toBe(0);
  });

  it('detects overdue leases, creates dunning notices, generates DIN-5008 PDF, and updates dashboard', async () => {
    const { lease } = await setupLease({ code: 'WE 03', startDate: '2024-01-01' });

    const gen = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2025-01' },
    });
    const chargeId = gen.json().overview.charges[0].id;

    const overdueRes = await app.inject({ method: 'GET', url: '/api/dunning/overdue' });
    expect(overdueRes.statusCode).toBe(200);
    expect(overdueRes.json()).toHaveLength(1);
    expect(overdueRes.json()[0].leaseId).toBe(lease.id);
    expect(overdueRes.json()[0].totalOverdueCents).toBe(85000);

    const dunningRes = await app.inject({
      method: 'POST',
      url: '/api/dunning',
      payload: {
        leaseId: lease.id,
        level: 2,
        noticeDate: '2025-02-15',
        dueDate: '2025-02-25',
        feeCents: 500,
        chargeIds: [chargeId],
      },
    });
    expect(dunningRes.statusCode).toBe(201);
    expect(dunningRes.json().principalCents).toBe(85000);
    expect(dunningRes.json().totalCents).toBe(85500);

    const pdfRes = await app.inject({
      method: 'GET',
      url: `/api/dunning/${dunningRes.json().id}/pdf`,
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawPayload.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const dashRes = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.json().currentMonthPayments).toBeDefined();
    expect(
      dashRes.json().alerts.some((a: { type: string }) => a.type === 'rent_overdue')
    ).toBe(true);
  });

  it('recalculates bank transaction statuses when deleting a lease with linked rent and deposit transactions', async () => {
    const { lease } = await setupLease({ code: 'WE DEL', startDate: '2025-01-01', depositCents: 150000 });

    const gen = await app.inject({
      method: 'POST',
      url: '/api/rent-charges/generate',
      payload: { billingMonth: '2025-01' },
    });
    expect(gen.statusCode).toBe(200);
    const chargeId = gen.json().overview.charges[0].id;

    const csvText = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '03.01.2025;03.01.2025;Max Mustermann;DE89370400440532013000;Miete Jan 2025;850,00',
      '04.01.2025;04.01.2025;Max Mustermann;DE89370400440532013000;Kaution WE DEL;1.500,00',
    ].join('\n');
    const imp = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText },
    });
    expect(imp.statusCode).toBe(201);
    const txs = imp.json().transactions as Array<{ id: number; amountCents: number }>;
    const rentTx = txs.find((t) => t.amountCents === 85000)!;
    const depositTx = txs.find((t) => t.amountCents === 150000)!;

    const allocRent = await app.inject({
      method: 'POST',
      url: `/api/bank-transactions/${rentTx.id}/allocate`,
      payload: { allocations: [{ rentChargeId: chargeId, amountCents: 85000 }] },
    });
    expect(allocRent.statusCode).toBe(200);
    expect(allocRent.json().status).toBe('assigned');

    const allocDep = await app.inject({
      method: 'POST',
      url: `/api/bank-transactions/${depositTx.id}/allocate-deposit`,
      payload: { leaseId: lease.id, transactionType: 'payment_in', amountCents: 150000 },
    });
    expect(allocDep.statusCode).toBe(200);
    expect(allocDep.json().status).toBe('assigned');

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/leases/${lease.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    const afterList = await app.inject({ method: 'GET', url: '/api/bank-transactions' });
    expect(afterList.statusCode).toBe(200);
    const afterTxs = afterList.json() as Array<{ id: number; status: string; allocatedCents: number }>;
    const rentAfter = afterTxs.find((t) => t.id === rentTx.id)!;
    const depAfter = afterTxs.find((t) => t.id === depositTx.id)!;
    expect(rentAfter.status).toBe('unassigned');
    expect(rentAfter.allocatedCents).toBe(0);
    expect(depAfter.status).toBe('unassigned');
    expect(depAfter.allocatedCents).toBe(0);
  });

  it('carries over initial depositPaidCents when booking a non-payment_in deposit transaction first', async () => {
    const unitRes = await app.inject({
      method: 'POST',
      url: '/api/units',
      payload: { code: 'WE DEP', name: 'Kaution Altbestand', unitType: 'apartment', areaSqm: 55 },
    });
    const tenantRes = await app.inject({
      method: 'POST',
      url: '/api/tenants',
      payload: { firstName: 'Erika', lastName: 'Muster' },
    });
    const leaseRes = await app.inject({
      method: 'POST',
      url: '/api/leases',
      payload: {
        unitId: unitRes.json().id,
        startDate: '2024-01-01',
        paymentDay: 3,
        depositCents: 150000,
        depositPaidCents: 150000,
        depositStatus: 'paid',
        tenants: [{ tenantId: tenantRes.json().id, role: 'primary' }],
        initialRentSchedule: {
          coldRentCents: 50000,
          operatingCostAdvanceCents: 10000,
          heatingAdvanceCents: 8000,
        },
      },
    });
    expect(leaseRes.statusCode).toBe(201);
    const leaseId = leaseRes.json().id;

    const interestRes = await app.inject({
      method: 'POST',
      url: `/api/leases/${leaseId}/deposits`,
      payload: {
        transactionType: 'interest',
        transactionDate: '2025-12-31',
        amountCents: 250,
        notes: 'Jahreszins',
      },
    });
    expect(interestRes.statusCode).toBe(201);
    expect(interestRes.json().paidInCents).toBe(150000);
    expect(interestRes.json().heldCents).toBe(150250);
    expect(interestRes.json().depositStatus).toBe('paid');
    expect(interestRes.json().openCents).toBe(0);

    const leaseAfter = await app.inject({ method: 'GET', url: `/api/leases/${leaseId}` });
    expect(leaseAfter.json().depositPaidCents).toBe(150000);

    const payoutRes = await app.inject({
      method: 'POST',
      url: `/api/leases/${leaseId}/deposits`,
      payload: {
        transactionType: 'payout',
        transactionDate: '2026-06-30',
        amountCents: 150250,
        notes: 'Auszahlung inkl. Zinsen',
      },
    });
    expect(payoutRes.statusCode).toBe(201);
    expect(payoutRes.json().depositStatus).toBe('returned');
    expect(payoutRes.json().heldCents).toBe(0);
  });

  it('uses occurrence index in CSV dedupe_hash so identical same-day bookings are imported cleanly and legacy hashes remain deduped', async () => {
    const csvTwoSame = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '10.05.2026;10.05.2026;Bankgebuehr;DE11111111111111111111;Entgelt;-5,00',
      '10.05.2026;10.05.2026;Bankgebuehr;DE11111111111111111111;Entgelt;-5,00',
    ].join('\n');

    const firstImport = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText: csvTwoSame },
    });
    expect(firstImport.statusCode).toBe(201);
    expect(firstImport.json().importedCount).toBe(2);
    expect(firstImport.json().duplicateCount).toBe(0);

    // Re-import exact same CSV -> both recognized as duplicates
    const secondImport = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText: csvTwoSame },
    });
    expect(secondImport.statusCode).toBe(201);
    expect(secondImport.json().importedCount).toBe(0);
    expect(secondImport.json().duplicateCount).toBe(2);

    // Import with a 3rd identical row -> only 1 new imported
    const csvThreeSame = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '10.05.2026;10.05.2026;Bankgebuehr;DE11111111111111111111;Entgelt;-5,00',
      '10.05.2026;10.05.2026;Bankgebuehr;DE11111111111111111111;Entgelt;-5,00',
      '10.05.2026;10.05.2026;Bankgebuehr;DE11111111111111111111;Entgelt;-5,00',
    ].join('\n');

    const thirdImport = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText: csvThreeSame },
    });
    expect(thirdImport.statusCode).toBe(201);
    expect(thirdImport.json().importedCount).toBe(1);
    expect(thirdImport.json().duplicateCount).toBe(2);
  });

  it('hydrates bank transactions with linked expenses and blocks ignore/delete while linked', async () => {
    const csvText = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '15.05.2026;15.05.2026;Hausmeisterdienst;DE22222222222222222222;Sammelrechnung;-300,00',
    ].join('\n');
    const imp = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText },
    });
    expect(imp.statusCode).toBe(201);
    const txId = imp.json().transactions[0].id as number;

    const catsRes = await app.inject({ method: 'GET', url: '/api/cost-categories' });
    const hauswart = catsRes.json().find((c: { code: string }) => c.code === 'hauswart');

    // Partial expense allocation (120 € of 300 €)
    const exp1Res = await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: {
        costCategoryId: hauswart.id,
        bankTransactionId: txId,
        title: 'Hauswart Anteil Mai',
        paymentDate: '2026-05-15',
        servicePeriodStart: '2026-05-01',
        servicePeriodEnd: '2026-05-31',
        amountCents: 12000,
      },
    });
    expect(exp1Res.statusCode).toBe(201);
    const exp1Id = exp1Res.json().id as number;

    const list1 = await app.inject({ method: 'GET', url: '/api/bank-transactions' });
    const tx1 = list1.json().find((t: { id: number }) => t.id === txId);
    expect(tx1.status).toBe('partial');
    expect(tx1.allocatedCents).toBe(12000);
    expect(tx1.remainingCents).toBe(18000);
    expect(tx1.allocations).toHaveLength(1);
    expect(tx1.allocations[0].kind).toBe('expense');
    expect(tx1.allocations[0].expenseId).toBe(exp1Id);
    expect(tx1.allocations[0].expenseTitle).toBe('Hauswart Anteil Mai');

    // Ignore & delete must fail with 409 while linked to expense
    const ignoreFail = await app.inject({
      method: 'PATCH',
      url: `/api/bank-transactions/${txId}`,
      payload: { status: 'ignored' },
    });
    expect(ignoreFail.statusCode).toBe(409);

    const deleteFail = await app.inject({
      method: 'DELETE',
      url: `/api/bank-transactions/${txId}`,
    });
    expect(deleteFail.statusCode).toBe(409);
  });
});
