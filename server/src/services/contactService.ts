import type { DatabaseSync } from 'node:sqlite';
import type {
  Contact,
  ContactCategory,
  ContactType,
  CreateContactInput,
  UpdateContactInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

interface ContactRow {
  [key: string]: unknown;
  id: number;
  category: ContactCategory;
  contact_type: ContactType;
  company_name: string | null;
  salutation: string | null;
  first_name: string | null;
  last_name: string | null;
  trade: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  website: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  iban: string | null;
  bic: string | null;
  customer_number: string | null;
  creditor_number: string | null;
  notes: string | null;
  is_favorite: number;
  google_resource_name: string | null;
  google_etag: string | null;
  google_synced_at: string | null;
  google_needs_category: number;
  open_tickets_count?: number;
  total_tickets_count?: number;
  created_at: string;
  updated_at: string;
}

function computeDisplayName(row: {
  company_name: string | null;
  first_name: string | null;
  last_name: string | null;
}): string {
  if (row.company_name && row.company_name.trim() !== '') {
    return row.company_name.trim();
  }
  const personName = [row.first_name, row.last_name]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return personName || 'Unbenannter Kontakt';
}

function mapContactRow(row: ContactRow): Contact {
  return {
    id: row.id,
    category: row.category,
    contactType: row.contact_type,
    companyName: row.company_name,
    salutation: row.salutation,
    firstName: row.first_name,
    lastName: row.last_name,
    displayName: computeDisplayName(row),
    trade: row.trade,
    email: row.email,
    phone: row.phone,
    mobile: row.mobile,
    website: row.website,
    street: row.street,
    postalCode: row.postal_code,
    city: row.city,
    iban: row.iban,
    bic: row.bic,
    customerNumber: row.customer_number,
    creditorNumber: row.creditor_number,
    notes: row.notes,
    isFavorite: row.is_favorite === 1,
    openTicketsCount: row.open_tickets_count ?? 0,
    totalTicketsCount: row.total_tickets_count ?? 0,
    googleResourceName: row.google_resource_name ?? null,
    googleSyncedAt: row.google_synced_at ?? null,
    googleNeedsCategory: row.google_needs_category === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ListContactsFilters {
  category?: ContactCategory;
  search?: string;
  favoritesOnly?: boolean;
}

export function listContacts(
  db: DatabaseSync,
  filters: ListContactsFilters = {}
): Contact[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.category) {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters.favoritesOnly) {
    conditions.push('is_favorite = 1');
  }
  if (filters.search && filters.search.trim() !== '') {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push(
      `(LOWER(COALESCE(company_name, '')) LIKE ?
        OR LOWER(COALESCE(first_name, '')) LIKE ?
        OR LOWER(COALESCE(last_name, '')) LIKE ?
        OR LOWER(COALESCE(trade, '')) LIKE ?
        OR LOWER(COALESCE(email, '')) LIKE ?
        OR LOWER(COALESCE(phone, '')) LIKE ?
        OR LOWER(COALESCE(mobile, '')) LIKE ?
        OR LOWER(COALESCE(city, '')) LIKE ?
        OR LOWER(COALESCE(customer_number, '')) LIKE ?
        OR LOWER(COALESCE(creditor_number, '')) LIKE ?
        OR LOWER(COALESCE(notes, '')) LIKE ?)`
    );
    params.push(q, q, q, q, q, q, q, q, q, q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<ContactRow>(
    db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM maintenance_tickets mt WHERE mt.contact_id = c.id AND mt.status IN ('open', 'in_progress', 'waiting')) AS open_tickets_count,
                (SELECT COUNT(*) FROM maintenance_tickets mt WHERE mt.contact_id = c.id) AS total_tickets_count
         FROM contacts c ${where}
         ORDER BY c.is_favorite DESC, c.category ASC,
                  LOWER(COALESCE(NULLIF(c.company_name, ''), c.last_name, c.first_name, '')) ASC`
      )
      .all(...params)
  );

  return rows.map(mapContactRow);
}

export function getContact(db: DatabaseSync, id: number): Contact {
  const row = toPlainRow<ContactRow>(
    db
      .prepare(
        `SELECT c.*,
                (SELECT COUNT(*) FROM maintenance_tickets mt WHERE mt.contact_id = c.id AND mt.status IN ('open', 'in_progress', 'waiting')) AS open_tickets_count,
                (SELECT COUNT(*) FROM maintenance_tickets mt WHERE mt.contact_id = c.id) AS total_tickets_count
         FROM contacts c WHERE c.id = ?`
      )
      .get(id)
  );
  if (!row) {
    throw new AppError(404, 'Kontakt nicht gefunden.');
  }
  return mapContactRow(row);
}

export function createContact(db: DatabaseSync, input: CreateContactInput): Contact {
  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);

  const res = db
    .prepare(
      `INSERT INTO contacts (
        category, contact_type, company_name, salutation, first_name, last_name,
        trade, email, phone, mobile, website, street, postal_code, city,
        iban, bic, customer_number, creditor_number, notes, is_favorite,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    )
    .run(
      input.category,
      input.contactType,
      clean(input.companyName),
      clean(input.salutation),
      clean(input.firstName),
      clean(input.lastName),
      clean(input.trade),
      clean(input.email),
      clean(input.phone),
      clean(input.mobile),
      clean(input.website),
      clean(input.street),
      clean(input.postalCode),
      clean(input.city),
      clean(input.iban),
      clean(input.bic),
      clean(input.customerNumber),
      clean(input.creditorNumber),
      clean(input.notes),
      input.isFavorite ? 1 : 0
    );

  return getContact(db, Number(res.lastInsertRowid));
}

export function updateContact(
  db: DatabaseSync,
  id: number,
  input: UpdateContactInput
): Contact {
  const existing = toPlainRow<ContactRow>(db.prepare('SELECT * FROM contacts WHERE id = ?').get(id));
  if (!existing) {
    throw new AppError(404, 'Kontakt nicht gefunden.');
  }

  const clean = (v: string | null | undefined, fallback: string | null) =>
    v === undefined ? fallback : v === '' ? null : v;

  const nextCompany = clean(input.companyName, existing.company_name);
  const nextFirst = clean(input.firstName, existing.first_name);
  const nextLast = clean(input.lastName, existing.last_name);
  if (!nextCompany && !nextFirst && !nextLast) {
    throw new AppError(
      400,
      'Bitte mindestens einen Firmennamen oder einen Vor-/Nachnamen angeben.'
    );
  }

  db.prepare(
    `UPDATE contacts
     SET category = ?,
         contact_type = ?,
         company_name = ?,
         salutation = ?,
         first_name = ?,
         last_name = ?,
         trade = ?,
         email = ?,
         phone = ?,
         mobile = ?,
         website = ?,
         street = ?,
         postal_code = ?,
         city = ?,
         iban = ?,
         bic = ?,
         customer_number = ?,
         creditor_number = ?,
         notes = ?,
         is_favorite = ?,
         google_needs_category = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    input.category ?? existing.category,
    input.contactType ?? existing.contact_type,
    nextCompany,
    clean(input.salutation, existing.salutation),
    nextFirst,
    nextLast,
    clean(input.trade, existing.trade),
    clean(input.email, existing.email),
    clean(input.phone, existing.phone),
    clean(input.mobile, existing.mobile),
    clean(input.website, existing.website),
    clean(input.street, existing.street),
    clean(input.postalCode, existing.postal_code),
    clean(input.city, existing.city),
    clean(input.iban, existing.iban),
    clean(input.bic, existing.bic),
    clean(input.customerNumber, existing.customer_number),
    clean(input.creditorNumber, existing.creditor_number),
    clean(input.notes, existing.notes),
    input.isFavorite === undefined ? existing.is_favorite : input.isFavorite ? 1 : 0,
    input.category !== undefined ? 0 : existing.google_needs_category,
    id
  );

  return getContact(db, id);
}

export function deleteContact(db: DatabaseSync, id: number): void {
  const existing = toPlainRow<ContactRow>(db.prepare('SELECT id FROM contacts WHERE id = ?').get(id));
  if (!existing) {
    throw new AppError(404, 'Kontakt nicht gefunden.');
  }
  db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
}
