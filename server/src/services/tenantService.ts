import type { DatabaseSync } from 'node:sqlite';
import type {
  CreateTenantInput,
  LeaseStatus,
  Tenant,
  TenantLeaseSummary,
  TenantRole,
  TenantWithLeases,
  UpdateTenantInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';
import { mapRentScheduleRow, pickEffectiveRentSchedule } from './unitService.js';

interface TenantRow {
  [key: string]: unknown;
  id: number;
  salutation: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  iban: string | null;
  bic: string | null;
  birth_date: string | null;
  previous_address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface TenantLeaseRow {
  [key: string]: unknown;
  tenant_id: number;
  lease_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  role: TenantRole;
  status: LeaseStatus;
  start_date: string;
  end_date: string | null;
}

function mapTenantRow(row: TenantRow): Tenant {
  return {
    id: row.id,
    salutation: row.salutation,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    mobile: row.mobile,
    iban: row.iban,
    bic: row.bic,
    birthDate: row.birth_date,
    previousAddress: row.previous_address,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function enrichTenants(db: DatabaseSync, tenantRows: TenantRow[]): TenantWithLeases[] {
  if (tenantRows.length === 0) return [];
  const ids = tenantRows.map((t) => t.id);
  const placeholders = ids.map(() => '?').join(',');

  const leaseRows = toPlainRows<TenantLeaseRow>(
    db
      .prepare(
        `SELECT lt.tenant_id, lt.lease_id, l.unit_id, u.code AS unit_code, u.name AS unit_name,
                lt.role, l.status, l.start_date, l.end_date
         FROM lease_tenants lt
         JOIN leases l ON l.id = lt.lease_id
         JOIN units u ON u.id = l.unit_id
         WHERE lt.tenant_id IN (${placeholders})
         ORDER BY l.start_date DESC`
      )
      .all(...ids)
  );

  const leaseIds = Array.from(new Set(leaseRows.map((r) => r.lease_id)));
  const rentByLease = new Map<number, number | null>();

  if (leaseIds.length > 0) {
    const lPlaceholders = leaseIds.map(() => '?').join(',');
    const scheduleRows = toPlainRows<{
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
    }>(
      db
        .prepare(`SELECT * FROM rent_schedules WHERE lease_id IN (${lPlaceholders}) ORDER BY valid_from ASC`)
        .all(...leaseIds)
    );

    const grouped = new Map<number, ReturnType<typeof mapRentScheduleRow>[]>();
    for (const sr of scheduleRows) {
      const arr = grouped.get(sr.lease_id) ?? [];
      arr.push(mapRentScheduleRow(sr));
      grouped.set(sr.lease_id, arr);
    }
    for (const [leaseId, list] of grouped.entries()) {
      rentByLease.set(leaseId, pickEffectiveRentSchedule(list)?.totalWarmRentCents ?? null);
    }
  }

  const leasesByTenant = new Map<number, TenantLeaseSummary[]>();
  for (const lr of leaseRows) {
    const list = leasesByTenant.get(lr.tenant_id) ?? [];
    list.push({
      leaseId: lr.lease_id,
      unitId: lr.unit_id,
      unitCode: lr.unit_code,
      unitName: lr.unit_name,
      role: lr.role,
      status: lr.status,
      startDate: lr.start_date,
      endDate: lr.end_date,
      currentWarmRentCents: rentByLease.get(lr.lease_id) ?? null,
    });
    leasesByTenant.set(lr.tenant_id, list);
  }

  return tenantRows.map((row) => {
    const base = mapTenantRow(row);
    const leases = leasesByTenant.get(base.id) ?? [];
    const activeUnitLabels = leases
      .filter((l) => l.status === 'active' || l.status === 'terminated')
      .map((l) => `${l.unitCode} (${l.unitName})`);

    return {
      ...base,
      fullName: `${base.firstName} ${base.lastName}`,
      activeUnitLabels,
      leases,
    };
  });
}

export function listTenants(db: DatabaseSync, search?: string): TenantWithLeases[] {
  let sql = 'SELECT * FROM tenants';
  const params: string[] = [];

  if (search && search.trim() !== '') {
    const q = `%${search.trim().toLowerCase()}%`;
    sql +=
      " WHERE LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? OR LOWER(COALESCE(phone, '')) LIKE ?";
    params.push(q, q, q, q);
  }

  sql += ' ORDER BY last_name ASC, first_name ASC';
  const rows = toPlainRows<TenantRow>(db.prepare(sql).all(...params));
  return enrichTenants(db, rows);
}

export function getTenantDetail(db: DatabaseSync, tenantId: number): TenantWithLeases {
  const row = toPlainRow<TenantRow>(db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId));
  if (!row) {
    throw new AppError(404, 'Mieter nicht gefunden.');
  }
  return enrichTenants(db, [row])[0];
}

export function createTenant(db: DatabaseSync, input: CreateTenantInput): TenantWithLeases {
  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);

  const res = db
    .prepare(
      `INSERT INTO tenants (
        salutation, first_name, last_name, email, phone, mobile,
        iban, bic, birth_date, previous_address, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    )
    .run(
      clean(input.salutation),
      input.firstName,
      input.lastName,
      clean(input.email),
      clean(input.phone),
      clean(input.mobile),
      clean(input.iban),
      clean(input.bic),
      input.birthDate ?? null,
      clean(input.previousAddress),
      clean(input.notes)
    );

  return getTenantDetail(db, Number(res.lastInsertRowid));
}

export function updateTenant(
  db: DatabaseSync,
  tenantId: number,
  input: UpdateTenantInput
): TenantWithLeases {
  const existing = toPlainRow<TenantRow>(
    db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId)
  );
  if (!existing) {
    throw new AppError(404, 'Mieter nicht gefunden.');
  }

  const clean = (v: string | null | undefined, fallback: string | null) =>
    v === undefined ? fallback : v === '' ? null : v;

  db.prepare(
    `UPDATE tenants
     SET salutation = ?,
         first_name = ?,
         last_name = ?,
         email = ?,
         phone = ?,
         mobile = ?,
         iban = ?,
         bic = ?,
         birth_date = ?,
         previous_address = ?,
         notes = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    clean(input.salutation, existing.salutation),
    input.firstName ?? existing.first_name,
    input.lastName ?? existing.last_name,
    clean(input.email, existing.email),
    clean(input.phone, existing.phone),
    clean(input.mobile, existing.mobile),
    clean(input.iban, existing.iban),
    clean(input.bic, existing.bic),
    input.birthDate === undefined ? existing.birth_date : input.birthDate,
    clean(input.previousAddress, existing.previous_address),
    clean(input.notes, existing.notes),
    tenantId
  );

  return getTenantDetail(db, tenantId);
}

export function deleteTenant(db: DatabaseSync, tenantId: number): void {
  const existing = toPlainRow<TenantRow>(
    db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId)
  );
  if (!existing) {
    throw new AppError(404, 'Mieter nicht gefunden.');
  }

  const ref = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM lease_tenants WHERE tenant_id = ?').get(tenantId)
  );
  if ((ref?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Dieser Mieter kann nicht gelöscht werden, da er noch einem Mietvertrag zugeordnet ist.'
    );
  }

  db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
}
