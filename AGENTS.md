# Projektregeln – Hausverwaltung

## Online-Hilfe aktuell halten (verbindlich)

Die Anwendung enthält eine integrierte, durchsuchbare und kontextsensitive Online-Hilfe:
- Inhalte: `client/src/help/topics/` (`gettingStarted.ts`, `masterData.ts`, `finances.ts`, `operations.ts`, `closing.ts`)
- Zusammenführung & Kategorien: `client/src/help/helpContent.ts`
- Such- und Routen-Zuordnung: `client/src/help/helpUtils.ts`
- UI: `client/src/pages/HelpPage.tsx` (`/hilfe`, `/hilfe/:topicId`), `client/src/components/help/HelpDrawer.tsx` (`F1` / `?`) und `client/src/components/help/HelpTopicContent.tsx`

Bei **jeder** Änderung an Seiten (`client/src/pages/`), Feature-Komponenten (`client/src/components/*/`), Tabs, Formularen, Berechnungen, PDF-Dokumenten, Exporten, Routen oder Einstellungen gilt:
1. Aktualisiere das zugehörige Hilfethema unter `client/src/help/topics/` im selben Arbeitsschritt (bei neuen Seiten/Funktionen ein neues Thema oder passende Abschnitte anlegen).
2. Pflege `routePatterns`, `primaryRoute`, `coveredFiles`, `keywords` und setze `lastUpdated` auf das aktuelle Datum (`YYYY-MM-DD`).
3. Führe `npm.cmd run check:help` (oder `npm.cmd run test`) aus und behebe alle gemeldeten Abweichungen, bevor du die Aufgabe abschließt.
4. Führe nach jeder Änderung an der Online-Hilfe immer einen Build aus (`npm.cmd run build` bzw. mindestens `npm.cmd run build -w client`), damit die Änderungen in der Anwendung sichtbar sind.

## Allgemeine Projektkonventionen

- **Geldbeträge:** Intern ausschließlich als ganze Cent (`INTEGER`) speichern und berechnen.
- **Datumsangaben:** Speicherung im ISO-Format `YYYY-MM-DD`, Anzeige in der UI als `TT.MM.JJJJ` (`formatDateDe` aus `@hausverwaltung/shared`).
- **Sprache:** Alle UI-Texte, Fehlermeldungen und Hilfethemen auf Deutsch.
- **Git:** Niemals eigenständig `git commit` oder `git push` ausführen.
