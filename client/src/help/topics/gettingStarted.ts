import type { HelpTopic } from '../types';

export const GETTING_STARTED_TOPICS: HelpTopic[] = [
  {
    id: 'schnellstart',
    category: 'einstieg',
    title: 'Erste Schritte & Schnellstart',
    shortTitle: 'Erste Schritte',
    summary:
      'Empfohlene Reihenfolge für die Einrichtung Ihres Mietshauses, Bedienungstipps und Hinweise zur lokalen Datenhaltung.',
    routePatterns: [],
    coveredFiles: [],
    keywords: [
      'schnellstart',
      'erste schritte',
      'einrichtung',
      'start',
      'einführung',
      'tastenkürzel',
      'f1',
      'hilfe',
      'datenbank',
      'offline',
      'start.bat',
      'hausverwaltung.exe',
    ],
    lastUpdated: '2026-12-21',
    sections: [
      {
        id: 'einrichtung',
        heading: 'Empfohlene Reihenfolge bei der Einrichtung',
        paragraphs: [
          'Die Hausverwaltung bildet alle Prozesse rund um ein privates Mietshaus ab. Damit Briefköpfe, Verteilerschlüssel und Auswertungen auf Anhieb stimmen, empfiehlt sich folgende Reihenfolge:',
        ],
        steps: [
          'Objekt- & Vermieterdaten hinterlegen (Adresse, Vermieter, Bankverbindung und Steuernummer).',
          'Alle Einheiten anlegen (Wohnungen, Stellplätze, Garagen) – inklusive Wohnfläche in m² als Basis für Verteilerschlüssel.',
          'Mieter sowie wichtige Kontakte (Handwerker, Hausmeister, Dienstleister) erfassen.',
          'Mietverträge anlegen und Mietern zuordnen; dabei Kaltmiete, Nebenkosten-Vorauszahlungen und Kaution hinterlegen.',
          'Laufend Zahlungen abgleichen (auch per CSV-Kontoauszug), Ausgaben mit Beleg erfassen und Zählerstände dokumentieren.',
          'Am Jahresende die Nebenkostenabrechnung erstellen und die Steuer-Auswertung (Anlage V) exportieren.',
        ],
      },
      {
        id: 'bedienung',
        heading: 'Kontexthilfe & Tastenkürzel',
        bullets: [
          {
            label: 'F1 oder ?',
            text: 'Öffnet jederzeit die Kontexthilfe zur gerade angezeigten Seite (als Seitenleiste rechts). Mit Escape schließen Sie sie wieder.',
          },
          {
            label: 'Volltextsuche',
            text: 'Sowohl in der Seitenhilfe als auch im vollständigen Hilfecenter unter /hilfe können Sie nach Begriffen wie „Anlage V“, „CSV“ oder „Kaution“ suchen.',
          },
          {
            label: 'Datums- und Geldformate',
            text: 'Beträge werden deutsch formatiert (z. B. 1.250,00 €) und intern exakt in Cent berechnet. Datumsangaben erscheinen als TT.MM.JJJJ.',
          },
          {
            label: 'Hell- & Dunkelmodus',
            text: 'Die Anwendung folgt standardmäßig dem Farbschema Ihres Betriebssystems. Sie können es über den Schalter unten in der Seitenleiste wechseln oder unter „Backup & Sicherheit“ dauerhaft auf Hell, Dunkel oder System einstellen.',
          },
        ],
        tip: 'Die Online-Hilfe ist fest in die Anwendung integriert und funktioniert vollständig offline – sowohl im Browser über start.bat als auch in der eigenständigen Hausverwaltung.exe.',
      },
      {
        id: 'speicherung',
        heading: 'Wo liegen meine Daten?',
        paragraphs: [
          'Alle Stammdaten, Buchungen, Verträge und Einstellungen liegen lokal in einer einzigen SQLite-Datenbank (data/hausverwaltung.db). Hochgeladene Belege und archivierte PDFs werden unverändert im Ordner data/documents/ gespeichert.',
        ],
        warning:
          'Erstellen Sie regelmäßig ein ZIP-Backup im Bereich „Backup & Sicherheit“, da die Anwendung lokal auf Ihrem Rechner arbeitet und keine automatische Cloud-Synchronisation durchführt.',
      },
    ],
    faqs: [
      {
        question: 'Brauche ich eine Internetverbindung für die App oder die Hilfe?',
        answer:
          'Nein. Die gesamte Anwendung inklusive Online-Hilfe und PDF-Erzeugung läuft lokal auf Ihrem Computer.',
      },
      {
        question: 'Warum stimmt die Summe in einem Formular mit Euro-Beträgen exakt?',
        answer:
          'Alle Geldbeträge werden intern als ganze Cent (Ganzzahlen) gespeichert und berechnet. Dadurch sind Rundungsfehler durch Gleitkommazahlen ausgeschlossen.',
      },
    ],
    relatedTopicIds: ['objektdaten', 'einheiten', 'backup-sicherheit'],
  },
  {
    id: 'uebersicht',
    category: 'einstieg',
    title: 'Übersicht (Dashboard)',
    shortTitle: 'Übersicht',
    summary:
      'Zentrale Startseite mit wichtigen Kennzahlen zum Mietshaus, offenen Posten, anstehenden Terminen und der Einheiten-Statusübersicht.',
    primaryRoute: '/',
    routePatterns: ['/'],
    coveredFiles: ['pages/DashboardPage.tsx'],
    keywords: [
      'dashboard',
      'übersicht',
      'startseite',
      'kpi',
      'kennzahlen',
      'status',
      'leerstand',
      'offene posten',
    ],
    lastUpdated: '2026-12-19',
    sections: [
      {
        id: 'kennzahlen',
        heading: 'Kennzahlen auf einen Blick',
        paragraphs: [
          'Die Übersicht fasst den aktuellen Zustand Ihres Mietshauses zusammen. Über die Kennzahlen-Karten erkennen Sie sofort, ob Handlungsbedarf besteht:',
        ],
        bullets: [
          {
            label: 'Vermietungsstatus',
            text: 'Zeigt die Anzahl der vermieteten, leerstehenden und selbst genutzten Einheiten inklusive Gesamtfläche.',
          },
          {
            label: 'Laufende Mieteinnahmen',
            text: 'Aggregierte monatliche Soll-Mieten auf Basis der aktuell gültigen Mietkonditionen.',
          },
          {
            label: 'Offene Posten & Termine',
            text: 'Verweist direkt auf rückständige Mietzahlungen sowie anstehende Fristen und Wartungstermine.',
          },
        ],
      },
      {
        id: 'statusuebersicht',
        heading: 'Einheiten-Statusübersicht',
        paragraphs: [
          'Die Tabelle „Einheiten-Statusübersicht“ listet alle Wohnungen, Stellplätze und Garagen mit aktuellem Status auf. Mit einem Klick auf eine Einheit springen Sie direkt in deren Detailansicht.',
        ],
        tip: 'Nutzen Sie die Übersicht als morgendlichen Check: Offene Zahlungen, anstehende Fristen und Leerstände fallen dort sofort auf.',
      },
    ],
    relatedTopicIds: ['schnellstart', 'einheiten', 'zahlungen'],
  },
  {
    id: 'objektdaten',
    category: 'einstieg',
    title: 'Objekt- & Vermieterdaten',
    shortTitle: 'Objektdaten',
    summary:
      'Pflegen Sie hier die Stammdaten des Mietobjekts sowie Ihre Vermieter-, Bank- und Steuerdaten für alle PDF-Dokumente und Auswertungen.',
    primaryRoute: '/objekt',
    routePatterns: ['/objekt'],
    coveredFiles: ['pages/PropertyPage.tsx'],
    keywords: [
      'objekt',
      'objektdaten',
      'vermieter',
      'bankverbindung',
      'iban',
      'bic',
      'steuernummer',
      'briefkopf',
      'adresse',
    ],
    lastUpdated: '2026-12-19',
    sections: [
      {
        id: 'mietobjekt',
        heading: 'Mietobjekt',
        paragraphs: [
          'Tragen Sie hier Bezeichnung, Straße, Hausnummer, Postleitzahl und Ort des Mietshauses ein. Der Name erscheint zusätzlich in der Navigationsleiste links oben und im mobilen Kopfbereich.',
        ],
      },
      {
        id: 'vermieter',
        heading: 'Vermieter & Bankverbindung',
        paragraphs: [
          'Die Angaben unter „Vermieter & Bankverbindung“ werden automatisch in erzeugte Dokumente übernommen:',
        ],
        bullets: [
          {
            label: 'DIN-5008-Briefköpfe',
            text: 'Absenderzeile, Name und Anschrift in Mahnungen, Mieterhöhungen, Wohnungsgeberbestätigungen und Kündigungen.',
          },
          {
            label: 'Zahlungsangaben',
            text: 'IBAN, BIC und Kontoinhaber erscheinen auf Zahlungsaufforderungen, Mahnungen und Nebenkostenabrechnungen.',
          },
          {
            label: 'Steuer (Anlage V)',
            text: 'Steuernummer und Objektdaten werden im PDF-Export der Anlage V ausgewiesen.',
          },
        ],
        tip: 'Füllen Sie die Bankverbindung und die Steuernummer möglichst gleich zu Beginn vollständig aus, damit Sie später keine PDFs neu erstellen müssen.',
      },
    ],
    relatedTopicIds: ['schnellstart', 'schreiben', 'steuer'],
  },
];
