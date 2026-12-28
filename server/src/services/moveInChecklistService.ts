import type { DatabaseSync } from 'node:sqlite';
import {
  LETTER_TYPE_LABELS,
  MOVE_IN_CHECKLIST_DEFINITIONS,
  formatDateDe,
  todayIsoDate,
  type DocumentCategory,
  type LeaseMoveInChecklistSummary,
  type LetterType,
  type MoveInChecklistDetectedSource,
  type MoveInChecklistItemDetail,
  type MoveInChecklistItemKey,
  type UpdateMoveInChecklistItemInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { getLeaseDetail } from './leaseService.js';

interface ChecklistRow {
  [key: string]: unknown;
  id: number;
  lease_id: number;
  item_key: MoveInChecklistItemKey;
  is_done: number;
  done_date: string | null;
  notes: string | null;
  updated_at: string;
}

interface DetectedDocRow {
  [key: string]: unknown;
  id: number;
  title: string;
  document_date: string | null;
  created_at: string;
}

interface DetectedLetterRow {
  [key: string]: unknown;
  id: number;
  letter_type: LetterType;
  letter_date: string;
  subject: string;
}

interface DetectedProtocolRow {
  [key: string]: unknown;
  id: number;
  protocol_date: string;
}

function findLatestDocument(
  db: DatabaseSync,
  category: DocumentCategory,
  leaseId: number,
  unitId: number,
  allowScopedFallback: boolean
): MoveInChecklistDetectedSource | null {
  let row: DetectedDocRow | undefined;

  if (allowScopedFallback) {
    row = toPlainRow<DetectedDocRow>(
      db
        .prepare(
          `SELECT id, title, document_date, created_at
           FROM documents
           WHERE category = ?
             AND (
               lease_id = ?
               OR (unit_id = ? AND lease_id IS NULL)
               OR (unit_id IS NULL AND lease_id IS NULL AND tenant_id IS NULL AND expense_id IS NULL)
             )
           ORDER BY
             CASE
               WHEN lease_id = ? THEN 0
               WHEN unit_id = ? THEN 1
               ELSE 2
             END ASC,
             COALESCE(document_date, substr(created_at, 1, 10)) DESC,
             id DESC
           LIMIT 1`
        )
        .get(category, leaseId, unitId, leaseId, unitId)
    );
  } else {
    row = toPlainRow<DetectedDocRow>(
      db
        .prepare(
          `SELECT id, title, document_date, created_at
           FROM documents
           WHERE category = ? AND lease_id = ?
           ORDER BY COALESCE(document_date, substr(created_at, 1, 10)) DESC, id DESC
           LIMIT 1`
        )
        .get(category, leaseId)
    );
  }

  if (!row) return null;
  const dateLabel = row.document_date ? ` (${formatDateDe(row.document_date)})` : '';
  return {
    kind: 'document',
    id: row.id,
    label: `${row.title}${dateLabel}`,
    url: `/api/documents/${row.id}/file`,
  };
}

function findLatestLetter(
  db: DatabaseSync,
  letterType: LetterType,
  leaseId: number
): MoveInChecklistDetectedSource | null {
  const row = toPlainRow<DetectedLetterRow>(
    db
      .prepare(
        `SELECT id, letter_type, letter_date, subject
         FROM letters
         WHERE letter_type = ? AND lease_id = ?
         ORDER BY letter_date DESC, id DESC
         LIMIT 1`
      )
      .get(letterType, leaseId)
  );
  if (!row) return null;
  return {
    kind: 'letter',
    id: row.id,
    label: `${LETTER_TYPE_LABELS[row.letter_type]} (${formatDateDe(row.letter_date)})`,
    url: `/api/letters/${row.id}/pdf`,
  };
}

function findLatestMoveInProtocol(
  db: DatabaseSync,
  leaseId: number
): MoveInChecklistDetectedSource | null {
  const row = toPlainRow<DetectedProtocolRow>(
    db
      .prepare(
        `SELECT id, protocol_date
         FROM handover_protocols
         WHERE protocol_type = 'move_in' AND lease_id = ?
         ORDER BY protocol_date DESC, id DESC
         LIMIT 1`
      )
      .get(leaseId)
  );
  if (!row) return null;
  return {
    kind: 'protocol',
    id: row.id,
    label: `Einzugsprotokoll (${formatDateDe(row.protocol_date)})`,
    url: `/api/handover-protocols/${row.id}/pdf`,
  };
}

function detectSourceForItem(
  db: DatabaseSync,
  itemKey: MoveInChecklistItemKey,
  leaseId: number,
  unitId: number
): MoveInChecklistDetectedSource | null {
  switch (itemKey) {
    case 'lease_contract':
      return findLatestDocument(db, 'lease_contract', leaseId, unitId, false);
    case 'energy_certificate':
      return findLatestDocument(db, 'energy_certificate', leaseId, unitId, true);
    case 'privacy_notice':
      return findLatestLetter(db, 'privacy_notice', leaseId);
    case 'landlord_certificate':
      return findLatestLetter(db, 'landlord_certificate', leaseId);
    case 'deposit_confirmation':
      return findLatestLetter(db, 'deposit_confirmation', leaseId);
    case 'handover_protocol':
      return findLatestMoveInProtocol(db, leaseId);
    case 'house_rules':
      return (
        findLatestLetter(db, 'house_rules', leaseId) ??
        findLatestDocument(db, 'house_rules', leaseId, unitId, true)
      );
    case 'welcome_info':
      return findLatestLetter(db, 'welcome_info', leaseId);
    case 'heating_ventilation_guide':
      return (
        findLatestLetter(db, 'heating_ventilation_guide', leaseId) ??
        findLatestDocument(db, 'guide', leaseId, unitId, true)
      );
    case 'manuals_and_smoke_detectors':
      return findLatestDocument(db, 'guide', leaseId, unitId, true);
    case 'sepa_mandate':
      return findLatestLetter(db, 'sepa_mandate', leaseId);
  }
}

export function getLeaseMoveInChecklist(
  db: DatabaseSync,
  leaseId: number
): LeaseMoveInChecklistSummary {
  const lease = getLeaseDetail(db, leaseId);

  const savedRows = toPlainRows<ChecklistRow>(
    db
      .prepare('SELECT * FROM lease_move_in_checklist_items WHERE lease_id = ?')
      .all(leaseId)
  );
  const savedMap = new Map<MoveInChecklistItemKey, ChecklistRow>();
  for (const row of savedRows) {
    savedMap.set(row.item_key, row);
  }

  const items: MoveInChecklistItemDetail[] = MOVE_IN_CHECKLIST_DEFINITIONS.map((def) => {
    const saved = savedMap.get(def.itemKey);
    const detectedSource = detectSourceForItem(db, def.itemKey, lease.id, lease.unitId);

    return {
      itemKey: def.itemKey,
      label: def.label,
      hint: def.hint,
      isMandatory: def.isMandatory,
      isDone: Boolean(saved?.is_done),
      doneDate: saved?.done_date ?? null,
      notes: saved?.notes ?? null,
      actionKind: def.actionKind,
      actionLetterType: def.actionLetterType,
      actionDocumentCategory: def.actionDocumentCategory,
      detectedSource,
      updatedAt: saved?.updated_at ?? null,
    };
  });

  const mandatoryItems = items.filter((i) => i.isMandatory);

  return {
    leaseId: lease.id,
    items,
    stats: {
      totalCount: items.length,
      doneCount: items.filter((i) => i.isDone).length,
      mandatoryCount: mandatoryItems.length,
      mandatoryDoneCount: mandatoryItems.filter((i) => i.isDone).length,
    },
  };
}

export function upsertLeaseMoveInChecklistItem(
  db: DatabaseSync,
  leaseId: number,
  itemKey: MoveInChecklistItemKey,
  input: UpdateMoveInChecklistItemInput
): LeaseMoveInChecklistSummary {
  // Stellt sicher, dass der Mietvertrag existiert (404 sonst)
  getLeaseDetail(db, leaseId);

  const now = new Date().toISOString();
  const nextDone = input.isDone ? 1 : 0;
  let nextDoneDate: string | null = null;
  if (input.isDone) {
    if (input.doneDate !== undefined) {
      nextDoneDate = input.doneDate;
    } else {
      nextDoneDate = todayIsoDate();
    }
  }
  const nextNotes =
    input.notes === undefined || input.notes === '' ? null : input.notes;

  db.prepare(
    `INSERT INTO lease_move_in_checklist_items (
      lease_id, item_key, is_done, done_date, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(lease_id, item_key) DO UPDATE SET
      is_done = excluded.is_done,
      done_date = excluded.done_date,
      notes = excluded.notes,
      updated_at = excluded.updated_at`
  ).run(leaseId, itemKey, nextDone, nextDoneDate, nextNotes, now);

  return getLeaseMoveInChecklist(db, leaseId);
}
