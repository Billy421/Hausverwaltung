-- Phase 6: Steuer (Anlage V), Reporting, ZIP-Backup & Optionaler Passwortschutz

CREATE TABLE IF NOT EXISTS tax_year_settings (
  tax_year INTEGER PRIMARY KEY,
  afa_cents INTEGER NOT NULL DEFAULT 0 CHECK (afa_cents >= 0),
  other_income_cents INTEGER NOT NULL DEFAULT 0 CHECK (other_income_cents >= 0),
  other_income_note TEXT,
  utility_refunds_cents INTEGER NOT NULL DEFAULT 0 CHECK (utility_refunds_cents >= 0),
  notes TEXT,
  updated_at TEXT NOT NULL
);
