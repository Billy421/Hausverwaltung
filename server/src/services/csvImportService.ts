import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CsvImportResult } from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';
import { hydrateBankTransactions } from './paymentService.js';

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell !== ''));
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 15).join('\n');
  const semiCount = (sample.match(/;/g) ?? []).length;
  const commaCount = (sample.match(/,/g) ?? []).length;
  const tabCount = (sample.match(/\t/g) ?? []).length;
  if (tabCount > semiCount && tabCount > commaCount) return '\t';
  if (semiCount >= commaCount) return ';';
  return ',';
}

function parseDateToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) return trimmed;

  const deFull = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deFull) {
    const d = deFull[1].padStart(2, '0');
    const m = deFull[2].padStart(2, '0');
    const y = deFull[3];
    return `${y}-${m}-${d}`;
  }

  const deShort = /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/.exec(trimmed);
  if (deShort) {
    const d = deShort[1].padStart(2, '0');
    const m = deShort[2].padStart(2, '0');
    const yy = Number(deShort[3]);
    const y = yy >= 70 ? `19${deShort[3]}` : `20${deShort[3]}`;
    return `${y}-${m}-${d}`;
  }

  return null;
}

function parseSignedEuroToCents(raw: string): number | null {
  let cleaned = raw.replace(/[€\s\u00A0]/g, '').trim();
  if (!cleaned) return null;

  let sign = 1;
  if (cleaned.startsWith('-')) {
    sign = -1;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  } else if (cleaned.endsWith('-')) {
    sign = -1;
    cleaned = cleaned.slice(0, -1);
  } else if (cleaned.endsWith('+')) {
    cleaned = cleaned.slice(0, -1);
  }

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;

  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  } else if (hasDot) {
    const dotCount = (cleaned.match(/\./g) ?? []).length;
    if (dotCount > 1) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }

  const val = Number(normalized);
  if (!Number.isFinite(val)) return null;
  return sign * Math.round(val * 100);
}

const DATE_HEADERS = ['buchungstag', 'buchungsdatum', 'datum', 'booking date', 'wertstellungstag'];
const VALUE_DATE_HEADERS = ['valutadatum', 'valuta', 'wertstellung', 'value date'];
const AMOUNT_HEADERS = ['betrag', 'umsatz', 'betrag in eur', 'betrag eur', 'amount'];
const NAME_HEADERS = [
  'beguenstigter zahlungspflichtiger',
  'auftraggeber empfaenger',
  'zahlungspflichtiger empfaenger',
  'empfaenger auftraggeber',
  'beguenstigter',
  'auftraggeber',
  'empfaenger',
  'name',
  'gegenkonto',
];
const IBAN_HEADERS = ['kontonummer iban', 'iban', 'iban auftraggeber', 'gegenkonto iban', 'kontonummer'];
const PURPOSE_HEADERS = ['verwendungszweck', 'buchungstext', 'beschreibung', 'zweck', 'vorgang'];

function findColIndex(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const exact = headers.findIndex((h) => h === cand);
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const partial = headers.findIndex((h) => h.includes(cand));
    if (partial >= 0) return partial;
  }
  return -1;
}

export function importBankCsv(db: DatabaseSync, csvText: string): CsvImportResult {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleanText.split(/\r?\n/);
  const delimiter = detectDelimiter(rawLines);
  const rows = parseCsvRows(cleanText, delimiter);

  if (rows.length < 2) {
    throw new AppError(400, 'Die CSV-Datei enthält keine auswertbaren Buchungszeilen.');
  }

  // Locate header row (skip bank metadata lines)
  let headerIdx = -1;
  let dateCol = -1;
  let valueDateCol = -1;
  let amountCol = -1;
  let nameCol = -1;
  let ibanCol = -1;
  let purposeCol = -1;

  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const normHeaders = rows[i].map(normalizeHeader);
    const dCol = findColIndex(normHeaders, DATE_HEADERS);
    const aCol = findColIndex(normHeaders, AMOUNT_HEADERS);
    if (dCol >= 0 && aCol >= 0) {
      headerIdx = i;
      dateCol = dCol;
      amountCol = aCol;
      valueDateCol = findColIndex(normHeaders, VALUE_DATE_HEADERS);
      nameCol = findColIndex(normHeaders, NAME_HEADERS);
      ibanCol = findColIndex(normHeaders, IBAN_HEADERS);
      purposeCol = findColIndex(normHeaders, PURPOSE_HEADERS);
      break;
    }
  }

  if (headerIdx < 0) {
    throw new AppError(
      400,
      'CSV-Kopfzeile konnte nicht erkannt werden. Erwartet werden mindestens Spalten für Buchungstag/Datum und Betrag.'
    );
  }

  const dataRows = rows.slice(headerIdx + 1);
  const batchId = `csv-${Date.now()}`;
  const insertedIds: number[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;

  withTransaction(db, () => {
    const checkHashStmt = db.prepare('SELECT id FROM bank_transactions WHERE dedupe_hash = ?');
    const insertStmt = db.prepare(
      `INSERT INTO bank_transactions (
        booking_date, value_date, amount_cents, counterparty_name, counterparty_iban,
        purpose, source, import_batch_id, dedupe_hash, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'csv_import', ?, ?, 'unassigned', datetime('now'), datetime('now'))`
    );
    const occurrenceCountByKey = new Map<string, number>();

    for (const row of dataRows) {
      const rawDate = row[dateCol] ?? '';
      const rawAmount = row[amountCol] ?? '';
      const bookingDate = parseDateToIso(rawDate);
      const amountCents = parseSignedEuroToCents(rawAmount);

      if (!bookingDate || amountCents === null) {
        skippedCount++;
        continue;
      }

      const valueDate =
        valueDateCol >= 0 ? parseDateToIso(row[valueDateCol] ?? '') : null;
      const counterpartyName =
        nameCol >= 0 && row[nameCol] ? row[nameCol].trim() : null;
      const counterpartyIban =
        ibanCol >= 0 && row[ibanCol]
          ? row[ibanCol].replace(/\s+/g, '').toUpperCase() || null
          : null;
      const purpose =
        purposeCol >= 0 && row[purposeCol] ? row[purposeCol].trim() : null;

      const baseHashSource = [
        bookingDate,
        String(amountCents),
        counterpartyIban ?? '',
        (counterpartyName ?? '').toLowerCase(),
        (purpose ?? '').toLowerCase(),
      ].join('|');
      const occurrenceIndex = occurrenceCountByKey.get(baseHashSource) ?? 0;
      occurrenceCountByKey.set(baseHashSource, occurrenceIndex + 1);

      const dedupeHash = crypto
        .createHash('sha256')
        .update(`${baseHashSource}|${occurrenceIndex}`)
        .digest('hex');
      const legacyHash =
        occurrenceIndex === 0
          ? crypto.createHash('sha256').update(baseHashSource).digest('hex')
          : null;

      const exists =
        toPlainRow<{ id: number }>(checkHashStmt.get(dedupeHash)) ??
        (legacyHash ? toPlainRow<{ id: number }>(checkHashStmt.get(legacyHash)) : null);
      if (exists) {
        duplicateCount++;
        continue;
      }

      const res = insertStmt.run(
        bookingDate,
        valueDate,
        amountCents,
        counterpartyName,
        counterpartyIban,
        purpose,
        batchId,
        dedupeHash
      );
      insertedIds.push(Number(res.lastInsertRowid));
    }
  });

  const importedRows =
    insertedIds.length > 0
      ? toPlainRows<{
          [key: string]: unknown;
          id: number;
          booking_date: string;
          value_date: string | null;
          amount_cents: number;
          counterparty_name: string | null;
          counterparty_iban: string | null;
          purpose: string | null;
          source: 'manual' | 'csv_import';
          import_batch_id: string | null;
          status: 'unassigned' | 'partial' | 'assigned' | 'ignored';
          notes: string | null;
          created_at: string;
          updated_at: string;
        }>(
          db
            .prepare(
              `SELECT * FROM bank_transactions WHERE id IN (${insertedIds.map(() => '?').join(',')}) ORDER BY booking_date DESC, id DESC`
            )
            .all(...insertedIds)
        )
      : [];

  return {
    batchId,
    totalRows: dataRows.length,
    importedCount: insertedIds.length,
    duplicateCount,
    skippedCount,
    transactions: hydrateBankTransactions(db, importedRows),
  };
}
