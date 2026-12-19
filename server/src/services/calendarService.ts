import type { DatabaseSync } from 'node:sqlite';
import {
  METER_TYPE_LABELS,
  addDaysIso,
  addMonthsIso,
  formatDateDe,
  todayIsoDate,
  type CalendarEventDetail,
  type CalendarEventStatus,
  type CalendarEventType,
  type CalendarRecurrence,
  type CalendarTimelineItem,
  type CalendarUrgency,
  type CreateCalendarEventInput,
  type MeterType,
  type UpdateCalendarEventInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';

interface CalendarEventJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  title: string;
  event_type: CalendarEventType;
  event_date: string;
  event_time: string | null;
  reminder_days: number;
  recurrence: CalendarRecurrence;
  status: CalendarEventStatus;
  completed_at: string | null;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  lease_id: number | null;
  lease_unit_code: string | null;
  lease_start_date: string | null;
  contact_id: number | null;
  contact_company_name: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  ticket_id: number | null;
  ticket_title: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

const EVENT_SELECT = `
  SELECT ce.*,
         u.code AS unit_code,
         u.name AS unit_name,
         lu.code AS lease_unit_code,
         l.start_date AS lease_start_date,
         c.company_name AS contact_company_name,
         c.first_name AS contact_first_name,
         c.last_name AS contact_last_name,
         mt.title AS ticket_title
  FROM calendar_events ce
  LEFT JOIN units u ON u.id = ce.unit_id
  LEFT JOIN leases l ON l.id = ce.lease_id
  LEFT JOIN units lu ON lu.id = l.unit_id
  LEFT JOIN contacts c ON c.id = ce.contact_id
  LEFT JOIN maintenance_tickets mt ON mt.id = ce.ticket_id
`;

function mapEventRow(row: CalendarEventJoinedRow): CalendarEventDetail {
  const leaseLabel = row.lease_id
    ? `${row.lease_unit_code ?? 'Vertrag'} (ab ${formatDateDe(row.lease_start_date)})`
    : null;
  let contactName: string | null = null;
  if (row.contact_id) {
    if (row.contact_company_name && row.contact_company_name.trim() !== '') {
      contactName = row.contact_company_name.trim();
    } else {
      contactName =
        [row.contact_first_name, row.contact_last_name].filter(Boolean).join(' ').trim() || null;
    }
  }

  return {
    id: row.id,
    propertyId: row.property_id,
    title: row.title,
    eventType: row.event_type,
    eventDate: row.event_date,
    eventTime: row.event_time,
    reminderDays: row.reminder_days,
    recurrence: row.recurrence,
    status: row.status,
    completedAt: row.completed_at,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    leaseId: row.lease_id,
    leaseLabel,
    contactId: row.contact_id,
    contactName,
    ticketId: row.ticket_id,
    ticketTitle: row.ticket_title,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateEventLinks(
  db: DatabaseSync,
  links: {
    unitId: number | null;
    leaseId: number | null;
    contactId: number | null;
    ticketId: number | null;
  }
): void {
  if (links.unitId !== null && !db.prepare('SELECT id FROM units WHERE id = ?').get(links.unitId)) {
    throw new AppError(404, 'Verknüpfte Einheit nicht gefunden.');
  }
  if (
    links.leaseId !== null &&
    !db.prepare('SELECT id FROM leases WHERE id = ?').get(links.leaseId)
  ) {
    throw new AppError(404, 'Verknüpfter Mietvertrag nicht gefunden.');
  }
  if (
    links.contactId !== null &&
    !db.prepare('SELECT id FROM contacts WHERE id = ?').get(links.contactId)
  ) {
    throw new AppError(404, 'Verknüpfter Kontakt nicht gefunden.');
  }
  if (
    links.ticketId !== null &&
    !db.prepare('SELECT id FROM maintenance_tickets WHERE id = ?').get(links.ticketId)
  ) {
    throw new AppError(404, 'Verknüpftes Reparatur-Ticket nicht gefunden.');
  }
}

export interface ListCalendarEventsFilters {
  status?: CalendarEventStatus;
  eventType?: CalendarEventType;
  fromDate?: string;
  toDate?: string;
}

export function listCalendarEvents(
  db: DatabaseSync,
  filters: ListCalendarEventsFilters = {}
): CalendarEventDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status) {
    conditions.push('ce.status = ?');
    params.push(filters.status);
  }
  if (filters.eventType) {
    conditions.push('ce.event_type = ?');
    params.push(filters.eventType);
  }
  if (filters.fromDate) {
    conditions.push('ce.event_date >= ?');
    params.push(filters.fromDate);
  }
  if (filters.toDate) {
    conditions.push('ce.event_date <= ?');
    params.push(filters.toDate);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<CalendarEventJoinedRow>(
    db
      .prepare(
        `${EVENT_SELECT} ${where}
         ORDER BY CASE ce.status WHEN 'open' THEN 0 ELSE 1 END ASC,
                  ce.event_date ASC,
                  COALESCE(ce.event_time, '23:59') ASC,
                  ce.id ASC`
      )
      .all(...params)
  );

  return rows.map(mapEventRow);
}

export function getCalendarEvent(db: DatabaseSync, id: number): CalendarEventDetail {
  const row = toPlainRow<CalendarEventJoinedRow>(
    db.prepare(`${EVENT_SELECT} WHERE ce.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Termin / Frist nicht gefunden.');
  }
  return mapEventRow(row);
}

export function createCalendarEvent(
  db: DatabaseSync,
  input: CreateCalendarEventInput
): CalendarEventDetail {
  const links = {
    unitId: input.unitId ?? null,
    leaseId: input.leaseId ?? null,
    contactId: input.contactId ?? null,
    ticketId: input.ticketId ?? null,
  };
  validateEventLinks(db, links);

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);
  const completedAt = input.status === 'done' ? todayIsoDate() : null;
  const now = new Date().toISOString();

  const res = db
    .prepare(
      `INSERT INTO calendar_events (
        property_id, title, event_type, event_date, event_time,
        reminder_days, recurrence, status, completed_at,
        unit_id, lease_id, contact_id, ticket_id, notes,
        created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.title,
      input.eventType,
      input.eventDate,
      clean(input.eventTime),
      input.reminderDays,
      input.recurrence,
      input.status,
      completedAt,
      links.unitId,
      links.leaseId,
      links.contactId,
      links.ticketId,
      clean(input.notes),
      now,
      now
    );

  return getCalendarEvent(db, Number(res.lastInsertRowid));
}

export function updateCalendarEvent(
  db: DatabaseSync,
  id: number,
  input: UpdateCalendarEventInput
): CalendarEventDetail {
  const existing = getCalendarEvent(db, id);
  const links = {
    unitId: input.unitId !== undefined ? input.unitId : existing.unitId,
    leaseId: input.leaseId !== undefined ? input.leaseId : existing.leaseId,
    contactId: input.contactId !== undefined ? input.contactId : existing.contactId,
    ticketId: input.ticketId !== undefined ? input.ticketId : existing.ticketId,
  };
  validateEventLinks(db, links);

  const nextStatus = input.status ?? existing.status;
  let nextCompletedAt = existing.completedAt;
  if (input.status !== undefined) {
    nextCompletedAt = nextStatus === 'done' ? existing.completedAt ?? todayIsoDate() : null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE calendar_events
     SET title = ?,
         event_type = ?,
         event_date = ?,
         event_time = ?,
         reminder_days = ?,
         recurrence = ?,
         status = ?,
         completed_at = ?,
         unit_id = ?,
         lease_id = ?,
         contact_id = ?,
         ticket_id = ?,
         notes = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    input.title ?? existing.title,
    input.eventType ?? existing.eventType,
    input.eventDate ?? existing.eventDate,
    input.eventTime !== undefined ? input.eventTime : existing.eventTime,
    input.reminderDays ?? existing.reminderDays,
    input.recurrence ?? existing.recurrence,
    nextStatus,
    nextCompletedAt,
    links.unitId,
    links.leaseId,
    links.contactId,
    links.ticketId,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    id
  );

  return getCalendarEvent(db, id);
}

export function completeCalendarEvent(
  db: DatabaseSync,
  id: number
): { completed: CalendarEventDetail; nextEvent: CalendarEventDetail | null } {
  const existing = getCalendarEvent(db, id);
  if (existing.status === 'done') {
    throw new AppError(400, 'Dieser Termin ist bereits als erledigt markiert.');
  }

  const today = todayIsoDate();
  const now = new Date().toISOString();

  let nextEventId: number | null = null;
  withTransaction(db, () => {
    db.prepare(
      `UPDATE calendar_events
       SET status = 'done', completed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(today, now, id);

    if (existing.recurrence !== 'none') {
      const months =
        existing.recurrence === 'monthly'
          ? 1
          : existing.recurrence === 'quarterly'
            ? 3
            : 12;
      const nextDate = addMonthsIso(existing.eventDate, months);
      const res = db
        .prepare(
          `INSERT INTO calendar_events (
            property_id, title, event_type, event_date, event_time,
            reminder_days, recurrence, status, completed_at,
            unit_id, lease_id, contact_id, ticket_id, notes,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          existing.propertyId,
          existing.title,
          existing.eventType,
          nextDate,
          existing.eventTime,
          existing.reminderDays,
          existing.recurrence,
          existing.unitId,
          existing.leaseId,
          existing.contactId,
          existing.ticketId,
          existing.notes,
          now,
          now
        );
      nextEventId = Number(res.lastInsertRowid);
    }
  });

  return {
    completed: getCalendarEvent(db, id),
    nextEvent: nextEventId !== null ? getCalendarEvent(db, nextEventId) : null,
  };
}

export function deleteCalendarEvent(db: DatabaseSync, id: number): void {
  const existing = db.prepare('SELECT id FROM calendar_events WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Termin / Frist nicht gefunden.');
  }
  db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
}

function computeUrgency(
  status: CalendarEventStatus,
  eventDate: string,
  reminderDays: number,
  today: string
): CalendarUrgency {
  if (status !== 'open') return 'done';
  if (eventDate < today) return 'overdue';
  const warnLimit = addDaysIso(today, reminderDays);
  if (eventDate <= warnLimit) return 'soon';
  return 'upcoming';
}

export function getCalendarTimeline(
  db: DatabaseSync,
  options: {
    status?: CalendarEventStatus;
    eventType?: CalendarEventType;
    fromDate?: string;
    toDate?: string;
    includeAuto?: boolean;
  } = {}
): CalendarTimelineItem[] {
  const includeAuto = options.includeAuto !== false;
  const today = todayIsoDate();
  const items: CalendarTimelineItem[] = [];

  const manualEvents = listCalendarEvents(db, {
    status: options.status,
    eventType: options.eventType,
    fromDate: options.fromDate,
    toDate: options.toDate,
  });

  for (const ev of manualEvents) {
    const subtitleParts = [
      ev.unitCode ? `${ev.unitCode} (${ev.unitName ?? ''})` : null,
      ev.contactName ? `Kontakt: ${ev.contactName}` : null,
      ev.ticketTitle ? `Ticket: ${ev.ticketTitle}` : null,
      ev.notes,
    ].filter(Boolean);

    items.push({
      source: 'manual',
      id: `manual-${ev.id}`,
      eventDate: ev.eventDate,
      eventTime: ev.eventTime,
      title: ev.title,
      subtitle: subtitleParts.length > 0 ? subtitleParts.join(' · ') : null,
      eventType: ev.eventType,
      status: ev.status,
      urgency: computeUrgency(ev.status, ev.eventDate, ev.reminderDays, today),
      recurrence: ev.recurrence,
      linkTo: ev.ticketId
        ? '/instandhaltung?tab=tickets'
        : ev.leaseId
          ? `/vertraege/${ev.leaseId}`
          : ev.unitId
            ? `/einheiten/${ev.unitId}`
            : null,
      manualEvent: ev,
    });
  }

  if (includeAuto && (!options.status || options.status === 'open')) {
    // 1. Zähler-Eichfristen
    const meterRows = toPlainRows<{
      id: number;
      meter_number: string;
      meter_type: MeterType;
      calibration_valid_until: string;
      unit_code: string | null;
      unit_name: string | null;
    }>(
      db
        .prepare(
          `SELECT m.id, m.meter_number, m.meter_type, m.calibration_valid_until,
                  u.code AS unit_code, u.name AS unit_name
           FROM meters m
           LEFT JOIN units u ON u.id = m.unit_id
           WHERE m.is_active = 1 AND m.calibration_valid_until IS NOT NULL`
        )
        .all()
    );

    for (const m of meterRows) {
      const eventType: CalendarEventType = 'inspection';
      if (options.eventType && options.eventType !== eventType) continue;
      if (options.fromDate && m.calibration_valid_until < options.fromDate) continue;
      if (options.toDate && m.calibration_valid_until > options.toDate) continue;
      const scope = m.unit_code ? `${m.unit_code} (${m.unit_name ?? ''})` : 'Haus (Allgemein)';
      items.push({
        source: 'auto',
        id: `auto-meter-${m.id}`,
        eventDate: m.calibration_valid_until,
        eventTime: null,
        title: `Eichfrist Zähler ${m.meter_number}`,
        subtitle: `${METER_TYPE_LABELS[m.meter_type]} · ${scope}`,
        eventType,
        status: 'open',
        urgency: computeUrgency('open', m.calibration_valid_until, 90, today),
        recurrence: 'none',
        linkTo: '/zaehler',
      });
    }

    // 2. Gekündigte / befristete Mietverträge
    const leaseRows = toPlainRows<{
      id: number;
      end_date: string;
      status: string;
      unit_code: string;
      unit_name: string;
    }>(
      db
        .prepare(
          `SELECT l.id, l.end_date, l.status, u.code AS unit_code, u.name AS unit_name
           FROM leases l
           JOIN units u ON u.id = l.unit_id
           WHERE l.status IN ('active', 'terminated') AND l.end_date IS NOT NULL`
        )
        .all()
    );

    for (const l of leaseRows) {
      const eventType: CalendarEventType = 'lease_notice';
      if (options.eventType && options.eventType !== eventType) continue;
      if (options.fromDate && l.end_date < options.fromDate) continue;
      if (options.toDate && l.end_date > options.toDate) continue;
      items.push({
        source: 'auto',
        id: `auto-lease-${l.id}`,
        eventDate: l.end_date,
        eventTime: null,
        title: `Mietende ${l.unit_code} (${l.unit_name})`,
        subtitle:
          l.status === 'terminated'
            ? 'Gekündigter Mietvertrag · Auszug/Übergabe planen'
            : 'Befristetes Mietverhältnis endet',
        eventType,
        status: 'open',
        urgency: computeUrgency('open', l.end_date, 30, today),
        recurrence: 'none',
        linkTo: `/vertraege/${l.id}`,
      });
    }

    // 3. Offene Reparatur-Tickets mit Termin / Fälligkeit
    const ticketRows = toPlainRows<{
      id: number;
      title: string;
      due_date: string | null;
      scheduled_date: string | null;
      unit_code: string | null;
    }>(
      db
        .prepare(
          `SELECT mt.id, mt.title, mt.due_date, mt.scheduled_date, u.code AS unit_code
           FROM maintenance_tickets mt
           LEFT JOIN units u ON u.id = mt.unit_id
           WHERE mt.status IN ('open', 'in_progress', 'waiting')
             AND (mt.scheduled_date IS NOT NULL OR mt.due_date IS NOT NULL)`
        )
        .all()
    );

    for (const t of ticketRows) {
      const date = t.scheduled_date ?? t.due_date;
      if (!date) continue;
      const eventType: CalendarEventType = t.scheduled_date ? 'appointment' : 'maintenance';
      if (options.eventType && options.eventType !== eventType) continue;
      if (options.fromDate && date < options.fromDate) continue;
      if (options.toDate && date > options.toDate) continue;
      items.push({
        source: 'auto',
        id: `auto-ticket-${t.id}`,
        eventDate: date,
        eventTime: null,
        title: `${t.scheduled_date ? 'Handwerkertermin' : 'Ticket-Frist'}: ${t.title}`,
        subtitle: t.unit_code ? `Einheit ${t.unit_code}` : 'Haus (Allgemein)',
        eventType,
        status: 'open',
        urgency: computeUrgency('open', date, 7, today),
        recurrence: 'none',
        linkTo: '/instandhaltung?tab=tickets',
      });
    }

    // 4. Nebenkostenabrechnungs-Frist (§ 556 Abs. 3 BGB) für das Vorjahr
    const currentYear = Number(today.slice(0, 4));
    const prevYear = currentYear - 1;
    const finalizedPrevYear = db
      .prepare(
        "SELECT id FROM utility_settlements WHERE billing_year = ? AND status = 'finalized' LIMIT 1"
      )
      .get(prevYear);

    if (!finalizedPrevYear) {
      const deadlineDate = `${currentYear}-12-31`;
      const eventType: CalendarEventType = 'utility_deadline';
      const matchesFilters =
        (!options.eventType || options.eventType === eventType) &&
        (!options.fromDate || deadlineDate >= options.fromDate) &&
        (!options.toDate || deadlineDate <= options.toDate);
      if (matchesFilters) {
        items.push({
          source: 'auto',
          id: `auto-utility-${prevYear}`,
          eventDate: deadlineDate,
          eventTime: null,
          title: `Abrechnungsfrist Nebenkosten ${prevYear} (§ 556 Abs. 3 BGB)`,
          subtitle: `Noch keine abgeschlossene NK-Abrechnung für ${prevYear} vorhanden`,
          eventType,
          status: 'open',
          urgency: computeUrgency('open', deadlineDate, 45, today),
          recurrence: 'none',
          linkTo: '/nebenkosten',
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'open' ? -1 : 1;
    }
    if (a.eventDate !== b.eventDate) {
      return a.eventDate.localeCompare(b.eventDate);
    }
    const timeA = a.eventTime ?? '23:59';
    const timeB = b.eventTime ?? '23:59';
    if (timeA !== timeB) return timeA.localeCompare(timeB);
    return a.title.localeCompare(b.title, 'de');
  });

  return items;
}
