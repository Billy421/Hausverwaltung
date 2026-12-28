-- Erweiterung für Android-App (HV Mobil):
-- - neue Dokumentkategorie 'maintenance' (Instandhaltung / Schadensfotos)
-- - optionale Verknüpfung von Dokumenten mit Zählerablesungen (meter_reading_id)
--   und Reparatur-Tickets (maintenance_ticket_id)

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
      'maintenance',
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
  meter_reading_id INTEGER REFERENCES meter_readings(id) ON DELETE SET NULL,
  maintenance_ticket_id INTEGER REFERENCES maintenance_tickets(id) ON DELETE SET NULL,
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
CREATE INDEX idx_documents_meter_reading ON documents(meter_reading_id);
CREATE INDEX idx_documents_maintenance_ticket ON documents(maintenance_ticket_id);
