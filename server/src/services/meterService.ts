import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  METER_TYPE_LABELS,
  formatDateDe,
  type BatchCreateMeterReadingsInput,
  type BatchCreateMeterReadingsResult,
  type CreateMeterInput,
  type CreateMeterReadingInput,
  type MeterDetail,
  type MeterReadingDetail,
  type MeterReadingType,
  type MeterType,
  type MeterWithReadings,
  type UpdateMeterInput,
  type UpdateMeterReadingInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { uploadDocument } from './documentService.js';

interface MeterJoinedRow {
  [key: string]: unknown;
  id: number;
  property_id: number;
  unit_id: number | null;
  unit_code: string | null;
  unit_name: string | null;
  meter_type: MeterType;
  meter_number: string;
  location: string | null;
  measurement_unit: string;
  installed_at: string | null;
  deinstalled_at: string | null;
  calibration_valid_until: string | null;
  is_active: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface MeterReadingRow {
  [key: string]: unknown;
  id: number;
  meter_id: number;
  reading_date: string;
  reading_value: number;
  reading_type: MeterReadingType;
  reader_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function roundConsumption(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function allowsReadingReset(readingType: MeterReadingType): boolean {
  return readingType === 'initial' || readingType === 'meter_change';
}

function computeReadingsWithConsumption(ascRows: MeterReadingRow[]): MeterReadingDetail[] {
  const detailsAsc: MeterReadingDetail[] = [];

  for (let i = 0; i < ascRows.length; i++) {
    const cur = ascRows[i];
    const prev = i > 0 ? ascRows[i - 1] : null;
    let consumptionSincePrevious: number | null = null;
    if (prev) {
      const isReset =
        cur.reading_type === 'initial' ||
        prev.reading_type === 'final' ||
        (cur.reading_type === 'meter_change' &&
          (cur.reading_value < prev.reading_value || prev.reading_type === 'meter_change'));
      if (!isReset) {
        consumptionSincePrevious = roundConsumption(cur.reading_value - prev.reading_value);
      }
    }

    detailsAsc.push({
      id: cur.id,
      meterId: cur.meter_id,
      readingDate: cur.reading_date,
      readingValue: cur.reading_value,
      readingType: cur.reading_type,
      readerName: cur.reader_name,
      notes: cur.notes,
      consumptionSincePrevious,
      createdAt: cur.created_at,
      updatedAt: cur.updated_at,
    });
  }

  return detailsAsc.reverse();
}

function buildMeterDetail(row: MeterJoinedRow, readingsDesc: MeterReadingDetail[]): MeterDetail {
  const latestReading = readingsDesc[0] ?? null;
  const previousReading = readingsDesc[1] ?? null;
  const lastConsumption = latestReading ? latestReading.consumptionSincePrevious : null;

  return {
    id: row.id,
    propertyId: row.property_id,
    unitId: row.unit_id,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    meterType: row.meter_type,
    meterNumber: row.meter_number,
    location: row.location,
    measurementUnit: row.measurement_unit,
    installedAt: row.installed_at,
    deinstalledAt: row.deinstalled_at,
    calibrationValidUntil: row.calibration_valid_until,
    isActive: row.is_active === 1,
    notes: row.notes,
    readingCount: readingsDesc.length,
    latestReading,
    previousReading,
    lastConsumption,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const METER_SELECT = `
  SELECT m.*, u.code AS unit_code, u.name AS unit_name
  FROM meters m
  LEFT JOIN units u ON u.id = m.unit_id
`;

export function listMeters(
  db: DatabaseSync,
  filters?: {
    unitId?: number | 'house';
    meterType?: MeterType;
    includeInactive?: boolean;
    search?: string;
  }
): MeterDetail[] {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (!filters?.includeInactive) {
    conditions.push('m.is_active = 1');
  }
  if (filters?.unitId === 'house') {
    conditions.push('m.unit_id IS NULL');
  } else if (typeof filters?.unitId === 'number') {
    conditions.push('m.unit_id = ?');
    params.push(filters.unitId);
  }
  if (filters?.meterType) {
    conditions.push('m.meter_type = ?');
    params.push(filters.meterType);
  }
  if (filters?.search && filters.search.trim() !== '') {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      '(m.meter_number LIKE ? OR COALESCE(m.location, \'\') LIKE ? OR COALESCE(u.code, \'\') LIKE ? OR COALESCE(u.name, \'\') LIKE ?)'
    );
    params.push(term, term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const meterRows = toPlainRows<MeterJoinedRow>(
    db
      .prepare(
        `${METER_SELECT} ${whereClause}
         ORDER BY CASE WHEN m.unit_id IS NULL THEN 0 ELSE 1 END, u.sort_order ASC, u.code ASC, m.meter_type ASC, m.meter_number ASC`
      )
      .all(...params)
  );

  if (meterRows.length === 0) return [];

  const meterIds = meterRows.map((m) => m.id);
  const placeholders = meterIds.map(() => '?').join(', ');
  const readingRows = toPlainRows<MeterReadingRow>(
    db
      .prepare(
        `SELECT * FROM meter_readings
         WHERE meter_id IN (${placeholders})
         ORDER BY reading_date ASC, id ASC`
      )
      .all(...meterIds)
  );

  const readingsByMeter = new Map<number, MeterReadingRow[]>();
  for (const r of readingRows) {
    const list = readingsByMeter.get(r.meter_id) ?? [];
    list.push(r);
    readingsByMeter.set(r.meter_id, list);
  }

  return meterRows.map((m) => {
    const asc = readingsByMeter.get(m.id) ?? [];
    const desc = computeReadingsWithConsumption(asc);
    return buildMeterDetail(m, desc);
  });
}

export function getMeterById(db: DatabaseSync, id: number): MeterWithReadings {
  const row = toPlainRow<MeterJoinedRow>(
    db.prepare(`${METER_SELECT} WHERE m.id = ?`).get(id)
  );
  if (!row) {
    throw new AppError(404, 'Zähler nicht gefunden.');
  }

  const ascRows = toPlainRows<MeterReadingRow>(
    db
      .prepare(
        'SELECT * FROM meter_readings WHERE meter_id = ? ORDER BY reading_date ASC, id ASC'
      )
      .all(id)
  );
  const readingsDesc = computeReadingsWithConsumption(ascRows);
  return {
    ...buildMeterDetail(row, readingsDesc),
    readings: readingsDesc,
  };
}

export function createMeter(db: DatabaseSync, input: CreateMeterInput): MeterWithReadings {
  if (input.unitId !== undefined && input.unitId !== null) {
    if (!db.prepare('SELECT id FROM units WHERE id = ?').get(input.unitId)) {
      throw new AppError(404, 'Ausgewählte Einheit nicht gefunden.');
    }
  }

  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO meters (
        property_id, unit_id, meter_type, meter_number, location, measurement_unit,
        installed_at, deinstalled_at, calibration_valid_until, is_active, notes,
        created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.unitId ?? null,
      input.meterType,
      input.meterNumber,
      input.location ?? null,
      input.measurementUnit,
      input.installedAt ?? null,
      input.deinstalledAt ?? null,
      input.calibrationValidUntil ?? null,
      input.isActive ? 1 : 0,
      input.notes ?? null,
      now,
      now
    );

  return getMeterById(db, Number(res.lastInsertRowid));
}

export function updateMeter(
  db: DatabaseSync,
  id: number,
  input: UpdateMeterInput
): MeterWithReadings {
  const existing = getMeterById(db, id);
  const nextUnitId = input.unitId !== undefined ? input.unitId : existing.unitId;
  if (nextUnitId !== null) {
    if (!db.prepare('SELECT id FROM units WHERE id = ?').get(nextUnitId)) {
      throw new AppError(404, 'Ausgewählte Einheit nicht gefunden.');
    }
  }

  const nextInstalledAt =
    input.installedAt !== undefined ? input.installedAt : existing.installedAt;
  const nextDeinstalledAt =
    input.deinstalledAt !== undefined ? input.deinstalledAt : existing.deinstalledAt;
  if (nextInstalledAt && nextDeinstalledAt && nextDeinstalledAt < nextInstalledAt) {
    throw new AppError(400, 'Ausbaudatum darf nicht vor dem Einbaudatum liegen.');
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE meters SET
      unit_id = ?,
      meter_type = ?,
      meter_number = ?,
      location = ?,
      measurement_unit = ?,
      installed_at = ?,
      deinstalled_at = ?,
      calibration_valid_until = ?,
      is_active = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ?`
  ).run(
    nextUnitId,
    input.meterType ?? existing.meterType,
    input.meterNumber ?? existing.meterNumber,
    input.location !== undefined ? input.location : existing.location,
    input.measurementUnit ?? existing.measurementUnit,
    nextInstalledAt,
    nextDeinstalledAt,
    input.calibrationValidUntil !== undefined
      ? input.calibrationValidUntil
      : existing.calibrationValidUntil,
    input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    id
  );

  return getMeterById(db, id);
}

export function deleteMeter(db: DatabaseSync, id: number): void {
  getMeterById(db, id);
  db.prepare('DELETE FROM meters WHERE id = ?').run(id);
}

function validateReadingChronology(
  db: DatabaseSync,
  meterId: number,
  readingDate: string,
  readingValue: number,
  readingType: MeterReadingType,
  excludeReadingId?: number
): void {
  const rows = toPlainRows<MeterReadingRow>(
    db
      .prepare(
        `SELECT * FROM meter_readings
         WHERE meter_id = ? ${excludeReadingId ? 'AND id != ?' : ''}
         ORDER BY reading_date ASC, id ASC`
      )
      .all(...(excludeReadingId ? [meterId, excludeReadingId] : [meterId]))
  );

  let prev: MeterReadingRow | null = null;
  let next: MeterReadingRow | null = null;

  for (const r of rows) {
    if (
      r.reading_date < readingDate ||
      (r.reading_date === readingDate && (excludeReadingId === undefined || r.id < excludeReadingId))
    ) {
      prev = r;
    } else if (!next) {
      next = r;
    }
  }

  if (!allowsReadingReset(readingType) && prev && readingValue < prev.reading_value) {
    throw new AppError(
      400,
      'Zählerstand darf nicht kleiner als der vorherige Stand sein (außer bei Anfangsstand oder Zählerwechsel).'
    );
  }

  if (next && !allowsReadingReset(next.reading_type) && readingValue > next.reading_value) {
    throw new AppError(
      400,
      'Zählerstand darf nicht größer als der nachfolgende Stand sein.'
    );
  }
}

export function createMeterReading(
  db: DatabaseSync,
  meterId: number,
  input: CreateMeterReadingInput
): MeterWithReadings {
  getMeterById(db, meterId);
  validateReadingChronology(
    db,
    meterId,
    input.readingDate,
    input.readingValue,
    input.readingType
  );

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO meter_readings (
      meter_id, reading_date, reading_value, reading_type, reader_name, notes,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    meterId,
    input.readingDate,
    input.readingValue,
    input.readingType,
    input.readerName ?? null,
    input.notes ?? null,
    now,
    now
  );

  return getMeterById(db, meterId);
}

export function updateMeterReading(
  db: DatabaseSync,
  readingId: number,
  input: UpdateMeterReadingInput
): MeterWithReadings {
  const existing = toPlainRow<MeterReadingRow>(
    db.prepare('SELECT * FROM meter_readings WHERE id = ?').get(readingId)
  );
  if (!existing) {
    throw new AppError(404, 'Ablesung nicht gefunden.');
  }

  const nextDate = input.readingDate ?? existing.reading_date;
  const nextValue = input.readingValue ?? existing.reading_value;
  const nextType = input.readingType ?? existing.reading_type;

  validateReadingChronology(
    db,
    existing.meter_id,
    nextDate,
    nextValue,
    nextType,
    readingId
  );

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE meter_readings SET
      reading_date = ?,
      reading_value = ?,
      reading_type = ?,
      reader_name = ?,
      notes = ?,
      updated_at = ?
    WHERE id = ?`
  ).run(
    nextDate,
    nextValue,
    nextType,
    input.readerName !== undefined ? input.readerName : existing.reader_name,
    input.notes !== undefined ? input.notes : existing.notes,
    now,
    readingId
  );

  return getMeterById(db, existing.meter_id);
}

export function deleteMeterReading(db: DatabaseSync, readingId: number): MeterWithReadings {
  const existing = toPlainRow<MeterReadingRow>(
    db.prepare('SELECT * FROM meter_readings WHERE id = ?').get(readingId)
  );
  if (!existing) {
    throw new AppError(404, 'Ablesung nicht gefunden.');
  }
  db.prepare('DELETE FROM meter_readings WHERE id = ?').run(readingId);
  return getMeterById(db, existing.meter_id);
}

export function createMeterReadingsBatch(
  db: DatabaseSync,
  documentsDir: string,
  input: BatchCreateMeterReadingsInput
): BatchCreateMeterReadingsResult {
  const photos = input.photos ?? [];
  const attachPhotos = input.attachPhotos !== false;

  // Chronologisch sortieren, damit mehrere Ablesungen desselben Zählers im Batch sauber validiert werden
  const indexedEntries = input.entries
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => a.entry.readingDate.localeCompare(b.entry.readingDate) || a.idx - b.idx);

  const createdFilesOnDisk: string[] = [];

  try {
    return withTransaction(db, () => {
      const createdReadingIds: number[] = [];
      const attachedDocumentIds: number[] = [];

      const photoLinks = new Map<
        number,
        {
          readingIds: number[];
          meters: MeterWithReadings[];
          dates: string[];
        }
      >();

      const now = new Date().toISOString();

      for (const { entry } of indexedEntries) {
        const meter = getMeterById(db, entry.meterId);
        validateReadingChronology(
          db,
          entry.meterId,
          entry.readingDate,
          entry.readingValue,
          entry.readingType
        );

        const res = db
          .prepare(
            `INSERT INTO meter_readings (
              meter_id, reading_date, reading_value, reading_type, reader_name, notes,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            entry.meterId,
            entry.readingDate,
            entry.readingValue,
            entry.readingType,
            entry.readerName ?? null,
            entry.notes ?? null,
            now,
            now
          );

        const readingId = Number(res.lastInsertRowid);
        createdReadingIds.push(readingId);

        if (
          attachPhotos &&
          entry.photoIndex !== undefined &&
          entry.photoIndex !== null
        ) {
          if (entry.photoIndex < 0 || entry.photoIndex >= photos.length) {
            throw new AppError(400, 'Ungültiger Foto-Verweis in der Ablesungsliste.');
          }
          const bucket = photoLinks.get(entry.photoIndex) ?? {
            readingIds: [],
            meters: [],
            dates: [],
          };
          bucket.readingIds.push(readingId);
          bucket.meters.push(meter);
          bucket.dates.push(entry.readingDate);
          photoLinks.set(entry.photoIndex, bucket);
        }
      }

      if (attachPhotos) {
        for (const [photoIndex, bucket] of photoLinks.entries()) {
          const photo = photos[photoIndex];
          if (!photo) continue;

          const uniqueUnitIds = Array.from(
            new Set(
              bucket.meters
                .map((m) => m.unitId)
                .filter((id): id is number => id !== null)
            )
          );
          const sharedUnitId =
            uniqueUnitIds.length === 1 && bucket.meters.every((m) => m.unitId === uniqueUnitIds[0])
              ? uniqueUnitIds[0]
              : null;

          const primaryDate = photo.capturedDate ?? bucket.dates[0] ?? null;
          const dateSuffix = primaryDate ? ` (${formatDateDe(primaryDate)})` : '';

          let title: string;
          if (bucket.meters.length === 1) {
            const m = bucket.meters[0];
            title = `Zählerfoto ${METER_TYPE_LABELS[m.meterType]} #${m.meterNumber}${dateSuffix}`;
          } else {
            const previewNumbers = bucket.meters
              .slice(0, 3)
              .map((m) => `#${m.meterNumber}`)
              .join(', ');
            const more = bucket.meters.length > 3 ? ' …' : '';
            title = `Zählerfoto (${bucket.meters.length} Zähler: ${previewNumbers}${more})${dateSuffix}`;
          }

          const doc = uploadDocument(db, documentsDir, {
            title,
            category: 'meter_reading',
            fileName: photo.fileName,
            mimeType: photo.mimeType,
            contentBase64: photo.contentBase64,
            documentDate: primaryDate,
            unitId: sharedUnitId,
            meterReadingId: bucket.readingIds[0],
            meterReadingIds: bucket.readingIds,
            notes:
              bucket.meters.length > 1
                ? `Verknüpft mit ${bucket.meters.length} Zählerablesungen (KI-Fotoimport).`
                : 'Erfasst über KI-Fotoimport.',
          });

          const storedRow = toPlainRow<{ stored_filename: string }>(
            db.prepare('SELECT stored_filename FROM documents WHERE id = ?').get(doc.id)
          );
          if (storedRow?.stored_filename) {
            createdFilesOnDisk.push(path.join(documentsDir, storedRow.stored_filename));
          }
          attachedDocumentIds.push(doc.id);
        }
      }

      return {
        createdCount: createdReadingIds.length,
        attachedPhotoCount: attachedDocumentIds.length,
        createdReadingIds,
        attachedDocumentIds,
      };
    });
  } catch (err) {
    for (const filePath of createdFilesOnDisk) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup errors
      }
    }
    throw err;
  }
}
