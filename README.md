# Hausverwaltung (Lokale Web-App)

Lokale Webanwendung zur Verwaltung eines privaten Mietshauses (15 Wohneinheiten + optionale Stellplätze/Garagen). Läuft lokal unter Windows oder auf einem Heimserver mit Node.js und SQLite (`node:sqlite`).

## Voraussetzungen

- **Node.js v26+** (inkl. `npm` und eingebautem `node:sqlite`)

## Schnellstart (Windows)

1. Abhängigkeiten installieren:
   ```powershell
   npm.cmd install
   ```
2. Anwendung bauen und starten (oder einfach **`start.bat`** per Doppelklick ausführen):
   ```powershell
   npm.cmd run build
   npm.cmd start
   ```
3. Im Browser öffnen: **http://localhost:3000**

## Entwicklung

Startet Shared-Compiler, Backend-Server (`:3000`) und Vite-Frontend (`:5173` mit `/api`-Proxy) parallel:

```powershell
npm.cmd run dev
```

## Nützliche Befehle

- `npm.cmd run typecheck` – TypeScript-Prüfung über alle Workspaces (`shared`, `server`, `client`)
- `npm.cmd run check:help` – Prüft, ob die integrierte Online-Hilfe mit allen Routen, Navigationspunkten und Seiten synchron ist
- `npm.cmd run test` – Führt `check:help` sowie automatisierte Tests für `shared`, `server` und `client` aus
- `npm.cmd run test:coverage` – Führt alle Tests inklusive Coverage-Auswertung aus
- `npm.cmd run build:exe` – Baut die eigenständige Windows-Ausführungsdatei (`Hausverwaltung.exe`)
- `npm.cmd run build:ha-addon` – Baut die Anwendung und erzeugt das lokale Home Assistant Add-on unter `dist-ha-addon/hausverwaltung/`
- `npm.cmd run seed` – Befüllt eine leere Datenbank mit realistischen Beispieldaten (15 Wohnungen + 3 Stellplätze)
- `npm.cmd run import:immocloud` – Importiert Bestandsdaten aus Immocloud-XLSX-Exporten

## Online-Hilfe

Die Anwendung enthält ein vollständig offline nutzbares Hilfecenter unter **`/hilfe`** sowie eine kontextsensitive Seitenhilfe, die jederzeit per **`F1`** oder **`?`** (bzw. über „Hilfe zu dieser Seite“ in der Navigation) geöffnet werden kann.

## Funktionsumfang

- **Stammdaten & Verträge:** Objekt, Einheiten (Wohnungen, Gewerbe, Stellplätze/Garagen), Mieter, Mietverträge mit historisierten Mietstaffeln, Kautionen und Kontakte (inkl. optionalem Google-Kontakte-Einweg-Sync).
- **Zahlungen & Mahnwesen:** Monatliche Sollstellungen, CSV-Kontoauszugsimport mit Duplikaterkennung (inkl. Vorkommens-Index für identische Buchungen am selben Tag) und Zuordnung zu Mieten, Kautionen und Ausgaben, sowie DIN-5008-Mahn-PDFs.
- **Ausgaben, Belege & Zähler:** Kostenarten nach § 2 BetrKV, automatische Belegauslesung (ZUGFeRD/XRechnung/PDF), Umlagefähigkeits-Check, Dokumentenablage (`data/documents/`) sowie Zähler & Ablesungen (inkl. Zählerwechsel).
- **Nebenkostenabrechnung:** 4-Schritte-Assistent mit tagesgenauer Abgrenzung bei Mieterwechsel, Leerstand und untermonatigen Mietstaffeln, externen Messdienstleistern, Direktkosten auf Stellplätze/Garagen und Mieter-PDFs.
- **Instandhaltung, Termine & Schreiben:** Reparatur-Tickets, Fristenkalender, Übergabeprotokolle und DIN-5008-Schreiben (inkl. Mieterhöhung).
- **Steuer (Anlage V), Reporting & Sicherheit:** Zufluss-/Abfluss-Auswertung (§ 11 EStG) als PDF und CSV, Monats-Cashflow, Ein-Klick-ZIP-Backup und optionaler Passwortschutz.

## Datensicherung

Alle Daten liegen in der SQLite-Datenbank unter `data/hausverwaltung.db` sowie hochgeladene Belege und archivierte PDFs unter `data/documents/`.

Unter **Einstellungen → Backup & Sicherheit** können Sie jederzeit ein **Ein-Klick-ZIP-Backup** herunterladen. Es enthält einen konsistenten SQLite-Snapshot (`VACUUM INTO`), alle Dateien aus `data/documents/` sowie eine `manifest.json`. Sensible Zugangsdaten (Session-Secret und Google-OAuth-Secrets/Tokens) werden aus Sicherheitsgründen vom ZIP-Backup ausgeschlossen.

## Dauerbetrieb auf Raspberry Pi / Home Assistant OS

Der Server kann dauerhaft als **Home Assistant Add-on** (`aarch64` und `amd64`) oder über das enthaltene `Dockerfile` betrieben werden. Alle Daten liegen dabei persistent in `/data` und werden automatisch in Home-Assistant-Backups gesichert. Eine Schritt-für-Schritt-Anleitung (GitHub/GHCR und lokales Add-on) findest du in [docs/HOME_ASSISTANT_ADDON.md](docs/HOME_ASSISTANT_ADDON.md).
