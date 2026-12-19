import type { DatabaseSync } from 'node:sqlite';
import type { DashboardAlert, DashboardSummary } from '@hausverwaltung/shared';
import {
  METER_TYPE_LABELS,
  addDaysIso,
  currentBillingMonth,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type MeterType,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { listOverdueLeases } from './dunningService.js';
import { getMonthlyRentOverview } from './paymentService.js';
import { getProperty } from './propertyService.js';
import { listUnits } from './unitService.js';

export function getDashboardSummary(db: DatabaseSync): DashboardSummary {
  const property = getProperty(db);
  const units = listUnits(db);

  const apartments = units.filter((u) => u.unitType === 'apartment');
  const otherUnits = units.filter((u) => u.unitType !== 'apartment');

  const rentedApartments = apartments.filter((u) => u.status === 'rented').length;
  const vacantApartments = apartments.filter((u) => u.status === 'vacant').length;
  const ownerOccupiedApartments = apartments.filter((u) => u.status === 'owner_occupied').length;
  const occupancyRatePercent =
    apartments.length > 0 ? Math.round((rentedApartments / apartments.length) * 100) : 0;

  const totalLivingAreaSqm = apartments.reduce((sum, u) => sum + u.areaSqm, 0);
  const rentedLivingAreaSqm = apartments
    .filter((u) => u.status === 'rented')
    .reduce((sum, u) => sum + u.areaSqm, 0);

  let coldRentCents = 0;
  let operatingAdvanceCents = 0;
  let heatingAdvanceCents = 0;
  let otherCostsCents = 0;
  let totalWarmRentCents = 0;

  for (const unit of units) {
    const rent = unit.currentLease?.currentRent;
    if (rent) {
      coldRentCents += rent.coldRentCents;
      operatingAdvanceCents += rent.operatingCostAdvanceCents;
      heatingAdvanceCents += rent.heatingAdvanceCents;
      otherCostsCents += rent.otherCostsCents;
      totalWarmRentCents += rent.totalWarmRentCents;
    }
  }

  const depositRows = toPlainRows<{
    id: number;
    unit_id: number;
    unit_code: string;
    unit_name: string;
    deposit_cents: number;
    deposit_paid_cents: number;
    deposit_status: string;
  }>(
    db
      .prepare(
        `SELECT l.id, l.unit_id, u.code AS unit_code, u.name AS unit_name,
                l.deposit_cents, l.deposit_paid_cents, l.deposit_status
         FROM leases l
         JOIN units u ON u.id = l.unit_id
         WHERE l.status IN ('active', 'terminated')`
      )
      .all()
  );

  let totalExpectedCents = 0;
  let totalPaidCents = 0;
  let openCount = 0;
  let openCents = 0;

  const alerts: DashboardAlert[] = [];

  for (const unit of units) {
    if (unit.status === 'vacant') {
      alerts.push({
        type: 'vacant',
        severity: 'warning',
        title: `Leerstand: ${unit.code} (${unit.name})`,
        description: `${unit.areaSqm.toFixed(1).replace('.', ',')} m² aktuell unvermietet.`,
        linkTo: `/einheiten/${unit.id}`,
      });
    }
    if (unit.currentLease?.status === 'terminated') {
      alerts.push({
        type: 'terminated',
        severity: 'warning',
        title: `Gekündigter Vertrag: ${unit.code} (${unit.name})`,
        description: unit.currentLease.endDate
          ? `Mietende am ${formatDateDe(unit.currentLease.endDate)} (${unit.currentLease.tenantNames.join(', ')}).`
          : `Vertrag gekündigt (${unit.currentLease.tenantNames.join(', ')}).`,
        linkTo: `/vertraege/${unit.currentLease.id}`,
      });
    }
  }

  for (const dr of depositRows) {
    totalExpectedCents += dr.deposit_cents;
    totalPaidCents += dr.deposit_paid_cents;
    if (dr.deposit_status === 'open' || dr.deposit_status === 'partial') {
      const diff = Math.max(0, dr.deposit_cents - dr.deposit_paid_cents);
      if (diff > 0) {
        openCount++;
        openCents += diff;
        alerts.push({
          type: 'deposit_open',
          severity: 'info',
          title: `Offene Kaution: ${dr.unit_code} (${dr.unit_name})`,
          description: `Noch offen: ${formatCents(diff)} von ${formatCents(dr.deposit_cents)}.`,
          linkTo: `/vertraege/${dr.id}`,
        });
      }
    }
  }

  const billingMonth = currentBillingMonth();
  const monthOverview = getMonthlyRentOverview(db, { billingMonth });
  const unassignedRow = toPlainRow<{ cnt: number }>(
    db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM bank_transactions WHERE status IN ('unassigned', 'partial')"
      )
      .get()
  );
  const overdueLeases = listOverdueLeases(db);
  for (const ol of overdueLeases) {
    alerts.push({
      type: 'rent_overdue',
      severity: 'warning',
      title: `Mietrückstand: ${ol.unitCode} (${ol.unitName})`,
      description: `${formatCents(ol.totalOverdueCents)} überfällig (${ol.maxDaysOverdue} Tage, ${ol.tenantNames.join(', ')}).`,
      linkTo: '/zahlungen?tab=mahnwesen',
    });
  }

  const currentYear = new Date().getFullYear();
  const expenseAgg = toPlainRow<{
    total_cents: number;
    allocatable_cents: number;
    non_allocatable_cents: number;
    cnt: number;
  }>(
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total_cents,
                COALESCE(SUM(CASE WHEN is_allocatable = 1 THEN amount_cents ELSE 0 END), 0) AS allocatable_cents,
                COALESCE(SUM(CASE WHEN is_allocatable = 0 THEN amount_cents ELSE 0 END), 0) AS non_allocatable_cents,
                COUNT(*) AS cnt
         FROM expenses
         WHERE substr(payment_date, 1, 4) = ?`
      )
      .get(String(currentYear))
  );

  const today = todayIsoDate();
  const warnLimit = addDaysIso(today, 30);
  const infoLimit = addDaysIso(today, 90);
  const calibrationMeters = toPlainRows<{
    id: number;
    meter_number: string;
    meter_type: MeterType;
    calibration_valid_until: string;
    unit_code: string | null;
  }>(
    db
      .prepare(
        `SELECT m.id, m.meter_number, m.meter_type, m.calibration_valid_until, u.code AS unit_code
         FROM meters m
         LEFT JOIN units u ON u.id = m.unit_id
         WHERE m.is_active = 1
           AND m.calibration_valid_until IS NOT NULL
           AND m.calibration_valid_until <= ?
         ORDER BY m.calibration_valid_until ASC`
      )
      .all(infoLimit)
  );

  for (const cm of calibrationMeters) {
    const isExpired = cm.calibration_valid_until < today;
    const isUrgent = cm.calibration_valid_until <= warnLimit;
    const scopeLabel = cm.unit_code ? cm.unit_code : 'Haus (Allgemein)';
    alerts.push({
      type: 'meter_calibration',
      severity: isExpired || isUrgent ? 'warning' : 'info',
      title: isExpired
        ? `Eichfrist abgelaufen: ${cm.meter_number} (${scopeLabel})`
        : `Eichfrist läuft bald ab: ${cm.meter_number} (${scopeLabel})`,
      description: `${METER_TYPE_LABELS[cm.meter_type]} · Eichfrist bis ${formatDateDe(cm.calibration_valid_until)}.`,
      linkTo: '/zaehler',
    });
  }

  const ticketAgg = toPlainRow<{
    open_cnt: number;
    urgent_cnt: number;
  }>(
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status IN ('open', 'in_progress', 'waiting') THEN 1 ELSE 0 END) AS open_cnt,
           SUM(CASE WHEN status IN ('open', 'in_progress', 'waiting') AND (priority = 'urgent' OR (due_date IS NOT NULL AND due_date < ?)) THEN 1 ELSE 0 END) AS urgent_cnt
         FROM maintenance_tickets`
      )
      .get(today)
  );

  const urgentTickets = toPlainRows<{
    id: number;
    title: string;
    priority: string;
    due_date: string | null;
    unit_code: string | null;
  }>(
    db
      .prepare(
        `SELECT mt.id, mt.title, mt.priority, mt.due_date, u.code AS unit_code
         FROM maintenance_tickets mt
         LEFT JOIN units u ON u.id = mt.unit_id
         WHERE mt.status IN ('open', 'in_progress', 'waiting')
           AND (mt.priority = 'urgent' OR (mt.due_date IS NOT NULL AND mt.due_date < ?))
         ORDER BY CASE mt.priority WHEN 'urgent' THEN 0 ELSE 1 END ASC, mt.due_date ASC`
      )
      .all(today)
  );

  for (const ut of urgentTickets) {
    const scope = ut.unit_code ? ut.unit_code : 'Haus';
    const isOverdue = ut.due_date !== null && ut.due_date < today;
    alerts.push({
      type: 'maintenance_urgent',
      severity: 'warning',
      title: `Reparatur ${ut.priority === 'urgent' ? 'dringend' : 'überfällig'}: ${ut.title} (${scope})`,
      description: isOverdue
        ? `Fälligkeit überschritten (${formatDateDe(ut.due_date)}).`
        : 'Als dringend / Notfall markiert.',
      linkTo: '/instandhaltung?tab=tickets',
    });
  }

  const eventSoonLimit = addDaysIso(today, 14);
  const eventAgg = toPlainRow<{
    upcoming_cnt: number;
    overdue_cnt: number;
  }>(
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'open' AND event_date >= ? AND event_date <= ? THEN 1 ELSE 0 END) AS upcoming_cnt,
           SUM(CASE WHEN status = 'open' AND event_date < ? THEN 1 ELSE 0 END) AS overdue_cnt
         FROM calendar_events`
      )
      .get(today, eventSoonLimit, today)
  );

  const dueEvents = toPlainRows<{
    id: number;
    title: string;
    event_date: string;
  }>(
    db
      .prepare(
        `SELECT id, title, event_date
         FROM calendar_events
         WHERE status = 'open' AND event_date <= ?
         ORDER BY event_date ASC`
      )
      .all(eventSoonLimit)
  );

  for (const ev of dueEvents) {
    const isOverdue = ev.event_date < today;
    alerts.push({
      type: 'calendar_due',
      severity: isOverdue ? 'warning' : 'info',
      title: isOverdue ? `Frist überfällig: ${ev.title}` : `Termin demnächst: ${ev.title}`,
      description: `Datum: ${formatDateDe(ev.event_date)}.`,
      linkTo: '/instandhaltung?tab=kalender',
    });
  }

  return {
    property,
    counts: {
      totalUnits: units.length,
      apartmentCount: apartments.length,
      otherUnitCount: otherUnits.length,
      rentedApartments,
      vacantApartments,
      ownerOccupiedApartments,
      occupancyRatePercent,
    },
    areas: {
      totalLivingAreaSqm: Math.round(totalLivingAreaSqm * 100) / 100,
      rentedLivingAreaSqm: Math.round(rentedLivingAreaSqm * 100) / 100,
    },
    monthlyTarget: {
      coldRentCents,
      operatingAdvanceCents,
      heatingAdvanceCents,
      otherCostsCents,
      totalWarmRentCents,
    },
    deposits: {
      totalExpectedCents,
      totalPaidCents,
      openCount,
      openCents,
    },
    currentMonthPayments: {
      billingMonth,
      totalDueCents: monthOverview.summary.totalDueCents,
      totalPaidCents: monthOverview.summary.totalPaidCents,
      totalOpenCents: monthOverview.summary.totalOpenCents,
      paidCount: monthOverview.summary.paidCount,
      partialCount: monthOverview.summary.partialCount,
      openCount: monthOverview.summary.openCount,
      overdueCount: monthOverview.summary.overdueCount,
      unassignedTransactionsCount: unassignedRow?.cnt ?? 0,
    },
    currentYearExpenses: {
      year: currentYear,
      totalCents: expenseAgg?.total_cents ?? 0,
      allocatableCents: expenseAgg?.allocatable_cents ?? 0,
      nonAllocatableCents: expenseAgg?.non_allocatable_cents ?? 0,
      count: expenseAgg?.cnt ?? 0,
    },
    maintenance: {
      openTicketsCount: ticketAgg?.open_cnt ?? 0,
      urgentTicketsCount: ticketAgg?.urgent_cnt ?? 0,
      upcomingEventsCount: eventAgg?.upcoming_cnt ?? 0,
      overdueEventsCount: eventAgg?.overdue_cnt ?? 0,
    },
    alerts,
    units,
  };
}
