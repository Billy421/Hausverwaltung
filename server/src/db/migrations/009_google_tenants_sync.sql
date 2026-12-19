-- Google Kontakte Einweg-Sync: Mieter-Verknüpfung & Ignorier-Liste

ALTER TABLE tenants ADD COLUMN google_resource_name TEXT;
ALTER TABLE tenants ADD COLUMN google_etag TEXT;
ALTER TABLE tenants ADD COLUMN google_synced_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_google_resource_name
  ON tenants(google_resource_name)
  WHERE google_resource_name IS NOT NULL;

CREATE TABLE IF NOT EXISTS google_ignored_contacts (
  google_resource_name TEXT PRIMARY KEY,
  display_name TEXT,
  ignored_at TEXT NOT NULL
);
