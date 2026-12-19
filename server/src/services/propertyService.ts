import type { DatabaseSync } from 'node:sqlite';
import type { Property, UpsertPropertyInput } from '@hausverwaltung/shared';
import { toPlainRow } from '../db/connection.js';
import { AppError } from '../errors.js';

interface PropertyRow {
  [key: string]: unknown;
  id: number;
  name: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  year_built: number | null;
  total_area_sqm: number | null;
  landlord_name: string | null;
  landlord_address: string | null;
  landlord_email: string | null;
  landlord_phone: string | null;
  bank_name: string | null;
  iban: string | null;
  bic: string | null;
  tax_number: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function mapProperty(row: PropertyRow, computedLivingAreaSqm: number): Property {
  return {
    id: row.id,
    name: row.name,
    street: row.street,
    postalCode: row.postal_code,
    city: row.city,
    yearBuilt: row.year_built,
    totalAreaSqm: row.total_area_sqm,
    landlordName: row.landlord_name,
    landlordAddress: row.landlord_address,
    landlordEmail: row.landlord_email,
    landlordPhone: row.landlord_phone,
    bankName: row.bank_name,
    iban: row.iban,
    bic: row.bic,
    taxNumber: row.tax_number,
    notes: row.notes,
    computedLivingAreaSqm,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getProperty(db: DatabaseSync): Property {
  const row = toPlainRow<PropertyRow>(
    db.prepare('SELECT * FROM properties WHERE id = 1').get()
  );
  if (!row) {
    throw new AppError(404, 'Objektdaten nicht gefunden.');
  }

  const areaRow = toPlainRow<{ total: number | null }>(
    db
      .prepare("SELECT COALESCE(SUM(area_sqm), 0) AS total FROM units WHERE unit_type = 'apartment'")
      .get()
  );

  return mapProperty(row, Number(areaRow?.total ?? 0));
}

export function upsertProperty(db: DatabaseSync, input: UpsertPropertyInput): Property {
  const clean = (val: string | null | undefined) =>
    val === undefined || val === null || val === '' ? null : val;

  db.prepare(
    `UPDATE properties
     SET name = ?,
         street = ?,
         postal_code = ?,
         city = ?,
         year_built = ?,
         total_area_sqm = ?,
         landlord_name = ?,
         landlord_address = ?,
         landlord_email = ?,
         landlord_phone = ?,
         bank_name = ?,
         iban = ?,
         bic = ?,
         tax_number = ?,
         notes = ?,
         updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    input.name,
    clean(input.street),
    clean(input.postalCode),
    clean(input.city),
    input.yearBuilt ?? null,
    input.totalAreaSqm ?? null,
    clean(input.landlordName),
    clean(input.landlordAddress),
    clean(input.landlordEmail),
    clean(input.landlordPhone),
    clean(input.bankName),
    clean(input.iban),
    clean(input.bic),
    clean(input.taxNumber),
    clean(input.notes)
  );

  return getProperty(db);
}
