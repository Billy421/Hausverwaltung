import type { HelpTopic } from '../types';

export const OPERATIONS_TOPICS: HelpTopic[] = [
  {
    id: 'instandhaltung',
    category: 'betrieb',
    title: 'Instandhaltung & Termine',
    shortTitle: 'Instandhaltung',
    summary:
      'Reparatur-Tickets mit Handwerkerzuweisung sowie ein zentraler Fristen- und Wartungskalender für wiederkehrende Prüfungen.',
    primaryRoute: '/instandhaltung',
    routePatterns: ['/instandhaltung'],
    coveredFiles: [
      'pages/MaintenancePage.tsx',
      'components/maintenance/TicketsTab.tsx',
      'components/maintenance/CalendarTab.tsx',
    ],
    keywords: [
      'instandhaltung',
      'reparatur',
      'ticket',
      'tickets',
      'schaden',
      'handwerker',
      'termin',
      'termine',
      'frist',
      'fristenkalender',
      'wartung',
      'kalender',
      'heizungswartung',
      'rauchmelder',
    ],
    lastUpdated: '2026-12-28',
    sections: [
      {
        id: 'tickets',
        heading: 'Tab „Reparatur-Tickets“',
        paragraphs: [
          'Erfassen Sie Schadensmeldungen, Reparaturen und Instandhaltungsmaßnahmen als Tickets. So behalten Sie offene Arbeiten, Zuständigkeiten und Kosten im Blick.',
        ],
        bullets: [
          {
            label: 'Zuordnung',
            text: 'Tickets können einer konkreten Einheit (oder dem Gesamtobjekt) sowie einem Handwerker aus dem Kontaktbuch zugewiesen werden.',
          },
          {
            label: 'Status & Priorität',
            text: 'Filtern Sie nach offenen, in Bearbeitung befindlichen oder erledigten Tickets und priorisieren Sie dringende Mängel.',
          },
          {
            label: 'Schadensfotos',
            text: 'Verknüpfte Schadensfotos (z. B. direkt vor Ort mit der Android-App „HV Mobil“ aufgenommen) erscheinen im Bearbeitungsdialog des jeweiligen Tickets.',
          },
        ],
      },
      {
        id: 'kalender',
        heading: 'Tab „Fristenkalender“',
        paragraphs: [
          'Im Fristenkalender verwalten Sie wiederkehrende Wartungen, gesetzliche Prüfungen (z. B. Heizungswartung, Schornsteinfeger, Rauchmelder) und wichtige Verwaltungsfristen.',
        ],
        tip: 'Hinterlegen Sie direkt nach dem Erstellen eines neuen Mietvertrags oder bei offenen Abrechnungen einen Erinnerungstermin im Fristenkalender.',
      },
    ],
    relatedTopicIds: ['kontakte', 'ausgaben', 'uebersicht'],
  },
  {
    id: 'schreiben',
    category: 'betrieb',
    title: 'Schreiben & Übergabeprotokolle',
    shortTitle: 'Schreiben & Protokolle',
    summary:
      'DIN-5008-konforme Schreiben (u. a. Mieterhöhung, Wohnungsgeberbestätigung, DSGVO, Kautionsbestätigung, Willkommensblatt, Hausordnung, Heizen & Lüften, SEPA-Mandat) sowie Wohnungsübergabeprotokolle inkl. Inventarliste als PDF.',
    primaryRoute: '/schreiben',
    routePatterns: ['/schreiben'],
    coveredFiles: [
      'pages/LettersProtocolsPage.tsx',
      'components/letters/LettersTab.tsx',
      'components/letters/HandoverProtocolsTab.tsx',
    ],
    keywords: [
      'schreiben',
      'brief',
      'din 5008',
      'mieterhöhung',
      'wohnungsgeberbestätigung',
      'kündigung',
      'übergabeprotokoll',
      'übergabe',
      'einzug',
      'auszug',
      'schlüssel',
      'protokoll',
      'pdf',
      'dsgvo',
      'datenschutz',
      'datenschutzinformation',
      'art 13',
      'kautionsbestätigung',
      'kaution',
      'willkommensblatt',
      'einzugsinfoblatt',
      'heizen',
      'lüften',
      'schimmel',
      'hausordnung',
      'sepa',
      'lastschrift',
      'lastschriftmandat',
      'inventar',
      'inventarliste',
      'einbauküche',
    ],
    lastUpdated: '2026-12-23',
    sections: [
      {
        id: 'schreiben-tab',
        heading: 'Tab „Schreiben & Mieterhöhungen“',
        paragraphs: [
          'Erstellen Sie professionelle Schreiben im DIN-5008-Layout. Objekt-, Vermieter- und Mieterdaten werden automatisch aus den Stammdaten eingesetzt.',
        ],
        bullets: [
          {
            label: 'Typische Vorlagen',
            text: 'Mieterhöhungsschreiben, Wohnungsgeberbestätigung, Kündigungsschreiben, Datenschutzinformation (Art. 13 DSGVO), Kautionsbestätigung (§ 551 BGB), Willkommens- & Einzugs-Infoblatt, Merkblatt „Richtig Heizen & Lüften“, Hausordnung, SEPA-Lastschriftmandat und allgemeine Standardschreiben.',
          },
          {
            label: 'Automatische Datenübernahme & Archivierung',
            text: 'Kautionsbestätigung, Willkommensblatt (inkl. Kontakte, Bankdaten und Zählernummern der Einheit) und SEPA-Mandat übernehmen Werte direkt aus dem gewählten Mietvertrag. Archivierte Hausordnungen landen automatisch in der Kategorie „Hausordnung“, Merkblätter in „Merkblatt / Anleitung“.',
          },
          {
            label: 'Filter & Vorlagenauswahl',
            text: 'Über das Dropdown „Filter: Alle Schreibenarten“ grenzen Sie die Liste auf eine bestimmte Schreibenart ein. Ist eine Art gewählt, wird sie beim Klick auf „Neu: …“ direkt als Vorlage im Erstellen-Dialog vorausgewählt.',
          },
          {
            label: 'PDF-Ausgabe',
            text: 'Das erzeugte PDF passt direkt in handelsübliche Fensterbriefumschläge.',
          },
        ],
      },
      {
        id: 'protokolle-tab',
        heading: 'Tab „Übergabeprotokolle“',
        paragraphs: [
          'Dokumentieren Sie Wohnungsübergaben bei Ein- und Auszug sauber und nachvollziehbar: Raumzustände, Mängel, übergebene Schlüssel, Zählerstände sowie optional eine strukturierte Inventar- und Ausstattungsliste (inkl. Einbauküche-Vorlage) lassen sich erfassen und als PDF für beide Seiten ausdrucken.',
        ],
        tip: 'Gleichen Sie die Zählerstände im Übergabeprotokoll direkt mit dem Bereich „Zähler & Ablesungen“ ab, damit die spätere Nebenkostenabrechnung nahtlos anschließt.',
      },
    ],
    relatedTopicIds: ['objektdaten', 'mietvertraege', 'zaehler'],
  },
];
