import type { DatabaseSync } from 'node:sqlite';
import {
  HANDOVER_PROTOCOL_TYPE_LABELS,
  formatDateDe,
  type CreateHandoverProtocolInput,
  type HandoverInventoryItem,
  type HandoverKeyItem,
  type HandoverMeterItem,
  type HandoverProtocolDetail,
  type HandoverProtocolType,
  type HandoverRoomItem,
  type MeterReadingType,
  type UpdateHandoverProtocolInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { uploadDocument } from './documentService.js';
import { generateHandoverProtocolPdfBuffer } from './handoverProtocolPdfService.js';

interface HandoverProtocolJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  lease_id: number | null;
  lease_start_date: string | null;
  protocol_type: HandoverProtocolType;
  protocol_date: string;
  landlord_representative: string | null;
  tenant_names: string | null;
  witness_names: string | null;
  keys_json: string;
  meters_json: string;
  rooms_json: string;
  inventory_json: string;
  general_notes: string | null;
  agreements: string | null;
  document_id: number | null;
  created_at: string;
  updated_at: string;
}

const PROTOCOL_SELECT = `
  SELECT hp.*,
         u.code AS unit_code,
         u.name AS unit_name,
         l.start_date AS lease_start_date
  FROM handover_protocols hp
  JOIN units u ON u.id = hp.unit_id
  LEFT JOIN leases l ON l.id = hp.lease_id
`;

function safeParseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapProtocolRow(row: HandoverProtocolJoinedRow): HandoverProtocolDetail {
  const leaseLabel = row.lease_id
    ? `${row.unit_code} (ab ${formatDateDe(row.lease_start_date)})`
    : null;

  return {
    id: row.id,
    propertyId: row.property_id,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    leaseId: row.lease_id,
    leaseLabel,
    protocolType: row.protocol_type,
    protocolDate: row.protocol_date,
    landlordRepresentative: row.landlord_representative,
    tenantNames: row.tenant_names,
    witnessNames: row.witness_names,
    keys: safeParseJsonArray<HandoverKeyItem>(row.keys_json),
    meters: safeParseJsonArray<HandoverMeterItem>(row.meters_json),
    rooms: safeParseJsonArray<HandoverRoomItem>(row.rooms_json),
    inventory: safeParseJsonArray<HandoverInventoryItem>(row.inventory_json),
    generalNotes: row.general_notes,
    agreements: row.agreements,
    documentId: row.document_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateProtocolLinks(
  db: DatabaseSync,
  unitId: number,
  leaseId: number | null
): void {
  if (!db.prepare('SELECT id FROM units WHERE id = ?').get(unitId)) {
    throw new AppError(404, 'Verknüpfte Einheit nicht gefunden.');
  }
  if (leaseId !== null) {
    const lease = toPlainRow<{ id: number; unit_id: number }>(
      db.prepare('SELECT id, unit_id FROM leases WHERE id = ?').get(leaseId)
    );
    if (!lease) {
      throw new AppError(404, 'Verknüpfter Mietvertrag nicht gefunden.');
    }
  }
}

export function listHandoverProtocols(
  db: DatabaseSync,
  filters: { unitId?: number; leaseId?: number; protocolType?: HandoverProtocolType } = {}
): HandoverProtocolDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.unitId !== undefined) {
    conditions.push('hp.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters.leaseId !== undefined) {
    conditions.push('hp.lease_id = ?');
    params.push(filters.leaseId);
  }
  if (filters.protocolType) {
    conditions.push('hp.protocol_type = ?');
    params.push(filters.protocolType);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = toPlainRows<HandoverProtocolJoinedRow>(
    db
      .prepare(`${PROTOCOL_SELECT} ${where} ORDER BY hp.protocol_date DESC, hp.id DESC`)
      .all(...params)
  );

  return rows.map(mapProtocolRow);
}

export function getHandoverProtocol(db: DatabaseSync, id: number): HandoverProtocolDetail {
  const row = toPlainRow<HandoverProtocolJoinedRow>(
    db.prepare(`${PROTOCOL_SELECT} WHERE hp.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Übergabeprotokoll nicht gefunden.');
  }
  return mapProtocolRow(row);
}

function syncProtocolMeterReadings(
  db: DatabaseSync,
  protocolType: HandoverProtocolType,
  protocolDate: string,
  meters: HandoverMeterItem[],
  readerName: string | null
): void {
  const readingType: MeterReadingType =
    protocolType === 'move_in'
      ? 'move_in'
      : protocolType === 'move_out'
        ? 'move_out'
        : 'regular';
  const now = new Date().toISOString();

  for (const m of meters) {
    if (!m.meterId) continue;
    const meterExists = db.prepare('SELECT id FROM meters WHERE id = ?').get(m.meterId);
    if (!meterExists) continue;

    db.prepare(
      `INSERT INTO meter_readings (
        meter_id, reading_date, reading_value, reading_type, reader_name, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      m.meterId,
      protocolDate,
      m.readingValue,
      readingType,
      readerName,
      `Aus ${HANDOVER_PROTOCOL_TYPE_LABELS[protocolType]} vom ${formatDateDe(protocolDate)}`,
      now,
      now
    );
  }
}

export function createHandoverProtocol(
  db: DatabaseSync,
  input: CreateHandoverProtocolInput
): HandoverProtocolDetail {
  const leaseId = input.leaseId ?? null;
  validateProtocolLinks(db, input.unitId, leaseId);

  const clean = (v: string | null | undefined) => (v === undefined || v === '' ? null : v);
  const now = new Date().toISOString();

  let newId = 0;
  withTransaction(db, () => {
    const res = db
      .prepare(
        `INSERT INTO handover_protocols (
          property_id, unit_id, lease_id, protocol_type, protocol_date,
          landlord_representative, tenant_names, witness_names,
          keys_json, meters_json, rooms_json, inventory_json, general_notes, agreements,
          created_at, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.unitId,
        leaseId,
        input.protocolType,
        input.protocolDate,
        clean(input.landlordRepresentative),
        clean(input.tenantNames),
        clean(input.witnessNames),
        JSON.stringify(input.keys ?? []),
        JSON.stringify(input.meters ?? []),
        JSON.stringify(input.rooms ?? []),
        JSON.stringify(input.inventory ?? []),
        clean(input.generalNotes),
        clean(input.agreements),
        now,
        now
      );
    newId = Number(res.lastInsertRowid);

    if (input.syncMeterReadings && (input.meters?.length ?? 0) > 0) {
      syncProtocolMeterReadings(
        db,
        input.protocolType,
        input.protocolDate,
        input.meters,
        clean(input.landlordRepresentative)
      );
    }
  });

  return getHandoverProtocol(db, newId);
}

export function updateHandoverProtocol(
  db: DatabaseSync,
  id: number,
  input: UpdateHandoverProtocolInput
): HandoverProtocolDetail {
  const existing = getHandoverProtocol(db, id);
  const nextUnitId = input.unitId ?? existing.unitId;
  const nextLeaseId = input.leaseId !== undefined ? input.leaseId : existing.leaseId;
  validateProtocolLinks(db, nextUnitId, nextLeaseId);

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE handover_protocols
     SET unit_id = ?,
         lease_id = ?,
         protocol_type = ?,
         protocol_date = ?,
         landlord_representative = ?,
         tenant_names = ?,
         witness_names = ?,
         keys_json = ?,
         meters_json = ?,
         rooms_json = ?,
         inventory_json = ?,
         general_notes = ?,
         agreements = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    nextUnitId,
    nextLeaseId,
    input.protocolType ?? existing.protocolType,
    input.protocolDate ?? existing.protocolDate,
    input.landlordRepresentative !== undefined
      ? input.landlordRepresentative
      : existing.landlordRepresentative,
    input.tenantNames !== undefined ? input.tenantNames : existing.tenantNames,
    input.witnessNames !== undefined ? input.witnessNames : existing.witnessNames,
    JSON.stringify(input.keys ?? existing.keys),
    JSON.stringify(input.meters ?? existing.meters),
    JSON.stringify(input.rooms ?? existing.rooms),
    JSON.stringify(input.inventory ?? existing.inventory),
    input.generalNotes !== undefined ? input.generalNotes : existing.generalNotes,
    input.agreements !== undefined ? input.agreements : existing.agreements,
    now,
    id
  );

  return getHandoverProtocol(db, id);
}

export function deleteHandoverProtocol(db: DatabaseSync, id: number): void {
  const existing = db.prepare('SELECT id FROM handover_protocols WHERE id = ?').get(id);
  if (!existing) {
    throw new AppError(404, 'Übergabeprotokoll nicht gefunden.');
  }
  db.prepare('DELETE FROM handover_protocols WHERE id = ?').run(id);
}

export async function archiveHandoverProtocolPdf(
  db: DatabaseSync,
  documentsDir: string,
  protocolId: number
): Promise<HandoverProtocolDetail> {
  const protocol = getHandoverProtocol(db, protocolId);
  const { buffer, filename } = await generateHandoverProtocolPdfBuffer(db, protocolId);

  const doc = uploadDocument(db, documentsDir, {
    title: `${HANDOVER_PROTOCOL_TYPE_LABELS[protocol.protocolType]} ${protocol.unitCode} (${formatDateDe(protocol.protocolDate)})`,
    category: 'protocol',
    fileName: filename,
    mimeType: 'application/pdf',
    contentBase64: buffer.toString('base64'),
    documentDate: protocol.protocolDate,
    unitId: protocol.unitId,
    leaseId: protocol.leaseId,
    notes: protocol.tenantNames ? `Mieter: ${protocol.tenantNames}` : null,
  });

  db.prepare(
    'UPDATE handover_protocols SET document_id = ?, updated_at = ? WHERE id = ?'
  ).run(doc.id, new Date().toISOString(), protocolId);

  return getHandoverProtocol(db, protocolId);
}
