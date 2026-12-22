-- DSGVO: Schreibenart 'privacy_notice' (Datenschutzinformation nach Art. 13 DSGVO) ergänzen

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
