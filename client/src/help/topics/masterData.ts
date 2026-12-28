import type { HelpTopic } from '../types';

export const MASTER_DATA_TOPICS: HelpTopic[] = [
  {
    id: 'einheiten',
    category: 'stammdaten',
    title: 'Einheiten & Leerstand',
    shortTitle: 'Einheiten',
    summary:
      'Verwalten Sie Wohnungen, Stellplätze und Garagen inklusive Wohnfläche, Etage, Zimmerzahl und Vermietungsstatus.',
    primaryRoute: '/einheiten',
    routePatterns: ['/einheiten', '/einheiten/:id'],
    coveredFiles: ['pages/UnitsPage.tsx', 'pages/UnitDetailPage.tsx'],
    keywords: [
      'einheit',
      'einheiten',
      'wohnung',
      'stellplatz',
      'garage',
      'fläche',
      'wohnfläche',
      'qm',
      'm2',
      'etage',
      'zimmer',
      'leerstand',
      'eigennutzung',
      'vermietet',
    ],
    lastUpdated: '2026-12-19',
    sections: [
      {
        id: 'einheit-anlegen',
        heading: 'Einheiten anlegen und pflegen',
        paragraphs: [
          'Unter „Einheiten“ erfassen Sie alle vermietbaren oder selbst genutzten Bereiche Ihres Hauses. Neben Wohneinheiten können auch Stellplätze und Garagen getrennt geführt werden.',
        ],
        bullets: [
          {
            label: 'Fläche (m²)',
            text: 'Dient als Grundlage für flächenbasierte Verteilerschlüssel in der Nebenkostenabrechnung. Bitte möglichst genau gemäß Mietvertrag bzw. Wohnflächenberechnung eintragen.',
          },
          {
            label: 'Status',
            text: 'Kennzeichnet, ob die Einheit vermietet, im Leerstand oder selbst genutzt (Eigennutzung) ist.',
          },
          {
            label: 'Detailansicht',
            text: 'Ein Klick auf eine Einheit öffnet die Detailseite mit Einheitsdaten, zugehörigen Mietverträgen, Zählern und verknüpften Einträgen.',
          },
        ],
      },
      {
        id: 'leerstand',
        heading: 'Umgang mit Leerstand',
        paragraphs: [
          'Leerstehende Einheiten behalten ihre Fläche im Gebäude. Bei der Nebenkostenabrechnung werden anteilige Kosten für Leerstandszeiträume automatisch dem Eigentümer zugeordnet, sodass aktive Mieter nicht zusätzlich belastet werden.',
        ],
        tip: 'Legen Sie Stellplätze und Garagen als eigene Einheiten an, auch wenn sie derselbe Mieter nutzt – so bleiben Wohnflächen für Betriebskosten sauber getrennt.',
      },
    ],
    relatedTopicIds: ['mietvertraege', 'zaehler', 'nebenkosten'],
  },
  {
    id: 'mieter',
    category: 'stammdaten',
    title: 'Mieterverwaltung',
    shortTitle: 'Mieter',
    summary:
      'Zentrale Kartei für alle aktuellen und ehemaligen Mieter mit Kontaktdaten, Bankverbindung und Vertragsübersicht.',
    primaryRoute: '/mieter',
    routePatterns: ['/mieter', '/mieter/:id'],
    coveredFiles: ['pages/TenantsPage.tsx', 'pages/TenantDetailPage.tsx'],
    keywords: [
      'mieter',
      'stammdaten',
      'kontakt',
      'telefon',
      'email',
      'iban',
      'bankverbindung',
      'notizen',
      'mitmieter',
    ],
    lastUpdated: '2026-12-28',
    sections: [
      {
        id: 'stammdaten',
        heading: 'Kontaktdaten & Bankverbindung',
        paragraphs: [
          'Legen Sie für jede Person einen eigenen Mietereintrag an – auch bei Paaren oder Wohngemeinschaften. Im Mietvertrag ordnen Sie die Personen anschließend als Hauptmieter, Mitmieter oder Bürgen zu.',
        ],
        bullets: [
          {
            label: 'Bankverbindung',
            text: 'Die hinterlegte IBAN hilft beim automatischen Zuordnungsvorschlag im CSV-Kontoauszugsimport.',
          },
          {
            label: 'Detailansicht',
            text: 'Zeigt die vollständigen Kontaktdaten, Bankdaten sowie alle aktiven und früheren Mietverträge dieser Person.',
          },
        ],
        tip: 'Löschen Sie ausgezogene Mieter nicht, wenn sie noch Teil vergangener Mietverträge oder Nebenkostenabrechnungen sind – die Historie bleibt so lückenlos erhalten.',
      },
    ],
    relatedTopicIds: ['mietvertraege', 'zahlungen', 'schreiben'],
  },
  {
    id: 'kontakte',
    category: 'stammdaten',
    title: 'Kontakte & Handwerker',
    shortTitle: 'Kontakte',
    summary:
      'Adressbuch für Handwerker, Hausmeister, Dienstleister, Versicherungen und sonstige Ansprechpartner rund ums Haus – inklusive optionalem Einweg-Sync aus Google Kontakte.',
    primaryRoute: '/kontakte',
    routePatterns: ['/kontakte'],
    coveredFiles: [
      'pages/ContactsPage.tsx',
      'components/contacts/GoogleContactsSyncModal.tsx',
    ],
    keywords: [
      'kontakte',
      'handwerker',
      'dienstleister',
      'hausmeister',
      'versicherung',
      'adressbuch',
      'telefon',
      'firma',
      'google',
      'google kontakte',
      'synchronisieren',
      'sync',
      'label',
      'oauth',
      'dsgvo',
      'datenschutz',
    ],
    lastUpdated: '2026-12-22',
    sections: [
      {
        id: 'verwendung',
        heading: 'Wofür wird das Kontaktbuch genutzt?',
        paragraphs: [
          'Im Bereich „Kontakte“ sammeln Sie alle externen Ansprechpartner für den laufenden Hausbetrieb. Dadurch müssen Sie Telefonnummern und E-Mail-Adressen nicht in mehreren Dokumenten suchen.',
        ],
        bullets: [
          {
            label: 'Handwerkerzuweisung',
            text: 'Bei Reparatur-Tickets unter „Instandhaltung & Termine“ können Sie einen Kontakt direkt als beauftragten Handwerker oder Dienstleister zuweisen.',
          },
          {
            label: 'Schnellzugriff',
            text: 'Suchen und filtern Sie nach Namen, Gewerk oder Kategorie, um im Schadensfall sofort den richtigen Ansprechpartner zu finden.',
          },
        ],
      },
      {
        id: 'google-sync',
        heading: 'Google Kontakte synchronisieren (Einweg-Sync)',
        paragraphs: [
          'Über die Schaltfläche „Google Kontakte“ bzw. „Google-Sync“ können Sie ein einzelnes Label aus Ihrem Google-Adressbuch per Einweg-Synchronisation (Google → Hausverwaltung) einbinden. Änderungen in Google werden übernommen; lokale Hausverwaltungs-Daten bleiben dabei geschützt.',
        ],
        steps: [
          'Erstellen Sie einmalig in der Google Cloud Console ein kostenloses Projekt, aktivieren Sie die „Google People API“ und legen Sie unter „Anmeldedaten“ eine OAuth-Client-ID vom Typ „Desktop-App“ an.',
          'Tragen Sie Client-ID (und falls vorhanden Client-Secret) im Google-Sync-Dialog ein und klicken Sie auf „Mit Google verbinden“.',
          'Wählen Sie nach der Anmeldung Ihr Google-Label sowie eine Standard-Kategorie für neue Kontakte aus. Optional aktivieren Sie die automatische Hintergrund-Synchronisation mit gewünschtem Intervall.',
          'Beim manuellen Klick auf „Google synchronisieren“ öffnet sich bei neuen Kontakten eine Vorschau, in der Sie für jeden neuen Kontakt die gewünschte Kategorie festlegen können.',
        ],
        bullets: [
          {
            label: 'Bestehende Kontakte verknüpfen (Duplikatschutz)',
            text: 'Lokal bereits angelegte Kontakte ohne Google-Verknüpfung werden in der Vorschau anhand von E-Mail, Firmenname oder Vor- und Nachname automatisch erkannt („Kontakt erkannt“) und können direkt über „Mit bestehendem Kontakt verknüpfen“ verbunden werden. Dabei entstehen keine Duplikate und lokale Felder (Kategorie, Gewerk, IBAN, Kunden- und Kreditorennummer, Favoriten) bleiben erhalten. Auch im automatischen Hintergrund-Sync werden erkannte lokale Kontakte nicht doppelt angelegt.',
          },
          {
            label: 'Mieter im selben Google-Label',
            text: 'Sind Mieter im ausgewählten Google-Label enthalten, werden sie in der Vorschau anhand von E-Mail oder Vor- und Nachname automatisch erkannt und können direkt mit dem bestehenden Mieter verknüpft werden – ohne ein Duplikat unter „Kontakte“ anzulegen. Bei verknüpften Mietern werden bei jedem Sync automatisch ausschließlich E-Mail, Telefon und Mobil aktualisiert; Name, Anrede, IBAN, BIC, Geburtsdatum, Voradresse, Notizen und Mietverträge bleiben unverändert. Einträge, die weder Kontakt noch Mieter sind, lassen sich über „Ignorieren“ dauerhaft überspringen (in den Google-Sync-Einstellungen jederzeit zurücksetzbar).',
          },
          {
            label: 'Automatischer Sync & Nachbearbeitung',
            text: 'Kontakte, die durch die automatische Synchronisation neu hinzukommen, werden mit der Standard-Kategorie angelegt und mit dem Hinweis „Neu – Kategorie wählen“ markiert. In der Tabelle können Sie die Kategorie anschließend direkt über das Dropdown zuweisen.',
          },
          {
            label: 'Schutz lokaler Felder',
            text: 'Bereits gepflegte lokale Felder wie Kategorie, Kontakttyp, Gewerk (sofern lokal befüllt), IBAN, BIC, Kunden- und Kreditorennummer, Favoritenstatus sowie verknüpfte Tickets werden bei der Synchronisation niemals überschrieben.',
          },
          {
            label: 'Entfernte Kontakte',
            text: 'Wird ein Kontakt in Google gelöscht oder aus dem gewählten Label entfernt, bleibt er in der Hausverwaltung erhalten, damit bestehende Verknüpfungen (z. B. Tickets) nicht verloren gehen.',
          },
        ],
        warning:
          'DSGVO-Hinweis: Die App liest zwar nur lesend aus Google und überträgt keine lokalen Daten an Google, aber personenbezogene Mieterdaten in einem privaten Google-Konto liegen bei Google (ggf. Drittland USA, ohne Auftragsverarbeitungsvertrag). Pflegen Sie private Mieterdaten aus Datenschutzgründen bevorzugt ausschließlich lokal in der Hausverwaltung.',
        tip: 'Die App fordert ausschließlich Leserechte (contacts.readonly) an. Ihr Google-Adressbuch wird zu keinem Zeitpunkt verändert.',
      },
    ],
    relatedTopicIds: ['instandhaltung', 'ausgaben'],
  },
  {
    id: 'mietvertraege',
    category: 'stammdaten',
    title: 'Mietverträge, Miethistorie & Kaution',
    shortTitle: 'Mietverträge',
    summary:
      'Verwaltung von Mietverhältnissen inklusive Mehrfach-Mieterzuordnung, historisierter Mietkonditionen und Kautionsbuchungen.',
    primaryRoute: '/vertraege',
    routePatterns: ['/vertraege', '/vertraege/:id'],
    coveredFiles: [
      'pages/LeasesPage.tsx',
      'pages/LeaseDetailPage.tsx',
      'components/leases/MoveInChecklistCard.tsx',
    ],
    keywords: [
      'mietvertrag',
      'mietverträge',
      'vertrag',
      'miethistorie',
      'mieterhöhung',
      'kaltmiete',
      'nebenkosten',
      'vorauszahlung',
      'bk-vz',
      'hk-vz',
      'kaution',
      'kautionsbuchung',
      'kautionsbestätigung',
      'personenzahl',
      'hauptmieter',
      'mitmieter',
      'bürge',
      'valid_from',
      'auszug',
      'kündigung',
      'einzugscheckliste',
      'checkliste',
      'einzugspaket',
      'zip',
      'energieausweis',
      'hausordnung',
      'sepa',
      'willkommensblatt',
    ],
    lastUpdated: '2026-12-23',
    sections: [
      {
        id: 'vertragsdaten',
        heading: 'Vertragsdaten & Mieterzuordnung',
        paragraphs: [
          'Ein Mietvertrag verbindet eine Einheit mit einer oder mehreren Personen. Dabei unterscheiden Sie die Rollen Hauptmieter, Mitmieter und Bürge.',
        ],
        bullets: [
          {
            label: 'Personenzahl',
            text: 'Wird für personengebundene Verteilerschlüssel in der Nebenkostenabrechnung herangezogen.',
          },
          {
            label: 'Beginn & Ende',
            text: 'Ein eingetragenes Vertragsende begrenzt automatisch die monatlichen Sollstellungen und steuert die tagesgenaue Abgrenzung in der Nebenkostenabrechnung.',
          },
        ],
      },
      {
        id: 'miethistorie',
        heading: 'Historisierte Mietkonditionen',
        paragraphs: [
          'Ändern sich Kaltmiete, Betriebskosten-Vorauszahlung (BK-VZ), Heizkosten-Vorauszahlung (HK-VZ) oder sonstige Beträge, überschreiben Sie die alten Werte nicht. Legen Sie stattdessen in der Detailansicht des Mietvertrags einen neuen Eintrag mit Gültigkeitsdatum (ab wann) an.',
        ],
        steps: [
          'Mietvertrag öffnen und im Abschnitt „Kaution & aktuelle Miete“ bzw. der Miethistorie eine neue Kondition erfassen.',
          'Gültigkeitsdatum („gültig ab“) eintragen – etwa den 01. des Monats einer Mieterhöhung oder Vorauszahlungsanpassung.',
          'Neue Beträge für Kaltmiete, BK-VZ, HK-VZ und Sonstiges speichern.',
        ],
        tip: 'Durch die Historisierung bleiben rückwirkende Sollstellungen und Nebenkostenabrechnungen für vergangene Jahre jederzeit korrekt nachvollziehbar.',
      },
      {
        id: 'kaution',
        heading: 'Kaution & Kautionsbuchungen',
        paragraphs: [
          'Die vereinbarte Soll-Kaution steht in den Vertragsdaten. Tatsächliche Eingänge, Raten, Zinsen oder Rückzahlungen erfassen Sie im Abschnitt „Kautionsbuchungen“. Eine Gesamtübersicht über alle Mietverträge finden Sie zusätzlich im Bereich „Zahlungen & Mahnwesen“ im Tab „Kautionen“.',
        ],
      },
      {
        id: 'einzugscheckliste',
        heading: 'Einzugs-Checkliste & Dokumentenpaket (ZIP)',
        paragraphs: [
          'In der Detailansicht jedes Mietvertrags zeigt die „Einzugs-Checkliste & Dokumentenpaket“ alle gesetzlichen Pflichtdokumente und empfohlenen Unterlagen rund um Vertragsabschluss und Wohnungsübergabe.',
        ],
        bullets: [
          {
            label: 'Automatische Erkennung',
            text: 'Passende Schreiben, Einzugsprotokolle sowie hochgeladene Dokumente (auch objektweite Anlagen wie Energieausweis, Hausordnung oder Merkblätter) werden automatisch erkannt und direkt verlinkt.',
          },
          {
            label: 'Status, Datum & Notiz',
            text: 'Haken Sie übergebene Unterlagen ab und hinterlegen Sie bei Bedarf Übergabedatum und eine kurze Notiz (z. B. „Bei Schlüsselübergabe ausgehändigt“).',
          },
          {
            label: 'Direktaktionen',
            text: 'Fehlende Dokumente lassen sich mit einem Klick auf „Erstellen“ bzw. „Hochladen“ vorausgefüllt im passenden Bereich anlegen.',
          },
          {
            label: 'Einzugspaket (ZIP)',
            text: 'Der gebündelte ZIP-Export fasst eine Übersichts-Checkliste als PDF sowie alle vorhandenen Einzugs-Schreiben, das Einzugsprotokoll und zugehörige Dokumente (z. B. Energieausweis, Hausordnung, Anleitungen) ohne Duplikate zusammen.',
          },
        ],
      },
    ],
    faqs: [
      {
        question: 'Was mache ich bei einem Mieterwechsel in derselben Wohnung?',
        answer:
          'Tragen Sie beim alten Mietvertrag das Auszugsdatum als Vertragsende ein und legen Sie für den neuen Mieter einen neuen Mietvertrag mit neuem Einzugsdatum an. Beide Zeiträume werden in der Nebenkostenabrechnung tagesgenau getrennt.',
      },
    ],
    relatedTopicIds: ['einheiten', 'mieter', 'zahlungen', 'schreiben'],
  },
];
