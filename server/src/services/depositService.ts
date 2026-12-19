import type { DatabaseSync } from 'node:sqlite';
import type {
  CreateDepositTransactionInput,
  DepositOverviewItem,
  DepositStatus,
  DepositTransaction,
  DepositTransactionType,
  LeaseDepositSummary,
  LeaseStatus,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { recalcBankTransactionStatus } from './bankTransactionHelpers.js';

interface DepositTxRow {
  [key: string]: unknown;
  id: number;
  lease_id: number;
  bank_transaction_id: number | null;
  transaction_type: DepositTransactionType;
  transaction_date: string;
  amount_cents: number;
  notes: string | null;
  created_at: string;
}

interface LeaseDepositRow {
  [key: string]: unknown;
  id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  status: LeaseStatus;
  deposit_cents: number;
  deposit_paid_cents: number;
  deposit_status: DepositStatus;
  deposit_account_info: string | null;
}

function mapDepositTx(row: DepositTxRow): DepositTransaction {
  return {
    id: row.id,
    leaseId: row.lease_id,
    bankTransactionId: row.bank_transaction_id,
    transactionType: row.transaction_type,
    transactionDate: row.transaction_date,
    amountCents: row.amount_cents,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function getTenantNamesForLease(db: DatabaseSync, leaseId: number): string[] {
  const rows = toPlainRows<{ first_name: string; last_name: string }>(
    db
      .prepare(
        `SELECT t.first_name, t.last_name
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         WHERE lt.lease_id = ?
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
      )
      .all(leaseId)
  );
  return rows.map((r) => `${r.first_name} ${r.last_name}`);
}

export function syncLeaseDepositFromTransactions(db: DatabaseSync, leaseId: number): void {
  const lease = toPlainRow<{
    id: number;
    deposit_cents: number;
    deposit_paid_cents: number;
    deposit_status: DepositStatus;
  }>(
    db
      .prepare('SELECT id, deposit_cents, deposit_paid_cents, deposit_status FROM leases WHERE id = ?')
      .get(leaseId)
  );
  if (!lease) return;

  const txRows = toPlainRows<{ transaction_type: DepositTransactionType; amount_cents: number }>(
    db
      .prepare('SELECT transaction_type, amount_cents FROM deposit_transactions WHERE lease_id = ?')
      .all(leaseId)
  );

  let paidIn = 0;
  let interest = 0;
  let payout = 0;
  let retention = 0;

  for (const r of txRows) {
    if (r.transaction_type === 'payment_in') paidIn += r.amount_cents;
    else if (r.transaction_type === 'interest') interest += r.amount_cents;
    else if (r.transaction_type === 'payout') payout += r.amount_cents;
    else if (r.transaction_type === 'retention') retention += r.amount_cents;
  }

  const heldCents = Math.max(0, paidIn + interest - payout - retention);

  let nextStatus: DepositStatus;
  let nextPaidCents: number;

  if (payout + retention > 0 && heldCents === 0 && paidIn > 0) {
    nextStatus = 'returned';
    nextPaidCents = 0;
  } else if (lease.deposit_cents > 0 && paidIn >= lease.deposit_cents) {
    nextStatus = 'paid';
    nextPaidCents = paidIn;
  } else if (paidIn > 0) {
    nextStatus = 'partial';
    nextPaidCents = paidIn;
  } else {
    nextStatus = 'open';
    nextPaidCents = 0;
  }

  db.prepare(
    "UPDATE leases SET deposit_paid_cents = ?, deposit_status = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextPaidCents, nextStatus, leaseId);
}

export function getLeaseDepositSummary(db: DatabaseSync, leaseId: number): LeaseDepositSummary {
  const lease = toPlainRow<LeaseDepositRow>(
    db
      .prepare(
        `SELECT l.id, l.unit_id, u.code AS unit_code, u.name AS unit_name,
                l.status, l.deposit_cents, l.deposit_paid_cents, l.deposit_status, l.deposit_account_info
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         WHERE l.id = ?`
      )
      .get(leaseId)
  );
  if (!lease) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  const txRows = toPlainRows<DepositTxRow>(
    db
      .prepare(
        'SELECT * FROM deposit_transactions WHERE lease_id = ? ORDER BY transaction_date DESC, id DESC'
      )
      .all(leaseId)
  );

  let paidInCents = 0;
  let interestCents = 0;
  let payoutCents = 0;
  let retentionCents = 0;

  for (const r of txRows) {
    if (r.transaction_type === 'payment_in') paidInCents += r.amount_cents;
    else if (r.transaction_type === 'interest') interestCents += r.amount_cents;
    else if (r.transaction_type === 'payout') payoutCents += r.amount_cents;
    else if (r.transaction_type === 'retention') retentionCents += r.amount_cents;
  }

  const hasTransactions = txRows.length > 0;
  const effectivePaidIn = hasTransactions ? paidInCents : lease.deposit_paid_cents;
  const heldCents = hasTransactions
    ? Math.max(0, paidInCents + interestCents - payoutCents - retentionCents)
    : lease.deposit_status === 'returned'
      ? 0
      : lease.deposit_paid_cents;
  const openCents =
    lease.deposit_status === 'returned'
      ? 0
      : Math.max(0, lease.deposit_cents - effectivePaidIn);

  return {
    leaseId: lease.id,
    unitId: lease.unit_id,
    unitCode: lease.unit_code,
    unitName: lease.unit_name,
    tenantNames: getTenantNamesForLease(db, lease.id),
    leaseStatus: lease.status,
    expectedCents: lease.deposit_cents,
    paidInCents: effectivePaidIn,
    interestCents,
    payoutCents,
    retentionCents,
    heldCents,
    openCents,
    depositStatus: lease.deposit_status,
    depositAccountInfo: lease.deposit_account_info,
    transactions: txRows.map(mapDepositTx),
  };
}

export function listDepositOverview(db: DatabaseSync): DepositOverviewItem[] {
  const leaseRows = toPlainRows<LeaseDepositRow>(
    db
      .prepare(
        `SELECT l.id, l.unit_id, u.code AS unit_code, u.name AS unit_name,
                l.status, l.deposit_cents, l.deposit_paid_cents, l.deposit_status, l.deposit_account_info
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         WHERE l.status IN ('active', 'terminated')
            OR EXISTS (SELECT 1 FROM deposit_transactions dt WHERE dt.lease_id = l.id)
         ORDER BY u.sort_order ASC, u.code ASC, l.start_date DESC`
      )
      .all()
  );

  if (leaseRows.length === 0) return [];

  const leaseIds = leaseRows.map((l) => l.id);
  const placeholders = leaseIds.map(() => '?').join(',');

  const txRows = toPlainRows<DepositTxRow>(
    db
      .prepare(`SELECT * FROM deposit_transactions WHERE lease_id IN (${placeholders})`)
      .all(...leaseIds)
  );
  const tenantRows = toPlainRows<{ lease_id: number; first_name: string; last_name: string }>(
    db
      .prepare(
        `SELECT lt.lease_id, t.first_name, t.last_name
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         WHERE lt.lease_id IN (${placeholders})
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
      )
      .all(...leaseIds)
  );

  const txByLease = new Map<number, DepositTxRow[]>();
  for (const tx of txRows) {
    const arr = txByLease.get(tx.lease_id) ?? [];
    arr.push(tx);
    txByLease.set(tx.lease_id, arr);
  }

  const tenantsByLease = new Map<number, string[]>();
  for (const tr of tenantRows) {
    const arr = tenantsByLease.get(tr.lease_id) ?? [];
    arr.push(`${tr.first_name} ${tr.last_name}`);
    tenantsByLease.set(tr.lease_id, arr);
  }

  return leaseRows.map((lease) => {
    const txs = txByLease.get(lease.id) ?? [];
    let paidInCents = 0;
    let interestCents = 0;
    let payoutCents = 0;
    let retentionCents = 0;

    for (const r of txs) {
      if (r.transaction_type === 'payment_in') paidInCents += r.amount_cents;
      else if (r.transaction_type === 'interest') interestCents += r.amount_cents;
      else if (r.transaction_type === 'payout') payoutCents += r.amount_cents;
      else if (r.transaction_type === 'retention') retentionCents += r.amount_cents;
    }

    const hasTransactions = txs.length > 0;
    const effectivePaidIn = hasTransactions ? paidInCents : lease.deposit_paid_cents;
    const heldCents = hasTransactions
      ? Math.max(0, paidInCents + interestCents - payoutCents - retentionCents)
      : lease.deposit_status === 'returned'
        ? 0
        : lease.deposit_paid_cents;
    const openCents =
      lease.deposit_status === 'returned'
        ? 0
        : Math.max(0, lease.deposit_cents - effectivePaidIn);

    return {
      leaseId: lease.id,
      unitId: lease.unit_id,
      unitCode: lease.unit_code,
      unitName: lease.unit_name,
      tenantNames: tenantsByLease.get(lease.id) ?? [],
      leaseStatus: lease.status,
      expectedCents: lease.deposit_cents,
      paidInCents: effectivePaidIn,
      interestCents,
      payoutCents,
      retentionCents,
      heldCents,
      openCents,
      depositStatus: lease.deposit_status,
      transactionCount: txs.length,
    };
  });
}

export function createDepositTransaction(
  db: DatabaseSync,
  leaseId: number,
  input: CreateDepositTransactionInput
): LeaseDepositSummary {
  const lease = toPlainRow<{
    id: number;
    start_date: string;
    deposit_paid_cents: number;
    deposit_status: DepositStatus;
  }>(
    db
      .prepare('SELECT id, start_date, deposit_paid_cents, deposit_status FROM leases WHERE id = ?')
      .get(leaseId)
  );
  if (!lease) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  if (input.bankTransactionId) {
    const bt = toPlainRow<{ id: number }>(
      db.prepare('SELECT id FROM bank_transactions WHERE id = ?').get(input.bankTransactionId)
    );
    if (!bt) {
      throw new AppError(404, 'Bankumsatz nicht gefunden.');
    }
  }

  const cleanNotes = input.notes && input.notes.trim() !== '' ? input.notes.trim() : null;

  withTransaction(db, () => {
    if (
      input.transactionType !== 'payment_in' &&
      lease.deposit_paid_cents > 0 &&
      lease.deposit_status !== 'returned'
    ) {
      const countRow = toPlainRow<{ cnt: number }>(
        db.prepare('SELECT COUNT(*) AS cnt FROM deposit_transactions WHERE lease_id = ?').get(leaseId)
      );
      if ((countRow?.cnt ?? 0) === 0) {
        db.prepare(
          `INSERT INTO deposit_transactions (
            lease_id, bank_transaction_id, transaction_type, transaction_date, amount_cents, notes, created_at
          ) VALUES (?, NULL, 'payment_in', ?, ?, ?, datetime('now'))`
        ).run(
          leaseId,
          lease.start_date,
          lease.deposit_paid_cents,
          'Übertrag aus bestehendem Kautionsstand des Mietvertrags'
        );
      }
    }

    db.prepare(
      `INSERT INTO deposit_transactions (
        lease_id, bank_transaction_id, transaction_type, transaction_date, amount_cents, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
    ).run(
      leaseId,
      input.bankTransactionId ?? null,
      input.transactionType,
      input.transactionDate,
      input.amountCents,
      cleanNotes
    );

    syncLeaseDepositFromTransactions(db, leaseId);

    if (input.bankTransactionId) {
      recalcBankTransactionStatus(db, input.bankTransactionId);
    }
  });

  return getLeaseDepositSummary(db, leaseId);
}

export function deleteDepositTransaction(db: DatabaseSync, txId: number): LeaseDepositSummary {
  const existing = toPlainRow<DepositTxRow>(
    db.prepare('SELECT * FROM deposit_transactions WHERE id = ?').get(txId)
  );
  if (!existing) {
    throw new AppError(404, 'Kautionsbuchung nicht gefunden.');
  }

  withTransaction(db, () => {
    db.prepare('DELETE FROM deposit_transactions WHERE id = ?').run(txId);
    syncLeaseDepositFromTransactions(db, existing.lease_id);
    if (existing.bank_transaction_id) {
      recalcBankTransactionStatus(db, existing.bank_transaction_id);
    }
  });

  return getLeaseDepositSummary(db, existing.lease_id);
}
