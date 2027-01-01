-- Mehrfach-Verknüpfung zwischen Belegfotos und Zählerablesungen
-- Ermöglicht es, ein einzelnes Zählerfoto (z. B. Zählerschrank mit mehreren Zählern)
-- ohne Datei-Duplikat mehreren Zählerablesungen zuzuordnen.

CREATE TABLE IF NOT EXISTS document_meter_readings (
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  meter_reading_id INTEGER NOT NULL REFERENCES meter_readings(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, meter_reading_id)
);

CREATE INDEX IF NOT EXISTS idx_document_meter_readings_reading
  ON document_meter_readings(meter_reading_id);

INSERT OR IGNORE INTO document_meter_readings (document_id, meter_reading_id)
SELECT id, meter_reading_id
FROM documents
WHERE meter_reading_id IS NOT NULL;
