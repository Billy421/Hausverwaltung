-- Phase 1 Initial Schema (Hausverwaltung)

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  street TEXT,
  postal_code TEXT,
  city TEXT,
  year_built INTEGER,
  total_area_sqm REAL,
  landlord_name TEXT,
  landlord_address TEXT,
  landlord_email TEXT,
  landlord_phone TEXT,
  bank_name TEXT,
  iban TEXT,
  bic TEXT,
  tax_number TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  unit_type TEXT NOT NULL CHECK (unit_type IN ('apartment', 'parking', 'garage', 'commercial', 'other')),
  floor TEXT,
  area_sqm REAL NOT NULL DEFAULT 0,
  rooms REAL,
  co_ownership_share REAL,
  status TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('rented', 'vacant', 'owner_occupied')),
  features TEXT,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  salutation TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  mobile TEXT,
  iban TEXT,
  bic TEXT,
  birth_date TEXT,
  previous_address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS leases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  start_date TEXT NOT NULL,
  end_date TEXT,
  notice_date TEXT,
  payment_day INTEGER NOT NULL DEFAULT 3 CHECK (payment_day BETWEEN 1 AND 28),
  deposit_cents INTEGER NOT NULL DEFAULT 0 CHECK (deposit_cents >= 0),
  deposit_paid_cents INTEGER NOT NULL DEFAULT 0 CHECK (deposit_paid_cents >= 0),
  deposit_status TEXT NOT NULL DEFAULT 'open' CHECK (deposit_status IN ('open', 'partial', 'paid', 'returned')),
  deposit_account_info TEXT,
  person_count INTEGER NOT NULL DEFAULT 1 CHECK (person_count >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'terminated', 'ended', 'draft')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lease_tenants (
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  role TEXT NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'co_tenant', 'guarantor')),
  PRIMARY KEY (lease_id, tenant_id)
);

CREATE TABLE IF NOT EXISTS rent_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  valid_from TEXT NOT NULL,
  cold_rent_cents INTEGER NOT NULL CHECK (cold_rent_cents >= 0),
  operating_cost_advance_cents INTEGER NOT NULL DEFAULT 0 CHECK (operating_cost_advance_cents >= 0),
  heating_advance_cents INTEGER NOT NULL DEFAULT 0 CHECK (heating_advance_cents >= 0),
  other_costs_cents INTEGER NOT NULL DEFAULT 0 CHECK (other_costs_cents >= 0),
  reason TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (lease_id, valid_from)
);

CREATE TABLE IF NOT EXISTS cost_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  betrkv_paragraph TEXT,
  is_allocatable INTEGER NOT NULL DEFAULT 1,
  default_allocation_key TEXT NOT NULL CHECK (default_allocation_key IN ('area_sqm', 'units', 'person_days', 'consumption', 'direct_external')),
  anlage_v_category TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_units_property ON units(property_id);
CREATE INDEX IF NOT EXISTS idx_leases_unit_status ON leases(unit_id, status);
CREATE INDEX IF NOT EXISTS idx_lease_tenants_tenant ON lease_tenants(tenant_id);
CREATE INDEX IF NOT EXISTS idx_rent_schedules_lease_valid ON rent_schedules(lease_id, valid_from);

-- Default property record
INSERT OR IGNORE INTO properties (id, name, created_at, updated_at)
VALUES (1, 'Mein Mietshaus', datetime('now'), datetime('now'));

-- Pre-seeded § 2 BetrKV cost categories + non-allocatable categories
INSERT OR IGNORE INTO cost_categories (code, name, betrkv_paragraph, is_allocatable, default_allocation_key, anlage_v_category, sort_order) VALUES
  ('grundsteuer', 'Grundsteuer', '§ 2 Nr. 1 BetrKV', 1, 'area_sqm', 'grundsteuer_abgaben', 10),
  ('wasserversorgung', 'Wasserversorgung', '§ 2 Nr. 2 BetrKV', 1, 'area_sqm', 'betriebskosten', 20),
  ('entwaesserung', 'Entwässerung (Abwasser / Niederschlagswasser)', '§ 2 Nr. 3 BetrKV', 1, 'area_sqm', 'betriebskosten', 30),
  ('heizkosten', 'Heizkosten (Messdienstleister)', '§ 2 Nr. 4 BetrKV', 1, 'direct_external', 'betriebskosten', 40),
  ('warmwasser', 'Warmwasserkosten (Messdienstleister)', '§ 2 Nr. 5 BetrKV', 1, 'direct_external', 'betriebskosten', 50),
  ('verbundene_heizung_ww', 'Verbundene Heizungs- & Warmwasseranlage', '§ 2 Nr. 6 BetrKV', 1, 'direct_external', 'betriebskosten', 60),
  ('aufzug', 'Personen- oder Lastenaufzug', '§ 2 Nr. 7 BetrKV', 1, 'area_sqm', 'betriebskosten', 70),
  ('strassenreinigung_muell', 'Straßenreinigung & Müllbeseitigung', '§ 2 Nr. 8 BetrKV', 1, 'units', 'betriebskosten', 80),
  ('gebaeudereinigung', 'Gebäudereinigung & Ungezieferbekämpfung', '§ 2 Nr. 9 BetrKV', 1, 'units', 'betriebskosten', 90),
  ('gartenpflege', 'Gartenpflege', '§ 2 Nr. 10 BetrKV', 1, 'area_sqm', 'betriebskosten', 100),
  ('beleuchtung', 'Beleuchtung (Allgemeinstrom)', '§ 2 Nr. 11 BetrKV', 1, 'area_sqm', 'betriebskosten', 110),
  ('schornsteinreinigung', 'Schornsteinreinigung', '§ 2 Nr. 12 BetrKV', 1, 'area_sqm', 'betriebskosten', 120),
  ('versicherungen', 'Sach- und Haftpflichtversicherung', '§ 2 Nr. 13 BetrKV', 1, 'area_sqm', 'versicherungen', 130),
  ('hauswart', 'Hauswart', '§ 2 Nr. 14 BetrKV', 1, 'area_sqm', 'betriebskosten', 140),
  ('antenne_kabel', 'Gemeinschaftsantenne / Breitbandkabel / Glasfaser', '§ 2 Nr. 15 BetrKV', 1, 'units', 'betriebskosten', 150),
  ('waeschepflege', 'Einrichtungen für die Wäschepflege', '§ 2 Nr. 16 BetrKV', 1, 'units', 'betriebskosten', 160),
  ('sonstige_betrk', 'Sonstige Betriebskosten (z. B. Rauchmelderwartung)', '§ 2 Nr. 17 BetrKV', 1, 'units', 'betriebskosten', 170),
  ('instandhaltung', 'Instandhaltung & Reparaturen (nicht umlagefähig)', NULL, 0, 'area_sqm', 'erhaltungsaufwand', 200),
  ('verwaltung', 'Verwaltungskosten (nicht umlagefähig)', NULL, 0, 'units', 'verwaltungskosten', 210),
  ('kontofuehrung', 'Bank- & Kontoführungsgebühren (nicht umlagefähig)', NULL, 0, 'units', 'verwaltungskosten', 220),
  ('schuldzinsen', 'Schuldzinsen / Darlehenszinsen (nicht umlagefähig)', NULL, 0, 'area_sqm', 'schuldzinsen', 230),
  ('rechts_steuer', 'Rechts- & Steuerberatungskosten (nicht umlagefähig)', NULL, 0, 'units', 'sonstige_werbungskosten', 240);
