# Architektur & Phasenplan – Hausverwaltung

Dieses Dokument beschreibt die technische Architektur und den schrittweisen Ausbau der lokalen Hausverwaltungs-Software für ein privates Mietshaus (ausgelegt auf ca. 15 Wohneinheiten sowie optionale Stellplätze/Garagen).

## 1. Tech-Stack & Grundprinzipien

| Schicht | Technologie | Zweck |
|---|---|---|
| **Laufzeit** | Node.js (v26+) | Einheitliche Plattform ohne Docker, Python oder C++-Build-Tools |
| **Backend** | TypeScript + Fastify + Zod | Typsichere REST-API, zentrale Validierung, Auslieferung der Web-UI über einen Port (`3000`) |
| **Frontend** | React + Vite + Tailwind CSS + TanStack Query | Moderne deutsche Browser-Oberfläche (`1.250,00 €`, `TT.MM.JJJJ`) |
| **Datenbank** | SQLite über eingebautes `node:sqlite` (`DatabaseSync`) | Einzelne Datei `data/hausverwaltung.db` (WAL-Modus, Foreign Keys aktiv) |
| **Belege & Dokumente** | Lokaler Ordner `data/documents/` | Unveränderte Originaldateien + Metadaten in SQLite |
| **PDF-Erzeugung** | PDFKit (ab Phase 2/4/5) | DIN-5008-konforme Schreiben, Abrechnungen, Mahnungen & Protokolle |

### Verbindliche Konventionen
- **Geldbeträge:** Alle Beträge werden intern ausschließlich als **ganze Cent (`INTEGER`)** gespeichert und berechnet, um Rundungsfehler auszuschließen.
- **Datumsangaben:** Speicherung im ISO-Format `YYYY-MM-DD`, Anzeige in der UI im Format `TT.MM.JJJJ`.
- **Zeiträume & Historie:** Mietkonditionen (`rent_schedules`) werden mit `valid_from` historisiert; rückwirkende Abrechnungen und Mieterhöhungen bleiben jederzeit nachvollziehbar.

## 2. Datenmodell (Überblick)

- `properties`: Haus- und Vermieterstammdaten, Bankverbindung, Steuernummer (für Briefköpfe & Anlage V).
- `units`: Wohneinheiten, Stellplätze, Garagen mit Fläche (`area_sqm`), Etage, Zimmerzahl und Status (`rented`, `vacant`, `owner_occupied`).
- `tenants`: Mieterstammdaten (Name, Kontakt, Bankverbindung, Notizen).
- `leases` & `lease_tenants`: Mietverträge mit n:m-Mieterzuordnung (`primary`, `co_tenant`, `guarantor`), Kaution und Personenzahl.
- `rent_schedules`: Historisierte Mietkonditionen (Kaltmiete, BK-VZ, HK-VZ, Sonstiges) pro Mietvertrag.
- `cost_categories`: Vorkonfigurierte Betriebskostenarten nach § 2 BetrKV sowie nicht umlagefähige Kostenarten mit Standard-Verteilerschlüssel und Anlage-V-Kategorie.

## 3. Phasenplan

1. **Phase 1 – Fundament & Stammdaten (aktuell):** Monorepo, SQLite-Migrationen, deutsches UI-Grundgerüst, Dashboard, Hausdaten, Einheiten, Mieter, Mietverträge inkl. Miet-Historie & Kaution, Beispieldaten-Seed.
2. **Phase 2 – Mietzahlungen, CSV-Import & Mahnwesen:** Monatliche Sollstellungen, Offene-Posten-Ampel, CSV-Kontoauszugsimport mit Zuordnungsvorschlag, Kautionsbuchungen, Mahn-PDFs (DIN 5008).
3. **Phase 3 – Ausgaben, Zähler & Belegablage:** Kostenarten nach § 2 BetrKV, Ausgaben mit Leistungszeitraum & Beleg-Upload, Dokumentenablage, Zähler & Ablesungen.
4. **Phase 4 – Nebenkostenabrechnung:** Jahres-Assistent, Erfassung externer Messdienstleister (Heizung/Warmwasser), tagesgenaue Abgrenzung bei Mieterwechsel & Leerstand, fertiges Mieter-PDF.
5. **Phase 5 – Instandhaltung, Termine, Kontakte & Schreiben:** Handwerker-/Kontaktbuch, Reparatur-Tickets, Fristenkalender, PDFs für Übergabeprotokolle, Mieterhöhungen & Standardschreiben.
6. **Phase 6 – Steuer (Anlage V), Reporting & Backup:** Anlage-V-Auswertung (Zufluss-/Abflussprinzip nach § 11 EStG) als PDF & CSV/Excel, Ein-Klick-ZIP-Backup, optionaler Passwortschutz.

## 4. Integrierte Online-Hilfe

Die Online-Hilfe ist direkt in das Frontend eingebettet (`client/src/help/topics/`), funktioniert offline (auch in `Hausverwaltung.exe`) und bietet sowohl ein durchsuchbares Handbuch unter `/hilfe` als auch eine kontextsensitive Seitenhilfe per `F1`/`?` (`HelpDrawer`).

Über `npm.cmd run check:help` (automatisch Teil von `npm.cmd run test`) wird sichergestellt, dass alle Routen (`client/src/App.tsx`), Navigationspunkte (`PRIMARY_NAV` in `Layout.tsx`) und Feature-Komponenten in `coveredFiles` abgedeckt sind. Die Projektregel in `AGENTS.md` verpflichtet zusätzlich dazu, Hilfethemen bei funktionalen Änderungen im selben Schritt zu pflegen.
