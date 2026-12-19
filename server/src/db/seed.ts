import type { DatabaseSync } from 'node:sqlite';
import { currentBillingMonth } from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { createDepositTransaction } from '../services/depositService.js';
import { generateRentCharges, recordManualPayment } from '../services/paymentService.js';
import { openDatabase, toPlainRow, toPlainRows, withTransaction } from './connection.js';
import { runMigrations } from './migrations.js';

export interface SeedResult {
  createdUnits: number;
  createdTenants: number;
  createdLeases: number;
}

interface DemoUnitSeed {
  code: string;
  name: string;
  unitType: 'apartment' | 'parking';
  floor: string;
  areaSqm: number;
  rooms: number | null;
  features: string;
  sortOrder: number;
  rentCents: number;
  opAdvanceCents: number;
  heatAdvanceCents: number;
  personCount: number;
  startDate: string;
  endDate?: string | null;
  noticeDate?: string | null;
  leaseStatus?: 'active' | 'terminated';
  depositStatus?: 'paid' | 'partial' | 'open';
  depositPaidRatio?: number;
  tenants: Array<{
    salutation: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    iban: string;
    role: 'primary' | 'co_tenant';
  }>;
  rentAdjustment?: {
    validFrom: string;
    coldRentCents: number;
    opAdvanceCents: number;
    heatAdvanceCents: number;
    reason: string;
  };
}

const DEMO_UNITS: DemoUnitSeed[] = [
  {
    code: 'WE 01',
    name: 'EG links',
    unitType: 'apartment',
    floor: 'EG',
    areaSqm: 64.5,
    rooms: 2.5,
    features: 'Terrasse, Einbauküche, Kellerraum 1',
    sortOrder: 1,
    rentCents: 61000,
    opAdvanceCents: 13500,
    heatAdvanceCents: 9500,
    personCount: 2,
    startDate: '2021-04-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Sabine',
        lastName: 'Krämer',
        email: 'sabine.kraemer@beispiel.de',
        phone: '0251 842101',
        iban: 'DE89370400440532013001',
        role: 'primary',
      },
      {
        salutation: 'Herr',
        firstName: 'Thomas',
        lastName: 'Krämer',
        email: 'thomas.kraemer@beispiel.de',
        phone: '0251 842102',
        iban: 'DE89370400440532013001',
        role: 'co_tenant',
      },
    ],
    rentAdjustment: {
      validFrom: '2024-07-01',
      coldRentCents: 66000,
      opAdvanceCents: 15000,
      heatAdvanceCents: 10500,
      reason: 'Mieterhöhung nach Mietspiegel (§ 558 BGB)',
    },
  },
  {
    code: 'WE 02',
    name: 'EG Mitte',
    unitType: 'apartment',
    floor: 'EG',
    areaSqm: 48.0,
    rooms: 2,
    features: 'Gartenzugang, Kellerraum 2',
    sortOrder: 2,
    rentCents: 49000,
    opAdvanceCents: 11000,
    heatAdvanceCents: 7500,
    personCount: 1,
    startDate: '2023-02-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Lukas',
        lastName: 'Weber',
        email: 'lukas.weber@beispiel.de',
        phone: '0176 4412098',
        iban: 'DE12500105170648489890',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 03',
    name: 'EG rechts',
    unitType: 'apartment',
    floor: 'EG',
    areaSqm: 78.0,
    rooms: 3,
    features: 'Terrasse, Gäste-WC, Kellerraum 3',
    sortOrder: 3,
    rentCents: 78000,
    opAdvanceCents: 17500,
    heatAdvanceCents: 11500,
    personCount: 3,
    startDate: '2020-09-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Miriam',
        lastName: 'Hoffmann',
        email: 'miriam.hoffmann@beispiel.de',
        phone: '0251 991234',
        iban: 'DE44400501500012345678',
        role: 'primary',
      },
    ],
    rentAdjustment: {
      validFrom: '2025-01-01',
      coldRentCents: 84000,
      opAdvanceCents: 19000,
      heatAdvanceCents: 12500,
      reason: 'Anpassung Betriebskosten-VZ & Kaltmiete',
    },
  },
  {
    code: 'WE 04',
    name: '1. OG links',
    unitType: 'apartment',
    floor: '1. OG',
    areaSqm: 66.0,
    rooms: 2.5,
    features: 'Balkon, Kellerraum 4',
    sortOrder: 4,
    rentCents: 67500,
    opAdvanceCents: 15000,
    heatAdvanceCents: 9500,
    personCount: 2,
    startDate: '2022-06-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Jan',
        lastName: 'Bauer',
        email: 'jan.bauer@beispiel.de',
        phone: '0171 3349012',
        iban: 'DE27100777770209299700',
        role: 'primary',
      },
      {
        salutation: 'Frau',
        firstName: 'Lea',
        lastName: 'Richter',
        email: 'lea.richter@beispiel.de',
        phone: '0171 3349013',
        iban: 'DE27100777770209299700',
        role: 'co_tenant',
      },
    ],
  },
  {
    code: 'WE 05',
    name: '1. OG Mitte',
    unitType: 'apartment',
    floor: '1. OG',
    areaSqm: 50.5,
    rooms: 2,
    features: 'Balkon, Kellerraum 5',
    sortOrder: 5,
    rentCents: 52500,
    opAdvanceCents: 11500,
    heatAdvanceCents: 8000,
    personCount: 1,
    startDate: '2024-11-01',
    depositStatus: 'partial',
    depositPaidRatio: 0.67,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Hannah',
        lastName: 'Schulze',
        email: 'hannah.schulze@beispiel.de',
        phone: '0151 9823411',
        iban: 'DE75512108001245126199',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 06',
    name: '1. OG rechts',
    unitType: 'apartment',
    floor: '1. OG',
    areaSqm: 81.0,
    rooms: 3,
    features: 'Südbalkon, Abstellraum, Kellerraum 6',
    sortOrder: 6,
    rentCents: 82000,
    opAdvanceCents: 18500,
    heatAdvanceCents: 12000,
    personCount: 2,
    startDate: '2019-05-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Dr. Martin',
        lastName: 'Peters',
        email: 'm.peters@beispiel.de',
        phone: '0251 774120',
        iban: 'DE09400602650011223344',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 07',
    name: '2. OG links',
    unitType: 'apartment',
    floor: '2. OG',
    areaSqm: 66.0,
    rooms: 2.5,
    features: 'Balkon, Kellerraum 7',
    sortOrder: 7,
    rentCents: 68000,
    opAdvanceCents: 15000,
    heatAdvanceCents: 9500,
    personCount: 1,
    startDate: '2022-03-01',
    noticeDate: '2026-11-30',
    endDate: '2027-02-28',
    leaseStatus: 'terminated',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Felix',
        lastName: 'Neumann',
        email: 'felix.neumann@beispiel.de',
        phone: '0172 8890123',
        iban: 'DE55300209000123456789',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 08',
    name: '2. OG Mitte',
    unitType: 'apartment',
    floor: '2. OG',
    areaSqm: 50.5,
    rooms: 2,
    features: 'Balkon, Kellerraum 8',
    sortOrder: 8,
    rentCents: 53000,
    opAdvanceCents: 12000,
    heatAdvanceCents: 8000,
    personCount: 1,
    startDate: '2025-03-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Elena',
        lastName: 'Vogel',
        email: 'elena.vogel@beispiel.de',
        phone: '0160 5541902',
        iban: 'DE61200505501015871393',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 09',
    name: '2. OG rechts',
    unitType: 'apartment',
    floor: '2. OG',
    areaSqm: 81.0,
    rooms: 3,
    features: 'Südbalkon, Einbauküche, Kellerraum 9',
    sortOrder: 9,
    rentCents: 85000,
    opAdvanceCents: 18500,
    heatAdvanceCents: 12000,
    personCount: 4,
    startDate: '2023-08-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Stefan',
        lastName: 'Hartmann',
        email: 'stefan.hartmann@beispiel.de',
        phone: '0251 619044',
        iban: 'DE18400501500099887766',
        role: 'primary',
      },
      {
        salutation: 'Frau',
        firstName: 'Katrin',
        lastName: 'Hartmann',
        email: 'katrin.hartmann@beispiel.de',
        phone: '0251 619045',
        iban: 'DE18400501500099887766',
        role: 'co_tenant',
      },
    ],
  },
  {
    code: 'WE 10',
    name: '3. OG links',
    unitType: 'apartment',
    floor: '3. OG',
    areaSqm: 66.0,
    rooms: 2.5,
    features: 'Balkon, Kellerraum 10',
    sortOrder: 10,
    rentCents: 69000,
    opAdvanceCents: 15000,
    heatAdvanceCents: 9500,
    personCount: 2,
    startDate: '2024-02-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Nadine',
        lastName: 'Zimmermann',
        email: 'nadine.z@beispiel.de',
        phone: '0177 2219400',
        iban: 'DE91100100100123456789',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 11',
    name: '3. OG Mitte',
    unitType: 'apartment',
    floor: '3. OG',
    areaSqm: 50.5,
    rooms: 2,
    features: 'Balkon, Kellerraum 11',
    sortOrder: 11,
    rentCents: 54000,
    opAdvanceCents: 12000,
    heatAdvanceCents: 8000,
    personCount: 1,
    startDate: '2026-10-01',
    depositStatus: 'open',
    depositPaidRatio: 0,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Tobias',
        lastName: 'Keller',
        email: 'tobias.keller@beispiel.de',
        phone: '0157 7731299',
        iban: 'DE33700202700011223344',
        role: 'primary',
      },
    ],
  },
  // WE 12 ist aktuell Leerstand (mit historischem beendetem Mietvertrag)
  {
    code: 'WE 12',
    name: '3. OG rechts',
    unitType: 'apartment',
    floor: '3. OG',
    areaSqm: 81.0,
    rooms: 3,
    features: 'Südbalkon, frisch renoviert, Kellerraum 12',
    sortOrder: 12,
    rentCents: 0,
    opAdvanceCents: 0,
    heatAdvanceCents: 0,
    personCount: 1,
    startDate: '',
    tenants: [],
  },
  {
    code: 'WE 13',
    name: 'DG links',
    unitType: 'apartment',
    floor: 'DG',
    areaSqm: 58.0,
    rooms: 2,
    features: 'Dachterrasse, Abstellkammer, Kellerraum 13',
    sortOrder: 13,
    rentCents: 62000,
    opAdvanceCents: 13500,
    heatAdvanceCents: 9000,
    personCount: 1,
    startDate: '2023-05-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Julia',
        lastName: 'Berger',
        email: 'julia.berger@beispiel.de',
        phone: '0173 9102244',
        iban: 'DE82500105175407324931',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 14',
    name: 'DG Mitte',
    unitType: 'apartment',
    floor: 'DG',
    areaSqm: 43.0,
    rooms: 1.5,
    features: 'Dachfenster mit Rollläden, Kellerraum 14',
    sortOrder: 14,
    rentCents: 47500,
    opAdvanceCents: 10500,
    heatAdvanceCents: 7000,
    personCount: 1,
    startDate: '2024-04-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Moritz',
        lastName: 'Lang',
        email: 'moritz.lang@beispiel.de',
        phone: '0179 4410088',
        iban: 'DE21300606010012345678',
        role: 'primary',
      },
    ],
  },
  {
    code: 'WE 15',
    name: 'DG rechts',
    unitType: 'apartment',
    floor: 'DG',
    areaSqm: 92.0,
    rooms: 4,
    features: 'Große Dachterrasse, Gäste-WC, Kellerraum 15',
    sortOrder: 15,
    rentCents: 98000,
    opAdvanceCents: 21000,
    heatAdvanceCents: 14000,
    personCount: 3,
    startDate: '2021-10-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Andreas',
        lastName: 'König',
        email: 'andreas.koenig@beispiel.de',
        phone: '0251 440192',
        iban: 'DE68400501500044556677',
        role: 'primary',
      },
      {
        salutation: 'Frau',
        firstName: 'Claudia',
        lastName: 'König',
        email: 'claudia.koenig@beispiel.de',
        phone: '0251 440193',
        iban: 'DE68400501500044556677',
        role: 'co_tenant',
      },
    ],
  },
  // 3 Stellplätze
  {
    code: 'ST 01',
    name: 'Stellplatz Hof 1',
    unitType: 'parking',
    floor: 'Außen',
    areaSqm: 12.5,
    rooms: null,
    features: 'Direkt an der Einfahrt',
    sortOrder: 101,
    rentCents: 5500,
    opAdvanceCents: 0,
    heatAdvanceCents: 0,
    personCount: 1,
    startDate: '2021-04-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Frau',
        firstName: 'Sabine',
        lastName: 'Krämer',
        email: 'sabine.kraemer@beispiel.de',
        phone: '0251 842101',
        iban: 'DE89370400440532013001',
        role: 'primary',
      },
    ],
  },
  {
    code: 'ST 02',
    name: 'Stellplatz Hof 2',
    unitType: 'parking',
    floor: 'Außen',
    areaSqm: 12.5,
    rooms: null,
    features: 'Überdacht (Carport)',
    sortOrder: 102,
    rentCents: 6500,
    opAdvanceCents: 0,
    heatAdvanceCents: 0,
    personCount: 1,
    startDate: '2023-08-01',
    depositStatus: 'paid',
    depositPaidRatio: 1,
    tenants: [
      {
        salutation: 'Herr',
        firstName: 'Stefan',
        lastName: 'Hartmann',
        email: 'stefan.hartmann@beispiel.de',
        phone: '0251 619044',
        iban: 'DE18400501500099887766',
        role: 'primary',
      },
    ],
  },
  {
    code: 'ST 03',
    name: 'Stellplatz Hof 3',
    unitType: 'parking',
    floor: 'Außen',
    areaSqm: 12.5,
    rooms: null,
    features: 'Wallbox-Vorbereitung',
    sortOrder: 103,
    rentCents: 0,
    opAdvanceCents: 0,
    heatAdvanceCents: 0,
    personCount: 1,
    startDate: '',
    tenants: [],
  },
];

export function seedDemoData(db: DatabaseSync): SeedResult {
  const existingUnits = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM units').get()
  );
  if ((existingUnits?.cnt ?? 0) > 0) {
    throw new AppError(
      409,
      'Es sind bereits Einheiten vorhanden. Beispieldaten können nur in eine leere Datenbank geladen werden.'
    );
  }

  return withTransaction(db, () => {
    const totalArea = DEMO_UNITS.filter((u) => u.unitType === 'apartment').reduce(
      (sum, u) => sum + u.areaSqm,
      0
    );

    db.prepare(
      `UPDATE properties
       SET name = ?, street = ?, postal_code = ?, city = ?, year_built = ?,
           total_area_sqm = ?, landlord_name = ?, landlord_address = ?,
           landlord_email = ?, landlord_phone = ?, bank_name = ?, iban = ?,
           bic = ?, tax_number = ?, notes = ?, updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      'Mehrfamilienhaus Lindenstraße 24',
      'Lindenstraße 24',
      '48145',
      'Münster',
      1978,
      totalArea,
      'Heinrich & Maria Mustermann GbR',
      'Eichenweg 12, 48149 Münster',
      'verwaltung@lindenstrasse24.de',
      '0251 123456',
      'Sparkasse Münsterland Ost',
      'DE42400501500000123456',
      'WELADED1MST',
      '337/5812/0419',
      '15 Wohneinheiten + 3 Hofstellplätze, Gas-Zentralheizung (Abrechnung über Messdienstleister).'
    );

    const insertUnitStmt = db.prepare(
      `INSERT INTO units (
        property_id, code, name, unit_type, floor, area_sqm, rooms,
        status, features, sort_order, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );

    const findTenantStmt = db.prepare(
      `SELECT id FROM tenants WHERE first_name = ? AND last_name = ? AND COALESCE(email, '') = ? LIMIT 1`
    );
    const insertTenantStmt = db.prepare(
      `INSERT INTO tenants (
        salutation, first_name, last_name, email, phone, iban, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );

    const insertLeaseStmt = db.prepare(
      `INSERT INTO leases (
        unit_id, start_date, end_date, notice_date, payment_day,
        deposit_cents, deposit_paid_cents, deposit_status, deposit_account_info,
        person_count, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );

    const insertLeaseTenantStmt = db.prepare(
      `INSERT INTO lease_tenants (lease_id, tenant_id, role) VALUES (?, ?, ?)`
    );

    const insertScheduleStmt = db.prepare(
      `INSERT INTO rent_schedules (
        lease_id, valid_from, cold_rent_cents, operating_cost_advance_cents,
        heating_advance_cents, other_costs_cents, reason, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?, datetime('now'))`
    );

    let createdUnits = 0;
    let createdTenants = 0;
    let createdLeases = 0;

    for (const u of DEMO_UNITS) {
      const hasLease = u.tenants.length > 0 && u.startDate !== '';
      const unitStatus = hasLease ? 'rented' : 'vacant';
      const unitRes = insertUnitStmt.run(
        u.code,
        u.name,
        u.unitType,
        u.floor,
        u.areaSqm,
        u.rooms,
        unitStatus,
        u.features,
        u.sortOrder
      );
      const unitId = Number(unitRes.lastInsertRowid);
      createdUnits++;

      if (hasLease) {
        const depositCents = u.unitType === 'apartment' ? u.rentCents * 3 : 0;
        const depositPaidCents = Math.round(depositCents * (u.depositPaidRatio ?? 1));
        const leaseRes = insertLeaseStmt.run(
          unitId,
          u.startDate,
          u.endDate ?? null,
          u.noticeDate ?? null,
          depositCents,
          depositPaidCents,
          u.depositStatus ?? 'paid',
          depositCents > 0 ? 'Mietkautionskonto Sparkasse Münsterland Ost' : null,
          u.personCount,
          u.leaseStatus ?? 'active'
        );
        const leaseId = Number(leaseRes.lastInsertRowid);
        createdLeases++;

        for (const t of u.tenants) {
          const existingTenant = toPlainRow<{ id: number }>(
            findTenantStmt.get(t.firstName, t.lastName, t.email)
          );
          let tenantId: number;
          if (existingTenant) {
            tenantId = existingTenant.id;
          } else {
            const tRes = insertTenantStmt.run(
              t.salutation,
              t.firstName,
              t.lastName,
              t.email,
              t.phone,
              t.iban
            );
            tenantId = Number(tRes.lastInsertRowid);
            createdTenants++;
          }
          insertLeaseTenantStmt.run(leaseId, tenantId, t.role);
        }

        insertScheduleStmt.run(
          leaseId,
          u.startDate,
          u.rentCents,
          u.opAdvanceCents,
          u.heatAdvanceCents,
          'Vertragsbeginn'
        );

        if (u.rentAdjustment) {
          insertScheduleStmt.run(
            leaseId,
            u.rentAdjustment.validFrom,
            u.rentAdjustment.coldRentCents,
            u.rentAdjustment.opAdvanceCents,
            u.rentAdjustment.heatAdvanceCents,
            u.rentAdjustment.reason
          );
        }
      } else if (u.code === 'WE 12') {
        // Add one historical ended lease so WE 12 shows lease history
        const histTenantRes = insertTenantStmt.run(
          'Herr',
          'Bernd',
          'Schreiber',
          'bernd.schreiber@beispiel.de',
          '0170 9123456',
          null
        );
        const histTenantId = Number(histTenantRes.lastInsertRowid);
        createdTenants++;

        const histLeaseRes = insertLeaseStmt.run(
          unitId,
          '2020-01-01',
          '2026-09-30',
          '2026-06-25',
          225000,
          225000,
          'returned',
          'Kaution nach Auszug abgerechnet',
          2,
          'ended'
        );
        const histLeaseId = Number(histLeaseRes.lastInsertRowid);
        createdLeases++;
        insertLeaseTenantStmt.run(histLeaseId, histTenantId, 'primary');
        insertScheduleStmt.run(histLeaseId, '2020-01-01', 75000, 16500, 11000, 'Vertragsbeginn');
      }
    }

    const insertContactStmt = db.prepare(
      `INSERT INTO contacts (
        category, contact_type, company_name, first_name, last_name, trade,
        email, phone, street, postal_code, city, is_favorite,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    );
    insertContactStmt.run(
      'craftsman',
      'company',
      'Sanitär & Heizung Becker GmbH',
      'Markus',
      'Becker',
      'Sanitär, Heizung & Notdienst',
      'notdienst@becker-shk.beispiel.de',
      '0251 551100',
      'Handwerkerstraße 8',
      '48155',
      'Münster',
      1
    );
    insertContactStmt.run(
      'craftsman',
      'company',
      'Elektro Neumann Meisterbetrieb',
      'Klaus',
      'Neumann',
      'Elektroinstallation & E-Check',
      'info@elektro-neumann.beispiel.de',
      '0251 334455',
      'Industrieweg 19',
      '48155',
      'Münster',
      0
    );
    insertContactStmt.run(
      'service_provider',
      'company',
      'Wärmemessdienst Nord GmbH',
      null,
      null,
      'Messdienstleister (Heizung & Warmwasser)',
      'service@waermemessdienst.beispiel.de',
      '0800 1234567',
      'Meßstraße 1',
      '48143',
      'Münster',
      1
    );
    insertContactStmt.run(
      'insurance',
      'company',
      'Westfälische Gebäudeversicherung AG',
      'Sandra',
      'Klein',
      'Wohngebäude- & Haus- und Grundbesitzerhaftpflicht',
      'schaden@wvg-versicherung.beispiel.de',
      '0251 778899',
      'Versicherungsplatz 3',
      '48143',
      'Münster',
      0
    );

    return { createdUnits, createdTenants, createdLeases };
  });

  // Phase 2 Demo-Daten: Kautionsbuchungen, Sollstellungen (Vormonat + aktueller Monat) & Zahlungen
  const result = (() => {
    const curMonth = currentBillingMonth();
    const [cy, cm] = curMonth.split('-').map(Number);
    const prevDate = new Date(Date.UTC(cy, cm - 2, 1));
    const prevMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;

    const activeLeases = toPlainRows<{
      id: number;
      start_date: string;
      deposit_paid_cents: number;
      deposit_status: string;
    }>(
      db
        .prepare(
          "SELECT id, start_date, deposit_paid_cents, deposit_status FROM leases WHERE status IN ('active', 'terminated') ORDER BY id ASC"
        )
        .all()
    );

    for (const l of activeLeases) {
      if (l.deposit_paid_cents > 0 && l.deposit_status !== 'returned') {
        createDepositTransaction(db, l.id, {
          transactionType: 'payment_in',
          transactionDate: l.start_date,
          amountCents: l.deposit_paid_cents,
          notes: 'Kautionseinzahlung laut Mietvertrag',
        });
      }
    }

    const prevResult = generateRentCharges(db, prevMonth);
    for (const c of prevResult.overview.charges) {
      recordManualPayment(db, c.id, {
        paymentDate: c.dueDate,
        amountCents: c.totalDueCents,
        counterpartyName: c.tenantNames[0] ?? null,
        purpose: `Miete ${c.unitCode} ${prevMonth}`,
      });
    }

    const curResult = generateRentCharges(db, curMonth);
    curResult.overview.charges.forEach((c, idx) => {
      if (idx === curResult.overview.charges.length - 1) {
        // Letzte Einheit komplett offen (überfällig/offen)
        return;
      }
      if (idx === curResult.overview.charges.length - 2 && c.totalDueCents > 20000) {
        // Vorletzte Einheit teilbezahlt
        recordManualPayment(db, c.id, {
          paymentDate: c.dueDate,
          amountCents: Math.round(c.totalDueCents * 0.6),
          counterpartyName: c.tenantNames[0] ?? null,
          purpose: `Teilzahlung Miete ${c.unitCode} ${curMonth}`,
        });
        return;
      }
      recordManualPayment(db, c.id, {
        paymentDate: c.dueDate,
        amountCents: c.totalDueCents,
        counterpartyName: c.tenantNames[0] ?? null,
        purpose: `Miete ${c.unitCode} ${curMonth}`,
      });
    });

    return null;
  })();
  void result;

  const counts = toPlainRow<{ u: number; t: number; l: number }>(
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM units) AS u,
           (SELECT COUNT(*) FROM tenants) AS t,
           (SELECT COUNT(*) FROM leases) AS l`
      )
      .get()
  );

  return {
    createdUnits: counts?.u ?? 0,
    createdTenants: counts?.t ?? 0,
    createdLeases: counts?.l ?? 0,
  };
}

// Allow running directly via `npm run seed`
const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].replace(/\\/g, '/').endsWith('db/seed.ts');

if (isDirectRun) {
  const db = openDatabase();
  try {
    runMigrations(db);
    const result = seedDemoData(db);
    console.log(
      `Beispieldaten geladen: ${result.createdUnits} Einheiten, ${result.createdTenants} Mieter, ${result.createdLeases} Mietverträge.`
    );
  } finally {
    db.close();
  }
}
