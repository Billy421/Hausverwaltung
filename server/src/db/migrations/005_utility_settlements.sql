-- Phase 4: Nebenkostenabrechnung (Betriebskosten & Heizkosten nach § 556 BGB / § 2 BetrKV)

CREATE TABLE IF NOT EXISTS utility_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  billing_year INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  settlement_date TEXT NOT NULL,
  payment_due_date TEXT NOT NULL,
  advance_basis TEXT NOT NULL DEFAULT 'scheduled' CHECK (advance_basis IN ('scheduled', 'paid')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'calculated', 'finalized')),
  notes TEXT,
  calculated_at TEXT,
  finalized_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utility_settlement_cost_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settlement_id INTEGER NOT NULL REFERENCES utility_settlements(id) ON DELETE CASCADE,
  cost_category_id INTEGER NOT NULL REFERENCES cost_categories(id) ON DELETE RESTRICT,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  betrkv_paragraph TEXT,
  allocation_key TEXT NOT NULL CHECK (allocation_key IN ('area_sqm', 'units', 'person_days', 'consumption', 'direct_external')),
  total_amount_cents INTEGER NOT NULL CHECK (total_amount_cents >= 0),
  source_expense_ids TEXT NOT NULL DEFAULT '[]',
  included INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utility_external_costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settlement_id INTEGER NOT NULL REFERENCES utility_settlements(id) ON DELETE CASCADE,
  cost_category_id INTEGER NOT NULL REFERENCES cost_categories(id) ON DELETE RESTRICT,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  provider_name TEXT,
  consumption_value REAL CHECK (consumption_value IS NULL OR consumption_value >= 0),
  consumption_unit TEXT,
  base_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (base_cost_cents >= 0),
  consumption_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (consumption_cost_cents >= 0),
  total_cost_cents INTEGER NOT NULL CHECK (total_cost_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utility_statements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settlement_id INTEGER NOT NULL REFERENCES utility_settlements(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  is_vacancy INTEGER NOT NULL DEFAULT 0,
  recipient_name TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  occupancy_days INTEGER NOT NULL CHECK (occupancy_days >= 1),
  total_period_days INTEGER NOT NULL CHECK (total_period_days >= 1),
  unit_area_sqm REAL NOT NULL DEFAULT 0,
  person_count INTEGER NOT NULL DEFAULT 1,
  operating_cost_cents INTEGER NOT NULL DEFAULT 0,
  heating_cost_cents INTEGER NOT NULL DEFAULT 0,
  total_cost_cents INTEGER NOT NULL DEFAULT 0,
  operating_advance_cents INTEGER NOT NULL DEFAULT 0,
  heating_advance_cents INTEGER NOT NULL DEFAULT 0,
  advance_adjustment_cents INTEGER NOT NULL DEFAULT 0,
  total_advance_cents INTEGER NOT NULL DEFAULT 0,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utility_statement_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  statement_id INTEGER NOT NULL REFERENCES utility_statements(id) ON DELETE CASCADE,
  cost_category_id INTEGER REFERENCES cost_categories(id) ON DELETE SET NULL,
  line_type TEXT NOT NULL CHECK (line_type IN ('operating', 'external_heating')),
  label TEXT NOT NULL,
  betrkv_paragraph TEXT,
  allocation_key TEXT NOT NULL CHECK (allocation_key IN ('area_sqm', 'units', 'person_days', 'consumption', 'direct_external')),
  total_cost_cents INTEGER NOT NULL DEFAULT 0,
  total_basis_label TEXT NOT NULL,
  unit_share_label TEXT NOT NULL,
  share_ratio REAL NOT NULL DEFAULT 0,
  allocated_cents INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_utility_settlements_year ON utility_settlements(billing_year DESC);
CREATE INDEX IF NOT EXISTS idx_utility_cost_items_settlement ON utility_settlement_cost_items(settlement_id);
CREATE INDEX IF NOT EXISTS idx_utility_external_costs_settlement ON utility_external_costs(settlement_id);
CREATE INDEX IF NOT EXISTS idx_utility_external_costs_unit ON utility_external_costs(unit_id);
CREATE INDEX IF NOT EXISTS idx_utility_statements_settlement ON utility_statements(settlement_id);
CREATE INDEX IF NOT EXISTS idx_utility_statements_unit ON utility_statements(unit_id);
CREATE INDEX IF NOT EXISTS idx_utility_statements_lease ON utility_statements(lease_id);
CREATE INDEX IF NOT EXISTS idx_utility_statement_lines_statement ON utility_statement_lines(statement_id);
