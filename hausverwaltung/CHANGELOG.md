# Changelog

## 0.1.0

- Erstveröffentlichung des Hausverwaltung Home Assistant Add-ons (`aarch64` und `amd64`).
- Persistente Datenspeicherung in `/data` (`hausverwaltung.db`, `documents/`, `pre-restore-backups/`).
- Konsistente Home-Assistant-Backups durch `backup: cold` und Graceful Shutdown (`SIGTERM`/`SIGINT`).
- Auslieferung von Web-Oberfläche, REST-API und `HV Mobil` Live-Update-Paket (OTA) über Port `3000`.
