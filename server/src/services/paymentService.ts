import type { DatabaseSync } from 'node:sqlite';
import type {
  AllocateBankTransactionDepositInput,
  AllocateBankTransactionInput,
  BankTransactionAllocationInfo,
  BankTransactionDetail,
  BankTransactionSource,
  BankTransactionStatus,
  BankTransactionSuggestion,
  ChargeStatus,
  DepositStatus,
  DepositTransactionType,
  GenerateRentChargesResult,
  LeaseStatus,
  MonthlyRentOverview,
  RecordManualPaymentInput,
  RentChargeAllocation,
  RentChargeDetail,
  RentSchedule,
  UpdateBankTransactionInput,
  UpdateRentChargeInput,
} from '@hausverwaltung/shared';
import { todayIsoDate } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { recalcBankTransactionStatus } from './bankTransactionHelpers.js';
import { createDepositTransaction } from './depositService.js';
import { mapRentScheduleRow, pickEffectiveRentSchedule } from './unitService.js';

interface RentChargeJoinedRow {
  [key: string]: unknown;
  id: number;
  lease_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  billing_month: string;
  due_date: string;
  cold_rent_cents: number;
  operating_cost_advance_cents: number;
  heating_advance_cents: number;
  other_costs_cents: number;
  total_due_cents: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface AllocationWithTxRow {
  [key: string]: unknown;
  id: number;
  bank_transaction_id: number;
  rent_charge_id: number;
  amount_cents: number;
  notes: string | null;
  created_at: string;
  booking_date: string;
  source: BankTransactionSource;
  counterparty_name: string | null;
  purpose: string | null;
}

interface BankTxRow {
  [key: string]: unknown;
  id: number;
  booking_date: string;
  value_date: string | null;
  amount_cents: number;
  counterparty_name: string | null;
  counterparty_iban: string | null;
  purpose: string | null;
  source: BankTransactionSource;
  import_batch_id: string | null;
  status: BankTransactionStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface RentScheduleRow {
  [key: string]: unknown;
  id: number;
  lease_id: number;
  valid_from: string;
  cold_rent_cents: number;
  operating_cost_advance_cents: number;
  heating_advance_cents: number;
  other_costs_cents: number;
  reason: string | null;
  notes: string | null;
  created_at: string;
}

function getMonthBounds(billingMonth: string): {
  firstDay: string;
  lastDay: string;
  daysInMonth: number;
} {
  const [yStr, mStr] = billingMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstDay = `${billingMonth}-01`;
  const lastDay = `${billingMonth}-${String(daysInMonth).padStart(2, '0')}`;
  return { firstDay, lastDay, daysInMonth };
}

export function computeChargeStatus(
  totalDueCents: number,
  paidCents: number,
  dueDate: string,
  asOfDate: string = todayIsoDate()
): ChargeStatus {
  if (paidCents >= totalDueCents || totalDueCents === 0) {
    return 'paid';
  }
  if (dueDate < asOfDate) {
    return 'overdue';
  }
  if (paidCents > 0) {
    return 'partial';
  }
  return 'open';
}

function hydrateRentCharges(
  db: DatabaseSync,
  rows: RentChargeJoinedRow[],
  asOfDate: string = todayIsoDate()
): RentChargeDetail[] {
  if (rows.length === 0) return [];

  const chargeIds = rows.map((r) => r.id);
  const leaseIds = Array.from(new Set(rows.map((r) => r.lease_id)));
  const chargePlaceholders = chargeIds.map(() => '?').join(',');
  const leasePlaceholders = leaseIds.map(() => '?').join(',');

  const allocRows = toPlainRows<AllocationWithTxRow>(
    db
      .prepare(
        `SELECT pa.id, pa.bank_transaction_id, pa.rent_charge_id, pa.amount_cents, pa.notes, pa.created_at,
                bt.booking_date, bt.source, bt.counterparty_name, bt.purpose
         FROM payment_allocations pa
         JOIN bank_transactions bt ON bt.id = pa.bank_transaction_id
         WHERE pa.rent_charge_id IN (${chargePlaceholders})
         ORDER BY bt.booking_date ASC, pa.id ASC`
      )
      .all(...chargeIds)
  );

  const tenantRows = toPlainRows<{ lease_id: number; first_name: string; last_name: string }>(
    db
      .prepare(
        `SELECT lt.lease_id, t.first_name, t.last_name
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         WHERE lt.lease_id IN (${leasePlaceholders})
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
      )
      .all(...leaseIds)
  );

  const allocsByCharge = new Map<number, RentChargeAllocation[]>();
  for (const ar of allocRows) {
    const arr = allocsByCharge.get(ar.rent_charge_id) ?? [];
    arr.push({
      id: ar.id,
      bankTransactionId: ar.bank_transaction_id,
      amountCents: ar.amount_cents,
      bookingDate: ar.booking_date,
      source: ar.source,
      counterpartyName: ar.counterparty_name,
      purpose: ar.purpose,
      notes: ar.notes,
      createdAt: ar.created_at,
    });
    allocsByCharge.set(ar.rent_charge_id, arr);
  }

  const tenantsByLease = new Map<number, string[]>();
  for (const tr of tenantRows) {
    const arr = tenantsByLease.get(tr.lease_id) ?? [];
    arr.push(`${tr.first_name} ${tr.last_name}`);
    tenantsByLease.set(tr.lease_id, arr);
  }

  return rows.map((row) => {
    const allocations = allocsByCharge.get(row.id) ?? [];
    const paidCents = allocations.reduce((sum, a) => sum + a.amountCents, 0);
    const openCents = Math.max(0, row.total_due_cents - paidCents);
    const overpaidCents = Math.max(0, paidCents - row.total_due_cents);
    const status = computeChargeStatus(row.total_due_cents, paidCents, row.due_date, asOfDate);

    return {
      id: row.id,
      leaseId: row.lease_id,
      unitId: row.unit_id,
      unitCode: row.unit_code,
      unitName: row.unit_name,
      tenantNames: tenantsByLease.get(row.lease_id) ?? [],
      billingMonth: row.billing_month,
      dueDate: row.due_date,
      coldRentCents: row.cold_rent_cents,
      operatingCostAdvanceCents: row.operating_cost_advance_cents,
      heatingAdvanceCents: row.heating_advance_cents,
      otherCostsCents: row.other_costs_cents,
      totalDueCents: row.total_due_cents,
      paidCents,
      openCents,
      overpaidCents,
      status,
      notes: row.notes,
      allocations,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export interface ListRentChargesFilters {
  billingMonth: string;
  leaseId?: number;
  status?: ChargeStatus;
  search?: string;
}

export function getMonthlyRentOverview(
  db: DatabaseSync,
  filters: ListRentChargesFilters
): MonthlyRentOverview {
  const conditions = ['rc.billing_month = ?'];
  const params: Array<string | number> = [filters.billingMonth];

  if (filters.leaseId) {
    conditions.push('rc.lease_id = ?');
    params.push(filters.leaseId);
  }

  const rows = toPlainRows<RentChargeJoinedRow>(
    db
      .prepare(
        `SELECT rc.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY u.sort_order ASC, u.code ASC, rc.id ASC`
      )
      .all(...params)
  );

  let charges = hydrateRentCharges(db, rows);

  // Summary across all charges of the month (before status/search filter)
  let totalDueCents = 0;
  let totalPaidCents = 0;
  let totalOpenCents = 0;
  let paidCount = 0;
  let partialCount = 0;
  let openCount = 0;
  let overdueCount = 0;

  for (const c of charges) {
    totalDueCents += c.totalDueCents;
    totalPaidCents += c.paidCents;
    totalOpenCents += c.openCents;
    if (c.status === 'paid') paidCount++;
    else if (c.status === 'partial') partialCount++;
    else if (c.status === 'overdue') overdueCount++;
    else openCount++;
  }

  if (filters.status) {
    charges = charges.filter((c) => c.status === filters.status);
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = filters.search.trim().toLowerCase();
    charges = charges.filter(
      (c) =>
        c.unitCode.toLowerCase().includes(q) ||
        c.unitName.toLowerCase().includes(q) ||
        c.tenantNames.some((n) => n.toLowerCase().includes(q))
    );
  }

  return {
    billingMonth: filters.billingMonth,
    summary: {
      totalCharges: totalDueCents > 0 || rows.length > 0 ? rows.length : 0,
      totalDueCents,
      totalPaidCents,
      totalOpenCents,
      paidCount,
      partialCount,
      openCount,
      overdueCount,
    },
    charges,
  };
}

export function generateRentCharges(
  db: DatabaseSync,
  billingMonth: string
): GenerateRentChargesResult {
  const { firstDay, lastDay, daysInMonth } = getMonthBounds(billingMonth);

  const eligibleLeases = toPlainRows<{
    id: number;
    start_date: string;
    end_date: string | null;
    payment_day: number;
    status: LeaseStatus;
  }>(
    db
      .prepare(
        `SELECT id, start_date, end_date, payment_day, status
         FROM leases
         WHERE status IN ('active', 'terminated', 'ended')
           AND start_date <= ?
           AND (end_date IS NULL OR end_date >= ?)`
      )
      .all(lastDay, firstDay)
  );

  const existingRows = toPlainRows<{ lease_id: number }>(
    db.prepare('SELECT lease_id FROM rent_charges WHERE billing_month = ?').all(billingMonth)
  );
  const existingLeaseIds = new Set(existingRows.map((r) => r.lease_id));

  let createdCount = 0;
  let skippedCount = 0;

  withTransaction(db, () => {
    const insertStmt = db.prepare(
      `INSERT INTO rent_charges (
        lease_id, billing_month, due_date, cold_rent_cents,
        operating_cost_advance_cents, heating_advance_cents, other_costs_cents,
        total_due_cents, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );

    for (const lease of eligibleLeases) {
      if (existingLeaseIds.has(lease.id)) {
        skippedCount++;
        continue;
      }

      const activeStart = lease.start_date > firstDay ? lease.start_date : firstDay;
      const activeEnd = lease.end_date && lease.end_date < lastDay ? lease.end_date : lastDay;
      if (activeStart > activeEnd) {
        skippedCount++;
        continue;
      }

      const scheduleRows = toPlainRows<RentScheduleRow>(
        db
          .prepare('SELECT * FROM rent_schedules WHERE lease_id = ? ORDER BY valid_from ASC')
          .all(lease.id)
      );
      const schedules: RentSchedule[] = scheduleRows.map(mapRentScheduleRow);
      const effective = pickEffectiveRentSchedule(schedules, activeStart);
      if (!effective) {
        skippedCount++;
        continue;
      }

      const startDay = Number(activeStart.slice(8, 10));
      const endDay = Number(activeEnd.slice(8, 10));
      const activeDays = endDay - startDay + 1;

      const factor = activeDays < daysInMonth ? activeDays / daysInMonth : 1;
      const cold = Math.round(effective.coldRentCents * factor);
      const op = Math.round(effective.operatingCostAdvanceCents * factor);
      const heat = Math.round(effective.heatingAdvanceCents * factor);
      const other = Math.round(effective.otherCostsCents * factor);
      const total = cold + op + heat + other;

      const dueDay = Math.min(Math.max(1, lease.payment_day), daysInMonth);
      const dueDate = `${billingMonth}-${String(dueDay).padStart(2, '0')}`;
      const notes =
        activeDays < daysInMonth ? `Anteilig (${activeDays}/${daysInMonth} Tage)` : null;

      insertStmt.run(
        lease.id,
        billingMonth,
        dueDate,
        cold,
        op,
        heat,
        other,
        total,
        notes
      );
      createdCount++;
    }
  });

  const overview = getMonthlyRentOverview(db, { billingMonth });
  return {
    billingMonth,
    createdCount,
    skippedCount,
    overview,
  };
}

export function updateRentCharge(
  db: DatabaseSync,
  chargeId: number,
  input: UpdateRentChargeInput
): RentChargeDetail {
  const existing = toPlainRow<RentChargeJoinedRow>(
    db
      .prepare(
        `SELECT rc.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE rc.id = ?`
      )
      .get(chargeId)
  );
  if (!existing) {
    throw new AppError(404, 'Sollstellung nicht gefunden.');
  }

  const cold = input.coldRentCents ?? existing.cold_rent_cents;
  const op = input.operatingCostAdvanceCents ?? existing.operating_cost_advance_cents;
  const heat = input.heatingAdvanceCents ?? existing.heating_advance_cents;
  const other = input.otherCostsCents ?? existing.other_costs_cents;
  const total =
    input.totalDueCents !== undefined ? input.totalDueCents : cold + op + heat + other;
  const dueDate = input.dueDate ?? existing.due_date;
  const notes =
    input.notes === undefined
      ? existing.notes
      : input.notes === '' || input.notes === null
        ? null
        : input.notes;

  db.prepare(
    `UPDATE rent_charges
     SET due_date = ?,
         cold_rent_cents = ?,
         operating_cost_advance_cents = ?,
         heating_advance_cents = ?,
         other_costs_cents = ?,
         total_due_cents = ?,
         notes = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(dueDate, cold, op, heat, other, total, notes, chargeId);

  const updated = toPlainRow<RentChargeJoinedRow>(
    db
      .prepare(
        `SELECT rc.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE rc.id = ?`
      )
      .get(chargeId)
  )!;

  return hydrateRentCharges(db, [updated])[0];
}

export function deleteRentCharge(db: DatabaseSync, chargeId: number): void {
  const existing = toPlainRow<{ id: number }>(
    db.prepare('SELECT id FROM rent_charges WHERE id = ?').get(chargeId)
  );
  if (!existing) {
    throw new AppError(404, 'Sollstellung nicht gefunden.');
  }

  const linkedTxRows = toPlainRows<{ bank_transaction_id: number }>(
    db
      .prepare(
        'SELECT DISTINCT bank_transaction_id FROM payment_allocations WHERE rent_charge_id = ?'
      )
      .all(chargeId)
  );

  withTransaction(db, () => {
    db.prepare('DELETE FROM rent_charges WHERE id = ?').run(chargeId);
    for (const row of linkedTxRows) {
      recalcBankTransactionStatus(db, row.bank_transaction_id);
    }
  });
}

export function recordManualPayment(
  db: DatabaseSync,
  chargeId: number,
  input: RecordManualPaymentInput
): RentChargeDetail {
  const charge = toPlainRow<RentChargeJoinedRow>(
    db
      .prepare(
        `SELECT rc.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE rc.id = ?`
      )
      .get(chargeId)
  );
  if (!charge) {
    throw new AppError(404, 'Sollstellung nicht gefunden.');
  }

  const clean = (v: string | null | undefined) => (v && v.trim() !== '' ? v.trim() : null);

  withTransaction(db, () => {
    const btRes = db
      .prepare(
        `INSERT INTO bank_transactions (
          booking_date, value_date, amount_cents, counterparty_name, counterparty_iban,
          purpose, source, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, ?, 'manual', 'assigned', ?, datetime('now'), datetime('now'))`
      )
      .run(
        input.paymentDate,
        input.paymentDate,
        input.amountCents,
        clean(input.counterpartyName),
        clean(input.purpose) ?? `Mietzahlung ${charge.unit_code} (${charge.billing_month})`,
        clean(input.notes)
      );

    const bankTransactionId = Number(btRes.lastInsertRowid);
    db.prepare(
      `INSERT INTO payment_allocations (
        bank_transaction_id, rent_charge_id, amount_cents, notes, created_at
      ) VALUES (?, ?, ?, ?, datetime('now'))`
    ).run(bankTransactionId, chargeId, input.amountCents, clean(input.notes));
  });

  const refreshed = toPlainRow<RentChargeJoinedRow>(
    db
      .prepare(
        `SELECT rc.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE rc.id = ?`
      )
      .get(chargeId)
  )!;

  return hydrateRentCharges(db, [refreshed])[0];
}

export function deletePaymentAllocation(db: DatabaseSync, allocationId: number): void {
  const existing = toPlainRow<{ id: number; bank_transaction_id: number }>(
    db
      .prepare('SELECT id, bank_transaction_id FROM payment_allocations WHERE id = ?')
      .get(allocationId)
  );
  if (!existing) {
    throw new AppError(404, 'Zahlungszuordnung nicht gefunden.');
  }

  withTransaction(db, () => {
    db.prepare('DELETE FROM payment_allocations WHERE id = ?').run(allocationId);

    const tx = toPlainRow<{ id: number; source: BankTransactionSource }>(
      db
        .prepare('SELECT id, source FROM bank_transactions WHERE id = ?')
        .get(existing.bank_transaction_id)
    );
    if (tx && tx.source === 'manual') {
      const remaining = toPlainRow<{ cnt: number }>(
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM payment_allocations WHERE bank_transaction_id = ?'
          )
          .get(tx.id)
      );
      const depositRefs = toPlainRow<{ cnt: number }>(
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM deposit_transactions WHERE bank_transaction_id = ?'
          )
          .get(tx.id)
      );
      const expenseRefs = toPlainRow<{ cnt: number }>(
        db
          .prepare('SELECT COUNT(*) AS cnt FROM expenses WHERE bank_transaction_id = ?')
          .get(tx.id)
      );
      if (
        (remaining?.cnt ?? 0) === 0 &&
        (depositRefs?.cnt ?? 0) === 0 &&
        (expenseRefs?.cnt ?? 0) === 0
      ) {
        db.prepare('DELETE FROM bank_transactions WHERE id = ?').run(tx.id);
        return;
      }
    }

    recalcBankTransactionStatus(db, existing.bank_transaction_id);
  });
}

// =============================================================================
// Bank Transactions & Suggestion Engine
// =============================================================================

function normalizeSearchText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeIban(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, '').toUpperCase();
}

function normalizeCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const MONTH_NAME_TOKENS: Array<{ month: string; tokens: string[] }> = [
  { month: '01', tokens: ['januar', 'jan'] },
  { month: '02', tokens: ['februar', 'feb'] },
  { month: '03', tokens: ['maerz', 'mrz'] },
  { month: '04', tokens: ['april', 'apr'] },
  { month: '05', tokens: ['mai'] },
  { month: '06', tokens: ['juni', 'jun'] },
  { month: '07', tokens: ['juli', 'jul'] },
  { month: '08', tokens: ['august', 'aug'] },
  { month: '09', tokens: ['september', 'sep', 'sept'] },
  { month: '10', tokens: ['oktober', 'okt'] },
  { month: '11', tokens: ['november', 'nov'] },
  { month: '12', tokens: ['dezember', 'dez'] },
];

function purposeMentionsBillingMonth(normalizedPurpose: string, billingMonth: string): boolean {
  if (!normalizedPurpose) return false;
  const [year, month] = billingMonth.split('-');
  if (
    normalizedPurpose.includes(billingMonth) ||
    normalizedPurpose.includes(`${month}/${year}`) ||
    normalizedPurpose.includes(`${month}.${year}`) ||
    normalizedPurpose.includes(`${month}-${year}`)
  ) {
    return true;
  }
  const monthDef = MONTH_NAME_TOKENS.find((m) => m.month === month);
  if (monthDef) {
    for (const token of monthDef.tokens) {
      if (
        normalizedPurpose.includes(`${token} ${year}`) ||
        normalizedPurpose.includes(`${token}${year}`)
      ) {
        return true;
      }
    }
  }
  return false;
}

function daysBetweenIso(a: string, b: string): number {
  const dtA = Date.parse(`${a}T00:00:00Z`);
  const dtB = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(dtA) || Number.isNaN(dtB)) return 9999;
  return Math.abs(Math.round((dtA - dtB) / 86_400_000));
}

interface SuggestionCandidateCharge {
  rentChargeId: number;
  leaseId: number;
  unitCode: string;
  unitName: string;
  billingMonth: string;
  dueDate: string;
  totalDueCents: number;
  openCents: number;
  tenantNames: string[];
  tenantLastNames: string[];
  tenantIbans: string[];
}

interface SuggestionCandidateDeposit {
  leaseId: number;
  unitCode: string;
  unitName: string;
  openCents: number;
  tenantNames: string[];
  tenantLastNames: string[];
  tenantIbans: string[];
}

function buildSuggestionsForTx(
  tx: {
    amountCents: number;
    remainingCents: number;
    bookingDate: string;
    counterpartyName: string | null;
    counterpartyIban: string | null;
    purpose: string | null;
    status: BankTransactionStatus;
  },
  openCharges: SuggestionCandidateCharge[],
  openDeposits: SuggestionCandidateDeposit[]
): BankTransactionSuggestion[] {
  if (tx.amountCents <= 0 || tx.remainingCents <= 0 || tx.status === 'ignored') {
    return [];
  }

  const txIban = normalizeIban(tx.counterpartyIban);
  const txName = normalizeSearchText(tx.counterpartyName);
  const txPurpose = normalizeSearchText(tx.purpose);
  const txPurposeCompact = normalizeCode(tx.purpose);
  const combinedText = `${txName} ${txPurpose}`.trim();
  const isDepositKeyword = txPurpose.includes('kaution');

  const suggestions: BankTransactionSuggestion[] = [];

  for (const charge of openCharges) {
    let score = 0;
    const reasons: string[] = [];

    if (txIban && charge.tenantIbans.includes(txIban)) {
      score += 50;
      reasons.push('IBAN stimmt überein');
    }

    const matchedLastName = charge.tenantLastNames.find(
      (ln) => ln.length >= 2 && combinedText.includes(ln)
    );
    if (matchedLastName) {
      score += 30;
      reasons.push('Mietername erkannt');
    }

    const unitCodeCompact = normalizeCode(charge.unitCode);
    if (unitCodeCompact && txPurposeCompact.includes(unitCodeCompact)) {
      score += 25;
      reasons.push(`Einheit ${charge.unitCode} im Verwendungszweck`);
    }

    if (tx.remainingCents === charge.openCents) {
      score += 35;
      reasons.push('Betrag entspricht offenem Soll');
    } else if (tx.remainingCents === charge.totalDueCents) {
      score += 20;
      reasons.push('Betrag entspricht Monatsmiete');
    }

    if (purposeMentionsBillingMonth(txPurpose, charge.billingMonth)) {
      score += 15;
      reasons.push(`Monat ${charge.billingMonth} im Verwendungszweck`);
    } else if (daysBetweenIso(tx.bookingDate, charge.dueDate) <= 20) {
      score += 10;
      reasons.push('Zeitlich passend zur Fälligkeit');
    }

    if (score >= 25) {
      suggestions.push({
        type: 'rent_charge',
        rentChargeId: charge.rentChargeId,
        leaseId: charge.leaseId,
        unitCode: charge.unitCode,
        unitName: charge.unitName,
        tenantNames: charge.tenantNames,
        billingMonth: charge.billingMonth,
        openCents: charge.openCents,
        score,
        confidence: score >= 70 ? 'high' : score >= 45 ? 'medium' : 'low',
        reasons,
      });
    }
  }

  for (const dep of openDeposits) {
    if (dep.openCents <= 0) continue;
    let score = 0;
    const reasons: string[] = [];

    if (isDepositKeyword) {
      score += 35;
      reasons.push('Stichwort „Kaution“');
    }
    if (txIban && dep.tenantIbans.includes(txIban)) {
      score += 45;
      reasons.push('IBAN stimmt überein');
    }
    const matchedLastName = dep.tenantLastNames.find(
      (ln) => ln.length >= 2 && combinedText.includes(ln)
    );
    if (matchedLastName) {
      score += 25;
      reasons.push('Mietername erkannt');
    }
    if (tx.remainingCents === dep.openCents) {
      score += 30;
      reasons.push('Betrag entspricht offener Kaution');
    }

    if (score >= 45) {
      suggestions.push({
        type: 'deposit',
        rentChargeId: null,
        leaseId: dep.leaseId,
        unitCode: dep.unitCode,
        unitName: dep.unitName,
        tenantNames: dep.tenantNames,
        billingMonth: null,
        openCents: dep.openCents,
        score,
        confidence: score >= 70 ? 'high' : 'medium',
        reasons,
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score).slice(0, 3);
}

export function hydrateBankTransactions(
  db: DatabaseSync,
  txRows: BankTxRow[]
): BankTransactionDetail[] {
  if (txRows.length === 0) return [];

  const txIds = txRows.map((t) => t.id);
  const placeholders = txIds.map(() => '?').join(',');

  const rentAllocRows = toPlainRows<{
    id: number;
    bank_transaction_id: number;
    rent_charge_id: number;
    amount_cents: number;
    notes: string | null;
    lease_id: number;
    billing_month: string;
    unit_code: string;
  }>(
    db
      .prepare(
        `SELECT pa.id, pa.bank_transaction_id, pa.rent_charge_id, pa.amount_cents, pa.notes,
                rc.lease_id, rc.billing_month, u.code AS unit_code
         FROM payment_allocations pa
         JOIN rent_charges rc ON rc.id = pa.rent_charge_id
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE pa.bank_transaction_id IN (${placeholders})
         ORDER BY pa.id ASC`
      )
      .all(...txIds)
  );

  const depositAllocRows = toPlainRows<{
    id: number;
    bank_transaction_id: number;
    lease_id: number;
    transaction_type: DepositTransactionType;
    amount_cents: number;
    notes: string | null;
    unit_code: string;
  }>(
    db
      .prepare(
        `SELECT dt.id, dt.bank_transaction_id, dt.lease_id, dt.transaction_type, dt.amount_cents, dt.notes,
                u.code AS unit_code
         FROM deposit_transactions dt
         JOIN leases l ON l.id = dt.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE dt.bank_transaction_id IN (${placeholders})
         ORDER BY dt.id ASC`
      )
      .all(...txIds)
  );

  const expenseAllocRows = toPlainRows<{
    id: number;
    bank_transaction_id: number;
    title: string;
    amount_cents: number;
    notes: string | null;
    unit_code: string | null;
  }>(
    db
      .prepare(
        `SELECT e.id, e.bank_transaction_id, e.title, e.amount_cents, e.notes,
                u.code AS unit_code
         FROM expenses e
         LEFT JOIN units u ON u.id = e.unit_id
         WHERE e.bank_transaction_id IN (${placeholders})
         ORDER BY e.id ASC`
      )
      .all(...txIds)
  );

  const allocsByTx = new Map<number, BankTransactionAllocationInfo[]>();
  const allocatedSumByTx = new Map<number, number>();

  for (const r of rentAllocRows) {
    const arr = allocsByTx.get(r.bank_transaction_id) ?? [];
    arr.push({
      id: r.id,
      kind: 'rent',
      rentChargeId: r.rent_charge_id,
      leaseId: r.lease_id,
      expenseId: null,
      expenseTitle: null,
      unitCode: r.unit_code,
      billingMonth: r.billing_month,
      depositTransactionType: null,
      amountCents: r.amount_cents,
      notes: r.notes,
    });
    allocsByTx.set(r.bank_transaction_id, arr);
    allocatedSumByTx.set(
      r.bank_transaction_id,
      (allocatedSumByTx.get(r.bank_transaction_id) ?? 0) + r.amount_cents
    );
  }

  for (const d of depositAllocRows) {
    const arr = allocsByTx.get(d.bank_transaction_id) ?? [];
    arr.push({
      id: d.id,
      kind: 'deposit',
      rentChargeId: null,
      leaseId: d.lease_id,
      expenseId: null,
      expenseTitle: null,
      unitCode: d.unit_code,
      billingMonth: null,
      depositTransactionType: d.transaction_type,
      amountCents: d.amount_cents,
      notes: d.notes,
    });
    allocsByTx.set(d.bank_transaction_id, arr);
    allocatedSumByTx.set(
      d.bank_transaction_id,
      (allocatedSumByTx.get(d.bank_transaction_id) ?? 0) + d.amount_cents
    );
  }

  for (const e of expenseAllocRows) {
    const arr = allocsByTx.get(e.bank_transaction_id) ?? [];
    arr.push({
      id: e.id,
      kind: 'expense',
      rentChargeId: null,
      leaseId: null,
      expenseId: e.id,
      expenseTitle: e.title,
      unitCode: e.unit_code,
      billingMonth: null,
      depositTransactionType: null,
      amountCents: e.amount_cents,
      notes: e.notes,
    });
    allocsByTx.set(e.bank_transaction_id, arr);
    allocatedSumByTx.set(
      e.bank_transaction_id,
      (allocatedSumByTx.get(e.bank_transaction_id) ?? 0) + e.amount_cents
    );
  }

  // Preload open charges & open deposits only if any tx needs suggestions
  const needsSuggestions = txRows.some(
    (t) =>
      t.amount_cents > 0 &&
      t.status !== 'ignored' &&
      Math.max(0, t.amount_cents - (allocatedSumByTx.get(t.id) ?? 0)) > 0
  );

  let openCharges: SuggestionCandidateCharge[] = [];
  let openDeposits: SuggestionCandidateDeposit[] = [];

  if (needsSuggestions) {
    const chargeRows = toPlainRows<{
      id: number;
      lease_id: number;
      unit_code: string;
      unit_name: string;
      billing_month: string;
      due_date: string;
      total_due_cents: number;
      paid_cents: number;
    }>(
      db
        .prepare(
          `SELECT rc.id, rc.lease_id, u.code AS unit_code, u.name AS unit_name,
                  rc.billing_month, rc.due_date, rc.total_due_cents,
                  COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0) AS paid_cents
           FROM rent_charges rc
           JOIN leases l ON l.id = rc.lease_id
           JOIN units u ON u.id = l.unit_id
           WHERE rc.total_due_cents > COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0)
           ORDER BY rc.due_date ASC`
        )
        .all()
    );

    const depositRows = toPlainRows<{
      lease_id: number;
      unit_code: string;
      unit_name: string;
      deposit_cents: number;
      deposit_paid_cents: number;
      deposit_status: DepositStatus;
    }>(
      db
        .prepare(
          `SELECT l.id AS lease_id, u.code AS unit_code, u.name AS unit_name,
                  l.deposit_cents, l.deposit_paid_cents, l.deposit_status
           FROM leases l
           JOIN units u ON u.id = l.unit_id
           WHERE l.status IN ('active', 'terminated')
             AND l.deposit_status IN ('open', 'partial')
             AND l.deposit_cents > l.deposit_paid_cents`
        )
        .all()
    );

    const candidateLeaseIds = Array.from(
      new Set([
        ...chargeRows.map((c) => c.lease_id),
        ...depositRows.map((d) => d.lease_id),
      ])
    );

    const tenantInfoByLease = new Map<
      number,
      { names: string[]; lastNames: string[]; ibans: string[] }
    >();

    if (candidateLeaseIds.length > 0) {
      const lp = candidateLeaseIds.map(() => '?').join(',');
      const tRows = toPlainRows<{
        lease_id: number;
        first_name: string;
        last_name: string;
        iban: string | null;
      }>(
        db
          .prepare(
            `SELECT lt.lease_id, t.first_name, t.last_name, t.iban
             FROM lease_tenants lt
             JOIN tenants t ON t.id = lt.tenant_id
             WHERE lt.lease_id IN (${lp})
             ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END`
          )
          .all(...candidateLeaseIds)
      );

      for (const tr of tRows) {
        const entry = tenantInfoByLease.get(tr.lease_id) ?? {
          names: [],
          lastNames: [],
          ibans: [],
        };
        entry.names.push(`${tr.first_name} ${tr.last_name}`);
        const normLn = normalizeSearchText(tr.last_name);
        if (normLn) entry.lastNames.push(normLn);
        const normIban = normalizeIban(tr.iban);
        if (normIban) entry.ibans.push(normIban);
        tenantInfoByLease.set(tr.lease_id, entry);
      }
    }

    openCharges = chargeRows.map((c) => {
      const ti = tenantInfoByLease.get(c.lease_id) ?? { names: [], lastNames: [], ibans: [] };
      return {
        rentChargeId: c.id,
        leaseId: c.lease_id,
        unitCode: c.unit_code,
        unitName: c.unit_name,
        billingMonth: c.billing_month,
        dueDate: c.due_date,
        totalDueCents: c.total_due_cents,
        openCents: Math.max(0, c.total_due_cents - c.paid_cents),
        tenantNames: ti.names,
        tenantLastNames: ti.lastNames,
        tenantIbans: ti.ibans,
      };
    });

    openDeposits = depositRows.map((d) => {
      const ti = tenantInfoByLease.get(d.lease_id) ?? { names: [], lastNames: [], ibans: [] };
      return {
        leaseId: d.lease_id,
        unitCode: d.unit_code,
        unitName: d.unit_name,
        openCents: Math.max(0, d.deposit_cents - d.deposit_paid_cents),
        tenantNames: ti.names,
        tenantLastNames: ti.lastNames,
        tenantIbans: ti.ibans,
      };
    });
  }

  return txRows.map((row) => {
    const allocatedCents = allocatedSumByTx.get(row.id) ?? 0;
    const remainingCents = Math.max(0, Math.abs(row.amount_cents) - allocatedCents);

    return {
      id: row.id,
      bookingDate: row.booking_date,
      valueDate: row.value_date,
      amountCents: row.amount_cents,
      allocatedCents,
      remainingCents,
      counterpartyName: row.counterparty_name,
      counterpartyIban: row.counterparty_iban,
      purpose: row.purpose,
      source: row.source,
      importBatchId: row.import_batch_id,
      status: row.status,
      notes: row.notes,
      allocations: allocsByTx.get(row.id) ?? [],
      suggestions: buildSuggestionsForTx(
        {
          amountCents: row.amount_cents,
          remainingCents,
          bookingDate: row.booking_date,
          counterpartyName: row.counterparty_name,
          counterpartyIban: row.counterparty_iban,
          purpose: row.purpose,
          status: row.status,
        },
        openCharges,
        openDeposits
      ),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export interface ListBankTransactionsFilters {
  status?: BankTransactionStatus;
  search?: string;
}

export function listBankTransactions(
  db: DatabaseSync,
  filters: ListBankTransactionsFilters = {}
): BankTransactionDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(
      `(LOWER(COALESCE(counterparty_name, '')) LIKE ? OR LOWER(COALESCE(counterparty_iban, '')) LIKE ? OR LOWER(COALESCE(purpose, '')) LIKE ?)`
    );
    params.push(q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<BankTxRow>(
    db
      .prepare(`SELECT * FROM bank_transactions ${where} ORDER BY booking_date DESC, id DESC`)
      .all(...params)
  );

  return hydrateBankTransactions(db, rows);
}

export function allocateBankTransaction(
  db: DatabaseSync,
  txId: number,
  input: AllocateBankTransactionInput
): BankTransactionDetail {
  const tx = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  );
  if (!tx) {
    throw new AppError(404, 'Bankumsatz nicht gefunden.');
  }
  if (tx.amount_cents <= 0) {
    throw new AppError(400, 'Nur Zahlungseingänge können Mietforderungen zugeordnet werden.');
  }

  const existingDetail = hydrateBankTransactions(db, [tx])[0];
  const requestedSum = input.allocations.reduce((sum, a) => sum + a.amountCents, 0);
  if (requestedSum > existingDetail.remainingCents) {
    throw new AppError(
      400,
      'Die Summe der Zuordnungen übersteigt den noch offenen Betrag des Bankumsatzes.'
    );
  }

  for (const alloc of input.allocations) {
    const charge = toPlainRow<{ id: number }>(
      db.prepare('SELECT id FROM rent_charges WHERE id = ?').get(alloc.rentChargeId)
    );
    if (!charge) {
      throw new AppError(404, `Sollstellung #${alloc.rentChargeId} nicht gefunden.`);
    }
  }

  withTransaction(db, () => {
    const insertStmt = db.prepare(
      `INSERT INTO payment_allocations (
        bank_transaction_id, rent_charge_id, amount_cents, notes, created_at
      ) VALUES (?, ?, ?, ?, datetime('now'))`
    );

    for (const alloc of input.allocations) {
      const notes = alloc.notes && alloc.notes.trim() !== '' ? alloc.notes.trim() : null;
      insertStmt.run(txId, alloc.rentChargeId, alloc.amountCents, notes);
    }

    recalcBankTransactionStatus(db, txId);
  });

  const updated = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  )!;
  return hydrateBankTransactions(db, [updated])[0];
}

export function allocateBankTransactionToDeposit(
  db: DatabaseSync,
  txId: number,
  input: AllocateBankTransactionDepositInput
): BankTransactionDetail {
  const tx = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  );
  if (!tx) {
    throw new AppError(404, 'Bankumsatz nicht gefunden.');
  }

  const existingDetail = hydrateBankTransactions(db, [tx])[0];
  if (input.amountCents > existingDetail.remainingCents && tx.amount_cents > 0) {
    throw new AppError(
      400,
      'Der Betrag übersteigt den noch offenen Restbetrag des Bankumsatzes.'
    );
  }

  createDepositTransaction(db, input.leaseId, {
    transactionType: input.transactionType,
    transactionDate: tx.booking_date,
    amountCents: input.amountCents,
    bankTransactionId: txId,
    notes: input.notes ?? tx.purpose ?? null,
  });

  const updated = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  )!;
  return hydrateBankTransactions(db, [updated])[0];
}

export function updateBankTransaction(
  db: DatabaseSync,
  txId: number,
  input: UpdateBankTransactionInput
): BankTransactionDetail {
  const tx = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  );
  if (!tx) {
    throw new AppError(404, 'Bankumsatz nicht gefunden.');
  }

  const nextNotes =
    input.notes === undefined
      ? tx.notes
      : input.notes === '' || input.notes === null
        ? null
        : input.notes;

  if (input.status === 'ignored') {
    const detail = hydrateBankTransactions(db, [tx])[0];
    if (detail.allocatedCents > 0) {
      throw new AppError(
        409,
        'Ein bereits zugeordneter Umsatz kann nicht ignoriert werden. Bitte zuerst Zuordnungen entfernen.'
      );
    }
    db.prepare(
      "UPDATE bank_transactions SET status = 'ignored', notes = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextNotes, txId);
  } else if (input.status === 'unassigned') {
    db.prepare(
      "UPDATE bank_transactions SET status = 'unassigned', notes = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextNotes, txId);
    recalcBankTransactionStatus(db, txId);
  } else {
    db.prepare(
      "UPDATE bank_transactions SET notes = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextNotes, txId);
  }

  const updated = toPlainRow<BankTxRow>(
    db.prepare('SELECT * FROM bank_transactions WHERE id = ?').get(txId)
  )!;
  return hydrateBankTransactions(db, [updated])[0];
}

export function deleteBankTransaction(db: DatabaseSync, txId: number): void {
  const tx = toPlainRow<{ id: number }>(
    db.prepare('SELECT id FROM bank_transactions WHERE id = ?').get(txId)
  );
  if (!tx) {
    throw new AppError(404, 'Bankumsatz nicht gefunden.');
  }

  const depositLeases = toPlainRows<{ lease_id: number }>(
    db
      .prepare('SELECT DISTINCT lease_id FROM deposit_transactions WHERE bank_transaction_id = ?')
      .all(txId)
  );
  if (depositLeases.length > 0) {
    throw new AppError(
      409,
      'Dieser Umsatz ist mit einer Kautionsbuchung verknüpft. Bitte zuerst die Kautionsbuchung entfernen.'
    );
  }

  const paymentAllocCount = toPlainRow<{ cnt: number }>(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM payment_allocations WHERE bank_transaction_id = ?')
      .get(txId)
  );
  if ((paymentAllocCount?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Dieser Umsatz ist mit einer Mietzahlung verknüpft. Bitte zuerst die Zahlungszuordnung entfernen.'
    );
  }

  const expenseCount = toPlainRow<{ cnt: number }>(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM expenses WHERE bank_transaction_id = ?')
      .get(txId)
  );
  if ((expenseCount?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Dieser Umsatz ist mit einer Ausgabe verknüpft. Bitte zuerst die Verknüpfung an der Ausgabe entfernen.'
    );
  }

  db.prepare('DELETE FROM bank_transactions WHERE id = ?').run(txId);
}
