import type { DatabaseSync } from 'node:sqlite';
import {
  formatCents,
  todayIsoDate,
  type ContactCategory,
  type ContactType,
  type LeaseStatus,
  type UnitType,
} from '@hausverwaltung/shared';
import { syncUnitStatusFromLeases } from '../services/unitService.js';
import { openDatabase, toPlainRow, withTransaction } from './connection.js';
import { runMigrations } from './migrations.js';
import { readXlsxTable } from './xlsxReader.js';

export interface ImportResult {
  propertyName: string;
  unitsCreated: number;
  tenantsCreated: number;
  leasesCreated: number;
  activeLeases: number;
  endedLeases: number;
}

function normalizeNameKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase();
}

function parseGermanDateToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseEuroFloatToCents(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const num = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

function mapUnitType(art: string): UnitType {
  const lower = art.trim().toLowerCase();
  if (lower.includes('wohnung')) return 'apartment';
  if (lower.includes('stellplatz')) return 'parking';
  if (lower.includes('garage')) return 'garage';
  if (lower.includes('gewerbe')) return 'commercial';
  return 'other';
}

function formatFloorLabel(rawFloor: string): string | null {
  const trimmed = rawFloor.trim();
  if (!trimmed) return null;
  const num = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(num)) return trimmed;
  if (num === 0) return 'EG';
  if (num < 0) return `${Math.abs(num)}. UG`;
  return `${Math.trunc(num)}. OG`;
}

function unitPositionWeight(unitName: string): number {
  const lower = unitName.toLowerCase();
  if (lower.includes('links')) return 0;
  if (lower.includes('mitte')) return 1;
  if (lower.includes('rechts')) return 2;
  return 3;
}

interface ParsedContactTenant {
  salutation: string | null;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  birthDate: string | null;
  addressLine: string | null;
  notes: string | null;
}

export function importImmocloudFiles(
  db: DatabaseSync,
  objektPath: string,
  kontaktePath: string,
  options: { replace?: boolean } = {}
): ImportResult {
  const existingUnits = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM units').get()
  );
  if ((existingUnits?.cnt ?? 0) > 0 && !options.replace) {
    throw new Error(
      'Die Datenbank enthält bereits Einheiten. Nutzen Sie --replace, um bestehende Daten vor dem Import zu ersetzen.'
    );
  }

  const objektRows = readXlsxTable(objektPath, 3).filter(
    (r) => (r['Objekt'] ?? '').trim() !== '' && (r['Einheit'] ?? '').trim() !== ''
  );
  if (objektRows.length === 0) {
    throw new Error('Keine gültigen Einheits- oder Vertragszeilen in Objektexport.xlsx gefunden.');
  }

  const kontaktRows = readXlsxTable(kontaktePath, 3);

  const firstObj = objektRows[0];
  const propertyStreet = `${firstObj['Straße'] ?? ''} ${firstObj['Hausnummer'] ?? ''}`.trim();
  const propertyPostal = (firstObj['PLZ'] ?? '').trim();
  const propertyCity = (firstObj['Ort'] ?? '').trim();
  const propertyName = propertyStreet || (firstObj['Objekt'] ?? 'Mein Mietshaus').trim();

  // Parse contacts
  const contactTenants = new Map<string, ParsedContactTenant>();
  const owners: Array<{ name: string; address: string }> = [];
  const managers: Array<{ name: string; email: string; phone: string; mobile: string }> = [];
  const serviceProviders: string[] = [];

  for (const row of kontaktRows) {
    const firmenart = (row['Firmenart'] ?? '').trim();
    const kontaktart = (row['Kontaktart'] ?? '').trim();
    const firstName = (row['Vorname'] ?? '').trim();
    const lastName = (row['Nachname'] ?? '').trim();
    const fullName = `${firstName} ${lastName}`.replace(/\s+/g, ' ').trim();
    const firma = (row['Firma'] ?? '').trim();
    const strasse = `${row['Straße'] ?? ''} ${row['Hausnummer'] ?? ''}`.trim();
    const plzOrt = `${row['PLZ'] ?? ''} ${row['Stadt'] ?? ''}`.trim();
    const addressLine = [strasse, plzOrt].filter(Boolean).join(', ');

    if (firmenart === 'Mieter' && fullName) {
      const debitor = (row['Debitorennummer'] ?? '').trim();
      const kreditor = (row['Kreditorennummer'] ?? '').trim();
      const refNotes = [
        debitor ? `Debitor ${debitor}` : '',
        kreditor ? `Kreditor ${kreditor}` : '',
      ]
        .filter(Boolean)
        .join(', ');

      const isPropertyAddr =
        strasse.toLowerCase() === propertyStreet.toLowerCase() &&
        (row['PLZ'] ?? '').trim() === propertyPostal;

      contactTenants.set(normalizeNameKey(fullName), {
        salutation: (row['Anrede'] ?? '').trim() || null,
        firstName: firstName || fullName,
        lastName: lastName || fullName,
        email: (row['E-Mail'] ?? '').trim() || null,
        phone: (row['Telefonnummer'] ?? '').trim() || null,
        mobile: (row['Mobil'] ?? '').trim() || null,
        birthDate: parseGermanDateToIso(row['Geburtsdatum'] ?? ''),
        addressLine: !isPropertyAddr && addressLine ? addressLine : null,
        notes: refNotes ? `ImmoCloud: ${refNotes}` : null,
      });
    } else if (firmenart === 'Eigentümer' && fullName) {
      owners.push({ name: fullName, address: addressLine });
    } else if (firmenart === 'Hausverwaltung' && fullName) {
      managers.push({
        name: fullName,
        email: (row['E-Mail'] ?? '').trim(),
        phone: (row['Telefonnummer'] ?? '').trim(),
        mobile: (row['Mobil'] ?? '').trim(),
      });
    } else if (
      (firmenart === 'Dienstleister' || kontaktart === 'Firma') &&
      (firma || fullName) &&
      !lastName.includes('Sammelkunde')
    ) {
      const label = firma || fullName;
      const details = [
        firmenart || 'Firma',
        (row['E-Mail'] ?? '').trim(),
        (row['Telefonnummer'] ?? '').trim(),
      ]
        .filter(Boolean)
        .join(' · ');
      serviceProviders.push(`${label} (${details})`);
    }
  }

  // Deduplicate units
  interface UnitInfo {
    name: string;
    unitType: UnitType;
    floorRaw: number;
    floorLabel: string | null;
    areaSqm: number;
    rooms: number | null;
    features: string | null;
  }

  const unitMap = new Map<string, UnitInfo>();
  for (const row of objektRows) {
    const unitName = (row['Einheit'] ?? '').trim();
    const existing = unitMap.get(unitName);
    const areaVal = Number((row['Fläche'] ?? '').replace(',', '.'));
    const roomsVal = Number((row['Anzahl Zimmer'] ?? '').replace(',', '.'));
    const floorRaw = Number((row['Etage'] ?? '0').replace(',', '.'));
    const features = (row['Typ der Einheit'] ?? '').trim() || null;

    if (!existing) {
      unitMap.set(unitName, {
        name: unitName,
        unitType: mapUnitType(row['Art der Einheit'] ?? ''),
        floorRaw: Number.isFinite(floorRaw) ? floorRaw : 0,
        floorLabel: formatFloorLabel(row['Etage'] ?? ''),
        areaSqm: Number.isFinite(areaVal) && areaVal > 0 ? areaVal : 0,
        rooms: Number.isFinite(roomsVal) && roomsVal > 0 ? roomsVal : null,
        features,
      });
    } else {
      if (existing.areaSqm === 0 && Number.isFinite(areaVal) && areaVal > 0) {
        existing.areaSqm = areaVal;
      }
      if (existing.rooms === null && Number.isFinite(roomsVal) && roomsVal > 0) {
        existing.rooms = roomsVal;
      }
    }
  }

  const sortedUnits = Array.from(unitMap.values()).sort((a, b) => {
    if (a.floorRaw !== b.floorRaw) return a.floorRaw - b.floorRaw;
    const posDiff = unitPositionWeight(a.name) - unitPositionWeight(b.name);
    if (posDiff !== 0) return posDiff;
    return a.name.localeCompare(b.name, 'de');
  });

  const today = todayIsoDate();

  return withTransaction(db, () => {
    if (options.replace) {
      db.exec('DELETE FROM rent_schedules;');
      db.exec('DELETE FROM lease_tenants;');
      db.exec('DELETE FROM leases;');
      db.exec('DELETE FROM tenants;');
      db.exec('DELETE FROM units;');
    }

    const totalAreaSqm = sortedUnits
      .filter((u) => u.unitType === 'apartment')
      .reduce((sum, u) => sum + u.areaSqm, 0);

    const landlordName =
      owners.map((o) => o.name).join(' & ') ||
      managers.map((m) => m.name).join(' & ') ||
      null;
    const landlordAddress = owners.find((o) => o.address)?.address || null;
    const primaryManager = managers.find((m) => m.email || m.phone || m.mobile) ?? managers[0];
    const propertyNotesParts = [
      'Importiert aus ImmoCloud am ' + today,
      managers.length > 0
        ? 'Verwaltung: ' + managers.map((m) => m.name).join(', ')
        : '',
      serviceProviders.length > 0
        ? 'Dienstleister/Versorger: ' + serviceProviders.join('; ')
        : '',
    ].filter(Boolean);

    db.prepare(
      `UPDATE properties
       SET name = ?, street = ?, postal_code = ?, city = ?, total_area_sqm = ?,
           landlord_name = ?, landlord_address = ?, landlord_email = ?, landlord_phone = ?,
           notes = ?, updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      propertyName,
      propertyStreet || null,
      propertyPostal || null,
      propertyCity || null,
      Math.round(totalAreaSqm * 100) / 100,
      landlordName,
      landlordAddress,
      primaryManager?.email || null,
      primaryManager?.phone || primaryManager?.mobile || null,
      propertyNotesParts.join('\n')
    );

    const insertUnitStmt = db.prepare(
      `INSERT INTO units (
        property_id, code, name, unit_type, floor, area_sqm, rooms,
        status, features, sort_order, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, 'vacant', ?, ?, datetime('now'), datetime('now'))`
    );

    const unitIdByName = new Map<string, number>();
    let unitsCreated = 0;
    sortedUnits.forEach((u, idx) => {
      const code = `WE ${String(idx + 1).padStart(2, '0')}`;
      const res = insertUnitStmt.run(
        code,
        u.name,
        u.unitType,
        u.floorLabel,
        u.areaSqm,
        u.rooms,
        u.features,
        idx + 1
      );
      unitIdByName.set(u.name, Number(res.lastInsertRowid));
      unitsCreated++;
    });

    const insertTenantStmt = db.prepare(
      `INSERT INTO tenants (
        salutation, first_name, last_name, email, phone, mobile,
        birth_date, previous_address, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );

    const tenantIdByNameKey = new Map<string, number>();
    let tenantsCreated = 0;
    for (const [key, t] of contactTenants.entries()) {
      const res = insertTenantStmt.run(
        t.salutation,
        t.firstName,
        t.lastName,
        t.email,
        t.phone,
        t.mobile,
        t.birthDate,
        t.addressLine,
        t.notes
      );
      tenantIdByNameKey.set(key, Number(res.lastInsertRowid));
      tenantsCreated++;
    }

    const insertLeaseStmt = db.prepare(
      `INSERT INTO leases (
        unit_id, start_date, end_date, payment_day,
        deposit_cents, deposit_paid_cents, deposit_status,
        person_count, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, 3, 0, 0, 'open', ?, ?, ?, datetime('now'), datetime('now'))`
    );
    const insertLeaseTenantStmt = db.prepare(
      'INSERT INTO lease_tenants (lease_id, tenant_id, role) VALUES (?, ?, ?)'
    );
    const insertScheduleStmt = db.prepare(
      `INSERT INTO rent_schedules (
        lease_id, valid_from, cold_rent_cents, operating_cost_advance_cents,
        heating_advance_cents, other_costs_cents, reason, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    );

    let leasesCreated = 0;
    let activeLeases = 0;
    let endedLeases = 0;

    for (const row of objektRows) {
      const unitName = (row['Einheit'] ?? '').trim();
      const unitId = unitIdByName.get(unitName);
      if (!unitId) continue;

      const startDate = parseGermanDateToIso(row['Mietbeginn'] ?? '');
      if (!startDate) continue;
      const endDate = parseGermanDateToIso(row['Mietende'] ?? '');
      const lastChangeDate = parseGermanDateToIso(row['Letzte Mietänderung'] ?? '');
      const mietstatus = (row['Mietstatus'] ?? '').trim();

      let status: LeaseStatus = 'active';
      if (mietstatus === 'Gekündigt') {
        status = endDate && endDate < today ? 'ended' : 'terminated';
      }

      const rawNames = (row['Mietername'] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const matchedTenantIds: number[] = [];
      for (const rawName of rawNames) {
        const key = normalizeNameKey(rawName);
        let tId = tenantIdByNameKey.get(key);
        if (!tId) {
          const parts = rawName.split(/\s+/);
          const last = parts.length > 1 ? parts.pop()! : rawName;
          const first = parts.length > 0 ? parts.join(' ') : last;
          const res = insertTenantStmt.run(
            null,
            first,
            last,
            null,
            null,
            null,
            null,
            null,
            'Automatisch beim ImmoCloud-Import angelegt'
          );
          tId = Number(res.lastInsertRowid);
          tenantIdByNameKey.set(key, tId);
          tenantsCreated++;
        }
        if (!matchedTenantIds.includes(tId)) {
          matchedTenantIds.push(tId);
        }
      }

      if (matchedTenantIds.length === 0) continue;

      const contractType = (row['Vertragsart'] ?? '').trim();
      const leaseRes = insertLeaseStmt.run(
        unitId,
        startDate,
        endDate,
        Math.max(1, matchedTenantIds.length),
        status,
        contractType ? `ImmoCloud: ${contractType}` : null
      );
      const leaseId = Number(leaseRes.lastInsertRowid);
      leasesCreated++;
      if (status === 'active' || status === 'terminated') activeLeases++;
      if (status === 'ended') endedLeases++;

      matchedTenantIds.forEach((tId, idx) => {
        insertLeaseTenantStmt.run(leaseId, tId, idx === 0 ? 'primary' : 'co_tenant');
      });

      const coldCents = parseEuroFloatToCents(row['Kaltmiete (netto)'] ?? '');
      const opCents = parseEuroFloatToCents(row['Betriebskosten (netto)'] ?? '');
      const heatCents = parseEuroFloatToCents(row['Heizkosten (netto)'] ?? '');
      const weitereBkCents = parseEuroFloatToCents(row['Weitere Betriebskosten (netto)'] ?? '');
      const weitereEinhCents = parseEuroFloatToCents(row['Weitere Einheiten (netto)'] ?? '');
      const sonstigeCents = parseEuroFloatToCents(row['Sonstige Kosten (netto)'] ?? '');
      const otherCents = weitereBkCents + weitereEinhCents + sonstigeCents;

      const validFrom =
        lastChangeDate && lastChangeDate >= startDate ? lastChangeDate : startDate;
      const reason =
        lastChangeDate && lastChangeDate > startDate
          ? 'Import ImmoCloud (letzte Mietänderung)'
          : 'Vertragsbeginn (Import ImmoCloud)';

      const breakdownParts = [
        weitereBkCents > 0 ? `Weitere Betriebskosten: ${formatCents(weitereBkCents)}` : '',
        weitereEinhCents > 0 ? `Weitere Einheiten: ${formatCents(weitereEinhCents)}` : '',
        sonstigeCents > 0 ? `Sonstige Kosten: ${formatCents(sonstigeCents)}` : '',
      ].filter(Boolean);

      insertScheduleStmt.run(
        leaseId,
        validFrom,
        coldCents,
        opCents,
        heatCents,
        otherCents,
        reason,
        breakdownParts.length > 0 ? breakdownParts.join(' · ') : null
      );
    }

    for (const unitId of unitIdByName.values()) {
      syncUnitStatusFromLeases(db, unitId);
    }

    importNonTenantContactsFromRows(db, kontaktRows);

    return {
      propertyName,
      unitsCreated,
      tenantsCreated,
      leasesCreated,
      activeLeases,
      endedLeases,
    };
  });
}

function importNonTenantContactsFromRows(
  db: DatabaseSync,
  kontaktRows: Array<Record<string, string>>
): { imported: number; skipped: number } {
  const findByCreditor = db.prepare(
    'SELECT id FROM contacts WHERE creditor_number = ? LIMIT 1'
  );
  const findByName = db.prepare(
    `SELECT id FROM contacts
     WHERE LOWER(COALESCE(company_name, '')) = ?
       AND LOWER(COALESCE(first_name, '')) = ?
       AND LOWER(COALESCE(last_name, '')) = ?
     LIMIT 1`
  );
  const insertStmt = db.prepare(
    `INSERT INTO contacts (
      category, contact_type, company_name, salutation, first_name, last_name,
      trade, email, phone, mobile, street, postal_code, city,
      creditor_number, notes, is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
  );

  let imported = 0;
  let skipped = 0;

  for (const row of kontaktRows) {
    const firmenart = (row['Firmenart'] ?? '').trim();
    const kontaktart = (row['Kontaktart'] ?? '').trim();
    const firstName = (row['Vorname'] ?? '').trim();
    const lastName = (row['Nachname'] ?? '').trim();
    const companyName = (row['Firma'] ?? '').trim();

    if (firmenart === 'Mieter') continue;
    if (lastName.includes('Sammelkunde') || lastName.includes('Sammellieferant')) continue;
    if (!companyName && !firstName && !lastName) continue;

    let category: ContactCategory = 'other';
    let contactType: ContactType = kontaktart === 'Firma' ? 'company' : 'person';
    let trade: string | null = null;
    let isFavorite = 0;

    if (firmenart === 'Eigentümer') {
      category = 'owner';
      contactType = 'person';
    } else if (firmenart === 'Hausverwaltung') {
      category = 'property_manager';
      contactType = 'person';
      isFavorite = 1;
    } else if (firmenart === 'Dienstleister') {
      category = 'service_provider';
      contactType = 'company';
      if (companyName.toLowerCase().includes('techem')) {
        trade = 'Messdienstleister (Heizung & Wasser)';
      }
    } else if (kontaktart === 'Firma') {
      const lower = companyName.toLowerCase();
      if (
        lower.includes('n-ergie') ||
        lower.includes('stadtwerke') ||
        lower.includes('strom') ||
        lower.includes('gas') ||
        lower.includes('wasser')
      ) {
        category = 'utility';
        trade = 'Energieversorger';
      } else {
        category = 'service_provider';
      }
    }

    const creditor = (row['Kreditorennummer'] ?? '').trim() || null;
    if (creditor) {
      const ex = toPlainRow<{ id: number }>(findByCreditor.get(creditor));
      if (ex) {
        skipped++;
        continue;
      }
    }
    const exByName = toPlainRow<{ id: number }>(
      findByName.get(
        companyName.toLowerCase(),
        firstName.toLowerCase(),
        lastName.toLowerCase()
      )
    );
    if (exByName) {
      skipped++;
      continue;
    }

    const streetParts = `${row['Straße'] ?? ''} ${row['Hausnummer'] ?? ''}`.trim();
    const street = streetParts && streetParts !== '-' ? streetParts : null;
    const debitor = (row['Debitorennummer'] ?? '').trim();
    const notesParts = [
      firmenart ? `ImmoCloud-Rolle: ${firmenart}` : '',
      debitor ? `Debitor: ${debitor}` : '',
    ].filter(Boolean);

    insertStmt.run(
      category,
      contactType,
      companyName || null,
      (row['Anrede'] ?? '').trim() || null,
      firstName || null,
      lastName || null,
      trade,
      (row['E-Mail'] ?? '').trim() || (row['Firma E-Mail'] ?? '').trim() || null,
      (row['Telefonnummer'] ?? '').trim() || (row['Firma Telefonnummer'] ?? '').trim() || null,
      (row['Mobil'] ?? '').trim() || null,
      street,
      (row['PLZ'] ?? '').trim() || null,
      (row['Stadt'] ?? '').trim() || null,
      creditor,
      notesParts.length > 0 ? notesParts.join(' · ') : null,
      isFavorite
    );
    imported++;
  }

  return { imported, skipped };
}

export function importImmocloudContactsOnly(
  db: DatabaseSync,
  kontaktePath: string
): { imported: number; skipped: number } {
  const kontaktRows = readXlsxTable(kontaktePath, 3);
  return withTransaction(db, () => importNonTenantContactsFromRows(db, kontaktRows));
}

function parseCliArgs(argv: string[]) {
  let objekt = '';
  let kontakte = '';
  let replace = false;
  let contactsOnly = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--objekt' && argv[i + 1]) {
      objekt = argv[++i];
    } else if (arg === '--kontakte' && argv[i + 1]) {
      kontakte = argv[++i];
    } else if (arg === '--replace') {
      replace = true;
    } else if (arg === '--contacts-only') {
      contactsOnly = true;
    }
  }

  return { objekt, kontakte, replace, contactsOnly };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, '/').endsWith('db/importImmocloud.ts');

if (isDirectRun) {
  const { objekt, kontakte, replace, contactsOnly } = parseCliArgs(process.argv.slice(2));

  if (contactsOnly) {
    if (!kontakte) {
      console.error(
        'Verwendung: tsx server/src/db/importImmocloud.ts --kontakte <Kontaktexport.xlsx> --contacts-only'
      );
      process.exit(1);
    }
    const db = openDatabase();
    try {
      runMigrations(db);
      const res = importImmocloudContactsOnly(db, kontakte);
      console.log(
        `Kontakte-Import abgeschlossen: ${res.imported} Kontakte importiert, ${res.skipped} bereits vorhanden.`
      );
    } finally {
      db.close();
    }
  } else {
    if (!objekt || !kontakte) {
      console.error(
        'Verwendung: tsx server/src/db/importImmocloud.ts --objekt <Objektexport.xlsx> --kontakte <Kontaktexport.xlsx> [--replace]'
      );
      process.exit(1);
    }

    const db = openDatabase();
    try {
      runMigrations(db);
      const result = importImmocloudFiles(db, objekt, kontakte, { replace });
      console.log(
        `ImmoCloud-Import abgeschlossen (${result.propertyName}): ${result.unitsCreated} Einheiten, ${result.tenantsCreated} Mieter, ${result.leasesCreated} Mietverträge (${result.activeLeases} aktiv, ${result.endedLeases} beendet).`
      );
    } finally {
      db.close();
    }
  }
}
