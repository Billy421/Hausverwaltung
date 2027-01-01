import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  extractImageCaptureDateFromBytes,
  type DocumentCategory,
  type DocumentDetail,
  type UpdateDocumentInput,
  type UploadDocumentInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

const INLINE_PREVIEW_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

interface DocumentJoinedRow {
  [key: string]: unknown;
  id: number;
  title: string;
  category: DocumentCategory;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size_bytes: number;
  sha256: string;
  document_date: string | null;
  expense_id: number | null;
  expense_title: string | null;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  lease_id: number | null;
  lease_unit_code: string | null;
  lease_start_date: string | null;
  tenant_id: number | null;
  tenant_first_name: string | null;
  tenant_last_name: string | null;
  meter_reading_id: number | null;
  maintenance_ticket_id: number | null;
  maintenance_ticket_title: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function mapDocumentRow(row: DocumentJoinedRow, linkedMeterReadingIds: number[] = []): DocumentDetail {
  const leaseLabel = row.lease_id
    ? `${row.lease_unit_code ?? 'Vertrag'} (ab ${row.lease_start_date ?? ''})`
    : null;
  const tenantName = row.tenant_id
    ? [row.tenant_first_name, row.tenant_last_name].filter(Boolean).join(' ') || null
    : null;

  const meterReadingIds = Array.from(
    new Set([
      ...(row.meter_reading_id !== null ? [row.meter_reading_id] : []),
      ...linkedMeterReadingIds,
    ])
  ).sort((a, b) => a - b);

  return {
    id: row.id,
    title: row.title,
    category: row.category,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    sha256: row.sha256,
    documentDate: row.document_date,
    expenseId: row.expense_id,
    expenseTitle: row.expense_title,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    leaseId: row.lease_id,
    leaseLabel,
    tenantId: row.tenant_id,
    tenantName,
    meterReadingId: row.meter_reading_id ?? meterReadingIds[0] ?? null,
    meterReadingIds,
    maintenanceTicketId: row.maintenance_ticket_id,
    maintenanceTicketTitle: row.maintenance_ticket_title,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function loadLinkedMeterReadingIds(
  db: DatabaseSync,
  documentIds: number[]
): Map<number, number[]> {
  const map = new Map<number, number[]>();
  if (documentIds.length === 0) return map;
  const placeholders = documentIds.map(() => '?').join(', ');
  const rows = toPlainRows<{
    [key: string]: unknown;
    document_id: number;
    meter_reading_id: number;
  }>(
    db
      .prepare(
        `SELECT document_id, meter_reading_id
         FROM document_meter_readings
         WHERE document_id IN (${placeholders})
         ORDER BY meter_reading_id ASC`
      )
      .all(...documentIds)
  );
  for (const row of rows) {
    const list = map.get(row.document_id) ?? [];
    list.push(row.meter_reading_id);
    map.set(row.document_id, list);
  }
  return map;
}

function normalizeMeterReadingIds(
  singleId: number | null | undefined,
  multipleIds: number[] | undefined
): number[] {
  const merged = new Set<number>();
  if (typeof singleId === 'number' && Number.isInteger(singleId) && singleId > 0) {
    merged.add(singleId);
  }
  if (Array.isArray(multipleIds)) {
    for (const id of multipleIds) {
      if (Number.isInteger(id) && id > 0) merged.add(id);
    }
  }
  return Array.from(merged).sort((a, b) => a - b);
}

function syncDocumentMeterReadingLinks(
  db: DatabaseSync,
  documentId: number,
  meterReadingIds: number[]
): void {
  db.prepare('DELETE FROM document_meter_readings WHERE document_id = ?').run(documentId);
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO document_meter_readings (document_id, meter_reading_id) VALUES (?, ?)'
  );
  for (const readingId of meterReadingIds) {
    stmt.run(documentId, readingId);
  }
}

const DOCUMENT_SELECT = `
  SELECT d.*,
         e.title AS expense_title,
         u.code AS unit_code,
         u.name AS unit_name,
         lu.code AS lease_unit_code,
         l.start_date AS lease_start_date,
         t.first_name AS tenant_first_name,
         t.last_name AS tenant_last_name,
         mt.title AS maintenance_ticket_title
  FROM documents d
  LEFT JOIN expenses e ON e.id = d.expense_id
  LEFT JOIN units u ON u.id = d.unit_id
  LEFT JOIN leases l ON l.id = d.lease_id
  LEFT JOIN units lu ON lu.id = l.unit_id
  LEFT JOIN tenants t ON t.id = d.tenant_id
  LEFT JOIN maintenance_tickets mt ON mt.id = d.maintenance_ticket_id
`;

function validateDocumentLinks(
  db: DatabaseSync,
  links: {
    expenseId: number | null;
    unitId: number | null;
    leaseId: number | null;
    tenantId: number | null;
    meterReadingIds: number[];
    maintenanceTicketId: number | null;
  }
): void {
  if (links.expenseId !== null) {
    if (!db.prepare('SELECT id FROM expenses WHERE id = ?').get(links.expenseId)) {
      throw new AppError(404, 'Verknüpfte Ausgabe nicht gefunden.');
    }
  }
  if (links.unitId !== null) {
    if (!db.prepare('SELECT id FROM units WHERE id = ?').get(links.unitId)) {
      throw new AppError(404, 'Verknüpfte Einheit nicht gefunden.');
    }
  }
  if (links.leaseId !== null) {
    if (!db.prepare('SELECT id FROM leases WHERE id = ?').get(links.leaseId)) {
      throw new AppError(404, 'Verknüpfter Mietvertrag nicht gefunden.');
    }
  }
  if (links.tenantId !== null) {
    if (!db.prepare('SELECT id FROM tenants WHERE id = ?').get(links.tenantId)) {
      throw new AppError(404, 'Verknüpfter Mieter nicht gefunden.');
    }
  }
  for (const readingId of links.meterReadingIds) {
    if (!db.prepare('SELECT id FROM meter_readings WHERE id = ?').get(readingId)) {
      throw new AppError(404, 'Verknüpfte Zählerablesung nicht gefunden.');
    }
  }
  if (links.maintenanceTicketId !== null) {
    if (
      !db.prepare('SELECT id FROM maintenance_tickets WHERE id = ?').get(links.maintenanceTicketId)
    ) {
      throw new AppError(404, 'Verknüpftes Reparatur-Ticket nicht gefunden.');
    }
  }
}

function sanitizeExtension(fileName: string): string {
  const base = path.basename(fileName);
  const rawExt = path.extname(base).toLowerCase();
  if (/^\.[a-z0-9]{1,10}$/.test(rawExt)) {
    return rawExt;
  }
  return '';
}

function decodeBase64Content(rawContent: string): Buffer {
  const stripped = rawContent.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/]*={0,2}$/.test(stripped) || stripped.length % 4 !== 0) {
    throw new AppError(400, 'Ungültige Base64-Dateidaten.');
  }
  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, 'Die hochgeladene Datei ist leer.');
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new AppError(400, 'Die Datei überschreitet die maximale Größe von 15 MB.');
  }
  return buffer;
}

export function listDocuments(
  db: DatabaseSync,
  filters?: {
    category?: DocumentCategory;
    expenseId?: number;
    unitId?: number;
    leaseId?: number;
    tenantId?: number;
    meterReadingId?: number;
    maintenanceTicketId?: number;
    search?: string;
  }
): DocumentDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.category) {
    conditions.push('d.category = ?');
    params.push(filters.category);
  }
  if (filters?.expenseId !== undefined) {
    conditions.push('d.expense_id = ?');
    params.push(filters.expenseId);
  }
  if (filters?.unitId !== undefined) {
    conditions.push('d.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters?.leaseId !== undefined) {
    conditions.push('d.lease_id = ?');
    params.push(filters.leaseId);
  }
  if (filters?.tenantId !== undefined) {
    conditions.push('d.tenant_id = ?');
    params.push(filters.tenantId);
  }
  if (filters?.meterReadingId !== undefined) {
    conditions.push(
      '(d.meter_reading_id = ? OR EXISTS (SELECT 1 FROM document_meter_readings dmr WHERE dmr.document_id = d.id AND dmr.meter_reading_id = ?))'
    );
    params.push(filters.meterReadingId, filters.meterReadingId);
  }
  if (filters?.maintenanceTicketId !== undefined) {
    conditions.push('d.maintenance_ticket_id = ?');
    params.push(filters.maintenanceTicketId);
  }
  if (filters?.search && filters.search.trim() !== '') {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      '(d.title LIKE ? OR d.original_filename LIKE ? OR COALESCE(d.notes, \'\') LIKE ? OR COALESCE(e.title, \'\') LIKE ? OR COALESCE(mt.title, \'\') LIKE ?)'
    );
    params.push(term, term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<DocumentJoinedRow>(
    db
      .prepare(
        `${DOCUMENT_SELECT} ${whereClause}
         ORDER BY COALESCE(d.document_date, substr(d.created_at, 1, 10)) DESC, d.id DESC`
      )
      .all(...params)
  );

  const linkedByDoc = loadLinkedMeterReadingIds(
    db,
    rows.map((r) => r.id)
  );
  return rows.map((row) => mapDocumentRow(row, linkedByDoc.get(row.id) ?? []));
}

export function getDocumentById(db: DatabaseSync, id: number): DocumentDetail {
  const row = toPlainRow<DocumentJoinedRow>(
    db.prepare(`${DOCUMENT_SELECT} WHERE d.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Dokument nicht gefunden.');
  }
  const linkedByDoc = loadLinkedMeterReadingIds(db, [row.id]);
  return mapDocumentRow(row, linkedByDoc.get(row.id) ?? []);
}

export function uploadDocument(
  db: DatabaseSync,
  documentsDir: string,
  input: UploadDocumentInput
): DocumentDetail {
  const buffer = decodeBase64Content(input.contentBase64);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  const originalFilename = path.basename(input.fileName).trim() || 'dokument';
  const safeExt = sanitizeExtension(originalFilename);
  const storedFilename = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}${safeExt}`;

  const meterReadingIds = normalizeMeterReadingIds(input.meterReadingId, input.meterReadingIds);
  const links = {
    expenseId: input.expenseId ?? null,
    unitId: input.unitId ?? null,
    leaseId: input.leaseId ?? null,
    tenantId: input.tenantId ?? null,
    meterReadingId: meterReadingIds[0] ?? null,
    meterReadingIds,
    maintenanceTicketId: input.maintenanceTicketId ?? null,
  };
  validateDocumentLinks(db, links);

  const normalizedMimeType = input.mimeType.trim() || 'application/octet-stream';
  const resolvedDocumentDate =
    input.documentDate ??
    (normalizedMimeType.toLowerCase().startsWith('image/')
      ? extractImageCaptureDateFromBytes(buffer, { fileName: originalFilename })
      : null);

  fs.mkdirSync(documentsDir, { recursive: true });
  const targetPath = path.join(documentsDir, storedFilename);
  fs.writeFileSync(targetPath, buffer);

  try {
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO documents (
          title, category, original_filename, stored_filename, mime_type,
          file_size_bytes, sha256, document_date,
          expense_id, unit_id, lease_id, tenant_id, meter_reading_id, maintenance_ticket_id,
          notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.title,
        input.category,
        originalFilename,
        storedFilename,
        normalizedMimeType,
        buffer.length,
        sha256,
        resolvedDocumentDate,
        links.expenseId,
        links.unitId,
        links.leaseId,
        links.tenantId,
        links.meterReadingId,
        links.maintenanceTicketId,
        input.notes ?? null,
        now,
        now
      );

    const documentId = Number(res.lastInsertRowid);
    if (links.meterReadingIds.length > 0) {
      syncDocumentMeterReadingLinks(db, documentId, links.meterReadingIds);
    }

    return getDocumentById(db, documentId);
  } catch (err) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

export function updateDocument(
  db: DatabaseSync,
  id: number,
  input: UpdateDocumentInput
): DocumentDetail {
  const existing = getDocumentById(db, id);
  const meterReadingIds =
    input.meterReadingIds !== undefined
      ? normalizeMeterReadingIds(input.meterReadingId, input.meterReadingIds)
      : input.meterReadingId !== undefined
        ? normalizeMeterReadingIds(input.meterReadingId, undefined)
        : existing.meterReadingIds;

  const links = {
    expenseId: input.expenseId !== undefined ? input.expenseId : existing.expenseId,
    unitId: input.unitId !== undefined ? input.unitId : existing.unitId,
    leaseId: input.leaseId !== undefined ? input.leaseId : existing.leaseId,
    tenantId: input.tenantId !== undefined ? input.tenantId : existing.tenantId,
    meterReadingId: meterReadingIds[0] ?? null,
    meterReadingIds,
    maintenanceTicketId:
      input.maintenanceTicketId !== undefined
        ? input.maintenanceTicketId
        : existing.maintenanceTicketId,
  };
  validateDocumentLinks(db, links);

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE documents SET
      title = ?,
      category = ?,
      document_date = ?,
      expense_id = ?,
      unit_id = ?,
      lease_id = ?,
      tenant_id = ?,
      meter_reading_id = ?,
      maintenance_ticket_id = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ?`
  ).run(
    input.title ?? existing.title,
    input.category ?? existing.category,
    input.documentDate !== undefined ? input.documentDate : existing.documentDate,
    links.expenseId,
    links.unitId,
    links.leaseId,
    links.tenantId,
    links.meterReadingId,
    links.maintenanceTicketId,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    id
  );

  syncDocumentMeterReadingLinks(db, id, links.meterReadingIds);

  return getDocumentById(db, id);
}

function resolveSafeDocumentPath(documentsDir: string, storedFilename: string): string | null {
  if (
    !storedFilename ||
    storedFilename === '.' ||
    storedFilename === '..' ||
    storedFilename.includes('/') ||
    storedFilename.includes('\\')
  ) {
    return null;
  }
  const baseDir = path.resolve(documentsDir);
  const resolved = path.resolve(baseDir, storedFilename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function deleteDocument(db: DatabaseSync, documentsDir: string, id: number): void {
  const row = toPlainRow<{ id: number; stored_filename: string }>(
    db.prepare('SELECT id, stored_filename FROM documents WHERE id = ?').get(id)
  );
  if (!row) {
    throw new AppError(404, 'Dokument nicht gefunden.');
  }

  db.prepare('DELETE FROM documents WHERE id = ?').run(id);

  const filePath = resolveSafeDocumentPath(documentsDir, row.stored_filename);
  if (filePath) {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export function getDocumentFilePayload(
  db: DatabaseSync,
  documentsDir: string,
  id: number,
  forceDownload: boolean
): {
  buffer: Buffer;
  mimeType: string;
  contentDisposition: string;
} {
  const row = toPlainRow<{
    id: number;
    original_filename: string;
    stored_filename: string;
    mime_type: string;
  }>(
    db
      .prepare('SELECT id, original_filename, stored_filename, mime_type FROM documents WHERE id = ?')
      .get(id)
  );
  if (!row) {
    throw new AppError(404, 'Dokument nicht gefunden.');
  }

  const filePath = resolveSafeDocumentPath(documentsDir, row.stored_filename);
  if (!filePath) {
    throw new AppError(404, 'Dokumentdatei nicht gefunden.');
  }
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'Dokumentdatei auf dem Datenträger nicht gefunden.');
  }

  const buffer = fs.readFileSync(filePath);
  const canInline = !forceDownload && INLINE_PREVIEW_MIME_TYPES.has(row.mime_type.toLowerCase());
  const dispositionType = canInline ? 'inline' : 'attachment';
  const safeFilename = row.original_filename.replace(/["\\\r\n]/g, '_');
  const encodedFilename = encodeURIComponent(row.original_filename);

  return {
    buffer,
    mimeType: row.mime_type,
    contentDisposition: `${dispositionType}; filename="${safeFilename}"; filename*=UTF-8''${encodedFilename}`,
  };
}
