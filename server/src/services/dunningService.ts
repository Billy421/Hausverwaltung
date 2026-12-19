import type { DatabaseSync } from 'node:sqlite';
import type {
  CreateDunningNoticeInput,
  DunningIncludedCharge,
  DunningLevel,
  DunningNoticeDetail,
  DunningStatus,
  OverdueLeaseSummary,
  UpdateDunningNoticeInput,
} from '@hausverwaltung/shared';
import { todayIsoDate } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

interface OverdueChargeRow {
  [key: string]: unknown;
  charge_id: number;
  lease_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  billing_month: string;
  due_date: string;
  total_due_cents: number;
  paid_cents: number;
}

interface DunningRow {
  [key: string]: unknown;
  id: number;
  lease_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  level: DunningLevel;
  notice_date: string;
  due_date: string;
  principal_cents: number;
  fee_cents: number;
  total_cents: number;
  included_charge_ids: string;
  status: DunningStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function daysBetween(olderIso: string, newerIso: string): number {
  const a = Date.parse(`${olderIso}T00:00:00Z`);
  const b = Date.parse(`${newerIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function getTenantsMap(db: DatabaseSync, leaseIds: number[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  if (leaseIds.length === 0) return map;
  const placeholders = leaseIds.map(() => '?').join(',');
  const rows = toPlainRows<{ lease_id: number; first_name: string; last_name: string }>(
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
  for (const r of rows) {
    const arr = map.get(r.lease_id) ?? [];
    arr.push(`${r.first_name} ${r.last_name}`);
    map.set(r.lease_id, arr);
  }
  return map;
}

export function listOverdueLeases(
  db: DatabaseSync,
  asOfDate: string = todayIsoDate()
): OverdueLeaseSummary[] {
  const rows = toPlainRows<OverdueChargeRow>(
    db
      .prepare(
        `SELECT rc.id AS charge_id, rc.lease_id, l.unit_id, u.code AS unit_code, u.name AS unit_name,
                rc.billing_month, rc.due_date, rc.total_due_cents,
                COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0) AS paid_cents
         FROM rent_charges rc
         JOIN leases l ON l.id = rc.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE rc.due_date < ?
           AND rc.total_due_cents > COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0)
         ORDER BY u.sort_order ASC, rc.due_date ASC`
      )
      .all(asOfDate)
  );

  if (rows.length === 0) return [];

  const byLease = new Map<number, OverdueChargeRow[]>();
  for (const r of rows) {
    const arr = byLease.get(r.lease_id) ?? [];
    arr.push(r);
    byLease.set(r.lease_id, arr);
  }

  const leaseIds = Array.from(byLease.keys());
  const tenantsByLease = getTenantsMap(db, leaseIds);

  const placeholders = leaseIds.map(() => '?').join(',');
  const lastDunningRows = toPlainRows<{
    lease_id: number;
    level: DunningLevel;
    notice_date: string;
  }>(
    db
      .prepare(
        `SELECT lease_id, level, notice_date
         FROM dunning_notices
         WHERE lease_id IN (${placeholders}) AND status != 'settled'
         ORDER BY notice_date DESC, id DESC`
      )
      .all(...leaseIds)
  );

  const lastDunningByLease = new Map<number, { level: DunningLevel; noticeDate: string }>();
  for (const dr of lastDunningRows) {
    if (!lastDunningByLease.has(dr.lease_id)) {
      lastDunningByLease.set(dr.lease_id, { level: dr.level, noticeDate: dr.notice_date });
    }
  }

  const result: OverdueLeaseSummary[] = [];

  for (const [leaseId, chargeRows] of byLease.entries()) {
    const first = chargeRows[0];
    const overdueCharges = chargeRows.map((c) => {
      const openCents = Math.max(0, c.total_due_cents - c.paid_cents);
      return {
        chargeId: c.charge_id,
        billingMonth: c.billing_month,
        dueDate: c.due_date,
        totalDueCents: c.total_due_cents,
        paidCents: c.paid_cents,
        openCents,
        daysOverdue: daysBetween(c.due_date, asOfDate),
      };
    });

    const totalOverdueCents = overdueCharges.reduce((sum, c) => sum + c.openCents, 0);
    const oldestDueDate = overdueCharges.reduce(
      (min, c) => (c.dueDate < min ? c.dueDate : min),
      overdueCharges[0].dueDate
    );
    const maxDaysOverdue = overdueCharges.reduce(
      (max, c) => (c.daysOverdue > max ? c.daysOverdue : max),
      0
    );

    const lastDunning = lastDunningByLease.get(leaseId) ?? null;
    const recommendedLevel: DunningLevel = !lastDunning
      ? 1
      : lastDunning.level === 1
        ? 2
        : 3;

    result.push({
      leaseId,
      unitId: first.unit_id,
      unitCode: first.unit_code,
      unitName: first.unit_name,
      tenantNames: tenantsByLease.get(leaseId) ?? [],
      totalOverdueCents,
      oldestDueDate,
      maxDaysOverdue,
      lastDunningLevel: lastDunning?.level ?? null,
      lastDunningDate: lastDunning?.noticeDate ?? null,
      recommendedLevel,
      overdueCharges,
    });
  }

  return result.sort((a, b) => b.totalOverdueCents - a.totalOverdueCents);
}

function hydrateDunningNotices(db: DatabaseSync, rows: DunningRow[]): DunningNoticeDetail[] {
  if (rows.length === 0) return [];

  const leaseIds = Array.from(new Set(rows.map((r) => r.lease_id)));
  const tenantsByLease = getTenantsMap(db, leaseIds);

  const parsedChargeIdsByNotice = new Map<number, number[]>();
  const allChargeIds = new Set<number>();

  for (const row of rows) {
    let ids: number[] = [];
    try {
      const parsed = JSON.parse(row.included_charge_ids);
      if (Array.isArray(parsed)) {
        ids = parsed.filter((x): x is number => typeof x === 'number' && Number.isInteger(x));
      }
    } catch {
      ids = [];
    }
    parsedChargeIdsByNotice.set(row.id, ids);
    for (const id of ids) allChargeIds.add(id);
  }

  const chargeMap = new Map<number, DunningIncludedCharge>();
  if (allChargeIds.size > 0) {
    const idList = Array.from(allChargeIds);
    const placeholders = idList.map(() => '?').join(',');
    const chargeRows = toPlainRows<{
      id: number;
      billing_month: string;
      due_date: string;
      total_due_cents: number;
      paid_cents: number;
    }>(
      db
        .prepare(
          `SELECT rc.id, rc.billing_month, rc.due_date, rc.total_due_cents,
                  COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0) AS paid_cents
           FROM rent_charges rc
           WHERE rc.id IN (${placeholders})
           ORDER BY rc.billing_month ASC`
        )
        .all(...idList)
    );
    for (const cr of chargeRows) {
      chargeMap.set(cr.id, {
        chargeId: cr.id,
        billingMonth: cr.billing_month,
        dueDate: cr.due_date,
        totalDueCents: cr.total_due_cents,
        paidCents: cr.paid_cents,
        openCents: Math.max(0, cr.total_due_cents - cr.paid_cents),
      });
    }
  }

  return rows.map((row) => {
    const ids = parsedChargeIdsByNotice.get(row.id) ?? [];
    const includedCharges = ids
      .map((id) => chargeMap.get(id))
      .filter((c): c is DunningIncludedCharge => c !== undefined);

    return {
      id: row.id,
      leaseId: row.lease_id,
      unitId: row.unit_id,
      unitCode: row.unit_code,
      unitName: row.unit_name,
      tenantNames: tenantsByLease.get(row.lease_id) ?? [],
      level: row.level,
      noticeDate: row.notice_date,
      dueDate: row.due_date,
      principalCents: row.principal_cents,
      feeCents: row.fee_cents,
      totalCents: row.total_cents,
      includedChargeIds: ids,
      includedCharges,
      status: row.status,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

export function listDunningNotices(db: DatabaseSync, leaseId?: number): DunningNoticeDetail[] {
  const where = leaseId ? 'WHERE dn.lease_id = ?' : '';
  const params = leaseId ? [leaseId] : [];
  const rows = toPlainRows<DunningRow>(
    db
      .prepare(
        `SELECT dn.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM dunning_notices dn
         JOIN leases l ON l.id = dn.lease_id
         JOIN units u ON u.id = l.unit_id
         ${where}
         ORDER BY dn.notice_date DESC, dn.id DESC`
      )
      .all(...params)
  );

  return hydrateDunningNotices(db, rows);
}

export function getDunningNotice(db: DatabaseSync, noticeId: number): DunningNoticeDetail {
  const row = toPlainRow<DunningRow>(
    db
      .prepare(
        `SELECT dn.*, l.unit_id, u.code AS unit_code, u.name AS unit_name
         FROM dunning_notices dn
         JOIN leases l ON l.id = dn.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE dn.id = ?`
      )
      .get(noticeId)
  );
  if (!row) {
    throw new AppError(404, 'Mahnung nicht gefunden.');
  }
  return hydrateDunningNotices(db, [row])[0];
}

export function createDunningNotice(
  db: DatabaseSync,
  input: CreateDunningNoticeInput
): DunningNoticeDetail {
  const lease = toPlainRow<{ id: number }>(
    db.prepare('SELECT id FROM leases WHERE id = ?').get(input.leaseId)
  );
  if (!lease) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  const uniqueChargeIds = Array.from(new Set(input.chargeIds));
  const placeholders = uniqueChargeIds.map(() => '?').join(',');
  const chargeRows = toPlainRows<{
    id: number;
    lease_id: number;
    total_due_cents: number;
    paid_cents: number;
  }>(
    db
      .prepare(
        `SELECT rc.id, rc.lease_id, rc.total_due_cents,
                COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.rent_charge_id = rc.id), 0) AS paid_cents
         FROM rent_charges rc
         WHERE rc.id IN (${placeholders})`
      )
      .all(...uniqueChargeIds)
  );

  if (chargeRows.length !== uniqueChargeIds.length) {
    throw new AppError(404, 'Mindestens eine ausgewählte Sollstellung wurde nicht gefunden.');
  }

  let principalCents = 0;
  for (const cr of chargeRows) {
    if (cr.lease_id !== input.leaseId) {
      throw new AppError(400, 'Alle ausgewählten Sollstellungen müssen zum selben Mietvertrag gehören.');
    }
    principalCents += Math.max(0, cr.total_due_cents - cr.paid_cents);
  }

  if (principalCents <= 0) {
    throw new AppError(400, 'Die ausgewählten Sollstellungen weisen keinen offenen Rückstand auf.');
  }

  const totalCents = principalCents + input.feeCents;
  const cleanNotes = input.notes && input.notes.trim() !== '' ? input.notes.trim() : null;

  const res = db
    .prepare(
      `INSERT INTO dunning_notices (
        lease_id, level, notice_date, due_date, principal_cents, fee_cents,
        total_cents, included_charge_ids, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, datetime('now'), datetime('now'))`
    )
    .run(
      input.leaseId,
      input.level,
      input.noticeDate,
      input.dueDate,
      principalCents,
      input.feeCents,
      totalCents,
      JSON.stringify(uniqueChargeIds),
      cleanNotes
    );

  return getDunningNotice(db, Number(res.lastInsertRowid));
}

export function updateDunningNotice(
  db: DatabaseSync,
  noticeId: number,
  input: UpdateDunningNoticeInput
): DunningNoticeDetail {
  const existing = toPlainRow<{ id: number; status: DunningStatus; notes: string | null }>(
    db.prepare('SELECT id, status, notes FROM dunning_notices WHERE id = ?').get(noticeId)
  );
  if (!existing) {
    throw new AppError(404, 'Mahnung nicht gefunden.');
  }

  const nextStatus = input.status ?? existing.status;
  const nextNotes =
    input.notes === undefined
      ? existing.notes
      : input.notes === '' || input.notes === null
        ? null
        : input.notes;

  db.prepare(
    "UPDATE dunning_notices SET status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextStatus, nextNotes, noticeId);

  return getDunningNotice(db, noticeId);
}

export function deleteDunningNotice(db: DatabaseSync, noticeId: number): void {
  const res = db.prepare('DELETE FROM dunning_notices WHERE id = ?').run(noticeId);
  if (Number(res.changes) === 0) {
    throw new AppError(404, 'Mahnung nicht gefunden.');
  }
}
