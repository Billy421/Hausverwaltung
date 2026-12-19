-- Google Kontakte Einweg-Sync (Label -> Hausverwaltung)

ALTER TABLE contacts ADD COLUMN google_resource_name TEXT;
ALTER TABLE contacts ADD COLUMN google_etag TEXT;
ALTER TABLE contacts ADD COLUMN google_synced_at TEXT;
ALTER TABLE contacts ADD COLUMN google_needs_category INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_google_resource_name
  ON contacts(google_resource_name)
  WHERE google_resource_name IS NOT NULL;
