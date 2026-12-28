import type { DatabaseSync } from 'node:sqlite';
import type {
  CreateLeaseInput,
  CreateRentScheduleInput,
  DepositStatus,
  LeaseDetail,
  LeaseStatus,
  LeaseTenantInfo,
  RentSchedule,
  TenantRole,
  UnitType,
  UpdateLeaseInput,
  UpdateRentScheduleInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { recalcBankTransactionStatus } from './bankTransactionHelpers.js';
import {
  mapRentScheduleRow,
  pickEffectiveRentSchedule,
  syncUnitStatusFromLeases,
} from './unitService.js';

interface LeaseJoinedRow {
  [key: string]: unknown;
  id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  unit_type: UnitType;
  unit_area_sqm: number;
  start_date: string;
  end_date: string | null;
  notice_date: string | null;
  payment_day: number;
  deposit_cents: number;
  deposit_paid_cents: number;
  deposit_status: DepositStatus;
  deposit_account_info: string | null;
  person_count: number;
  status: LeaseStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface LeaseTenantJoinedRow {
  [key: string]: unknown;
  lease_id: number;
  tenant_id: number;
  role: TenantRole;
  salutation: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  iban: string | null;
  bic: string | null;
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

function hydrateLeases(db: DatabaseSync, rows: LeaseJoinedRow[]): LeaseDetail[] {
  if (rows.length === 0) return [];
  const leaseIds = rows.map((r) => r.id);
  const placeholders = leaseIds.map(() => '?').join(',');

  const tenantRows = toPlainRows<LeaseTenantJoinedRow>(
    db
      .prepare(
        `SELECT lt.lease_id, lt.tenant_id, lt.role, t.salutation, t.first_name, t.last_name,
                t.email, t.phone, t.mobile, t.iban, t.bic
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         WHERE lt.lease_id IN (${placeholders})
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
      )
      .all(...leaseIds)
  );

  const scheduleRows = toPlainRows<RentScheduleRow>(
    db
      .prepare(`SELECT * FROM rent_schedules WHERE lease_id IN (${placeholders}) ORDER BY valid_from ASC`)
      .all(...leaseIds)
  );

  const tenantsByLease = new Map<number, LeaseTenantInfo[]>();
  for (const tr of tenantRows) {
    const arr = tenantsByLease.get(tr.lease_id) ?? [];
    arr.push({
      tenantId: tr.tenant_id,
      role: tr.role,
      salutation: tr.salutation,
      firstName: tr.first_name,
      lastName: tr.last_name,
      fullName: `${tr.first_name} ${tr.last_name}`,
      email: tr.email,
      phone: tr.phone,
      mobile: tr.mobile,
      iban: tr.iban,
      bic: tr.bic,
    });
    tenantsByLease.set(tr.lease_id, arr);
  }

  const schedulesByLease = new Map<number, RentSchedule[]>();
  for (const sr of scheduleRows) {
    const arr = schedulesByLease.get(sr.lease_id) ?? [];
    arr.push(mapRentScheduleRow(sr));
    schedulesByLease.set(sr.lease_id, arr);
  }

  return rows.map((row) => {
    const rentSchedules = schedulesByLease.get(row.id) ?? [];
    return {
      id: row.id,
      unitId: row.unit_id,
      unitCode: row.unit_code,
      unitName: row.unit_name,
      unitType: row.unit_type,
      unitAreaSqm: row.unit_area_sqm,
      startDate: row.start_date,
      endDate: row.end_date,
      noticeDate: row.notice_date,
      paymentDay: row.payment_day,
      depositCents: row.deposit_cents,
      depositPaidCents: row.deposit_paid_cents,
      depositStatus: row.deposit_status,
      depositAccountInfo: row.deposit_account_info,
      personCount: row.person_count,
      status: row.status,
      notes: row.notes,
      tenants: tenantsByLease.get(row.id) ?? [],
      rentSchedules,
      currentRent: pickEffectiveRentSchedule(rentSchedules),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

function assertNoOverlappingActiveLease(
  db: DatabaseSync,
  unitId: number,
  startDate: string,
  endDate: string | null,
  status: LeaseStatus,
  excludeLeaseId?: number
): void {
  if (status === 'ended' || status === 'draft') return;

  const existing = toPlainRows<{
    id: number;
    start_date: string;
    end_date: string | null;
    status: LeaseStatus;
  }>(
    db
      .prepare(
        `SELECT id, start_date, end_date, status
         FROM leases
         WHERE unit_id = ?
           AND status IN ('active', 'terminated')
           AND (? IS NULL OR id != ?)`
      )
      .all(unitId, excludeLeaseId ?? null, excludeLeaseId ?? null)
  );

  const newEnd = endDate ?? '9999-12-31';
  for (const other of existing) {
    const otherEnd = other.end_date ?? '9999-12-31';
    if (startDate <= otherEnd && other.start_date <= newEnd) {
      throw new AppError(
        409,
        `Für diese Einheit existiert bereits ein aktiver/gekündigter Mietvertrag (#${other.id}) im überschneidenden Zeitraum.`
      );
    }
  }
}

export interface ListLeasesFilters {
  status?: LeaseStatus;
  unitId?: number;
  search?: string;
}

export function listLeases(db: DatabaseSync, filters: ListLeasesFilters = {}): LeaseDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status) {
    conditions.push('l.status = ?');
    params.push(filters.status);
  }
  if (filters.unitId) {
    conditions.push('l.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(
      `(LOWER(u.code) LIKE ? OR LOWER(u.name) LIKE ? OR EXISTS (
        SELECT 1 FROM lease_tenants lt
        JOIN tenants t ON t.id = lt.tenant_id
        WHERE lt.lease_id = l.id AND (LOWER(t.first_name) LIKE ? OR LOWER(t.last_name) LIKE ?)
      ))`
    );
    params.push(q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<LeaseJoinedRow>(
    db
      .prepare(
        `SELECT l.*, u.code AS unit_code, u.name AS unit_name, u.unit_type, u.area_sqm AS unit_area_sqm
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         ${where}
         ORDER BY CASE l.status WHEN 'active' THEN 0 WHEN 'terminated' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
                  u.sort_order ASC, l.start_date DESC`
      )
      .all(...params)
  );

  return hydrateLeases(db, rows);
}

export function getLeaseDetail(db: DatabaseSync, leaseId: number): LeaseDetail {
  const row = toPlainRow<LeaseJoinedRow>(
    db
      .prepare(
        `SELECT l.*, u.code AS unit_code, u.name AS unit_name, u.unit_type, u.area_sqm AS unit_area_sqm
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         WHERE l.id = ?`
      )
      .get(leaseId)
  );
  if (!row) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }
  return hydrateLeases(db, [row])[0];
}

export function createLease(db: DatabaseSync, input: CreateLeaseInput): LeaseDetail {
  const unitExists = toPlainRow<{ id: number }>(
    db.prepare('SELECT id FROM units WHERE id = ?').get(input.unitId)
  );
  if (!unitExists) {
    throw new AppError(404, 'Ausgewählte Einheit wurde nicht gefunden.');
  }

  for (const t of input.tenants) {
    const tRow = toPlainRow<{ id: number }>(
      db.prepare('SELECT id FROM tenants WHERE id = ?').get(t.tenantId)
    );
    if (!tRow) {
      throw new AppError(404, `Mieter #${t.tenantId} wurde nicht gefunden.`);
    }
  }

  assertNoOverlappingActiveLease(
    db,
    input.unitId,
    input.startDate,
    input.endDate ?? null,
    input.status
  );

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);

  const leaseId = withTransaction(db, () => {
    const res = db
      .prepare(
        `INSERT INTO leases (
          unit_id, start_date, end_date, notice_date, payment_day,
          deposit_cents, deposit_paid_cents, deposit_status, deposit_account_info,
          person_count, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
      )
      .run(
        input.unitId,
        input.startDate,
        input.endDate ?? null,
        input.noticeDate ?? null,
        input.paymentDay,
        input.depositCents,
        input.depositPaidCents,
        input.depositStatus,
        clean(input.depositAccountInfo),
        input.personCount,
        input.status,
        clean(input.notes)
      );

    const id = Number(res.lastInsertRowid);

    const insertLt = db.prepare(
      'INSERT INTO lease_tenants (lease_id, tenant_id, role) VALUES (?, ?, ?)'
    );
    const seenTenants = new Set<number>();
    for (const t of input.tenants) {
      if (seenTenants.has(t.tenantId)) {
        throw new AppError(400, 'Ein Mieter darf demselben Vertrag nicht mehrfach zugeordnet werden.');
      }
      seenTenants.add(t.tenantId);
      insertLt.run(id, t.tenantId, t.role);
    }

    db.prepare(
      `INSERT INTO rent_schedules (
        lease_id, valid_from, cold_rent_cents, operating_cost_advance_cents,
        heating_advance_cents, other_costs_cents, reason, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    ).run(
      id,
      input.startDate,
      input.initialRentSchedule.coldRentCents,
      input.initialRentSchedule.operatingCostAdvanceCents,
      input.initialRentSchedule.heatingAdvanceCents,
      input.initialRentSchedule.otherCostsCents,
      clean(input.initialRentSchedule.reason) ?? 'Vertragsbeginn',
      clean(input.initialRentSchedule.notes)
    );

    syncUnitStatusFromLeases(db, input.unitId);
    return id;
  });

  return getLeaseDetail(db, leaseId);
}

export function updateLease(db: DatabaseSync, leaseId: number, input: UpdateLeaseInput): LeaseDetail {
  const existing = toPlainRow<{
    id: number;
    unit_id: number;
    start_date: string;
    end_date: string | null;
    notice_date: string | null;
    payment_day: number;
    deposit_cents: number;
    deposit_paid_cents: number;
    deposit_status: DepositStatus;
    deposit_account_info: string | null;
    person_count: number;
    status: LeaseStatus;
    notes: string | null;
  }>(db.prepare('SELECT * FROM leases WHERE id = ?').get(leaseId));

  if (!existing) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  const nextStartDate = input.startDate ?? existing.start_date;
  const nextEndDate = input.endDate === undefined ? existing.end_date : input.endDate;
  const nextStatus = input.status ?? existing.status;

  if (nextEndDate && nextEndDate < nextStartDate) {
    throw new AppError(400, 'Mietende darf nicht vor Mietbeginn liegen.');
  }

  assertNoOverlappingActiveLease(
    db,
    existing.unit_id,
    nextStartDate,
    nextEndDate,
    nextStatus,
    leaseId
  );

  const clean = (v: string | null | undefined, fallback: string | null) =>
    v === undefined ? fallback : v === '' ? null : v;

  withTransaction(db, () => {
    db.prepare(
      `UPDATE leases
       SET start_date = ?,
           end_date = ?,
           notice_date = ?,
           payment_day = ?,
           deposit_cents = ?,
           deposit_paid_cents = ?,
           deposit_status = ?,
           deposit_account_info = ?,
           person_count = ?,
           status = ?,
           notes = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextStartDate,
      nextEndDate,
      input.noticeDate === undefined ? existing.notice_date : input.noticeDate,
      input.paymentDay ?? existing.payment_day,
      input.depositCents ?? existing.deposit_cents,
      input.depositPaidCents ?? existing.deposit_paid_cents,
      input.depositStatus ?? existing.deposit_status,
      clean(input.depositAccountInfo, existing.deposit_account_info),
      input.personCount ?? existing.person_count,
      nextStatus,
      clean(input.notes, existing.notes),
      leaseId
    );

    if (input.tenants) {
      db.prepare('DELETE FROM lease_tenants WHERE lease_id = ?').run(leaseId);
      const insertLt = db.prepare(
        'INSERT INTO lease_tenants (lease_id, tenant_id, role) VALUES (?, ?, ?)'
      );
      const seen = new Set<number>();
      for (const t of input.tenants) {
        if (seen.has(t.tenantId)) {
          throw new AppError(400, 'Ein Mieter darf demselben Vertrag nicht mehrfach zugeordnet werden.');
        }
        seen.add(t.tenantId);
        insertLt.run(leaseId, t.tenantId, t.role);
      }
    }

    syncUnitStatusFromLeases(db, existing.unit_id);
  });

  return getLeaseDetail(db, leaseId);
}

export function deleteLease(db: DatabaseSync, leaseId: number): void {
  const existing = toPlainRow<{ id: number; unit_id: number }>(
    db.prepare('SELECT id, unit_id FROM leases WHERE id = ?').get(leaseId)
  );
  if (!existing) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  withTransaction(db, () => {
    const affectedBankTxRows = toPlainRows<{ bank_transaction_id: number }>(
      db
        .prepare(
          `SELECT DISTINCT pa.bank_transaction_id AS bank_transaction_id
           FROM payment_allocations pa
           JOIN rent_charges rc ON rc.id = pa.rent_charge_id
           WHERE rc.lease_id = ?
           UNION
           SELECT DISTINCT dt.bank_transaction_id AS bank_transaction_id
           FROM deposit_transactions dt
           WHERE dt.lease_id = ? AND dt.bank_transaction_id IS NOT NULL`
        )
        .all(leaseId, leaseId)
    );

    db.prepare('DELETE FROM leases WHERE id = ?').run(leaseId);
    syncUnitStatusFromLeases(db, existing.unit_id);

    for (const row of affectedBankTxRows) {
      recalcBankTransactionStatus(db, row.bank_transaction_id);
    }
  });
}

export function addRentSchedule(
  db: DatabaseSync,
  leaseId: number,
  input: CreateRentScheduleInput
): LeaseDetail {
  const lease = toPlainRow<{ id: number }>(
    db.prepare('SELECT id FROM leases WHERE id = ?').get(leaseId)
  );
  if (!lease) {
    throw new AppError(404, 'Mietvertrag nicht gefunden.');
  }

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);

  try {
    db.prepare(
      `INSERT INTO rent_schedules (
        lease_id, valid_from, cold_rent_cents, operating_cost_advance_cents,
        heating_advance_cents, other_costs_cents, reason, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    ).run(
      leaseId,
      input.validFrom,
      input.coldRentCents,
      input.operatingCostAdvanceCents,
      input.heatingAdvanceCents,
      input.otherCostsCents,
      clean(input.reason),
      clean(input.notes)
    );
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('UNIQUE constraint failed: rent_schedules.lease_id, rent_schedules.valid_from')
    ) {
      throw new AppError(
        409,
        `Für das Datum ${input.validFrom} existiert bereits eine Mietkondition in diesem Vertrag.`
      );
    }
    throw err;
  }

  return getLeaseDetail(db, leaseId);
}

export function updateRentSchedule(
  db: DatabaseSync,
  leaseId: number,
  scheduleId: number,
  input: UpdateRentScheduleInput
): LeaseDetail {
  const existing = toPlainRow<RentScheduleRow>(
    db
      .prepare('SELECT * FROM rent_schedules WHERE id = ? AND lease_id = ?')
      .get(scheduleId, leaseId)
  );
  if (!existing) {
    throw new AppError(404, 'Mietkondition nicht gefunden.');
  }

  const clean = (v: string | null | undefined, fallback: string | null) =>
    v === undefined ? fallback : v === '' ? null : v;

  try {
    db.prepare(
      `UPDATE rent_schedules
       SET valid_from = ?,
           cold_rent_cents = ?,
           operating_cost_advance_cents = ?,
           heating_advance_cents = ?,
           other_costs_cents = ?,
           reason = ?,
           notes = ?
       WHERE id = ? AND lease_id = ?`
    ).run(
      input.validFrom ?? existing.valid_from,
      input.coldRentCents ?? existing.cold_rent_cents,
      input.operatingCostAdvanceCents ?? existing.operating_cost_advance_cents,
      input.heatingAdvanceCents ?? existing.heating_advance_cents,
      input.otherCostsCents ?? existing.other_costs_cents,
      clean(input.reason, existing.reason),
      clean(input.notes, existing.notes),
      scheduleId,
      leaseId
    );
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('UNIQUE constraint failed: rent_schedules.lease_id, rent_schedules.valid_from')
    ) {
      throw new AppError(
        409,
        `Für das Datum ${input.validFrom} existiert bereits eine Mietkondition in diesem Vertrag.`
      );
    }
    throw err;
  }

  return getLeaseDetail(db, leaseId);
}

export function deleteRentSchedule(db: DatabaseSync, leaseId: number, scheduleId: number): LeaseDetail {
  const countRow = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM rent_schedules WHERE lease_id = ?').get(leaseId)
  );
  if ((countRow?.cnt ?? 0) <= 1) {
    throw new AppError(
      409,
      'Die letzte verbleibende Mietkondition eines Mietvertrags kann nicht gelöscht werden.'
    );
  }

  const res = db
    .prepare('DELETE FROM rent_schedules WHERE id = ? AND lease_id = ?')
    .run(scheduleId, leaseId);
  if (Number(res.changes) === 0) {
    throw new AppError(404, 'Mietkondition nicht gefunden.');
  }

  return getLeaseDetail(db, leaseId);
}
