import type { DatabaseSync } from 'node:sqlite';
import {
  LETTER_TYPE_LABELS,
  formatDateDe,
  type CreateLetterInput,
  type LetterDetail,
  type LetterMetadata,
  type LetterStatus,
  type LetterType,
  type RentSchedule,
  type UpdateLetterInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';
import { uploadDocument } from './documentService.js';
import { addRentSchedule, getLeaseDetail } from './leaseService.js';
import { generateLetterPdfBuffer } from './letterPdfService.js';

interface LetterJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  letter_type: LetterType;
  status: LetterStatus;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  lease_id: number | null;
  tenant_id: number | null;
  tenant_first_name: string | null;
  tenant_last_name: string | null;
  contact_id: number | null;
  contact_company_name: string | null;
  contact_first_name: string | null;
  contact_last_name: string | null;
  letter_date: string;
  recipient_name: string;
  recipient_address: string | null;
  subject: string;
  salutation: string;
  body: string;
  closing: string;
  metadata_json: string | null;
  document_id: number | null;
  created_at: string;
  updated_at: string;
}

const LETTER_SELECT = `
  SELECT l.*,
         u.code AS unit_code,
         u.name AS unit_name,
         t.first_name AS tenant_first_name,
         t.last_name AS tenant_last_name,
         c.company_name AS contact_company_name,
         c.first_name AS contact_first_name,
         c.last_name AS contact_last_name
  FROM letters l
  LEFT JOIN units u ON u.id = l.unit_id
  LEFT JOIN tenants t ON t.id = l.tenant_id
  LEFT JOIN contacts c ON c.id = l.contact_id
`;

function safeParseMetadata(raw: string | null | undefined): NonNullable<LetterMetadata> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as NonNullable<LetterMetadata>) : null;
  } catch {
    return null;
  }
}

function mapLetterRow(row: LetterJoinedRow): LetterDetail {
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
    letterType: row.letter_type,
    status: row.status,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    leaseId: row.lease_id,
    tenantId: row.tenant_id,
    tenantName,
    contactId: row.contact_id,
    contactName,
    letterDate: row.letter_date,
    recipientName: row.recipient_name,
    recipientAddress: row.recipient_address,
    subject: row.subject,
    salutation: row.salutation,
    body: row.body,
    closing: row.closing,
    metadata: safeParseMetadata(row.metadata_json),
    documentId: row.document_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateLetterLinks(
  db: DatabaseSync,
  links: {
    unitId: number | null;
    leaseId: number | null;
    tenantId: number | null;
    contactId: number | null;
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
}

export function listLetters(
  db: DatabaseSync,
  filters: {
    letterType?: LetterType;
    status?: LetterStatus;
    leaseId?: number;
    unitId?: number;
  } = {}
): LetterDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.letterType) {
    conditions.push('l.letter_type = ?');
    params.push(filters.letterType);
  }
  if (filters.status) {
    conditions.push('l.status = ?');
    params.push(filters.status);
  }
  if (filters.leaseId !== undefined) {
    conditions.push('l.lease_id = ?');
    params.push(filters.leaseId);
  }
  if (filters.unitId !== undefined) {
    conditions.push('l.unit_id = ?');
    params.push(filters.unitId);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<LetterJoinedRow>(
    db
      .prepare(`${LETTER_SELECT} ${where} ORDER BY l.letter_date DESC, l.id DESC`)
      .all(...params)
  );

  return rows.map(mapLetterRow);
}

export function getLetter(db: DatabaseSync, id: number): LetterDetail {
  const row = toPlainRow<LetterJoinedRow>(
    db.prepare(`${LETTER_SELECT} WHERE l.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Schreiben nicht gefunden.');
  }
  return mapLetterRow(row);
}

export function createLetter(db: DatabaseSync, input: CreateLetterInput): LetterDetail {
  const links = {
    unitId: input.unitId ?? null,
    leaseId: input.leaseId ?? null,
    tenantId: input.tenantId ?? null,
    contactId: input.contactId ?? null,
  };
  validateLetterLinks(db, links);

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);
  const now = new Date().toISOString();

  const res = db
    .prepare(
      `INSERT INTO letters (
        property_id, letter_type, status, unit_id, lease_id, tenant_id, contact_id,
        letter_date, recipient_name, recipient_address, subject, salutation, body, closing,
        metadata_json, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.letterType,
      input.status,
      links.unitId,
      links.leaseId,
      links.tenantId,
      links.contactId,
      input.letterDate,
      input.recipientName,
      clean(input.recipientAddress),
      input.subject,
      input.salutation,
      input.body,
      input.closing || 'Mit freundlichen Grüßen',
      input.metadata ? JSON.stringify(input.metadata) : null,
      now,
      now
    );

  return getLetter(db, Number(res.lastInsertRowid));
}

export function updateLetter(
  db: DatabaseSync,
  id: number,
  input: UpdateLetterInput
): LetterDetail {
  const existing = getLetter(db, id);
  const links = {
    unitId: input.unitId !== undefined ? input.unitId : existing.unitId,
    leaseId: input.leaseId !== undefined ? input.leaseId : existing.leaseId,
    tenantId: input.tenantId !== undefined ? input.tenantId : existing.tenantId,
    contactId: input.contactId !== undefined ? input.contactId : existing.contactId,
  };
  validateLetterLinks(db, links);

  const nextMetadata =
    input.metadata !== undefined ? input.metadata : existing.metadata;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE letters
     SET letter_type = ?,
         status = ?,
         unit_id = ?,
         lease_id = ?,
         tenant_id = ?,
         contact_id = ?,
         letter_date = ?,
         recipient_name = ?,
         recipient_address = ?,
         subject = ?,
         salutation = ?,
         body = ?,
         closing = ?,
         metadata_json = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    input.letterType ?? existing.letterType,
    input.status ?? existing.status,
    links.unitId,
    links.leaseId,
    links.tenantId,
    links.contactId,
    input.letterDate ?? existing.letterDate,
    input.recipientName ?? existing.recipientName,
    input.recipientAddress !== undefined ? input.recipientAddress : existing.recipientAddress,
    input.subject ?? existing.subject,
    input.salutation ?? existing.salutation,
    input.body ?? existing.body,
    input.closing ?? existing.closing,
    nextMetadata ? JSON.stringify(nextMetadata) : null,
    now,
    id
  );

  return getLetter(db, id);
}

export function deleteLetter(db: DatabaseSync, id: number): void {
  const existing = db.prepare('SELECT id FROM letters WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Schreiben nicht gefunden.');
  }
  db.prepare('DELETE FROM letters WHERE id = ?').run(id);
}

export async function archiveLetterPdf(
  db: DatabaseSync,
  documentsDir: string,
  letterId: number
): Promise<LetterDetail> {
  const letter = getLetter(db, letterId);
  const { buffer, filename } = await generateLetterPdfBuffer(db, letterId);

  const archiveCategory =
    letter.letterType === 'house_rules'
      ? 'house_rules'
      : letter.letterType === 'heating_ventilation_guide'
        ? 'guide'
        : 'correspondence';

  const doc = uploadDocument(db, documentsDir, {
    title: `${LETTER_TYPE_LABELS[letter.letterType]} – ${letter.recipientName} (${formatDateDe(letter.letterDate)})`,
    category: archiveCategory,
    fileName: filename,
    mimeType: 'application/pdf',
    contentBase64: buffer.toString('base64'),
    documentDate: letter.letterDate,
    unitId: letter.unitId,
    leaseId: letter.leaseId,
    tenantId: letter.tenantId,
    notes: letter.subject,
  });

  db.prepare('UPDATE letters SET document_id = ?, updated_at = ? WHERE id = ?').run(
    doc.id,
    new Date().toISOString(),
    letterId
  );

  return getLetter(db, letterId);
}

export function applyRentIncreaseFromLetter(
  db: DatabaseSync,
  letterId: number
): { letter: LetterDetail; rentSchedule: RentSchedule } {
  const letter = getLetter(db, letterId);
  if (letter.letterType !== 'rent_increase') {
    throw new AppError(400, 'Nur Mieterhöhungsschreiben können in den Mietvertrag übernommen werden.');
  }
  if (!letter.leaseId) {
    throw new AppError(400, 'Dem Mieterhöhungsschreiben ist kein Mietvertrag zugeordnet.');
  }

  const meta = letter.metadata;
  if (!meta || typeof meta.newColdRentCents !== 'number' || !meta.effectiveDate) {
    throw new AppError(
      400,
      'Im Mieterhöhungsschreiben fehlen neue Kaltmiete oder Wirksamkeitsdatum.'
    );
  }
  if (meta.appliedRentScheduleId) {
    throw new AppError(409, 'Diese Mieterhöhung wurde bereits in den Mietvertrag übernommen.');
  }

  const lease = getLeaseDetail(db, letter.leaseId);
  const currentRent = lease.currentRent;

  const updatedLease = addRentSchedule(db, letter.leaseId, {
    validFrom: meta.effectiveDate,
    coldRentCents: meta.newColdRentCents,
    operatingCostAdvanceCents: currentRent?.operatingCostAdvanceCents ?? 0,
    heatingAdvanceCents: currentRent?.heatingAdvanceCents ?? 0,
    otherCostsCents: currentRent?.otherCostsCents ?? 0,
    reason: 'Mieterhöhung nach § 558 BGB',
    notes: `Übernommen aus Schreiben #${letter.id} vom ${formatDateDe(letter.letterDate)}`,
  });

  const createdSchedule = updatedLease.rentSchedules.find(
    (rs) => rs.validFrom === meta.effectiveDate
  );
  if (!createdSchedule) {
    throw new AppError(500, 'Neue Mietkondition konnte nach dem Anlegen nicht ermittelt werden.');
  }

  const nextMeta = {
    ...meta,
    appliedRentScheduleId: createdSchedule.id,
  };
  const nextStatus: LetterStatus = letter.status === 'draft' ? 'sent' : letter.status;

  db.prepare(
    'UPDATE letters SET metadata_json = ?, status = ?, updated_at = ? WHERE id = ?'
  ).run(JSON.stringify(nextMeta), nextStatus, new Date().toISOString(), letterId);

  return {
    letter: getLetter(db, letterId),
    rentSchedule: createdSchedule,
  };
}
