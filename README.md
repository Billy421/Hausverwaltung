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
- `npm.cmd run test` – Führt `check:help` sowie automatisierte Tests für `shared` und `server` aus
- `npm.cmd run seed` – Befüllt eine leere Datenbank mit realistischen Beispieldaten (15 Wohnungen + 3 Stellplätze)

## Online-Hilfe

Die Anwendung enthält ein vollständig offline nutzbares Hilfecenter unter **`/hilfe`** sowie eine kontextsensitive Seitenhilfe, die jederzeit per **`F1`** oder **`?`** (bzw. über „Hilfe zu dieser Seite“ in der Navigation) geöffnet werden kann.

## Datensicherung

Alle Daten liegen in einer einzigen SQLite-Datenbank unter `data/hausverwaltung.db` (sowie ab Phase 3 hochgeladene Belege unter `data/documents/`). Für ein Backup genügt es, den Ordner `data/` zu sichern.
