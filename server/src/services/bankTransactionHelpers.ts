import type { DatabaseSync } from 'node:sqlite';
import type { BankTransactionStatus } from '@hausverwaltung/shared';
import { toPlainRow } from '../db/connection.js';

/**
 * Recalculates and persists the allocation status of a bank transaction
 * based on linked rent payment allocations and deposit transactions.
 */
export function recalcBankTransactionStatus(
  db: DatabaseSync,
  bankTransactionId: number
): BankTransactionStatus {
  const tx = toPlainRow<{ id: number; amount_cents: number; status: BankTransactionStatus }>(
    db.prepare('SELECT id, amount_cents, status FROM bank_transactions WHERE id = ?').get(bankTransactionId)
  );
  if (!tx) {
    return 'unassigned';
  }

  const rentSumRow = toPlainRow<{ total: number }>(
    db
      .prepare(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM payment_allocations WHERE bank_transaction_id = ?'
      )
      .get(bankTransactionId)
  );
  const depositSumRow = toPlainRow<{ total: number }>(
    db
      .prepare(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM deposit_transactions WHERE bank_transaction_id = ?'
      )
      .get(bankTransactionId)
  );
  const expenseSumRow = toPlainRow<{ total: number }>(
    db
      .prepare(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM expenses WHERE bank_transaction_id = ?'
      )
      .get(bankTransactionId)
  );

  const allocated =
    (rentSumRow?.total ?? 0) + (depositSumRow?.total ?? 0) + (expenseSumRow?.total ?? 0);
  const absAmount = Math.abs(tx.amount_cents);

  let nextStatus: BankTransactionStatus;
  if (allocated === 0 && tx.status === 'ignored') {
    nextStatus = 'ignored';
  } else if (allocated === 0) {
    nextStatus = 'unassigned';
  } else if (allocated >= absAmount) {
    nextStatus = 'assigned';
  } else {
    nextStatus = 'partial';
  }

  if (nextStatus !== tx.status) {
    db.prepare(
      "UPDATE bank_transactions SET status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextStatus, bankTransactionId);
  }

  return nextStatus;
}
