import type { HelpTopic } from '../types';

export const CLOSING_TOPICS: HelpTopic[] = [
  {
    id: 'steuer',
    category: 'abschluss',
    title: 'Steuer (Anlage V) & Reporting',
    shortTitle: 'Steuer & Reporting',
    summary:
      'Jahresauswertung nach dem Zufluss-/Abflussprinzip (§ 11 EStG) inklusive AfA-Erfassung, Monats-Cashflow, PDF-Archivierung und CSV-Export.',
    primaryRoute: '/steuer',
    routePatterns: ['/steuer'],
    coveredFiles: ['pages/TaxReportingPage.tsx'],
    keywords: [
      'steuer',
      'anlage v',
      'elster',
      'finanzamt',
      'steuerberater',
      'afa',
      'abschreibung',
      'zufluss',
      'abfluss',
      '11 estg',
      'cashflow',
      'reporting',
      'export',
      'csv',
      'pdf',
      'archivieren',
    ],
    lastUpdated: '2026-12-19',
    sections: [
      {
        id: 'prinzip',
        heading: 'Zufluss-/Abflussprinzip (§ 11 EStG)',
        paragraphs: [
          'Die Anlage-V-Auswertung fasst alle im ausgewählten Steuerjahr tatsächlich zugeflossenen Einnahmen und tatsächlich abgeflossenen Ausgaben (maßgeblich ist das Zahlungsdatum) zusammen.',
        ],
        bullets: [
          {
            label: 'Steuerjahr-Angaben',
            text: 'Ergänzen Sie manuelle Jahreswerte wie AfA (Abschreibung für Abnutzung), sonstige Einnahmen (mit Notiz), Nebenkosten-Erstattungen sowie allgemeine Hinweise.',
          },
          {
            label: 'Filter & Suche',
            text: 'Die Ausgabenliste lässt sich nach Anlage-V-Kategorie sowie nach Titel, Lieferant, Kostenart oder Rechnungsnummer durchsuchen.',
          },
        ],
      },
      {
        id: 'reporting',
        heading: 'Jahres-Cashflow & Exporte',
        paragraphs: [
          'Im Tab für das Reporting sehen Sie den monatlichen Verlauf von Einnahmen und Ausgaben als Übersicht. Über die Kopfleiste stehen Ihnen folgende Ausgaben zur Verfügung:',
        ],
        bullets: [
          {
            label: 'PDF',
            text: 'Lädt einen druckfertigen Anlage-V-Bericht für das gewählte Steuerjahr herunter.',
          },
          {
            label: 'Archivieren',
            text: 'Speichert das erzeugte Anlage-V-PDF direkt in der Belegablage unter „Ausgaben & Belege“.',
          },
          {
            label: 'CSV-Export',
            text: 'Exportiert die Einzelposten zur Weitergabe an den Steuerberater oder zur Übernahme in ELSTER/Tabellenkalkulationen.',
          },
        ],
        warning:
          'Die Auswertung dient als strukturierte Vorbereitung für Ihre Steuererklärung bzw. Ihren Steuerberater und ersetzt keine individuelle Steuerberatung.',
      },
    ],
    relatedTopicIds: ['ausgaben', 'zahlungen', 'nebenkosten'],
  },
  {
    id: 'backup-sicherheit',
    category: 'abschluss',
    title: 'Backup & Sicherheit',
    shortTitle: 'Backup & Sicherheit',
    summary:
      'Wählen Sie das Farbschema (Hell-/Dunkelmodus), erstellen Sie vollständige Ein-Klick-ZIP-Backups von Datenbank und Belegarchiv und richten Sie bei Bedarf einen lokalen Passwortschutz ein.',
    primaryRoute: '/einstellungen',
    routePatterns: ['/einstellungen'],
    coveredFiles: ['pages/SettingsBackupPage.tsx', 'components/AuthGate.tsx'],
    keywords: [
      'darstellung',
      'dark mode',
      'dunkelmodus',
      'hellmodus',
      'theme',
      'farbschema',
      'backup',
      'sicherung',
      'zip',
      'wiederherstellung',
      'restore',
      'vacuum',
      'passwort',
      'passwortschutz',
      'passwortmanager',
      'sicherheit',
      'anmelden',
      'abmelden',
      'login',
      'einstellungen',
      'manifest',
    ],
    lastUpdated: '2026-12-21',
    sections: [
      {
        id: 'darstellung',
        heading: 'Darstellung (Hell- & Dunkelmodus)',
        paragraphs: [
          'Standardmäßig folgt die Oberfläche automatisch der Hell-/Dunkel-Einstellung Ihres Betriebssystems bzw. Browsers. Unter „Darstellung“ können Sie das Farbschema dauerhaft festlegen.',
        ],
        bullets: [
          {
            label: 'System, Hell oder Dunkel',
            text: 'Wählen Sie zwischen „System“ (automatisch), „Hell“ oder „Dunkel“. Die Auswahl wird lokal im Browser gespeichert und automatisch zwischen offenen Tabs synchronisiert.',
          },
          {
            label: 'Schnellschalter',
            text: 'Unten in der Seitenleiste (sowie mobil in der Kopfleiste) können Sie das Design jederzeit schnell umschalten. Wenn Sie dabei zur aktuellen Systemeinstellung zurückkehren, folgt die App wieder automatisch dem System.',
          },
        ],
      },
      {
        id: 'zip-backup',
        heading: 'Ein-Klick-ZIP-Backup',
        paragraphs: [
          'Ein Klick auf „Backup herunterladen“ erzeugt ein vollständiges ZIP-Archiv mit einem konsistenten SQLite-Snapshot (VACUUM INTO), allen hochgeladenen Dateien aus data/documents/ sowie einer manifest.json-Prüfdatei.',
          'Sensible Zugangsdaten (das aktive Session-Secret sowie gespeicherte Google-OAuth-Secrets und Tokens) werden aus Sicherheitsgründen nicht im ZIP-Backup gespeichert. Nach einer Wiederherstellung melden Sie sich ggf. erneut mit Ihrem Passwort an und verbinden Google Kontakte neu.',
        ],
        tip: 'Sichern Sie das ZIP-Backup regelmäßig an einem zweiten Ort (z. B. USB-Stick, NAS oder externer Festplatte) – besonders nach Monatsabschlüssen, Nebenkostenabrechnungen und vor Updates.',
      },
      {
        id: 'wiederherstellung',
        heading: 'Daten wiederherstellen',
        steps: [
          'Laufende Hausverwaltung beenden.',
          'Den aktuellen Ordner data/ vorsichtshalber umbenennen oder kopieren.',
          'Die Datenbankdatei und den Ordner documents/ aus dem ZIP-Backup zurück in data/ entpacken.',
          'Hausverwaltung erneut starten – alle Daten und Belege stehen sofort wieder bereit.',
        ],
      },
      {
        id: 'passwortschutz',
        heading: 'Optionaler Passwortschutz',
        paragraphs: [
          'Falls mehrere Personen Zugriff auf denselben Rechner haben oder die App im lokalen Heimnetzwerk läuft, können Sie einen Passwortschutz aktivieren. Nach dem Einschalten erscheint beim Öffnen der Anwendung eine Anmeldemaske.',
        ],
        bullets: [
          {
            label: 'Aktivieren & Ändern',
            text: 'Legen Sie ein sicheres Passwort fest oder ändern Sie es jederzeit unter Angabe des aktuellen Passworts. Die Passwortfelder unterstützen Browser-Passwortmanager (Autofill).',
          },
          {
            label: 'Abmelden',
            text: 'Bei aktivem Passwortschutz finden Sie unten in der Seitenleiste sowie in den Einstellungen die Schaltfläche „Abmelden“.',
          },
          {
            label: 'Deaktivieren',
            text: 'Mit dem aktuellen Passwort lässt sich der Schutz wieder abschalten.',
          },
          {
            label: 'Verbindungsfehler',
            text: 'Ist der Server bzw. der Anmeldestatus nicht erreichbar, bleibt die Anwendung aus Sicherheitsgründen gesperrt und bietet eine Schaltfläche „Erneut versuchen“.',
          },
        ],
      },
    ],
    relatedTopicIds: ['schnellstart', 'ausgaben'],
  },
];
