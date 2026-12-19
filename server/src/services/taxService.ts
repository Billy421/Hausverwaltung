import type { DatabaseSync } from 'node:sqlite';
import {
  ANLAGE_V_CATEGORY_LABELS,
  ANLAGE_V_LINE_HINTS,
  type AnlageVCategory,
  type AnlageVExpenseCategorySummary,
  type AnlageVExpenseLineItem,
  type AnlageVIncomeLineItem,
  type AnlageVReport,
  type MonthlyCashflowPoint,
  type TaxYearSettings,
  type UnitType,
  type UpsertTaxYearSettingsInput,
  formatCentsInput,
  formatDateDe,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';
import { getProperty } from './propertyService.js';

const ANLAGE_V_ORDER: AnlageVCategory[] = [
  'schuldzinsen',
  'erhaltungsaufwand',
  'grundsteuer_abgaben',
  'betriebskosten',
  'versicherungen',
  'verwaltungskosten',
  'sonstige_werbungskosten',
];

const MONTH_SHORT_DE = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
];

interface TaxYearSettingsRow {
  [key: string]: unknown;
  tax_year: number;
  afa_cents: number;
  other_income_cents: number;
  other_income_note: string | null;
  utility_refunds_cents: number;
  notes: string | null;
  updated_at: string;
}

interface IncomeAllocationRow {
  [key: string]: unknown;
  allocation_id: number;
  booking_date: string;
  billing_month: string;
  lease_id: number;
  unit_code: string;
  unit_name: string;
  unit_type: UnitType;
  amount_cents: number;
  cold_rent_cents: number;
  operating_cost_advance_cents: number;
  heating_advance_cents: number;
  other_costs_cents: number;
  total_due_cents: number;
  counterparty_name: string | null;
}

interface ExpenseQueryRow {
  [key: string]: unknown;
  id: number;
  payment_date: string;
  service_period_start: string;
  service_period_end: string;
  title: string;
  vendor_name: string | null;
  invoice_number: string | null;
  cost_category_name: string;
  anlage_v_category: AnlageVCategory | null;
  unit_code: string | null;
  amount_cents: number;
  is_allocatable: number;
}

function validateTaxYear(year: number): void {
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    throw new AppError(400, 'Ungültiges Steuerjahr.');
  }
}

export function listAvailableTaxYears(db: DatabaseSync): number[] {
  const currentYear = new Date().getFullYear();
  const years = new Set<number>([currentYear, currentYear - 1]);

  const queries = [
    "SELECT DISTINCT CAST(substr(payment_date, 1, 4) AS INTEGER) AS y FROM expenses WHERE payment_date IS NOT NULL",
    "SELECT DISTINCT CAST(substr(booking_date, 1, 4) AS INTEGER) AS y FROM bank_transactions WHERE booking_date IS NOT NULL",
    "SELECT DISTINCT CAST(substr(billing_month, 1, 4) AS INTEGER) AS y FROM rent_charges WHERE billing_month IS NOT NULL",
    'SELECT DISTINCT tax_year AS y FROM tax_year_settings',
  ];

  for (const sql of queries) {
    const rows = toPlainRows<{ y: number | null }>(db.prepare(sql).all());
    for (const row of rows) {
      if (row.y && Number.isInteger(row.y) && row.y >= 1990 && row.y <= 2100) {
        years.add(row.y);
      }
    }
  }

  return Array.from(years).sort((a, b) => b - a);
}

export function getTaxYearSettings(db: DatabaseSync, year: number): TaxYearSettings {
  validateTaxYear(year);
  const row = toPlainRow<TaxYearSettingsRow>(
    db.prepare('SELECT * FROM tax_year_settings WHERE tax_year = ?').get(year)
  );

  if (!row) {
    return {
      taxYear: year,
      afaCents: 0,
      otherIncomeCents: 0,
      otherIncomeNote: null,
      utilityRefundsCents: 0,
      notes: null,
      updatedAt: null,
    };
  }

  return {
    taxYear: row.tax_year,
    afaCents: row.afa_cents,
    otherIncomeCents: row.other_income_cents,
    otherIncomeNote: row.other_income_note,
    utilityRefundsCents: row.utility_refunds_cents,
    notes: row.notes,
    updatedAt: row.updated_at,
  };
}

export function upsertTaxYearSettings(
  db: DatabaseSync,
  year: number,
  input: UpsertTaxYearSettingsInput
): TaxYearSettings {
  validateTaxYear(year);
  const now = new Date().toISOString();
  const otherIncomeNote = input.otherIncomeNote?.trim() || null;
  const notes = input.notes?.trim() || null;

  db.prepare(
    `INSERT INTO tax_year_settings (
       tax_year, afa_cents, other_income_cents, other_income_note, utility_refunds_cents, notes, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tax_year) DO UPDATE SET
       afa_cents = excluded.afa_cents,
       other_income_cents = excluded.other_income_cents,
       other_income_note = excluded.other_income_note,
       utility_refunds_cents = excluded.utility_refunds_cents,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(
    year,
    input.afaCents,
    input.otherIncomeCents,
    otherIncomeNote,
    input.utilityRefundsCents,
    notes,
    now
  );

  return getTaxYearSettings(db, year);
}

function getTenantNamesByLeaseMap(db: DatabaseSync): Map<number, string[]> {
  const rows = toPlainRows<{
    lease_id: number;
    first_name: string;
    last_name: string;
  }>(
    db
      .prepare(
        `SELECT lt.lease_id, t.first_name, t.last_name
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, lt.tenant_id ASC`
      )
      .all()
  );

  const map = new Map<number, string[]>();
  for (const row of rows) {
    const name = `${row.first_name} ${row.last_name}`.trim();
    const list = map.get(row.lease_id) ?? [];
    list.push(name);
    map.set(row.lease_id, list);
  }
  return map;
}

export function buildAnlageVReport(db: DatabaseSync, year: number): AnlageVReport {
  validateTaxYear(year);
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  const property = getProperty(db);
  const settings = getTaxYearSettings(db, year);
  const tenantNamesByLease = getTenantNamesByLeaseMap(db);

  // 1. Einnahmen (§ 11 EStG Zufluss über payment_allocations + bank_transactions.booking_date)
  const allocationRows = toPlainRows<IncomeAllocationRow>(
    db
      .prepare(
        `SELECT pa.id AS allocation_id,
                bt.booking_date,
                rc.billing_month,
                rc.lease_id,
                u.code AS unit_code,
                u.name AS unit_name,
                u.unit_type,
                pa.amount_cents,
                rc.cold_rent_cents,
                rc.operating_cost_advance_cents,
                rc.heating_advance_cents,
                rc.other_costs_cents,
                rc.total_due_cents,
                bt.counterparty_name
         FROM payment_allocations pa
         JOIN bank_transactions bt ON bt.id = pa.bank_transaction_id
         JOIN rent_charges rc ON rc.id = pa.rent_charge_id
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE bt.booking_date >= ? AND bt.booking_date <= ?
         ORDER BY bt.booking_date ASC, pa.id ASC`
      )
      .all(startDate, endDate)
  );

  let coldRentApartmentsCents = 0;
  let coldRentOtherUnitsCents = 0;
  let utilityAdvancesReceivedCents = 0;

  const incomeItems: AnlageVIncomeLineItem[] = allocationRows.map((row) => {
    let cold = 0;
    let utility = 0;

    if (row.total_due_cents > 0) {
      if (row.amount_cents === row.total_due_cents) {
        cold = row.cold_rent_cents;
        utility =
          row.operating_cost_advance_cents +
          row.heating_advance_cents +
          row.other_costs_cents;
      } else {
        cold = Math.round((row.amount_cents * row.cold_rent_cents) / row.total_due_cents);
        utility = row.amount_cents - cold;
      }
    } else {
      cold = row.amount_cents;
      utility = 0;
    }

    if (row.unit_type === 'apartment') {
      coldRentApartmentsCents += cold;
    } else {
      coldRentOtherUnitsCents += cold;
    }
    utilityAdvancesReceivedCents += utility;

    return {
      allocationId: row.allocation_id,
      bookingDate: row.booking_date,
      billingMonth: row.billing_month,
      unitCode: row.unit_code,
      unitName: row.unit_name,
      unitType: row.unit_type,
      tenantNames: tenantNamesByLease.get(row.lease_id) ?? [],
      totalAmountCents: row.amount_cents,
      coldRentCents: cold,
      utilityAdvanceCents: utility,
      counterpartyName: row.counterparty_name,
    };
  });

  const totalIncomeCents =
    coldRentApartmentsCents +
    coldRentOtherUnitsCents +
    utilityAdvancesReceivedCents -
    settings.utilityRefundsCents +
    settings.otherIncomeCents;

  // 2. Ausgaben (§ 11 EStG Abfluss über expenses.payment_date)
  const expenseRows = toPlainRows<ExpenseQueryRow>(
    db
      .prepare(
        `SELECT e.id,
                e.payment_date,
                e.service_period_start,
                e.service_period_end,
                e.title,
                e.vendor_name,
                e.invoice_number,
                cc.name AS cost_category_name,
                cc.anlage_v_category,
                u.code AS unit_code,
                e.amount_cents,
                e.is_allocatable
         FROM expenses e
         JOIN cost_categories cc ON cc.id = e.cost_category_id
         LEFT JOIN units u ON u.id = e.unit_id
         WHERE e.payment_date >= ? AND e.payment_date <= ?
         ORDER BY e.payment_date ASC, e.id ASC`
      )
      .all(startDate, endDate)
  );

  const categoryTotals = new Map<AnlageVCategory, { count: number; totalCents: number }>();
  for (const cat of ANLAGE_V_ORDER) {
    categoryTotals.set(cat, { count: 0, totalCents: 0 });
  }

  let totalOperatingAndOtherExpensesCents = 0;

  const expenseItems: AnlageVExpenseLineItem[] = expenseRows.map((row) => {
    const category: AnlageVCategory = row.anlage_v_category ?? 'sonstige_werbungskosten';
    const bucket = categoryTotals.get(category)!;
    bucket.count += 1;
    bucket.totalCents += row.amount_cents;
    totalOperatingAndOtherExpensesCents += row.amount_cents;

    return {
      id: row.id,
      paymentDate: row.payment_date,
      servicePeriodStart: row.service_period_start,
      servicePeriodEnd: row.service_period_end,
      title: row.title,
      vendorName: row.vendor_name,
      invoiceNumber: row.invoice_number,
      costCategoryName: row.cost_category_name,
      anlageVCategory: category,
      unitCode: row.unit_code,
      amountCents: row.amount_cents,
      isAllocatable: row.is_allocatable === 1,
    };
  });

  const categories: AnlageVExpenseCategorySummary[] = ANLAGE_V_ORDER.map((cat) => {
    const bucket = categoryTotals.get(cat)!;
    const sharePercent =
      totalOperatingAndOtherExpensesCents > 0
        ? Math.round((bucket.totalCents / totalOperatingAndOtherExpensesCents) * 1000) / 10
        : 0;
    return {
      category: cat,
      label: ANLAGE_V_CATEGORY_LABELS[cat],
      anlageVLine: ANLAGE_V_LINE_HINTS[cat],
      expenseCount: bucket.count,
      totalCents: bucket.totalCents,
      sharePercent,
    };
  });

  const totalExpensesCents = totalOperatingAndOtherExpensesCents + settings.afaCents;
  const netResultCents = totalIncomeCents - totalExpensesCents;

  // 3. Plausibilitätsprüfungen
  const unassignedRows = toPlainRows<{
    id: number;
    amount_cents: number;
    allocated_rent: number;
    allocated_deposit: number;
  }>(
    db
      .prepare(
        `SELECT bt.id,
                bt.amount_cents,
                COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.bank_transaction_id = bt.id), 0) AS allocated_rent,
                COALESCE((SELECT SUM(dt.amount_cents) FROM deposit_transactions dt WHERE dt.bank_transaction_id = bt.id), 0) AS allocated_deposit
         FROM bank_transactions bt
         WHERE bt.booking_date >= ? AND bt.booking_date <= ?
           AND bt.amount_cents > 0
           AND bt.status IN ('unassigned', 'partial')`
      )
      .all(startDate, endDate)
  );

  let unassignedIncomeCount = 0;
  let unassignedIncomeCents = 0;
  for (const row of unassignedRows) {
    const remaining = Math.max(0, row.amount_cents - row.allocated_rent - row.allocated_deposit);
    if (remaining > 0) {
      unassignedIncomeCount += 1;
      unassignedIncomeCents += remaining;
    }
  }

  const depositSummary = toPlainRow<{
    inflow_cents: number;
    payout_cents: number;
  }>(
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN transaction_type = 'payment_in' THEN amount_cents ELSE 0 END), 0) AS inflow_cents,
           COALESCE(SUM(CASE WHEN transaction_type = 'payout' THEN amount_cents ELSE 0 END), 0) AS payout_cents
         FROM deposit_transactions
         WHERE transaction_date >= ? AND transaction_date <= ?`
      )
      .get(startDate, endDate)
  );

  // 4. Monatlicher Cashflow (12 Monate)
  const billedByMonthRows = toPlainRows<{
    billing_month: string;
    total_due: number;
  }>(
    db
      .prepare(
        `SELECT billing_month, COALESCE(SUM(total_due_cents), 0) AS total_due
         FROM rent_charges
         WHERE billing_month LIKE ?
         GROUP BY billing_month`
      )
      .all(`${year}-%`)
  );
  const billedMap = new Map<string, number>();
  for (const row of billedByMonthRows) {
    billedMap.set(row.billing_month, row.total_due);
  }

  const incomeByMonth = new Map<string, number>();
  for (const item of incomeItems) {
    const m = item.bookingDate.slice(0, 7);
    incomeByMonth.set(m, (incomeByMonth.get(m) ?? 0) + item.totalAmountCents);
  }

  const expenseByMonth = new Map<string, number>();
  for (const item of expenseItems) {
    const m = item.paymentDate.slice(0, 7);
    expenseByMonth.set(m, (expenseByMonth.get(m) ?? 0) + item.amountCents);
  }

  const monthlyCashflow: MonthlyCashflowPoint[] = MONTH_SHORT_DE.map((label, idx) => {
    const monthNum = String(idx + 1).padStart(2, '0');
    const month = `${year}-${monthNum}`;
    const billedRentCents = billedMap.get(month) ?? 0;
    const incomeCents = incomeByMonth.get(month) ?? 0;
    const expenseCents = expenseByMonth.get(month) ?? 0;
    const netCents = incomeCents - expenseCents;
    const collectionRatePercent =
      billedRentCents > 0 ? Math.round((incomeCents / billedRentCents) * 100) : 0;

    return {
      month,
      monthLabel: label,
      billedRentCents,
      incomeCents,
      expenseCents,
      netCents,
      collectionRatePercent,
    };
  });

  return {
    year,
    property: {
      name: property.name,
      street: property.street,
      postalCode: property.postalCode,
      city: property.city,
      landlordName: property.landlordName,
      taxNumber: property.taxNumber,
    },
    settings,
    income: {
      coldRentApartmentsCents,
      coldRentOtherUnitsCents,
      utilityAdvancesReceivedCents,
      utilityRefundsCents: settings.utilityRefundsCents,
      otherIncomeCents: settings.otherIncomeCents,
      otherIncomeNote: settings.otherIncomeNote,
      totalIncomeCents,
      paymentCount: incomeItems.length,
    },
    expenses: {
      afaCents: settings.afaCents,
      categories,
      totalOperatingAndOtherExpensesCents,
      totalExpensesCents,
      expenseCount: expenseItems.length,
    },
    netResultCents,
    plausibility: {
      unassignedIncomeCount,
      unassignedIncomeCents,
      missingTaxNumber: !property.taxNumber,
      depositInflowCents: depositSummary?.inflow_cents ?? 0,
      depositPayoutCents: depositSummary?.payout_cents ?? 0,
    },
    monthlyCashflow,
    expenseItems,
    incomeItems,
  };
}

function escapeCsvCell(value: string): string {
  if (/[;"\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatSignedCentsCsv(cents: number): string {
  if (cents < 0) {
    return `-${formatCentsInput(Math.abs(cents))}`;
  }
  return formatCentsInput(cents);
}

export function generateAnlageVCsv(db: DatabaseSync, year: number): {
  csv: string;
  filename: string;
} {
  const report = buildAnlageVReport(db, year);
  const rows: string[][] = [];

  rows.push(['Anlage V Auswertung (§ 11 EStG Zufluss-/Abflussprinzip)']);
  rows.push(['Steuerjahr', String(report.year)]);
  rows.push(['Objekt', report.property.name]);
  rows.push(['Vermieter', report.property.landlordName ?? '—']);
  rows.push(['Steuernummer', report.property.taxNumber ?? 'nicht hinterlegt']);
  rows.push([]);

  rows.push(['=== ZUSAMMENFASSUNG ANLAGE V ===', 'Anlage-V-Zeile', 'Betrag (EUR)']);
  rows.push([
    'Kaltmieten Wohnungen (Zufluss)',
    'Zeile 9',
    formatSignedCentsCsv(report.income.coldRentApartmentsCents),
  ]);
  rows.push([
    'Kaltmieten Stellplätze / Garagen / Gewerbe (Zufluss)',
    'Zeile 10',
    formatSignedCentsCsv(report.income.coldRentOtherUnitsCents),
  ]);
  rows.push([
    'Vereinnahmte Umlagen / NK-Vorauszahlungen',
    'Zeile 13',
    formatSignedCentsCsv(report.income.utilityAdvancesReceivedCents),
  ]);
  rows.push([
    'Abzgl. erstattete NK-Guthaben an Mieter',
    'Zeile 13 (Minderung)',
    formatSignedCentsCsv(-report.income.utilityRefundsCents),
  ]);
  rows.push([
    `Sonstige Einnahmen${report.income.otherIncomeNote ? ` (${report.income.otherIncomeNote})` : ''}`,
    'Zeile 14 / 15',
    formatSignedCentsCsv(report.income.otherIncomeCents),
  ]);
  rows.push(['Summe Einnahmen', 'Zeile 21', formatSignedCentsCsv(report.income.totalIncomeCents)]);
  rows.push([]);

  rows.push(['Gebäude-AfA (Abschreibung)', 'Zeile 33', formatSignedCentsCsv(report.expenses.afaCents)]);
  for (const cat of report.expenses.categories) {
    rows.push([cat.label, cat.anlageVLine, formatSignedCentsCsv(cat.totalCents)]);
  }
  rows.push([
    'Summe Werbungskosten',
    'Zeile 51',
    formatSignedCentsCsv(report.expenses.totalExpensesCents),
  ]);
  rows.push([]);
  rows.push([
    'Einkünfte aus Vermietung und Verpachtung (Überschuss / Verlust)',
    'Zeile 24',
    formatSignedCentsCsv(report.netResultCents),
  ]);
  rows.push([]);

  rows.push(['=== MONATSÜBERSICHT (CASHFLOW) ===']);
  rows.push(['Monat', 'Soll-Miete (EUR)', 'Einnahmen Zufluss (EUR)', 'Ausgaben Abfluss (EUR)', 'Netto (EUR)', 'Inkassoquote (%)']);
  for (const m of report.monthlyCashflow) {
    rows.push([
      m.month,
      formatSignedCentsCsv(m.billedRentCents),
      formatSignedCentsCsv(m.incomeCents),
      formatSignedCentsCsv(m.expenseCents),
      formatSignedCentsCsv(m.netCents),
      String(m.collectionRatePercent),
    ]);
  }
  rows.push([]);

  rows.push(['=== EINZELAUFSTELLUNG AUSGABEN (ABFLUSS) ===']);
  rows.push([
    'Zahlungsdatum',
    'Leistungszeitraum',
    'Bezeichnung',
    'Lieferant',
    'Rechnungs-Nr.',
    'Kostenart',
    'Anlage-V-Kategorie',
    'Einheit',
    'Betrag (EUR)',
  ]);
  for (const e of report.expenseItems) {
    rows.push([
      formatDateDe(e.paymentDate),
      `${formatDateDe(e.servicePeriodStart)} - ${formatDateDe(e.servicePeriodEnd)}`,
      e.title,
      e.vendorName ?? '',
      e.invoiceNumber ?? '',
      e.costCategoryName,
      ANLAGE_V_CATEGORY_LABELS[e.anlageVCategory],
      e.unitCode ?? 'Gesamtobjekt',
      formatSignedCentsCsv(e.amountCents),
    ]);
  }
  rows.push([]);

  rows.push(['=== EINZELAUFSTELLUNG MIETEINGÄNGE (ZUFLUSS) ===']);
  rows.push([
    'Buchungsdatum',
    'Abrechnungsmonat',
    'Einheit',
    'Mieter',
    'Kaltmiete (EUR)',
    'Umlagen (EUR)',
    'Gesamt (EUR)',
  ]);
  for (const inc of report.incomeItems) {
    rows.push([
      formatDateDe(inc.bookingDate),
      inc.billingMonth,
      `${inc.unitCode} (${inc.unitName})`,
      inc.tenantNames.join(', '),
      formatSignedCentsCsv(inc.coldRentCents),
      formatSignedCentsCsv(inc.utilityAdvanceCents),
      formatSignedCentsCsv(inc.totalAmountCents),
    ]);
  }

  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
  return {
    csv: `\uFEFF${csvBody}`,
    filename: `anlage-v-${year}.csv`,
  };
}
