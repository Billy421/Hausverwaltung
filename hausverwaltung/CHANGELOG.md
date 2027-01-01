# Changelog

## 0.1.4 (2027-01-01)

- feat(meters): KI-Zählererkennung aus Fotos für Web-App und HV Mobil (`086fe1f`)

## 0.1.3 (2026-12-30)

- feat(mobile): Telefonnummern und E-Mail-Adressen von Kontakten und Mietern bearbeiten (`ed09347`)

## 0.1.2 (2026-12-29)

- feat(ha-addon): Automatische Versionierung für Plan A (GHCR) und Update-Doku (`45fe2fa`)

## 0.1.0

- Erstveröffentlichung des Hausverwaltung Home Assistant Add-ons (`aarch64` und `amd64`).
- Persistente Datenspeicherung in `/data` (`hausverwaltung.db`, `documents/`, `pre-restore-backups/`).
- Konsistente Home-Assistant-Backups durch `backup: cold` und Graceful Shutdown (`SIGTERM`/`SIGINT`).
- Auslieferung von Web-Oberfläche, REST-API und `HV Mobil` Live-Update-Paket (OTA) über Port `3000`.
