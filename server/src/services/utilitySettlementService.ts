import type { DatabaseSync } from 'node:sqlite';
import type {
  AllocationKey,
  CreateUtilityExternalCostInput,
  CreateUtilitySettlementInput,
  MeterType,
  PrefillExternalCostsInput,
  UnitStatus,
  UnitType,
  UpdateUtilityCostItemInput,
  UpdateUtilityExternalCostInput,
  UpdateUtilitySettlementInput,
  UpdateUtilityStatementInput,
  UtilityAdvanceBasis,
  UtilityExternalBookedSummary,
  UtilityExternalCost,
  UtilityOccupancySlicePreview,
  UtilitySettlementCostItem,
  UtilitySettlementDetail,
  UtilitySettlementStatus,
  UtilitySettlementSummary,
  UtilitySettlementWarning,
  UtilityStatementDetail,
  UtilityStatementLine,
  UtilityStatementLineType,
} from '@hausverwaltung/shared';
import { addDaysIso, formatDateDe } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { uploadDocument } from './documentService.js';
import { generateUtilityStatementPdfBuffer } from './utilitySettlementPdfService.js';

interface SettlementRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  title: string;
  billing_year: number;
  period_start: string;
  period_end: string;
  settlement_date: string;
  payment_due_date: string;
  advance_basis: UtilityAdvanceBasis;
  status: UtilitySettlementStatus;
  notes: string | null;
  calculated_at: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CostItemJoinedRow {
  [key: string]: unknown;
  id: number;
  settlement_id: number;
  cost_category_id: number;
  cost_category_code: string;
  cost_category_name: string;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  label: string;
  betrkv_paragraph: string | null;
  allocation_key: AllocationKey;
  total_amount_cents: number;
  source_expense_ids: string;
  included: number;
  notes: string | null;
  sort_order: number;
}

interface ExternalCostJoinedRow {
  [key: string]: unknown;
  id: number;
  settlement_id: number;
  cost_category_id: number;
  cost_category_code: string;
  cost_category_name: string;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  lease_id: number | null;
  provider_name: string | null;
  consumption_value: number | null;
  consumption_unit: string | null;
  base_cost_cents: number;
  consumption_cost_cents: number;
  total_cost_cents: number;
  notes: string | null;
}

interface StatementJoinedRow {
  [key: string]: unknown;
  id: number;
  settlement_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  lease_id: number | null;
  is_vacancy: number;
  recipient_name: string;
  period_start: string;
  period_end: string;
  occupancy_days: number;
  total_period_days: number;
  unit_area_sqm: number;
  person_count: number;
  operating_cost_cents: number;
  heating_cost_cents: number;
  total_cost_cents: number;
  operating_advance_cents: number;
  heating_advance_cents: number;
  advance_adjustment_cents: number;
  total_advance_cents: number;
  balance_cents: number;
  document_id: number | null;
  notes: string | null;
}

interface StatementLineRow {
  [key: string]: unknown;
  id: number;
  statement_id: number;
  cost_category_id: number | null;
  line_type: UtilityStatementLineType;
  label: string;
  betrkv_paragraph: string | null;
  allocation_key: AllocationKey;
  total_cost_cents: number;
  total_basis_label: string;
  unit_share_label: string;
  share_ratio: number;
  allocated_cents: number;
  sort_order: number;
}

interface ParticipatingUnitRow {
  [key: string]: unknown;
  id: number;
  code: string;
  name: string;
  unit_type: UnitType;
  area_sqm: number;
  status: UnitStatus;
  sort_order: number;
}

interface LeaseOverlapRow {
  [key: string]: unknown;
  id: number;
  unit_id: number;
  start_date: string;
  end_date: string | null;
  person_count: number;
  status: string;
}

interface ExpenseForSyncRow {
  [key: string]: unknown;
  id: number;
  cost_category_id: number;
  cost_category_name: string;
  betrkv_paragraph: string | null;
  sort_order: number;
  unit_id: number | null;
  service_period_start: string;
  service_period_end: string;
  amount_cents: number;
  allocation_key: AllocationKey;
}

interface RentScheduleRow {
  [key: string]: unknown;
  valid_from: string;
  operating_cost_advance_cents: number;
  heating_advance_cents: number;
}

interface RentChargePaidRow {
  [key: string]: unknown;
  billing_month: string;
  operating_cost_advance_cents: number;
  heating_advance_cents: number;
  total_due_cents: number;
  paid_cents: number;
}

interface OccupancySlice {
  unitId: number;
  unitCode: string;
  unitName: string;
  unitAreaSqm: number;
  leaseId: number | null;
  isVacancy: boolean;
  recipientName: string;
  primaryTenantId: number | null;
  periodStart: string;
  periodEnd: string;
  occupancyDays: number;
  totalPeriodDays: number;
  personCount: number;
}

// =============================================================================
// Reine Datums- & Verteilungs-Hilfsfunktionen
// =============================================================================

export function daysBetweenInclusive(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.floor((e - s) / 86_400_000) + 1);
}

function minIso(a: string, b: string): string {
  return a <= b ? a : b;
}

function maxIso(a: string, b: string): string {
  return a >= b ? a : b;
}

export function overlapInterval(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): { start: string; end: string; days: number } | null {
  const start = maxIso(aStart, bStart);
  const end = minIso(aEnd, bEnd);
  if (end < start) return null;
  return { start, end, days: daysBetweenInclusive(start, end) };
}

/**
 * Verteilt einen Cent-Betrag exakt nach Gewichten (Hamilton / Largest-Remainder-Verfahren),
 * sodass die Summe aller verteilten Cent exakt totalCents entspricht.
 */
export function distributeCents(totalCents: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
  if (totalWeight <= 0 || totalCents === 0) {
    return weights.map(() => 0);
  }

  const sign = totalCents < 0 ? -1 : 1;
  const absTotal = Math.abs(totalCents);

  const shares = weights.map((w, idx) => {
    const safeW = w > 0 ? w : 0;
    const exact = (absTotal * safeW) / totalWeight;
    const floored = Math.floor(exact);
    return {
      idx,
      floored,
      remainder: exact - floored,
      weight: safeW,
    };
  });

  let remaining = absTotal - shares.reduce((sum, s) => sum + s.floored, 0);
  const sortedForRemainder = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.idx - b.idx;
  });

  for (let i = 0; i < remaining; i++) {
    sortedForRemainder[i % sortedForRemainder.length].floored += 1;
  }

  const result = new Array<number>(weights.length).fill(0);
  for (const s of shares) {
    result[s.idx] = sign * s.floored;
  }
  return result;
}

function formatNumberDe(val: number, maxDigits = 2): string {
  return new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(val);
}

// =============================================================================
// Interne Lade- & Mapping-Funktionen
// =============================================================================

function getSettlementRowOrThrow(db: DatabaseSync, id: number): SettlementRow {
  const row = toPlainRow<SettlementRow>(
    db.prepare('SELECT * FROM utility_settlements WHERE id = ?').get(id)
  );
  if (!row) {
    throw new AppError(404, 'Nebenkostenabrechnung nicht gefunden.');
  }
  return row;
}

function assertMutableSettlement(row: SettlementRow): void {
  if (row.status === 'finalized') {
    throw new AppError(
      409,
      'Diese Nebenkostenabrechnung ist bereits abgeschlossen. Bitte öffnen Sie sie zuerst wieder.'
    );
  }
}

function loadLeaseTenantsMap(
  db: DatabaseSync,
  leaseIds: number[]
): Map<number, Array<{ tenantId: number; fullName: string }>> {
  const map = new Map<number, Array<{ tenantId: number; fullName: string }>>();
  if (leaseIds.length === 0) return map;

  const placeholders = leaseIds.map(() => '?').join(', ');
  const rows = toPlainRows<{
    lease_id: number;
    tenant_id: number;
    first_name: string;
    last_name: string;
  }>(
    db
      .prepare(
        `SELECT lt.lease_id, lt.tenant_id, t.first_name, t.last_name
         FROM lease_tenants lt
         JOIN tenants t ON t.id = lt.tenant_id
         WHERE lt.lease_id IN (${placeholders})
         ORDER BY CASE lt.role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END, t.last_name ASC`
      )
      .all(...leaseIds)
  );

  for (const r of rows) {
    const list = map.get(r.lease_id) ?? [];
    list.push({
      tenantId: r.tenant_id,
      fullName: `${r.first_name} ${r.last_name}`.trim(),
    });
    map.set(r.lease_id, list);
  }
  return map;
}

function getParticipatingUnits(db: DatabaseSync): ParticipatingUnitRow[] {
  return toPlainRows<ParticipatingUnitRow>(
    db
      .prepare(
        `SELECT id, code, name, unit_type, area_sqm, status, sort_order
         FROM units
         WHERE unit_type IN ('apartment', 'commercial')
         ORDER BY sort_order ASC, code ASC`
      )
      .all()
  );
}

function getUnitsByIds(db: DatabaseSync, unitIds: number[]): ParticipatingUnitRow[] {
  if (unitIds.length === 0) return [];
  const placeholders = unitIds.map(() => '?').join(', ');
  return toPlainRows<ParticipatingUnitRow>(
    db
      .prepare(
        `SELECT id, code, name, unit_type, area_sqm, status, sort_order
         FROM units
         WHERE id IN (${placeholders})
         ORDER BY sort_order ASC, code ASC`
      )
      .all(...unitIds)
  );
}

function collectDirectOnlyUnits(
  db: DatabaseSync,
  participatingUnits: ParticipatingUnitRow[],
  costItems: Array<{ included: boolean; totalAmountCents: number; unitId: number | null }>,
  externalCosts: Array<{ totalCostCents: number; unitId: number }>
): ParticipatingUnitRow[] {
  const participatingIds = new Set(participatingUnits.map((u) => u.id));
  const extraIds = new Set<number>();

  for (const item of costItems) {
    if (
      item.included &&
      item.totalAmountCents !== 0 &&
      item.unitId !== null &&
      !participatingIds.has(item.unitId)
    ) {
      extraIds.add(item.unitId);
    }
  }
  for (const ext of externalCosts) {
    if (ext.totalCostCents !== 0 && !participatingIds.has(ext.unitId)) {
      extraIds.add(ext.unitId);
    }
  }

  return getUnitsByIds(db, Array.from(extraIds));
}

function buildOccupancySlicesForUnits(
  db: DatabaseSync,
  units: ParticipatingUnitRow[],
  periodStart: string,
  periodEnd: string
): OccupancySlice[] {
  if (units.length === 0) return [];

  const totalPeriodDays = daysBetweenInclusive(periodStart, periodEnd);
  const unitIds = units.map((u) => u.id);
  const unitPlaceholders = unitIds.map(() => '?').join(', ');

  const leaseRows = toPlainRows<LeaseOverlapRow>(
    db
      .prepare(
        `SELECT id, unit_id, start_date, end_date, person_count, status
         FROM leases
         WHERE unit_id IN (${unitPlaceholders})
           AND status != 'draft'
           AND start_date <= ?
           AND (end_date IS NULL OR end_date >= ?)
         ORDER BY start_date ASC, id ASC`
      )
      .all(...unitIds, periodEnd, periodStart)
  );

  const leasesByUnit = new Map<number, LeaseOverlapRow[]>();
  for (const l of leaseRows) {
    const list = leasesByUnit.get(l.unit_id) ?? [];
    list.push(l);
    leasesByUnit.set(l.unit_id, list);
  }

  const leaseTenantsMap = loadLeaseTenantsMap(
    db,
    leaseRows.map((l) => l.id)
  );

  const slices: OccupancySlice[] = [];

  for (const unit of units) {
    const unitLeases = leasesByUnit.get(unit.id) ?? [];
    let cursor = periodStart;

    for (const lease of unitLeases) {
      const clampedStart = maxIso(lease.start_date, cursor);
      const clampedEnd = minIso(lease.end_date ?? periodEnd, periodEnd);
      if (clampedEnd < clampedStart) {
        continue;
      }

      if (clampedStart > cursor) {
        const gapEnd = addDaysIso(clampedStart, -1);
        slices.push({
          unitId: unit.id,
          unitCode: unit.code,
          unitName: unit.name,
          unitAreaSqm: unit.area_sqm,
          leaseId: null,
          isVacancy: true,
          recipientName: 'Leerstand (Vermieteranteil)',
          primaryTenantId: null,
          periodStart: cursor,
          periodEnd: gapEnd,
          occupancyDays: daysBetweenInclusive(cursor, gapEnd),
          totalPeriodDays,
          personCount: 1,
        });
      }

      const tenants = leaseTenantsMap.get(lease.id) ?? [];
      const recipientName =
        tenants.length > 0 ? tenants.map((t) => t.fullName).join(' & ') : `Mieter (${unit.code})`;

      slices.push({
        unitId: unit.id,
        unitCode: unit.code,
        unitName: unit.name,
        unitAreaSqm: unit.area_sqm,
        leaseId: lease.id,
        isVacancy: false,
        recipientName,
        primaryTenantId: tenants[0]?.tenantId ?? null,
        periodStart: clampedStart,
        periodEnd: clampedEnd,
        occupancyDays: daysBetweenInclusive(clampedStart, clampedEnd),
        totalPeriodDays,
        personCount: Math.max(1, lease.person_count),
      });

      cursor = addDaysIso(clampedEnd, 1);
    }

    if (cursor <= periodEnd) {
      const isOwnerOccupied = unit.status === 'owner_occupied' && unitLeases.length === 0;
      slices.push({
        unitId: unit.id,
        unitCode: unit.code,
        unitName: unit.name,
        unitAreaSqm: unit.area_sqm,
        leaseId: null,
        isVacancy: true,
        recipientName: isOwnerOccupied
          ? 'Eigennutzung (Vermieteranteil)'
          : 'Leerstand (Vermieteranteil)',
        primaryTenantId: null,
        periodStart: cursor,
        periodEnd,
        occupancyDays: daysBetweenInclusive(cursor, periodEnd),
        totalPeriodDays,
        personCount: 1,
      });
    }
  }

  return slices;
}

function getExternalBookedSummary(
  db: DatabaseSync,
  settlementId: number,
  periodStart: string,
  periodEnd: string
): UtilityExternalBookedSummary {
  const expenses = toPlainRows<{
    amount_cents: number;
    service_period_start: string;
    service_period_end: string;
  }>(
    db
      .prepare(
        `SELECT amount_cents, service_period_start, service_period_end
         FROM expenses
         WHERE is_allocatable = 1
           AND allocation_key = 'direct_external'
           AND service_period_start <= ?
           AND service_period_end >= ?`
      )
      .all(periodEnd, periodStart)
  );

  let totalBookedCents = 0;
  for (const exp of expenses) {
    const ov = overlapInterval(
      exp.service_period_start,
      exp.service_period_end,
      periodStart,
      periodEnd
    );
    if (!ov) continue;
    const totalDays = daysBetweenInclusive(exp.service_period_start, exp.service_period_end);
    totalBookedCents +=
      totalDays > 0 ? Math.round((exp.amount_cents * ov.days) / totalDays) : exp.amount_cents;
  }

  const enteredRow = toPlainRow<{ total_entered_cents: number }>(
    db
      .prepare(
        'SELECT COALESCE(SUM(total_cost_cents), 0) AS total_entered_cents FROM utility_external_costs WHERE settlement_id = ?'
      )
      .get(settlementId)
  );
  const totalEnteredCents = enteredRow?.total_entered_cents ?? 0;

  return {
    totalBookedCents,
    totalEnteredCents,
    differenceCents: totalEnteredCents - totalBookedCents,
    expenseCount: expenses.length,
  };
}

function buildSettlementSummary(
  db: DatabaseSync,
  row: SettlementRow
): UtilitySettlementSummary {
  const costItemRow = toPlainRow<{ total_operating_cents: number }>(
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN included = 1 THEN total_amount_cents ELSE 0 END), 0) AS total_operating_cents
         FROM utility_settlement_cost_items
         WHERE settlement_id = ?`
      )
      .get(row.id)
  );

  const extRow = toPlainRow<{ total_external_cents: number }>(
    db
      .prepare(
        `SELECT COALESCE(SUM(total_cost_cents), 0) AS total_external_cents
         FROM utility_external_costs
         WHERE settlement_id = ?`
      )
      .get(row.id)
  );

  const stmtAgg = toPlainRow<{
    stmt_count: number;
    tenant_count: number;
    vacancy_count: number;
    tenant_share_cents: number;
    vacancy_share_cents: number;
    total_advance_cents: number;
    total_balance_cents: number;
  }>(
    db
      .prepare(
        `SELECT COUNT(*) AS stmt_count,
                COALESCE(SUM(CASE WHEN is_vacancy = 0 THEN 1 ELSE 0 END), 0) AS tenant_count,
                COALESCE(SUM(CASE WHEN is_vacancy = 1 THEN 1 ELSE 0 END), 0) AS vacancy_count,
                COALESCE(SUM(CASE WHEN is_vacancy = 0 THEN total_cost_cents ELSE 0 END), 0) AS tenant_share_cents,
                COALESCE(SUM(CASE WHEN is_vacancy = 1 THEN total_cost_cents ELSE 0 END), 0) AS vacancy_share_cents,
                COALESCE(SUM(total_advance_cents), 0) AS total_advance_cents,
                COALESCE(SUM(CASE WHEN is_vacancy = 0 THEN balance_cents ELSE 0 END), 0) AS total_balance_cents
         FROM utility_statements
         WHERE settlement_id = ?`
      )
      .get(row.id)
  );

  const totalOperatingCostCents = costItemRow?.total_operating_cents ?? 0;
  const totalExternalCostCents = extRow?.total_external_cents ?? 0;

  return {
    id: row.id,
    propertyId: row.property_id,
    title: row.title,
    billingYear: row.billing_year,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    totalPeriodDays: daysBetweenInclusive(row.period_start, row.period_end),
    settlementDate: row.settlement_date,
    paymentDueDate: row.payment_due_date,
    advanceBasis: row.advance_basis,
    status: row.status,
    notes: row.notes,
    calculatedAt: row.calculated_at,
    finalizedAt: row.finalized_at,
    totalOperatingCostCents,
    totalExternalCostCents,
    totalCostCents: totalOperatingCostCents + totalExternalCostCents,
    tenantShareCents: stmtAgg?.tenant_share_cents ?? 0,
    vacancyShareCents: stmtAgg?.vacancy_share_cents ?? 0,
    totalAdvanceCents: stmtAgg?.total_advance_cents ?? 0,
    totalBalanceCents: stmtAgg?.total_balance_cents ?? 0,
    statementCount: stmtAgg?.stmt_count ?? 0,
    tenantStatementCount: stmtAgg?.tenant_count ?? 0,
    vacancyStatementCount: stmtAgg?.vacancy_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCostItemRow(row: CostItemJoinedRow): UtilitySettlementCostItem {
  let sourceExpenseIds: number[] = [];
  try {
    const parsed = JSON.parse(row.source_expense_ids);
    if (Array.isArray(parsed)) {
      sourceExpenseIds = parsed.filter((x): x is number => typeof x === 'number');
    }
  } catch {
    sourceExpenseIds = [];
  }

  return {
    id: row.id,
    settlementId: row.settlement_id,
    costCategoryId: row.cost_category_id,
    costCategoryCode: row.cost_category_code,
    costCategoryName: row.cost_category_name,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    label: row.label,
    betrkvParagraph: row.betrkv_paragraph,
    allocationKey: row.allocation_key,
    totalAmountCents: row.total_amount_cents,
    sourceExpenseIds,
    included: row.included === 1,
    notes: row.notes,
    sortOrder: row.sort_order,
  };
}

function resolveMeterTypeForCategoryCode(code: string): MeterType | null {
  switch (code) {
    case 'wasserversorgung':
    case 'entwaesserung':
      return 'cold_water';
    case 'warmwasser':
      return 'hot_water';
    case 'heizkosten':
    case 'verbundene_heizung_ww':
      return 'heating';
    case 'beleuchtung':
      return 'electricity';
    default:
      return null;
  }
}

function computeConsumptionByUnit(
  db: DatabaseSync,
  units: ParticipatingUnitRow[],
  meterType: MeterType | null,
  periodStart: string,
  periodEnd: string
): { byUnit: Map<number, number>; totalConsumption: number; measurementUnit: string } {
  const byUnit = new Map<number, number>();
  for (const u of units) byUnit.set(u.id, 0);
  if (!meterType || units.length === 0) {
    return { byUnit, totalConsumption: 0, measurementUnit: 'Einheit' };
  }

  const unitIds = units.map((u) => u.id);
  const placeholders = unitIds.map(() => '?').join(', ');
  const meters = toPlainRows<{
    id: number;
    unit_id: number;
    measurement_unit: string;
  }>(
    db
      .prepare(
        `SELECT id, unit_id, measurement_unit
         FROM meters
         WHERE unit_id IN (${placeholders})
           AND meter_type = ?`
      )
      .all(...unitIds, meterType)
  );

  if (meters.length === 0) {
    return { byUnit, totalConsumption: 0, measurementUnit: 'Einheit' };
  }

  const measurementUnit = meters[0].measurement_unit;
  const meterIds = meters.map((m) => m.id);
  const meterPlaceholders = meterIds.map(() => '?').join(', ');

  const readingRows = toPlainRows<{
    meter_id: number;
    reading_date: string;
    reading_value: number;
    reading_type: string;
  }>(
    db
      .prepare(
        `SELECT meter_id, reading_date, reading_value, reading_type
         FROM meter_readings
         WHERE meter_id IN (${meterPlaceholders})
           AND reading_date <= ?
         ORDER BY reading_date ASC, id ASC`
      )
      .all(...meterIds, periodEnd)
  );

  const readingsByMeter = new Map<number, typeof readingRows>();
  for (const r of readingRows) {
    const list = readingsByMeter.get(r.meter_id) ?? [];
    list.push(r);
    readingsByMeter.set(r.meter_id, list);
  }

  let totalConsumption = 0;

  for (const meter of meters) {
    const mReadings = readingsByMeter.get(meter.id) ?? [];
    if (mReadings.length < 2) continue;

    // Referenzstand: letzter Stand <= periodStart (oder frühester Stand im Zeitraum)
    let startIdx = -1;
    for (let i = 0; i < mReadings.length; i++) {
      if (mReadings[i].reading_date <= periodStart) {
        startIdx = i;
      }
    }
    if (startIdx === -1) {
      startIdx = mReadings.findIndex(
        (r) => r.reading_date >= periodStart && r.reading_date <= periodEnd
      );
    }
    if (startIdx === -1 || startIdx >= mReadings.length - 1) {
      continue;
    }
    if (mReadings[mReadings.length - 1].reading_date <= mReadings[startIdx].reading_date) {
      continue;
    }

    let meterConsumption = 0;
    for (let i = startIdx + 1; i < mReadings.length; i++) {
      const prev = mReadings[i - 1];
      const cur = mReadings[i];
      const isResetBoundary =
        cur.reading_type === 'initial' ||
        prev.reading_type === 'final' ||
        (cur.reading_type === 'meter_change' &&
          (cur.reading_value < prev.reading_value || prev.reading_type === 'meter_change'));
      if (isResetBoundary) {
        continue;
      }
      const delta = cur.reading_value - prev.reading_value;
      if (delta > 0) {
        meterConsumption += delta;
      }
    }

    const diff = Math.round(meterConsumption * 1000) / 1000;
    byUnit.set(meter.unit_id, (byUnit.get(meter.unit_id) ?? 0) + diff);
    totalConsumption += diff;
  }

  return {
    byUnit,
    totalConsumption: Math.round(totalConsumption * 1000) / 1000,
    measurementUnit,
  };
}

function iterateMonthsInRange(
  startIso: string,
  endIso: string
): Array<{ billingMonth: string; monthStart: string; monthEnd: string; daysInMonth: number }> {
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  const result: Array<{
    billingMonth: string;
    monthStart: string;
    monthEnd: string;
    daysInMonth: number;
  }> = [];

  let year = sy;
  let month = sm;
  while (year < ey || (year === ey && month <= em)) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mmStr = String(month).padStart(2, '0');
    const billingMonth = `${year}-${mmStr}`;
    result.push({
      billingMonth,
      monthStart: `${billingMonth}-01`,
      monthEnd: `${billingMonth}-${String(daysInMonth).padStart(2, '0')}`,
      daysInMonth,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return result;
}

function computeLeaseAdvances(
  db: DatabaseSync,
  leaseId: number,
  sliceStart: string,
  sliceEnd: string,
  basis: UtilityAdvanceBasis
): { operatingAdvanceCents: number; heatingAdvanceCents: number } {
  const months = iterateMonthsInRange(sliceStart, sliceEnd);
  let operatingAdvanceCents = 0;
  let heatingAdvanceCents = 0;

  if (basis === 'scheduled') {
    const schedules = toPlainRows<RentScheduleRow>(
      db
        .prepare(
          `SELECT valid_from, operating_cost_advance_cents, heating_advance_cents
           FROM rent_schedules
           WHERE lease_id = ?
           ORDER BY valid_from ASC, id ASC`
        )
        .all(leaseId)
    );

    if (schedules.length === 0) {
      return { operatingAdvanceCents: 0, heatingAdvanceCents: 0 };
    }

    // Bei gleichem valid_from gewinnt der letzte Eintrag (ORDER BY valid_from ASC, id ASC)
    const dedupedSchedules: RentScheduleRow[] = [];
    for (const s of schedules) {
      if (
        dedupedSchedules.length > 0 &&
        dedupedSchedules[dedupedSchedules.length - 1].valid_from === s.valid_from
      ) {
        dedupedSchedules[dedupedSchedules.length - 1] = s;
      } else {
        dedupedSchedules.push(s);
      }
    }

    for (const m of months) {
      const monthSliceOv = overlapInterval(sliceStart, sliceEnd, m.monthStart, m.monthEnd);
      if (!monthSliceOv) continue;

      let monthOpWeighted = 0;
      let monthHeatWeighted = 0;

      for (let i = 0; i < dedupedSchedules.length; i++) {
        const s = dedupedSchedules[i];
        if (s.valid_from > monthSliceOv.end) break;
        const segEnd =
          i + 1 < dedupedSchedules.length
            ? addDaysIso(dedupedSchedules[i + 1].valid_from, -1)
            : monthSliceOv.end;
        const segOv = overlapInterval(monthSliceOv.start, monthSliceOv.end, s.valid_from, segEnd);
        if (!segOv) continue;

        monthOpWeighted += s.operating_cost_advance_cents * segOv.days;
        monthHeatWeighted += s.heating_advance_cents * segOv.days;
      }

      operatingAdvanceCents += Math.round(monthOpWeighted / m.daysInMonth);
      heatingAdvanceCents += Math.round(monthHeatWeighted / m.daysInMonth);
    }
    return { operatingAdvanceCents, heatingAdvanceCents };
  }

  // basis === 'paid'
  const billingMonths = months.map((m) => m.billingMonth);
  if (billingMonths.length === 0) {
    return { operatingAdvanceCents: 0, heatingAdvanceCents: 0 };
  }

  const placeholders = billingMonths.map(() => '?').join(', ');
  const chargeRows = toPlainRows<RentChargePaidRow>(
    db
      .prepare(
        `SELECT rc.billing_month,
                rc.operating_cost_advance_cents,
                rc.heating_advance_cents,
                rc.total_due_cents,
                COALESCE(SUM(pa.amount_cents), 0) AS paid_cents
         FROM rent_charges rc
         LEFT JOIN payment_allocations pa ON pa.rent_charge_id = rc.id
         WHERE rc.lease_id = ?
           AND rc.billing_month IN (${placeholders})
         GROUP BY rc.id`
      )
      .all(leaseId, ...billingMonths)
  );

  const chargeByMonth = new Map<string, RentChargePaidRow>();
  for (const cr of chargeRows) {
    chargeByMonth.set(cr.billing_month, cr);
  }

  const leaseBounds = toPlainRow<{ start_date: string; end_date: string | null }>(
    db.prepare('SELECT start_date, end_date FROM leases WHERE id = ?').get(leaseId)
  );

  for (const m of months) {
    const cr = chargeByMonth.get(m.billingMonth);
    if (!cr || cr.total_due_cents <= 0 || cr.paid_cents <= 0) continue;

    const ov = overlapInterval(sliceStart, sliceEnd, m.monthStart, m.monthEnd);
    if (!ov) continue;

    const leaseMonthOv = leaseBounds
      ? overlapInterval(
          leaseBounds.start_date,
          leaseBounds.end_date ?? m.monthEnd,
          m.monthStart,
          m.monthEnd
        )
      : null;
    const chargeDays = leaseMonthOv ? leaseMonthOv.days : m.daysInMonth;
    const paidRatio = Math.min(1, cr.paid_cents / cr.total_due_cents);
    const timeRatio = Math.min(1, ov.days / chargeDays);
    operatingAdvanceCents += Math.round(cr.operating_cost_advance_cents * paidRatio * timeRatio);
    heatingAdvanceCents += Math.round(cr.heating_advance_cents * paidRatio * timeRatio);
  }

  return { operatingAdvanceCents, heatingAdvanceCents };
}

function buildWarnings(
  db: DatabaseSync,
  settlement: SettlementRow,
  costItems: UtilitySettlementCostItem[],
  externalCosts: UtilityExternalCost[],
  externalBookedSummary: UtilityExternalBookedSummary,
  units: ParticipatingUnitRow[],
  slices: OccupancySlice[]
): UtilitySettlementWarning[] {
  const warnings: UtilitySettlementWarning[] = [];

  if (units.length === 0) {
    warnings.push({
      code: 'no_units',
      severity: 'warning',
      message: 'Es sind keine Wohn- oder Gewerbeeinheiten vorhanden.',
    });
    return warnings;
  }

  const zeroAreaUnits = units.filter((u) => u.area_sqm <= 0);
  if (zeroAreaUnits.length > 0) {
    warnings.push({
      code: 'zero_area_units',
      severity: 'warning',
      message: `Bei ${zeroAreaUnits.length} Einheit(en) (${zeroAreaUnits.map((u) => u.code).join(', ')}) ist keine Wohnfläche > 0 m² hinterlegt.`,
    });
  }

  const missingUnitExt = units.filter(
    (u) => !externalCosts.some((ec) => ec.unitId === u.id)
  );
  if (externalCosts.length > 0 && missingUnitExt.length > 0) {
    warnings.push({
      code: 'missing_external_units',
      severity: 'warning',
      message: `Für ${missingUnitExt.length} Einheit(en) (${missingUnitExt.map((u) => u.code).join(', ')}) wurden noch keine externen Heiz-/Warmwasserkosten erfasst.`,
    });
  }

  if (
    externalBookedSummary.totalBookedCents > 0 &&
    Math.abs(externalBookedSummary.differenceCents) > 5
  ) {
    warnings.push({
      code: 'external_mismatch',
      severity: 'info',
      message: `Die Summe der erfassten Messdienstleister-Einzelbeträge weicht um ${formatNumberDe(Math.abs(externalBookedSummary.differenceCents) / 100)} € von den gebuchten Ausgaben ab.`,
    });
  }

  for (const item of costItems) {
    if (!item.included || item.totalAmountCents === 0) continue;
    if (item.allocationKey === 'consumption' && item.unitId === null) {
      const meterType = resolveMeterTypeForCategoryCode(item.costCategoryCode);
      const { totalConsumption } = computeConsumptionByUnit(
        db,
        units,
        meterType,
        settlement.period_start,
        settlement.period_end
      );
      if (totalConsumption <= 0) {
        warnings.push({
          code: `consumption_fallback_${item.id}`,
          severity: 'warning',
          message: `Für „${item.label}“ (Verbrauch) liegen keine auswertbaren Zählerdifferenzen im Zeitraum vor – automatischer Fallback auf Wohnfläche (m²).`,
        });
      }
    }
  }

  const vacancySlices = slices.filter((s) => s.isVacancy);
  if (vacancySlices.length > 0) {
    const totalVacancyDays = vacancySlices.reduce((sum, s) => sum + s.occupancyDays, 0);
    warnings.push({
      code: 'vacancy_present',
      severity: 'info',
      message: `Im Abrechnungszeitraum gibt es ${vacancySlices.length} Leerstands-/Eigennutzungs-Zeitraum/Zeiträume (${totalVacancyDays} Tage gesamt), deren Kostenanteil dem Vermieter zugeordnet wird.`,
    });
  }

  return warnings;
}

// =============================================================================
// Öffentliche Service-Funktionen
// =============================================================================

export function listUtilitySettlements(db: DatabaseSync): UtilitySettlementSummary[] {
  const rows = toPlainRows<SettlementRow>(
    db
      .prepare('SELECT * FROM utility_settlements ORDER BY billing_year DESC, id DESC')
      .all()
  );
  return rows.map((r) => buildSettlementSummary(db, r));
}

export function getUtilitySettlementById(
  db: DatabaseSync,
  id: number
): UtilitySettlementDetail {
  const row = getSettlementRowOrThrow(db, id);
  const summary = buildSettlementSummary(db, row);

  const costItemRows = toPlainRows<CostItemJoinedRow>(
    db
      .prepare(
        `SELECT ci.*,
                cc.code AS cost_category_code,
                cc.name AS cost_category_name,
                u.code AS unit_code,
                u.name AS unit_name
         FROM utility_settlement_cost_items ci
         JOIN cost_categories cc ON cc.id = ci.cost_category_id
         LEFT JOIN units u ON u.id = ci.unit_id
         WHERE ci.settlement_id = ?
         ORDER BY ci.sort_order ASC, ci.id ASC`
      )
      .all(id)
  );
  const costItems = costItemRows.map(mapCostItemRow);

  const extRows = toPlainRows<ExternalCostJoinedRow>(
    db
      .prepare(
        `SELECT ec.*,
                cc.code AS cost_category_code,
                cc.name AS cost_category_name,
                u.code AS unit_code,
                u.name AS unit_name
         FROM utility_external_costs ec
         JOIN cost_categories cc ON cc.id = ec.cost_category_id
         JOIN units u ON u.id = ec.unit_id
         WHERE ec.settlement_id = ?
         ORDER BY u.sort_order ASC, u.code ASC, ec.id ASC`
      )
      .all(id)
  );

  const extLeaseIds = Array.from(
    new Set(extRows.map((e) => e.lease_id).filter((lid): lid is number => lid !== null))
  );
  const extTenantMap = loadLeaseTenantsMap(db, extLeaseIds);

  const externalCosts: UtilityExternalCost[] = extRows.map((r) => ({
    id: r.id,
    settlementId: r.settlement_id,
    costCategoryId: r.cost_category_id,
    costCategoryCode: r.cost_category_code,
    costCategoryName: r.cost_category_name,
    unitId: r.unit_id,
    unitCode: r.unit_code,
    unitName: r.unit_name,
    leaseId: r.lease_id,
    leaseTenantNames: r.lease_id ? (extTenantMap.get(r.lease_id) ?? []).map((t) => t.fullName) : [],
    providerName: r.provider_name,
    consumptionValue: r.consumption_value,
    consumptionUnit: r.consumption_unit,
    baseCostCents: r.base_cost_cents,
    consumptionCostCents: r.consumption_cost_cents,
    totalCostCents: r.total_cost_cents,
    notes: r.notes,
  }));

  const participatingUnits = getParticipatingUnits(db);
  const extraDirectUnits = collectDirectOnlyUnits(db, participatingUnits, costItems, externalCosts);
  const slices = [
    ...buildOccupancySlicesForUnits(db, participatingUnits, row.period_start, row.period_end),
    ...buildOccupancySlicesForUnits(db, extraDirectUnits, row.period_start, row.period_end),
  ];
  const occupancyPreview: UtilityOccupancySlicePreview[] = slices.map((s) => ({
    unitId: s.unitId,
    unitCode: s.unitCode,
    unitName: s.unitName,
    unitAreaSqm: s.unitAreaSqm,
    leaseId: s.leaseId,
    isVacancy: s.isVacancy,
    label: s.recipientName,
    periodStart: s.periodStart,
    periodEnd: s.periodEnd,
    occupancyDays: s.occupancyDays,
    totalPeriodDays: s.totalPeriodDays,
    personCount: s.personCount,
  }));

  const stmtRows = toPlainRows<StatementJoinedRow>(
    db
      .prepare(
        `SELECT st.*, u.code AS unit_code, u.name AS unit_name
         FROM utility_statements st
         JOIN units u ON u.id = st.unit_id
         WHERE st.settlement_id = ?
         ORDER BY u.sort_order ASC, u.code ASC, st.period_start ASC, st.id ASC`
      )
      .all(id)
  );

  const stmtIds = stmtRows.map((s) => s.id);
  const linesByStmt = new Map<number, UtilityStatementLine[]>();
  if (stmtIds.length > 0) {
    const placeholders = stmtIds.map(() => '?').join(', ');
    const lineRows = toPlainRows<StatementLineRow>(
      db
        .prepare(
          `SELECT * FROM utility_statement_lines
           WHERE statement_id IN (${placeholders})
           ORDER BY sort_order ASC, id ASC`
        )
        .all(...stmtIds)
    );
    for (const lr of lineRows) {
      const list = linesByStmt.get(lr.statement_id) ?? [];
      list.push({
        id: lr.id,
        statementId: lr.statement_id,
        costCategoryId: lr.cost_category_id,
        lineType: lr.line_type,
        label: lr.label,
        betrkvParagraph: lr.betrkv_paragraph,
        allocationKey: lr.allocation_key,
        totalCostCents: lr.total_cost_cents,
        totalBasisLabel: lr.total_basis_label,
        unitShareLabel: lr.unit_share_label,
        shareRatio: lr.share_ratio,
        allocatedCents: lr.allocated_cents,
        sortOrder: lr.sort_order,
      });
      linesByStmt.set(lr.statement_id, list);
    }
  }

  const statements: UtilityStatementDetail[] = stmtRows.map((s) => ({
    id: s.id,
    settlementId: s.settlement_id,
    unitId: s.unit_id,
    unitCode: s.unit_code,
    unitName: s.unit_name,
    leaseId: s.lease_id,
    isVacancy: s.is_vacancy === 1,
    recipientName: s.recipient_name,
    periodStart: s.period_start,
    periodEnd: s.period_end,
    occupancyDays: s.occupancy_days,
    totalPeriodDays: s.total_period_days,
    unitAreaSqm: s.unit_area_sqm,
    personCount: s.person_count,
    operatingCostCents: s.operating_cost_cents,
    heatingCostCents: s.heating_cost_cents,
    totalCostCents: s.total_cost_cents,
    operatingAdvanceCents: s.operating_advance_cents,
    heatingAdvanceCents: s.heating_advance_cents,
    advanceAdjustmentCents: s.advance_adjustment_cents,
    totalAdvanceCents: s.total_advance_cents,
    balanceCents: s.balance_cents,
    documentId: s.document_id,
    notes: s.notes,
    lines: linesByStmt.get(s.id) ?? [],
  }));

  const externalBookedSummary = getExternalBookedSummary(
    db,
    id,
    row.period_start,
    row.period_end
  );

  const warnings = buildWarnings(
    db,
    row,
    costItems,
    externalCosts,
    externalBookedSummary,
    participatingUnits,
    slices
  );

  return {
    ...summary,
    costItems,
    externalCosts,
    externalBookedSummary,
    occupancyPreview,
    statements,
    warnings,
  };
}

function syncCostItemsInTx(
  db: DatabaseSync,
  settlementId: number,
  periodStart: string,
  periodEnd: string
): void {
  db.prepare('DELETE FROM utility_settlement_cost_items WHERE settlement_id = ?').run(
    settlementId
  );

  const expenses = toPlainRows<ExpenseForSyncRow>(
    db
      .prepare(
        `SELECT e.id, e.cost_category_id, cc.name AS cost_category_name, cc.betrkv_paragraph,
                cc.sort_order, e.unit_id, e.service_period_start, e.service_period_end,
                e.amount_cents, e.allocation_key
         FROM expenses e
         JOIN cost_categories cc ON cc.id = e.cost_category_id
         WHERE e.is_allocatable = 1
           AND e.allocation_key != 'direct_external'
           AND e.service_period_start <= ?
           AND e.service_period_end >= ?
         ORDER BY cc.sort_order ASC, e.id ASC`
      )
      .all(periodEnd, periodStart)
  );

  interface GroupAgg {
    costCategoryId: number;
    unitId: number | null;
    label: string;
    betrkvParagraph: string | null;
    allocationKey: AllocationKey;
    totalAmountCents: number;
    sourceExpenseIds: number[];
    sortOrder: number;
  }

  const groups = new Map<string, GroupAgg>();

  for (const exp of expenses) {
    const ov = overlapInterval(
      exp.service_period_start,
      exp.service_period_end,
      periodStart,
      periodEnd
    );
    if (!ov) continue;

    const expDays = daysBetweenInclusive(exp.service_period_start, exp.service_period_end);
    const proratedCents =
      expDays > 0 ? Math.round((exp.amount_cents * ov.days) / expDays) : exp.amount_cents;

    const key = `${exp.cost_category_id}:${exp.unit_id ?? 'house'}:${exp.allocation_key}`;
    const existing = groups.get(key);
    if (existing) {
      existing.totalAmountCents += proratedCents;
      existing.sourceExpenseIds.push(exp.id);
    } else {
      groups.set(key, {
        costCategoryId: exp.cost_category_id,
        unitId: exp.unit_id,
        label: exp.cost_category_name,
        betrkvParagraph: exp.betrkv_paragraph,
        allocationKey: exp.allocation_key,
        totalAmountCents: proratedCents,
        sourceExpenseIds: [exp.id],
        sortOrder: exp.sort_order,
      });
    }
  }

  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO utility_settlement_cost_items (
      settlement_id, cost_category_id, unit_id, label, betrkv_paragraph,
      allocation_key, total_amount_cents, source_expense_ids, included,
      notes, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?)`
  );

  for (const g of groups.values()) {
    insertStmt.run(
      settlementId,
      g.costCategoryId,
      g.unitId,
      g.label,
      g.betrkvParagraph,
      g.allocationKey,
      g.totalAmountCents,
      JSON.stringify(g.sourceExpenseIds),
      g.sortOrder,
      now,
      now
    );
  }
}

export function createUtilitySettlement(
  db: DatabaseSync,
  input: CreateUtilitySettlementInput
): UtilitySettlementDetail {
  const createdId = withTransaction(db, () => {
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO utility_settlements (
          property_id, title, billing_year, period_start, period_end,
          settlement_date, payment_due_date, advance_basis, status, notes,
          created_at, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        input.title,
        input.billingYear,
        input.periodStart,
        input.periodEnd,
        input.settlementDate,
        input.paymentDueDate,
        input.advanceBasis,
        input.notes ?? null,
        now,
        now
      );

    const settlementId = Number(res.lastInsertRowid);
    syncCostItemsInTx(db, settlementId, input.periodStart, input.periodEnd);
    return settlementId;
  });

  return getUtilitySettlementById(db, createdId);
}

export function updateUtilitySettlement(
  db: DatabaseSync,
  id: number,
  input: UpdateUtilitySettlementInput
): UtilitySettlementDetail {
  withTransaction(db, () => {
    const existing = getSettlementRowOrThrow(db, id);
    assertMutableSettlement(existing);

    const nextStart = input.periodStart ?? existing.period_start;
    const nextEnd = input.periodEnd ?? existing.period_end;
    if (nextEnd < nextStart) {
      throw new AppError(400, 'Ende des Abrechnungszeitraums darf nicht vor dem Beginn liegen.');
    }
    if (daysBetweenInclusive(nextStart, nextEnd) > 366) {
      throw new AppError(400, 'Abrechnungszeitraum darf maximal 366 Tage umfassen (§ 556 Abs. 3 BGB).');
    }

    const nextSettlementDate = input.settlementDate ?? existing.settlement_date;
    const nextDueDate = input.paymentDueDate ?? existing.payment_due_date;
    if (nextDueDate < nextSettlementDate) {
      throw new AppError(400, 'Zahlungsziel darf nicht vor dem Abrechnungsdatum liegen.');
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE utility_settlements SET
        title = ?,
        period_start = ?,
        period_end = ?,
        settlement_date = ?,
        payment_due_date = ?,
        advance_basis = ?,
        notes = ?,
        updated_at = ?
      WHERE id = ?`
    ).run(
      input.title ?? existing.title,
      nextStart,
      nextEnd,
      nextSettlementDate,
      nextDueDate,
      input.advanceBasis ?? existing.advance_basis,
      input.notes !== undefined ? input.notes : existing.notes,
      now,
      id
    );

    if (nextStart !== existing.period_start || nextEnd !== existing.period_end) {
      syncCostItemsInTx(db, id, nextStart, nextEnd);
    }
  });

  return getUtilitySettlementById(db, id);
}

export function deleteUtilitySettlement(db: DatabaseSync, id: number): void {
  const existing = getSettlementRowOrThrow(db, id);
  assertMutableSettlement(existing);
  db.prepare('DELETE FROM utility_settlements WHERE id = ?').run(id);
}

export function syncUtilitySettlementCostItems(
  db: DatabaseSync,
  settlementId: number
): UtilitySettlementDetail {
  withTransaction(db, () => {
    const existing = getSettlementRowOrThrow(db, settlementId);
    assertMutableSettlement(existing);
    syncCostItemsInTx(db, settlementId, existing.period_start, existing.period_end);
    db.prepare('UPDATE utility_settlements SET updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      settlementId
    );
  });
  return getUtilitySettlementById(db, settlementId);
}

export function updateUtilityCostItem(
  db: DatabaseSync,
  settlementId: number,
  itemId: number,
  input: UpdateUtilityCostItemInput
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  assertMutableSettlement(settlement);

  const existing = toPlainRow<{
    id: number;
    label: string;
    allocation_key: AllocationKey;
    total_amount_cents: number;
    included: number;
    notes: string | null;
  }>(
    db
      .prepare(
        'SELECT id, label, allocation_key, total_amount_cents, included, notes FROM utility_settlement_cost_items WHERE id = ? AND settlement_id = ?'
      )
      .get(itemId, settlementId)
  );
  if (!existing) {
    throw new AppError(404, 'Kostenposition nicht gefunden.');
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE utility_settlement_cost_items SET
      label = ?,
      allocation_key = ?,
      total_amount_cents = ?,
      included = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ? AND settlement_id = ?`
  ).run(
    input.label ?? existing.label,
    input.allocationKey ?? existing.allocation_key,
    input.totalAmountCents ?? existing.total_amount_cents,
    input.included !== undefined ? (input.included ? 1 : 0) : existing.included,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    itemId,
    settlementId
  );

  return getUtilitySettlementById(db, settlementId);
}

export function createUtilityExternalCost(
  db: DatabaseSync,
  settlementId: number,
  input: CreateUtilityExternalCostInput
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  assertMutableSettlement(settlement);

  if (!db.prepare('SELECT id FROM cost_categories WHERE id = ?').get(input.costCategoryId)) {
    throw new AppError(404, 'Kostenart nicht gefunden.');
  }
  if (!db.prepare('SELECT id FROM units WHERE id = ?').get(input.unitId)) {
    throw new AppError(404, 'Einheit nicht gefunden.');
  }
  if (input.leaseId !== undefined && input.leaseId !== null) {
    const lease = toPlainRow<{ id: number; unit_id: number }>(
      db.prepare('SELECT id, unit_id FROM leases WHERE id = ?').get(input.leaseId)
    );
    if (!lease) {
      throw new AppError(404, 'Mietvertrag nicht gefunden.');
    }
    if (lease.unit_id !== input.unitId) {
      throw new AppError(400, 'Der ausgewählte Mietvertrag gehört nicht zu dieser Einheit.');
    }
  }

  const sumParts = input.baseCostCents + input.consumptionCostCents;
  const totalCostCents =
    input.totalCostCents !== undefined ? input.totalCostCents : sumParts;

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO utility_external_costs (
      settlement_id, cost_category_id, unit_id, lease_id, provider_name,
      consumption_value, consumption_unit, base_cost_cents, consumption_cost_cents,
      total_cost_cents, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    settlementId,
    input.costCategoryId,
    input.unitId,
    input.leaseId ?? null,
    input.providerName ?? null,
    input.consumptionValue ?? null,
    input.consumptionUnit ?? null,
    input.baseCostCents,
    input.consumptionCostCents,
    totalCostCents,
    input.notes ?? null,
    now,
    now
  );

  return getUtilitySettlementById(db, settlementId);
}

export function updateUtilityExternalCost(
  db: DatabaseSync,
  settlementId: number,
  extId: number,
  input: UpdateUtilityExternalCostInput
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  assertMutableSettlement(settlement);

  const existing = toPlainRow<{
    id: number;
    cost_category_id: number;
    unit_id: number;
    lease_id: number | null;
    provider_name: string | null;
    consumption_value: number | null;
    consumption_unit: string | null;
    base_cost_cents: number;
    consumption_cost_cents: number;
    total_cost_cents: number;
    notes: string | null;
  }>(
    db
      .prepare('SELECT * FROM utility_external_costs WHERE id = ? AND settlement_id = ?')
      .get(extId, settlementId)
  );
  if (!existing) {
    throw new AppError(404, 'Externe Kostenposition nicht gefunden.');
  }

  const nextUnitId = input.unitId ?? existing.unit_id;
  const nextLeaseId = input.leaseId !== undefined ? input.leaseId : existing.lease_id;
  if (nextLeaseId !== null) {
    const lease = toPlainRow<{ id: number; unit_id: number }>(
      db.prepare('SELECT id, unit_id FROM leases WHERE id = ?').get(nextLeaseId)
    );
    if (!lease) {
      throw new AppError(404, 'Mietvertrag nicht gefunden.');
    }
    if (lease.unit_id !== nextUnitId) {
      throw new AppError(400, 'Der ausgewählte Mietvertrag gehört nicht zu dieser Einheit.');
    }
  }

  const nextBase = input.baseCostCents ?? existing.base_cost_cents;
  const nextCons = input.consumptionCostCents ?? existing.consumption_cost_cents;
  const nextTotal =
    input.totalCostCents !== undefined
      ? input.totalCostCents
      : input.baseCostCents !== undefined || input.consumptionCostCents !== undefined
        ? nextBase + nextCons
        : existing.total_cost_cents;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE utility_external_costs SET
      cost_category_id = ?,
      unit_id = ?,
      lease_id = ?,
      provider_name = ?,
      consumption_value = ?,
      consumption_unit = ?,
      base_cost_cents = ?,
      consumption_cost_cents = ?,
      total_cost_cents = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ? AND settlement_id = ?`
  ).run(
    input.costCategoryId ?? existing.cost_category_id,
    nextUnitId,
    nextLeaseId,
    input.providerName !== undefined ? input.providerName : existing.provider_name,
    input.consumptionValue !== undefined ? input.consumptionValue : existing.consumption_value,
    input.consumptionUnit !== undefined ? input.consumptionUnit : existing.consumption_unit,
    nextBase,
    nextCons,
    nextTotal,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    extId,
    settlementId
  );

  return getUtilitySettlementById(db, settlementId);
}

export function deleteUtilityExternalCost(
  db: DatabaseSync,
  settlementId: number,
  extId: number
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  assertMutableSettlement(settlement);

  const res = db
    .prepare('DELETE FROM utility_external_costs WHERE id = ? AND settlement_id = ?')
    .run(extId, settlementId);
  if (res.changes === 0) {
    throw new AppError(404, 'Externe Kostenposition nicht gefunden.');
  }

  return getUtilitySettlementById(db, settlementId);
}

export function prefillUtilityExternalCosts(
  db: DatabaseSync,
  settlementId: number,
  input: PrefillExternalCostsInput
): UtilitySettlementDetail {
  withTransaction(db, () => {
    const settlement = getSettlementRowOrThrow(db, settlementId);
    assertMutableSettlement(settlement);

    if (!db.prepare('SELECT id FROM cost_categories WHERE id = ?').get(input.costCategoryId)) {
      throw new AppError(404, 'Kostenart nicht gefunden.');
    }

    const units = getParticipatingUnits(db);
    const existingRows = toPlainRows<{ unit_id: number }>(
      db
        .prepare(
          'SELECT unit_id FROM utility_external_costs WHERE settlement_id = ? AND cost_category_id = ?'
        )
        .all(settlementId, input.costCategoryId)
    );
    const existingUnitIds = new Set(existingRows.map((r) => r.unit_id));

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO utility_external_costs (
        settlement_id, cost_category_id, unit_id, lease_id, provider_name,
        consumption_value, consumption_unit, base_cost_cents, consumption_cost_cents,
        total_cost_cents, notes, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, ?, NULL, ?, 0, 0, 0, NULL, ?, ?)`
    );

    for (const unit of units) {
      if (existingUnitIds.has(unit.id)) continue;
      insertStmt.run(
        settlementId,
        input.costCategoryId,
        unit.id,
        input.providerName ?? null,
        input.consumptionUnit ?? 'kWh / Einh.',
        now,
        now
      );
    }
  });

  return getUtilitySettlementById(db, settlementId);
}

// =============================================================================
// Berechnungs-Engine
// =============================================================================

export function calculateUtilitySettlement(
  db: DatabaseSync,
  settlementId: number
): UtilitySettlementDetail {
  withTransaction(db, () => {
    const settlement = getSettlementRowOrThrow(db, settlementId);
    assertMutableSettlement(settlement);

    const units = getParticipatingUnits(db);
    if (units.length === 0) {
      throw new AppError(400, 'Keine Wohn- oder Gewerbeeinheiten für die Abrechnung vorhanden.');
    }

    const costItems = toPlainRows<CostItemJoinedRow>(
      db
        .prepare(
          `SELECT ci.*,
                  cc.code AS cost_category_code,
                  cc.name AS cost_category_name,
                  u.code AS unit_code,
                  u.name AS unit_name
           FROM utility_settlement_cost_items ci
           JOIN cost_categories cc ON cc.id = ci.cost_category_id
           LEFT JOIN units u ON u.id = ci.unit_id
           WHERE ci.settlement_id = ? AND ci.included = 1
           ORDER BY ci.sort_order ASC, ci.id ASC`
        )
        .all(settlementId)
    );

    const extRows = toPlainRows<ExternalCostJoinedRow>(
      db
        .prepare(
          `SELECT ec.*, cc.code AS cost_category_code, cc.name AS cost_category_name,
                  cc.betrkv_paragraph, cc.sort_order, u.code AS unit_code, u.name AS unit_name
           FROM utility_external_costs ec
           JOIN cost_categories cc ON cc.id = ec.cost_category_id
           JOIN units u ON u.id = ec.unit_id
           WHERE ec.settlement_id = ?
           ORDER BY cc.sort_order ASC, ec.id ASC`
        )
        .all(settlementId)
    );

    const extraDirectUnits = collectDirectOnlyUnits(
      db,
      units,
      costItems.map((ci) => ({
        included: ci.included === 1,
        totalAmountCents: ci.total_amount_cents,
        unitId: ci.unit_id,
      })),
      extRows.map((ext) => ({
        totalCostCents: ext.total_cost_cents,
        unitId: ext.unit_id,
      }))
    );
    const participatingUnitIds = new Set(units.map((u) => u.id));
    const slices = [
      ...buildOccupancySlicesForUnits(db, units, settlement.period_start, settlement.period_end),
      ...buildOccupancySlicesForUnits(
        db,
        extraDirectUnits,
        settlement.period_start,
        settlement.period_end
      ),
    ];
    if (slices.length === 0) {
      throw new AppError(400, 'Keine Nutzungszeiträume ermittelt.');
    }

    // Bestehende Korrekturen / Notizen sichern
    const prevStatements = toPlainRows<{
      unit_id: number;
      lease_id: number | null;
      period_start: string;
      period_end: string;
      advance_adjustment_cents: number;
      notes: string | null;
    }>(
      db
        .prepare(
          'SELECT unit_id, lease_id, period_start, period_end, advance_adjustment_cents, notes FROM utility_statements WHERE settlement_id = ?'
        )
        .all(settlementId)
    );
    const prevAdjustmentMap = new Map<
      string,
      { advanceAdjustmentCents: number; notes: string | null }
    >();
    for (const ps of prevStatements) {
      prevAdjustmentMap.set(
        `${ps.unit_id}|${ps.lease_id ?? 'vac'}|${ps.period_start}|${ps.period_end}`,
        { advanceAdjustmentCents: ps.advance_adjustment_cents, notes: ps.notes }
      );
    }

    db.prepare('DELETE FROM utility_statements WHERE settlement_id = ?').run(settlementId);

    const totalPeriodDays = daysBetweenInclusive(settlement.period_start, settlement.period_end);
    const totalBuildingAreaSqm = units.reduce((sum, u) => sum + u.area_sqm, 0);
    const totalUnitCount = units.length;
    const totalAreaDays = totalBuildingAreaSqm * totalPeriodDays;
    const totalPersonDays = slices
      .filter((s) => participatingUnitIds.has(s.unitId))
      .reduce((sum, s) => sum + s.personCount * s.occupancyDays, 0);

    interface PendingLine {
      costCategoryId: number | null;
      lineType: UtilityStatementLineType;
      label: string;
      betrkvParagraph: string | null;
      allocationKey: AllocationKey;
      totalCostCents: number;
      totalBasisLabel: string;
      unitShareLabel: string;
      shareRatio: number;
      allocatedCents: number;
      sortOrder: number;
    }

    const linesBySliceIdx = slices.map(() => [] as PendingLine[]);

    for (const item of costItems) {
      if (item.total_amount_cents === 0) continue;

      // Direkte Einzelkosten auf eine bestimmte Einheit
      if (item.unit_id !== null) {
        const targetIndices: number[] = [];
        const targetWeights: number[] = [];
        slices.forEach((s, idx) => {
          if (s.unitId === item.unit_id) {
            targetIndices.push(idx);
            targetWeights.push(s.occupancyDays);
          }
        });
        if (targetIndices.length === 0) continue;
        const distributed = distributeCents(item.total_amount_cents, targetWeights);
        targetIndices.forEach((sliceIdx, pos) => {
          const s = slices[sliceIdx];
          const ratio = totalPeriodDays > 0 ? s.occupancyDays / totalPeriodDays : 0;
          linesBySliceIdx[sliceIdx].push({
            costCategoryId: item.cost_category_id,
            lineType: 'operating',
            label: item.label,
            betrkvParagraph: item.betrkv_paragraph,
            allocationKey: item.allocation_key,
            totalCostCents: item.total_amount_cents,
            totalBasisLabel: `${item.unit_code ?? 'Einheit'} (${totalPeriodDays} Tage)`,
            unitShareLabel: `${s.occupancyDays} Tage`,
            shareRatio: ratio,
            allocatedCents: distributed[pos],
            sortOrder: item.sort_order,
          });
        });
        continue;
      }

      let effectiveKey = item.allocation_key;
      let consumptionData: ReturnType<typeof computeConsumptionByUnit> | null = null;
      if (effectiveKey === 'consumption') {
        const meterType = resolveMeterTypeForCategoryCode(item.cost_category_code);
        consumptionData = computeConsumptionByUnit(
          db,
          units,
          meterType,
          settlement.period_start,
          settlement.period_end
        );
        if (consumptionData.totalConsumption <= 0) {
          effectiveKey = 'area_sqm';
        }
      }

      if (effectiveKey === 'area_sqm' && totalAreaDays <= 0) {
        effectiveKey = 'units';
      }

      const targetIndices: number[] = [];
      const weights: number[] = [];
      let totalBasisLabel = '';
      const unitShareLabels: string[] = [];

      const participatingSlices = slices
        .map((s, idx) => ({ s, idx }))
        .filter(({ s }) => participatingUnitIds.has(s.unitId));

      if (effectiveKey === 'area_sqm') {
        totalBasisLabel = `${formatNumberDe(totalBuildingAreaSqm, 2)} m² × ${totalPeriodDays} Tage`;
        for (const { s, idx } of participatingSlices) {
          targetIndices.push(idx);
          weights.push(s.unitAreaSqm * s.occupancyDays);
          unitShareLabels.push(`${formatNumberDe(s.unitAreaSqm, 2)} m² × ${s.occupancyDays} T.`);
        }
      } else if (effectiveKey === 'person_days') {
        totalBasisLabel = `${formatNumberDe(totalPersonDays, 0)} Personentage`;
        for (const { s, idx } of participatingSlices) {
          const pd = s.personCount * s.occupancyDays;
          targetIndices.push(idx);
          weights.push(pd);
          unitShareLabels.push(`${s.personCount} Pers. × ${s.occupancyDays} T. (${pd})`);
        }
      } else if (effectiveKey === 'consumption' && consumptionData) {
        totalBasisLabel = `${formatNumberDe(consumptionData.totalConsumption, 2)} ${consumptionData.measurementUnit}`;
        for (const { s, idx } of participatingSlices) {
          const unitCons = consumptionData.byUnit.get(s.unitId) ?? 0;
          const sliceCons = totalPeriodDays > 0 ? (unitCons * s.occupancyDays) / totalPeriodDays : 0;
          targetIndices.push(idx);
          weights.push(sliceCons);
          unitShareLabels.push(
            `${formatNumberDe(sliceCons, 2)} ${consumptionData.measurementUnit} (${s.occupancyDays} T.)`
          );
        }
      } else {
        // units
        totalBasisLabel = `${totalUnitCount} Einheiten × ${totalPeriodDays} Tage`;
        for (const { s, idx } of participatingSlices) {
          targetIndices.push(idx);
          weights.push(s.occupancyDays);
          unitShareLabels.push(`1 Einheit × ${s.occupancyDays} T.`);
        }
      }

      const totalWeight = weights.reduce((sum, w) => sum + w, 0);
      const distributed = distributeCents(item.total_amount_cents, weights);

      targetIndices.forEach((sliceIdx, pos) => {
        const ratio = totalWeight > 0 ? weights[pos] / totalWeight : 0;
        linesBySliceIdx[sliceIdx].push({
          costCategoryId: item.cost_category_id,
          lineType: 'operating',
          label: item.label,
          betrkvParagraph: item.betrkv_paragraph,
          allocationKey: effectiveKey,
          totalCostCents: item.total_amount_cents,
          totalBasisLabel,
          unitShareLabel: unitShareLabels[pos],
          shareRatio: ratio,
          allocatedCents: distributed[pos],
          sortOrder: item.sort_order,
        });
      });
    }

    // Externe Messdienstleister (Heizung / Warmwasser)
    for (const ext of extRows) {
      if (ext.total_cost_cents === 0) continue;

      const labelSuffix = ext.provider_name ? ` (${ext.provider_name})` : '';
      const label = `${ext.cost_category_name}${labelSuffix}`;
      const extRowAny = ext as unknown as {
        betrkv_paragraph: string | null;
        sort_order: number;
      };

      const targetIndices: number[] = [];
      const targetWeights: number[] = [];
      let usedDirectLeaseMatch = false;

      if (ext.lease_id !== null) {
        slices.forEach((s, idx) => {
          if (s.leaseId === ext.lease_id) {
            targetIndices.push(idx);
            targetWeights.push(s.occupancyDays);
          }
        });
        usedDirectLeaseMatch = targetIndices.length > 0;
      }

      // Fallback oder regulär pro Einheit: tagesgenau auf alle Slices der Einheit (inkl. Leerstand)
      if (targetIndices.length === 0) {
        slices.forEach((s, idx) => {
          if (s.unitId === ext.unit_id) {
            targetIndices.push(idx);
            targetWeights.push(s.occupancyDays);
          }
        });
      }

      if (targetIndices.length === 0) continue;
      const totalW = targetWeights.reduce((sum, w) => sum + w, 0);
      const distributed = distributeCents(ext.total_cost_cents, targetWeights);

      const basisParts: string[] = [];
      if (ext.consumption_value !== null) {
        basisParts.push(
          `${formatNumberDe(ext.consumption_value, 2)} ${ext.consumption_unit ?? 'Einh.'}`
        );
      }
      if (ext.base_cost_cents > 0 || ext.consumption_cost_cents > 0) {
        basisParts.push(
          `Grund ${formatNumberDe(ext.base_cost_cents / 100, 2)} € + Verbr. ${formatNumberDe(ext.consumption_cost_cents / 100, 2)} €`
        );
      }
      const totalBasisLabel =
        basisParts.length > 0 ? basisParts.join(' · ') : `Direktabrechnung ${ext.unit_code}`;

      targetIndices.forEach((sliceIdx, pos) => {
        const s = slices[sliceIdx];
        const ratio = totalW > 0 ? targetWeights[pos] / totalW : 0;
        const unitShareLabel = usedDirectLeaseMatch
          ? 'Direktzuordnung Vertrag (100 %)'
          : `${s.occupancyDays} / ${totalPeriodDays} Tage`;
        linesBySliceIdx[sliceIdx].push({
          costCategoryId: ext.cost_category_id,
          lineType: 'external_heating',
          label,
          betrkvParagraph: extRowAny.betrkv_paragraph ?? null,
          allocationKey: 'direct_external',
          totalCostCents: ext.total_cost_cents,
          totalBasisLabel,
          unitShareLabel,
          shareRatio: ratio,
          allocatedCents: distributed[pos],
          sortOrder: 1000 + (extRowAny.sort_order ?? 0),
        });
      });
    }

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO utility_statements (
        settlement_id, unit_id, lease_id, is_vacancy, recipient_name,
        period_start, period_end, occupancy_days, total_period_days,
        unit_area_sqm, person_count,
        operating_cost_cents, heating_cost_cents, total_cost_cents,
        operating_advance_cents, heating_advance_cents, advance_adjustment_cents,
        total_advance_cents, balance_cents, document_id, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
    );

    const insertLine = db.prepare(
      `INSERT INTO utility_statement_lines (
        statement_id, cost_category_id, line_type, label, betrkv_paragraph,
        allocation_key, total_cost_cents, total_basis_label, unit_share_label,
        share_ratio, allocated_cents, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    slices.forEach((s, idx) => {
      const lines = linesBySliceIdx[idx];
      let operatingCostCents = 0;
      let heatingCostCents = 0;
      for (const l of lines) {
        if (l.lineType === 'external_heating') {
          heatingCostCents += l.allocatedCents;
        } else {
          operatingCostCents += l.allocatedCents;
        }
      }
      const totalCostCents = operatingCostCents + heatingCostCents;

      let operatingAdvanceCents = 0;
      let heatingAdvanceCents = 0;
      if (!s.isVacancy && s.leaseId !== null) {
        const adv = computeLeaseAdvances(
          db,
          s.leaseId,
          s.periodStart,
          s.periodEnd,
          settlement.advance_basis
        );
        operatingAdvanceCents = adv.operatingAdvanceCents;
        heatingAdvanceCents = adv.heatingAdvanceCents;
      }

      const prevKey = `${s.unitId}|${s.leaseId ?? 'vac'}|${s.periodStart}|${s.periodEnd}`;
      const prev = prevAdjustmentMap.get(prevKey);
      const advanceAdjustmentCents = s.isVacancy ? 0 : (prev?.advanceAdjustmentCents ?? 0);
      const totalAdvanceCents =
        operatingAdvanceCents + heatingAdvanceCents + advanceAdjustmentCents;
      const balanceCents = totalCostCents - totalAdvanceCents;

      const stmtRes = insertStmt.run(
        settlementId,
        s.unitId,
        s.leaseId,
        s.isVacancy ? 1 : 0,
        s.recipientName,
        s.periodStart,
        s.periodEnd,
        s.occupancyDays,
        s.totalPeriodDays,
        s.unitAreaSqm,
        s.personCount,
        operatingCostCents,
        heatingCostCents,
        totalCostCents,
        operatingAdvanceCents,
        heatingAdvanceCents,
        advanceAdjustmentCents,
        totalAdvanceCents,
        balanceCents,
        prev?.notes ?? null,
        now,
        now
      );

      const statementId = Number(stmtRes.lastInsertRowid);
      for (const l of lines) {
        insertLine.run(
          statementId,
          l.costCategoryId,
          l.lineType,
          l.label,
          l.betrkvParagraph,
          l.allocationKey,
          l.totalCostCents,
          l.totalBasisLabel,
          l.unitShareLabel,
          l.shareRatio,
          l.allocatedCents,
          l.sortOrder
        );
      }
    });

    db.prepare(
      `UPDATE utility_settlements
       SET status = 'calculated', calculated_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(now, now, settlementId);
  });

  return getUtilitySettlementById(db, settlementId);
}

export function updateUtilityStatement(
  db: DatabaseSync,
  settlementId: number,
  statementId: number,
  input: UpdateUtilityStatementInput
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  assertMutableSettlement(settlement);

  const stmt = toPlainRow<{
    id: number;
    is_vacancy: number;
    total_cost_cents: number;
    operating_advance_cents: number;
    heating_advance_cents: number;
    advance_adjustment_cents: number;
    notes: string | null;
  }>(
    db
      .prepare(
        `SELECT id, is_vacancy, total_cost_cents, operating_advance_cents,
                heating_advance_cents, advance_adjustment_cents, notes
         FROM utility_statements
         WHERE id = ? AND settlement_id = ?`
      )
      .get(statementId, settlementId)
  );
  if (!stmt) {
    throw new AppError(404, 'Einzelabrechnung nicht gefunden.');
  }

  const nextAdj =
    input.advanceAdjustmentCents !== undefined
      ? input.advanceAdjustmentCents
      : stmt.advance_adjustment_cents;
  const nextTotalAdv = stmt.operating_advance_cents + stmt.heating_advance_cents + nextAdj;
  const nextBalance = stmt.total_cost_cents - nextTotalAdv;

  db.prepare(
    `UPDATE utility_statements SET
      advance_adjustment_cents = ?,
      total_advance_cents = ?,
      balance_cents = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ? AND settlement_id = ?`
  ).run(
    nextAdj,
    nextTotalAdv,
    nextBalance,
    input.notes !== undefined ? input.notes : stmt.notes,
    new Date().toISOString(),
    statementId,
    settlementId
  );

  return getUtilitySettlementById(db, settlementId);
}

export function finalizeUtilitySettlement(
  db: DatabaseSync,
  settlementId: number
): UtilitySettlementDetail {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  if (settlement.status === 'finalized') {
    return getUtilitySettlementById(db, settlementId);
  }
  const stmtCount = toPlainRow<{ cnt: number }>(
    db
      .prepare('SELECT COUNT(*) AS cnt FROM utility_statements WHERE settlement_id = ?')
      .get(settlementId)
  );
  if (!stmtCount || stmtCount.cnt === 0) {
    throw new AppError(
      400,
      'Bitte führen Sie zuerst die Berechnung durch, bevor Sie die Abrechnung abschließen.'
    );
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE utility_settlements
     SET status = 'finalized', finalized_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(now, now, settlementId);

  return getUtilitySettlementById(db, settlementId);
}

export function reopenUtilitySettlement(
  db: DatabaseSync,
  settlementId: number
): UtilitySettlementDetail {
  getSettlementRowOrThrow(db, settlementId);
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE utility_settlements
     SET status = 'calculated', finalized_at = NULL, updated_at = ?
     WHERE id = ?`
  ).run(now, settlementId);

  return getUtilitySettlementById(db, settlementId);
}

export async function archiveUtilityStatementPdf(
  db: DatabaseSync,
  documentsDir: string,
  settlementId: number,
  statementId: number
): Promise<UtilitySettlementDetail> {
  const settlement = getSettlementRowOrThrow(db, settlementId);
  const stmt = toPlainRow<{
    id: number;
    unit_id: number;
    lease_id: number | null;
    recipient_name: string;
    period_start: string;
    period_end: string;
  }>(
    db
      .prepare(
        `SELECT id, unit_id, lease_id, recipient_name, period_start, period_end
         FROM utility_statements
         WHERE id = ? AND settlement_id = ?`
      )
      .get(statementId, settlementId)
  );
  if (!stmt) {
    throw new AppError(404, 'Einzelabrechnung nicht gefunden.');
  }

  const { buffer, filename } = await generateUtilityStatementPdfBuffer(
    db,
    settlementId,
    statementId
  );

  let primaryTenantId: number | null = null;
  if (stmt.lease_id !== null) {
    const tenantRow = toPlainRow<{ tenant_id: number }>(
      db
        .prepare(
          `SELECT tenant_id FROM lease_tenants
           WHERE lease_id = ?
           ORDER BY CASE role WHEN 'primary' THEN 0 WHEN 'co_tenant' THEN 1 ELSE 2 END
           LIMIT 1`
        )
        .get(stmt.lease_id)
    );
    primaryTenantId = tenantRow?.tenant_id ?? null;
  }

  const doc = uploadDocument(db, documentsDir, {
    title: `${settlement.title} – ${stmt.recipient_name}`,
    category: 'utility_bill',
    fileName: filename,
    mimeType: 'application/pdf',
    contentBase64: buffer.toString('base64'),
    documentDate: settlement.settlement_date,
    unitId: stmt.unit_id,
    leaseId: stmt.lease_id,
    tenantId: primaryTenantId,
    notes: `Zeitraum ${formatDateDe(stmt.period_start)} – ${formatDateDe(stmt.period_end)}`,
  });

  db.prepare(
    'UPDATE utility_statements SET document_id = ?, updated_at = ? WHERE id = ?'
  ).run(doc.id, new Date().toISOString(), statementId);

  return getUtilitySettlementById(db, settlementId);
}
