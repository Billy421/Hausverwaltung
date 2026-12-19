-- Phase 3: Ausgaben (§ 2 BetrKV), Belegablage (Dokumente) & Zähler/Ablesungen

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  cost_category_id INTEGER NOT NULL REFERENCES cost_categories(id) ON DELETE RESTRICT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  bank_transaction_id INTEGER REFERENCES bank_transactions(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  vendor_name TEXT,
  invoice_number TEXT,
  invoice_date TEXT,
  payment_date TEXT NOT NULL,
  service_period_start TEXT NOT NULL,
  service_period_end TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  is_allocatable INTEGER NOT NULL DEFAULT 1,
  allocation_key TEXT NOT NULL CHECK (allocation_key IN ('area_sqm', 'units', 'person_days', 'consumption', 'direct_external')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('invoice', 'lease_contract', 'protocol', 'utility_bill', 'correspondence', 'insurance', 'tax', 'meter_reading', 'other')),
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
  sha256 TEXT NOT NULL,
  document_date TEXT,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  meter_type TEXT NOT NULL CHECK (meter_type IN ('electricity', 'cold_water', 'hot_water', 'heating', 'gas', 'other')),
  meter_number TEXT NOT NULL,
  location TEXT,
  measurement_unit TEXT NOT NULL,
  installed_at TEXT,
  deinstalled_at TEXT,
  calibration_valid_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meter_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meter_id INTEGER NOT NULL REFERENCES meters(id) ON DELETE CASCADE,
  reading_date TEXT NOT NULL,
  reading_value REAL NOT NULL CHECK (reading_value >= 0),
  reading_type TEXT NOT NULL DEFAULT 'regular' CHECK (reading_type IN ('regular', 'initial', 'move_in', 'move_out', 'meter_change', 'final')),
  reader_name TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_payment_date ON expenses(payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_service_period ON expenses(service_period_start, service_period_end);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(cost_category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_unit ON expenses(unit_id);
CREATE INDEX IF NOT EXISTS idx_expenses_bank_tx ON expenses(bank_transaction_id);

CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
CREATE INDEX IF NOT EXISTS idx_documents_expense ON documents(expense_id);
CREATE INDEX IF NOT EXISTS idx_documents_unit ON documents(unit_id);
CREATE INDEX IF NOT EXISTS idx_documents_lease ON documents(lease_id);
CREATE INDEX IF NOT EXISTS idx_documents_tenant ON documents(tenant_id);

CREATE INDEX IF NOT EXISTS idx_meters_unit ON meters(unit_id);
CREATE INDEX IF NOT EXISTS idx_meters_type ON meters(meter_type);
CREATE INDEX IF NOT EXISTS idx_meter_readings_meter_date ON meter_readings(meter_id, reading_date DESC);
