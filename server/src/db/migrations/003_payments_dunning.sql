-- Phase 2: Mietzahlungen, CSV-Kontoauszugsimport, Kautionsbuchungen & Mahnwesen

CREATE TABLE IF NOT EXISTS rent_charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  billing_month TEXT NOT NULL,
  due_date TEXT NOT NULL,
  cold_rent_cents INTEGER NOT NULL CHECK (cold_rent_cents >= 0),
  operating_cost_advance_cents INTEGER NOT NULL DEFAULT 0 CHECK (operating_cost_advance_cents >= 0),
  heating_advance_cents INTEGER NOT NULL DEFAULT 0 CHECK (heating_advance_cents >= 0),
  other_costs_cents INTEGER NOT NULL DEFAULT 0 CHECK (other_costs_cents >= 0),
  total_due_cents INTEGER NOT NULL CHECK (total_due_cents >= 0),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (lease_id, billing_month)
);

CREATE TABLE IF NOT EXISTS bank_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_date TEXT NOT NULL,
  value_date TEXT,
  amount_cents INTEGER NOT NULL,
  counterparty_name TEXT,
  counterparty_iban TEXT,
  purpose TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'csv_import')),
  import_batch_id TEXT,
  dedupe_hash TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'unassigned' CHECK (status IN ('unassigned', 'partial', 'assigned', 'ignored')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bank_transaction_id INTEGER NOT NULL REFERENCES bank_transactions(id) ON DELETE CASCADE,
  rent_charge_id INTEGER NOT NULL REFERENCES rent_charges(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deposit_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  bank_transaction_id INTEGER REFERENCES bank_transactions(id) ON DELETE SET NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('payment_in', 'interest', 'payout', 'retention')),
  transaction_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dunning_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  level INTEGER NOT NULL CHECK (level IN (1, 2, 3)),
  notice_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  principal_cents INTEGER NOT NULL CHECK (principal_cents >= 0),
  fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  included_charge_ids TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'sent', 'settled')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rent_charges_month ON rent_charges(billing_month);
CREATE INDEX IF NOT EXISTS idx_rent_charges_lease ON rent_charges(lease_id);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_date ON bank_transactions(booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_status ON bank_transactions(status);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_charge ON payment_allocations(rent_charge_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_tx ON payment_allocations(bank_transaction_id);
CREATE INDEX IF NOT EXISTS idx_deposit_transactions_lease ON deposit_transactions(lease_id);
CREATE INDEX IF NOT EXISTS idx_dunning_notices_lease ON dunning_notices(lease_id);
