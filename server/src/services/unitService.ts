import type { DatabaseSync } from 'node:sqlite';
import type {
  CreateUnitInput,
  DepositStatus,
  LeaseCurrentRent,
  LeaseDetail,
  LeaseStatus,
  LeaseTenantInfo,
  RentSchedule,
  TenantRole,
  Unit,
  UnitDetail,
  UnitStatus,
  UnitType,
  UnitWithCurrentLease,
  UpdateUnitInput,
} from '@hausverwaltung/shared';
import { todayIsoDate } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

export interface UnitRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  code: string;
  name: string;
  unit_type: UnitType;
  floor: string | null;
  area_sqm: number;
  rooms: number | null;
  co_ownership_share: number | null;
  status: UnitStatus;
  features: string | null;
  notes: string | null;
  sort_order: number;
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

interface LeaseRow {
  [key: string]: unknown;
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

export function mapUnitRow(row: UnitRow): Unit {
  return {
    id: row.id,
    propertyId: row.property_id,
    code: row.code,
    name: row.name,
    unitType: row.unit_type,
    floor: row.floor,
    areaSqm: row.area_sqm,
    rooms: row.rooms,
    coOwnershipShare: row.co_ownership_share,
    status: row.status,
    features: row.features,
    notes: row.notes,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRentScheduleRow(row: RentScheduleRow): RentSchedule {
  return {
    id: row.id,
    leaseId: row.lease_id,
    validFrom: row.valid_from,
    coldRentCents: row.cold_rent_cents,
    operatingCostAdvanceCents: row.operating_cost_advance_cents,
    heatingAdvanceCents: row.heating_advance_cents,
    otherCostsCents: row.other_costs_cents,
    totalWarmRentCents:
      row.cold_rent_cents +
      row.operating_cost_advance_cents +
      row.heating_advance_cents +
      row.other_costs_cents,
    reason: row.reason,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export function pickEffectiveRentSchedule(
  schedules: RentSchedule[],
  asOfDate: string = todayIsoDate()
): LeaseCurrentRent | null {
  if (schedules.length === 0) return null;
  const sorted = schedules.toSorted((a, b) => a.validFrom.localeCompare(b.validFrom));
  let chosen = sorted[0];
  for (const s of sorted) {
    if (s.validFrom <= asOfDate) {
      chosen = s;
    }
  }
  return {
    validFrom: chosen.validFrom,
    coldRentCents: chosen.coldRentCents,
    operatingCostAdvanceCents: chosen.operatingCostAdvanceCents,
    heatingAdvanceCents: chosen.heatingAdvanceCents,
    otherCostsCents: chosen.otherCostsCents,
    totalWarmRentCents: chosen.totalWarmRentCents,
  };
}

export function syncUnitStatusFromLeases(db: DatabaseSync, unitId: number): void {
  const unit = toPlainRow<{ id: number; status: UnitStatus }>(
    db.prepare('SELECT id, status FROM units WHERE id = ?').get(unitId)
  );
  if (!unit || unit.status === 'owner_occupied') return;

  const activeLease = toPlainRow<{ cnt: number }>(
    db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM leases WHERE unit_id = ? AND status IN ('active', 'terminated')"
      )
      .get(unitId)
  );

  const nextStatus: UnitStatus = (activeLease?.cnt ?? 0) > 0 ? 'rented' : 'vacant';
  if (nextStatus !== unit.status) {
    db.prepare("UPDATE units SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      unitId
    );
  }
}

export interface ListUnitsFilters {
  unitType?: UnitType;
  status?: UnitStatus;
  search?: string;
}

export function listUnits(db: DatabaseSync, filters: ListUnitsFilters = {}): UnitWithCurrentLease[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.unitType) {
    conditions.push('unit_type = ?');
    params.push(filters.unitType);
  }
  if (filters.status) {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(code) LIKE ? OR LOWER(name) LIKE ? OR LOWER(COALESCE(floor, \'\')) LIKE ?)');
    params.push(q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const unitRows = toPlainRows<UnitRow>(
    db.prepare(`SELECT * FROM units ${where} ORDER BY sort_order ASC, code ASC`).all(...params)
  );

  const activeLeaseRows = toPlainRows<LeaseRow>(
    db
      .prepare(
        "SELECT * FROM leases WHERE status IN ('active', 'terminated') ORDER BY start_date DESC"
      )
      .all()
  );

  const leaseByUnitId = new Map<number, LeaseRow>();
  for (const l of activeLeaseRows) {
    if (!leaseByUnitId.has(l.unit_id)) {
      leaseByUnitId.set(l.unit_id, l);
    }
  }

  const leaseIds = Array.from(leaseByUnitId.values()).map((l) => l.id);
  const tenantsByLease = new Map<number, string[]>();
  const schedulesByLease = new Map<number, RentSchedule[]>();

  if (leaseIds.length > 0) {
    const placeholders = leaseIds.map(() => '?').join(',');
    const tenantRows = toPlainRows<LeaseTenantJoinedRow>(
      db
        .prepare(
          `SELECT lt.lease_id, lt.tenant_id, lt.role, t.salutation, t.first_name, t.last_name, t.email, t.phone, t.mobile
           FROM lease_tenants lt
           JOIN tenants t ON t.id = lt.tenant_id
           WHERE lt.lease_id IN (${placeholders})
           ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
        )
        .all(...leaseIds)
    );
    for (const tr of tenantRows) {
      const list = tenantsByLease.get(tr.lease_id) ?? [];
      list.push(`${tr.first_name} ${tr.last_name}`);
      tenantsByLease.set(tr.lease_id, list);
    }

    const scheduleRows = toPlainRows<RentScheduleRow>(
      db
        .prepare(
          `SELECT * FROM rent_schedules WHERE lease_id IN (${placeholders}) ORDER BY valid_from ASC`
        )
        .all(...leaseIds)
    );
    for (const sr of scheduleRows) {
      const list = schedulesByLease.get(sr.lease_id) ?? [];
      list.push(mapRentScheduleRow(sr));
      schedulesByLease.set(sr.lease_id, list);
    }
  }

  return unitRows.map((row) => {
    const unit = mapUnitRow(row);
    const lease = leaseByUnitId.get(unit.id);
    if (!lease) {
      return { ...unit, currentLease: null };
    }
    const schedules = schedulesByLease.get(lease.id) ?? [];
    return {
      ...unit,
      currentLease: {
        id: lease.id,
        status: lease.status,
        startDate: lease.start_date,
        endDate: lease.end_date,
        depositStatus: lease.deposit_status,
        personCount: lease.person_count,
        tenantNames: tenantsByLease.get(lease.id) ?? [],
        currentRent: pickEffectiveRentSchedule(schedules),
      },
    };
  });
}

export function getUnitDetail(db: DatabaseSync, unitId: number): UnitDetail {
  const row = toPlainRow<UnitRow>(db.prepare('SELECT * FROM units WHERE id = ?').get(unitId));
  if (!row) {
    throw new AppError(404, 'Einheit nicht gefunden.');
  }

  const unit = mapUnitRow(row);
  const leaseRows = toPlainRows<LeaseRow>(
    db.prepare('SELECT * FROM leases WHERE unit_id = ? ORDER BY start_date DESC, id DESC').all(unitId)
  );

  const leases: LeaseDetail[] = leaseRows.map((lr) => {
    const tenantRows = toPlainRows<LeaseTenantJoinedRow>(
      db
        .prepare(
          `SELECT lt.lease_id, lt.tenant_id, lt.role, t.salutation, t.first_name, t.last_name,
                  t.email, t.phone, t.mobile, t.iban, t.bic
           FROM lease_tenants lt
           JOIN tenants t ON t.id = lt.tenant_id
           WHERE lt.lease_id = ?
           ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name`
        )
        .all(lr.id)
    );
    const tenants: LeaseTenantInfo[] = tenantRows.map((tr) => ({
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
    }));

    const scheduleRows = toPlainRows<RentScheduleRow>(
      db.prepare('SELECT * FROM rent_schedules WHERE lease_id = ? ORDER BY valid_from ASC').all(lr.id)
    );
    const rentSchedules = scheduleRows.map(mapRentScheduleRow);

    return {
      id: lr.id,
      unitId: lr.unit_id,
      unitCode: unit.code,
      unitName: unit.name,
      unitType: unit.unitType,
      unitAreaSqm: unit.areaSqm,
      startDate: lr.start_date,
      endDate: lr.end_date,
      noticeDate: lr.notice_date,
      paymentDay: lr.payment_day,
      depositCents: lr.deposit_cents,
      depositPaidCents: lr.deposit_paid_cents,
      depositStatus: lr.deposit_status,
      depositAccountInfo: lr.deposit_account_info,
      personCount: lr.person_count,
      status: lr.status,
      notes: lr.notes,
      tenants,
      rentSchedules,
      currentRent: pickEffectiveRentSchedule(rentSchedules),
      createdAt: lr.created_at,
      updatedAt: lr.updated_at,
    };
  });

  return {
    ...unit,
    leases,
  };
}

export function createUnit(db: DatabaseSync, input: CreateUnitInput): Unit {
  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);

  try {
    const res = db
      .prepare(
        `INSERT INTO units (
          property_id, code, name, unit_type, floor, area_sqm, rooms,
          co_ownership_share, status, features, notes, sort_order,
          created_at, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
      )
      .run(
        input.code,
        input.name,
        input.unitType,
        clean(input.floor),
        input.areaSqm,
        input.rooms ?? null,
        input.coOwnershipShare ?? null,
        input.status,
        clean(input.features),
        clean(input.notes),
        input.sortOrder
      );

    const id = Number(res.lastInsertRowid);
    const created = toPlainRow<UnitRow>(db.prepare('SELECT * FROM units WHERE id = ?').get(id));
    if (!created) throw new AppError(500, 'Einheit konnte nach dem Anlegen nicht geladen werden.');
    return mapUnitRow(created);
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed: units.code')) {
      throw new AppError(409, `Eine Einheit mit dem Kürzel "${input.code}" existiert bereits.`);
    }
    throw err;
  }
}

export function updateUnit(db: DatabaseSync, unitId: number, input: UpdateUnitInput): Unit {
  const existing = toPlainRow<UnitRow>(db.prepare('SELECT * FROM units WHERE id = ?').get(unitId));
  if (!existing) {
    throw new AppError(404, 'Einheit nicht gefunden.');
  }

  const clean = (v: string | null | undefined, fallback: string | null) =>
    v === undefined ? fallback : v === '' ? null : v;

  try {
    db.prepare(
      `UPDATE units
       SET code = ?,
           name = ?,
           unit_type = ?,
           floor = ?,
           area_sqm = ?,
           rooms = ?,
           co_ownership_share = ?,
           status = ?,
           features = ?,
           notes = ?,
           sort_order = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      input.code ?? existing.code,
      input.name ?? existing.name,
      input.unitType ?? existing.unit_type,
      clean(input.floor, existing.floor),
      input.areaSqm ?? existing.area_sqm,
      input.rooms === undefined ? existing.rooms : input.rooms,
      input.coOwnershipShare === undefined ? existing.co_ownership_share : input.coOwnershipShare,
      input.status ?? existing.status,
      clean(input.features, existing.features),
      clean(input.notes, existing.notes),
      input.sortOrder ?? existing.sort_order,
      unitId
    );
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed: units.code')) {
      throw new AppError(409, `Eine Einheit mit dem Kürzel "${input.code}" existiert bereits.`);
    }
    throw err;
  }

  const updated = toPlainRow<UnitRow>(db.prepare('SELECT * FROM units WHERE id = ?').get(unitId));
  return mapUnitRow(updated!);
}

export function deleteUnit(db: DatabaseSync, unitId: number): void {
  const existing = toPlainRow<UnitRow>(db.prepare('SELECT * FROM units WHERE id = ?').get(unitId));
  if (!existing) {
    throw new AppError(404, 'Einheit nicht gefunden.');
  }

  const leaseCount = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM leases WHERE unit_id = ?').get(unitId)
  );
  if ((leaseCount?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Diese Einheit kann nicht gelöscht werden, da ihr noch Mietverträge zugeordnet sind.'
    );
  }

  const utilityStmtCount = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM utility_statements WHERE unit_id = ?').get(unitId)
  );
  if ((utilityStmtCount?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Diese Einheit kann nicht gelöscht werden, da für sie bereits Nebenkosten-Einzelabrechnungen vorliegen.'
    );
  }

  db.prepare('DELETE FROM units WHERE id = ?').run(unitId);
}
