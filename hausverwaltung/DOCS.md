# Hausverwaltung – Home Assistant Add-on

Dieses Add-on betreibt den **Hausverwaltung-Server** dauerhaft auf deinem Home Assistant OS System (Raspberry Pi 64-Bit / `aarch64` oder `amd64`).

## Ersteinrichtung

1. Add-on starten und im Browser über **„Web-UI öffnen“** bzw. `http://<homeassistant-ip>:3000` aufrufen.
2. **Passwortschutz aktivieren:** Öffne **Einstellungen → Backup & Sicherheit** und richte sofort ein sicheres Passwort ein, da der Server im Heimnetz erreichbar ist.
3. **Bestehende Daten übernehmen (optional):** Lade auf dem bisherigen PC unter **Einstellungen → Backup & Sicherheit** ein ZIP-Backup herunter und spiele es auf dem Raspberry Pi über **„Backup wiederherstellen“** wieder ein.

## Datensicherung

- Alle Daten liegen persistent in `/data`:
  - `/data/hausverwaltung.db` (SQLite-Datenbank im WAL-Modus)
  - `/data/documents/` (hochgeladene Belege & PDFs)
  - `/data/pre-restore-backups/` (automatische Sicherheitsbackups vor jeder Wiederherstellung)
- Das Add-on nutzt **`backup: cold`**. Dadurch stoppt Home Assistant den Server bei einem HA-Backup kurzzeitig, damit SQLite-Datenbank und Dokumente konsistent gesichert werden.

## Zugriff mit der Android-App „HV Mobil“

- Trage in **HV Mobil** die Adresse des Home-Assistant-Hosts mit Port `3000` ein (z. B. `http://192.168.178.50:3000`).
- Für den Zugriff von unterwegs wird ein privates VPN (**Tailscale**, **WireGuard** oder **Fritz!Box-VPN**) empfohlen – keine direkte Portfreigabe ins Internet!
- Das eingebaute OTA-Web-Bundle für **HV Mobil** wird automatisch über `/api/mobile/ota/manifest` ausgeliefert.

## Konfiguration

| Option | Standard | Beschreibung |
|---|---|---|
| `public_origin` | `""` | Optionale Basis-URL (z. B. für Reverse-Proxy oder Google-Kontakte-OAuth). |
| `cors_origins` | `""` | Optionale kommagetrennte Liste zusätzlicher erlaubter CORS-Origins. |
| `timezone` | `Europe/Berlin` | Zeitzone für Zeitstempel in Logs und Backups. |
