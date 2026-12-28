-- Einzugsdokumente, Vorlagen, Inventarliste & Einzugs-Checkliste

-- 1. documents: neue Kategorien 'energy_certificate', 'house_rules', 'guide'
CREATE TABLE documents_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'invoice',
      'lease_contract',
      'protocol',
      'utility_bill',
      'correspondence',
      'insurance',
      'tax',
      'meter_reading',
      'energy_certificate',
      'house_rules',
      'guide',
      'other'
    )
  ),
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

INSERT INTO documents_new (
  id, title, category, original_filename, stored_filename, mime_type,
  file_size_bytes, sha256, document_date, expense_id, unit_id, lease_id,
  tenant_id, notes, created_at, updated_at
)
SELECT
  id, title, category, original_filename, stored_filename, mime_type,
  file_size_bytes, sha256, document_date, expense_id, unit_id, lease_id,
  tenant_id, notes, created_at, updated_at
FROM documents;

DROP TABLE documents;
ALTER TABLE documents_new RENAME TO documents;

CREATE INDEX idx_documents_category ON documents(category);
CREATE INDEX idx_documents_expense ON documents(expense_id);
CREATE INDEX idx_documents_unit ON documents(unit_id);
CREATE INDEX idx_documents_lease ON documents(lease_id);
CREATE INDEX idx_documents_tenant ON documents(tenant_id);

-- 2. letters: neue Schreibenarten für Einzugs- & Vermietungsdokumente
CREATE TABLE letters_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL DEFAULT 1 REFERENCES properties(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL CHECK (
    letter_type IN (
      'rent_increase',
      'termination_confirmation',
      'landlord_certificate',
      'advance_adjustment',
      'appointment_notice',
      'warning',
      'privacy_notice',
      'deposit_confirmation',
      'welcome_info',
      'heating_ventilation_guide',
      'house_rules',
      'sepa_mandate',
      'general'
    )
  ),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'sent')),
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  letter_date TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_address TEXT,
  subject TEXT NOT NULL,
  salutation TEXT NOT NULL,
  body TEXT NOT NULL,
  closing TEXT NOT NULL DEFAULT 'Mit freundlichen Grüßen',
  metadata_json TEXT,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO letters_new (
  id, property_id, letter_type, status, unit_id, lease_id, tenant_id, contact_id,
  letter_date, recipient_name, recipient_address, subject, salutation, body, closing,
  metadata_json, document_id, created_at, updated_at
)
SELECT
  id, property_id, letter_type, status, unit_id, lease_id, tenant_id, contact_id,
  letter_date, recipient_name, recipient_address, subject, salutation, body, closing,
  metadata_json, document_id, created_at, updated_at
FROM letters;

DROP TABLE letters;
ALTER TABLE letters_new RENAME TO letters;

CREATE INDEX idx_letters_type ON letters(letter_type);
CREATE INDEX idx_letters_status ON letters(status);
CREATE INDEX idx_letters_lease ON letters(lease_id);
CREATE INDEX idx_letters_date ON letters(letter_date);

-- 3. handover_protocols: optionale Inventarliste
ALTER TABLE handover_protocols ADD COLUMN inventory_json TEXT NOT NULL DEFAULT '[]';

-- 4. Einzugs-Checkliste je Mietverhältnis
CREATE TABLE IF NOT EXISTS lease_move_in_checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  done_date TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (lease_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_move_in_checklist_lease ON lease_move_in_checklist_items(lease_id);
