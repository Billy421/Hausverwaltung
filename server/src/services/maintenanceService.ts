import type { DatabaseSync } from 'node:sqlite';
import {
  todayIsoDate,
  type CreateMaintenanceTicketInput,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MaintenanceTicketDetail,
  type UpdateMaintenanceTicketInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

interface MaintenanceTicketJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  tenant_id: number | null;
  tenant_first_name: string | null;
  tenant_last_name: string | null;
  contact_id: number | null;
  contact_company_name: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  contact_phone: string | null;
  contact_mobile: string | null;
  contact_email: string | null;
  expense_id: number | null;
  expense_title: string | null;
  expense_amount_cents: number | null;
  title: string;
  description: string | null;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  reported_date: string;
  due_date: string | null;
  scheduled_date: string | null;
  completed_date: string | null;
  estimated_cost_cents: number | null;
  actual_cost_cents: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

const TICKET_SELECT = `
  SELECT mt.*,
         u.code AS unit_code,
         u.name AS unit_name,
         t.first_name AS tenant_first_name,
         t.last_name AS tenant_last_name,
         c.company_name AS contact_company_name,
         c.first_name AS contact_first_name,
         c.last_name AS contact_last_name,
         c.phone AS contact_phone,
         c.mobile AS contact_mobile,
         c.email AS contact_email,
         e.title AS expense_title,
         e.amount_cents AS expense_amount_cents
  FROM maintenance_tickets mt
  LEFT JOIN units u ON u.id = mt.unit_id
  LEFT JOIN tenants t ON t.id = mt.tenant_id
  LEFT JOIN contacts c ON c.id = mt.contact_id
  LEFT JOIN expenses e ON e.id = mt.expense_id
`;

function mapTicketRow(row: MaintenanceTicketJoinedRow): MaintenanceTicketDetail {
  const tenantName = row.tenant_id
    ? [row.tenant_first_name, row.tenant_last_name].filter(Boolean).join(' ') || null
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
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    tenantId: row.tenant_id,
    tenantName,
    contactId: row.contact_id,
    contactName,
    contactPhone: row.contact_phone ?? row.contact_mobile,
    contactEmail: row.contact_email,
    expenseId: row.expense_id,
    expenseTitle: row.expense_title,
    expenseAmountCents: row.expense_amount_cents,
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    reportedDate: row.reported_date,
    dueDate: row.due_date,
    scheduledDate: row.scheduled_date,
    completedDate: row.completed_date,
    estimatedCostCents: row.estimated_cost_cents,
    actualCostCents: row.actual_cost_cents,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateTicketLinks(
  db: DatabaseSync,
  links: {
    unitId: number | null;
    tenantId: number | null;
    contactId: number | null;
    expenseId: number | null;
  }
): void {
  if (links.unitId !== null && !db.prepare('SELECT id FROM units WHERE id = ?').get(links.unitId)) {
    throw new AppError(404, 'Verknüpfte Einheit nicht gefunden.');
  }
  if (
    links.tenantId !== null &&
    !db.prepare('SELECT id FROM tenants WHERE id = ?').get(links.tenantId)
  ) {
    throw new AppError(404, 'Verknüpfter Mieter nicht gefunden.');
  }
  if (
    links.contactId !== null &&
    !db.prepare('SELECT id FROM contacts WHERE id = ?').get(links.contactId)
  ) {
    throw new AppError(404, 'Verknüpfter Kontakt nicht gefunden.');
  }
  if (
    links.expenseId !== null &&
    !db.prepare('SELECT id FROM expenses WHERE id = ?').get(links.expenseId)
  ) {
    throw new AppError(404, 'Verknüpfte Ausgabe nicht gefunden.');
  }
}

export interface ListMaintenanceTicketsFilters {
  status?: MaintenanceStatus;
  priority?: MaintenancePriority;
  category?: MaintenanceCategory;
  unitId?: number;
  contactId?: number;
  onlyOpen?: boolean;
  search?: string;
}

export function listMaintenanceTickets(
  db: DatabaseSync,
  filters: ListMaintenanceTicketsFilters = {}
): MaintenanceTicketDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status) {
    conditions.push('mt.status = ?');
    params.push(filters.status);
  } else if (filters.onlyOpen) {
    conditions.push("mt.status IN ('open', 'in_progress', 'waiting')");
  }
  if (filters.priority) {
    conditions.push('mt.priority = ?');
    params.push(filters.priority);
  }
  if (filters.category) {
    conditions.push('mt.category = ?');
    params.push(filters.category);
  }
  if (filters.unitId !== undefined) {
    conditions.push('mt.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters.contactId !== undefined) {
    conditions.push('mt.contact_id = ?');
    params.push(filters.contactId);
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(
      `(LOWER(mt.title) LIKE ?
        OR LOWER(COALESCE(mt.description, '')) LIKE ?
        OR LOWER(COALESCE(mt.notes, '')) LIKE ?
        OR LOWER(COALESCE(u.code, '')) LIKE ?
        OR LOWER(COALESCE(u.name, '')) LIKE ?
        OR LOWER(COALESCE(c.company_name, '')) LIKE ?
        OR LOWER(COALESCE(c.last_name, '')) LIKE ?)`
    );
    params.push(q, q, q, q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<MaintenanceTicketJoinedRow>(
    db
      .prepare(
        `${TICKET_SELECT} ${where}
         ORDER BY
           CASE mt.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END ASC,
           CASE mt.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END ASC,
           CASE WHEN mt.due_date IS NULL THEN 1 ELSE 0 END ASC,
           mt.due_date ASC,
           mt.reported_date DESC,
           mt.id DESC`
      )
      .all(...params)
  );

  return rows.map(mapTicketRow);
}

export function getMaintenanceTicket(db: DatabaseSync, id: number): MaintenanceTicketDetail {
  const row = toPlainRow<MaintenanceTicketJoinedRow>(
    db.prepare(`${TICKET_SELECT} WHERE mt.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Reparatur-Ticket nicht gefunden.');
  }
  return mapTicketRow(row);
}

export function createMaintenanceTicket(
  db: DatabaseSync,
  input: CreateMaintenanceTicketInput
): MaintenanceTicketDetail {
  const links = {
    unitId: input.unitId ?? null,
    tenantId: input.tenantId ?? null,
    contactId: input.contactId ?? null,
    expenseId: input.expenseId ?? null,
  };
  validateTicketLinks(db, links);

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);
  const completedDate =
    input.status === 'completed'
      ? clean(input.completedDate) ?? todayIsoDate()
      : clean(input.completedDate);

  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO maintenance_tickets (
        property_id, unit_id, tenant_id, contact_id, expense_id,
        title, description, category, priority, status,
        reported_date, due_date, scheduled_date, completed_date,
        estimated_cost_cents, actual_cost_cents, notes, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      links.unitId,
      links.tenantId,
      links.contactId,
      links.expenseId,
      input.title,
      clean(input.description),
      input.category,
      input.priority,
      input.status,
      input.reportedDate,
      clean(input.dueDate),
      clean(input.scheduledDate),
      completedDate,
      input.estimatedCostCents ?? null,
      input.actualCostCents ?? null,
      clean(input.notes),
      now,
      now
    );

  return getMaintenanceTicket(db, Number(res.lastInsertRowid));
}

export function updateMaintenanceTicket(
  db: DatabaseSync,
  id: number,
  input: UpdateMaintenanceTicketInput
): MaintenanceTicketDetail {
  const existing = getMaintenanceTicket(db, id);
  const links = {
    unitId: input.unitId !== undefined ? input.unitId : existing.unitId,
    tenantId: input.tenantId !== undefined ? input.tenantId : existing.tenantId,
    contactId: input.contactId !== undefined ? input.contactId : existing.contactId,
    expenseId: input.expenseId !== undefined ? input.expenseId : existing.expenseId,
  };
  validateTicketLinks(db, links);

  const nextStatus = input.status ?? existing.status;
  let nextCompletedDate =
    input.completedDate !== undefined ? input.completedDate : existing.completedDate;

  if (input.status !== undefined) {
    if (nextStatus === 'completed' && !nextCompletedDate) {
      nextCompletedDate = todayIsoDate();
    } else if (nextStatus !== 'completed' && input.completedDate === undefined) {
      nextCompletedDate = null;
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE maintenance_tickets
     SET unit_id = ?,
         tenant_id = ?,
         contact_id = ?,
         expense_id = ?,
         title = ?,
         description = ?,
         category = ?,
         priority = ?,
         status = ?,
         reported_date = ?,
         due_date = ?,
         scheduled_date = ?,
         completed_date = ?,
         estimated_cost_cents = ?,
         actual_cost_cents = ?,
         notes = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    links.unitId,
    links.tenantId,
    links.contactId,
    links.expenseId,
    input.title ?? existing.title,
    input.description !== undefined ? input.description : existing.description,
    input.category ?? existing.category,
    input.priority ?? existing.priority,
    nextStatus,
    input.reportedDate ?? existing.reportedDate,
    input.dueDate !== undefined ? input.dueDate : existing.dueDate,
    input.scheduledDate !== undefined ? input.scheduledDate : existing.scheduledDate,
    nextCompletedDate,
    input.estimatedCostCents !== undefined
      ? input.estimatedCostCents
      : existing.estimatedCostCents,
    input.actualCostCents !== undefined ? input.actualCostCents : existing.actualCostCents,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    id
  );

  return getMaintenanceTicket(db, id);
}

export function deleteMaintenanceTicket(db: DatabaseSync, id: number): void {
  const existing = db.prepare('SELECT id FROM maintenance_tickets WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Reparatur-Ticket nicht gefunden.');
  }
  db.prepare('DELETE FROM maintenance_tickets WHERE id = ?').run(id);
}
