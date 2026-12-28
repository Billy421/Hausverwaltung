import type { HelpTopic } from '../types';

export const FINANCES_TOPICS: HelpTopic[] = [
  {
    id: 'zahlungen',
    category: 'finanzen',
    title: 'Zahlungen & Mahnwesen',
    shortTitle: 'Zahlungen',
    summary:
      'Monatliche Sollstellungen mit Offene-Posten-Ampel, CSV-Kontoauszugsimport, Kautionsübersicht und Mahnwesen inklusive DIN-5008-Mahn-PDFs.',
    primaryRoute: '/zahlungen',
    routePatterns: ['/zahlungen'],
    coveredFiles: [
      'pages/PaymentsPage.tsx',
      'components/payments/RentChargesTab.tsx',
      'components/payments/BankTransactionsTab.tsx',
      'components/payments/DepositsTab.tsx',
      'components/payments/DunningTab.tsx',
    ],
    keywords: [
      'zahlung',
      'zahlungen',
      'miete',
      'sollstellung',
      'sollstellungen',
      'ampel',
      'offene posten',
      'rückstand',
      'kontoauszug',
      'csv',
      'import',
      'zuordnung',
      'kaution',
      'kautionen',
      'mahnung',
      'mahnwesen',
      'pdf',
      'din 5008',
    ],
    lastUpdated: '2026-12-28',
    sections: [
      {
        id: 'sollstellungen',
        heading: 'Tab „Sollstellungen & Ampel“',
        paragraphs: [
          'Hier erzeugen und prüfen Sie die monatlichen Mietforderungen aller aktiven Mietverträge auf Basis der jeweils gültigen Mietkonditionen.',
        ],
        bullets: [
          {
            label: 'Status-Ampel',
            text: 'Zeigt auf einen Blick, ob eine Sollstellung vollständig bezahlt, teilweise bezahlt oder noch offen/überfällig ist.',
          },
          {
            label: 'Manuelle Zahlungen',
            text: 'Sie können Eingänge auch direkt erfassen oder Teilzahlungen nachvollziehen, falls kein CSV-Kontoauszug genutzt wird.',
          },
        ],
      },
      {
        id: 'kontoauszug',
        heading: 'Tab „Kontoauszug & CSV-Import“',
        paragraphs: [
          'Importieren Sie Bankumsätze als CSV-Datei, um Mieteinnahmen und Ausgaben zeitsparend abzugleichen. Das System schlägt anhand von IBAN, Name und Verwendungszweck passende Zuordnungen vor. Bereits mit Ausgaben verknüpfte Bankbuchungen werden direkt am Umsatz ausgewiesen, und mehrere identische Buchungen am selben Tag werden beim CSV-Import sauber getrennt erkannt.',
        ],
        steps: [
          'CSV-Kontoauszug im Online-Banking herunterladen.',
          'Datei im Tab „Kontoauszug & CSV-Import“ hochladen und Vorschau prüfen.',
          'Vorgeschlagene Zuordnungen kontrollieren, ggf. anpassen und bestätigen.',
        ],
        tip: 'Sobald die IBAN eines Mieters in den Stammdaten gepflegt ist, werden künftige Überweisungen deutlich zuverlässiger automatisch erkannt.',
      },
      {
        id: 'kautionen',
        heading: 'Tab „Kautionen“',
        paragraphs: [
          'Der Tab bündelt den Kautionsstatus aller Mietverhältnisse: vereinbarte Soll-Kaution, bereits eingegangene Ist-Kaution, offener Differenzbetrag und eventuelle Rückzahlungen nach Auszug.',
        ],
      },
      {
        id: 'mahnwesen',
        heading: 'Tab „Mahnwesen“',
        paragraphs: [
          'Überfällige Sollstellungen werden hier gesammelt ausgewiesen. Sie können Mahnstufen erstellen, den Versand dokumentieren und rechtssicher formatierte Mahnungen als DIN-5008-PDF herunterladen.',
        ],
        warning:
          'Prüfen Sie vor dem Versand einer Mahnung immer, ob der letzte Kontoauszug bereits vollständig importiert wurde, damit keine verspätet verbuchte Zahlung versehentlich angemahnt wird.',
      },
    ],
    relatedTopicIds: ['mietvertraege', 'ausgaben', 'steuer'],
  },
  {
    id: 'ausgaben',
    category: 'finanzen',
    title: 'Ausgaben, Belege & Kostenarten',
    shortTitle: 'Ausgaben & Belege',
    summary:
      'Erfassen Sie laufende Rechnungen mit Leistungszeitraum und Zahlungsdatum, archivieren Sie Belege und pflegen Sie Kostenarten nach § 2 BetrKV.',
    primaryRoute: '/ausgaben',
    routePatterns: ['/ausgaben'],
    coveredFiles: [
      'pages/ExpensesPage.tsx',
      'components/expenses/ExpensesTab.tsx',
      'components/expenses/AllocatabilityAssistant.tsx',
      'components/expenses/DocumentsTab.tsx',
      'components/expenses/CostCategoriesTab.tsx',
    ],
    keywords: [
      'ausgabe',
      'ausgaben',
      'rechnung',
      'beleg',
      'belege',
      'dokument',
      'dokumente',
      'upload',
      'kostenart',
      'kostenarten',
      'betrkv',
      'umlagefähig',
      'verteilerschlüssel',
      'zuordnung',
      'einheit',
      'wohnfläche',
      'personentage',
      'leistungszeitraum',
      'zahlungsdatum',
      'anlage v',
      'zugferd',
      'xrechnung',
      'vorausfüllen',
      'beleg auslesen',
      'umlagefähigkeits-check',
      'assistent',
      'plausibilitätsprüfung',
      'warnhinweis',
      'tkg',
      'instandhaltung',
      'wartung',
      'energieausweis',
      'hausordnung',
      'merkblatt',
      'anleitung',
      'bedienungsanleitung',
      'einzugspaket',
    ],
    lastUpdated: '2026-12-23',
    sections: [
      {
        id: 'ausgaben-tab',
        heading: 'Tab „Ausgaben“',
        paragraphs: [
          'Tragen Sie hier alle Ausgaben für das Mietshaus ein – sowohl umlagefähige Betriebskosten als auch nicht umlagefähige Instandhaltungen oder Verwaltungskosten.',
        ],
        bullets: [
          {
            label: 'Beleg verknüpfen & vorausfüllen',
            text: 'Hängen Sie die Originalrechnung ganz oben im Dialog „Neue Ausgabe erfassen“ an. Aus ZUGFeRD-/Factur-X-PDFs, XRechnungen (XML) und digitalen PDF-Rechnungen werden erkannte Felder (z. B. Betrag, Rechnungsnummer, Rechnungsdatum, Leistungszeitraum, Lieferant, Kostenart und passender Kontoauszugsumsatz) automatisch vorausgefüllt. Automatisch übernommene Felder sind grün markiert („Aus Beleg“) – sobald Sie ein Feld manuell anpassen, verschwindet die Markierung an diesem Feld. Bereits manuell geänderte Felder werden auch während einer noch laufenden Beleg-Analyse nicht überschrieben. Schlägt der Beleg-Upload beim Anlegen fehl, wird die neu erstellte Ausgabe automatisch zurückgerollt (bzw. bei erneutem Speichern ohne Duplikat aktualisiert). Bereits verknüpfte Bankbuchungen bleiben auch beim Bearbeiten im Auswahlfeld sichtbar und änderbar.',
          },
          {
            label: 'Leistungszeitraum',
            text: 'Entscheidend für die Nebenkostenabrechnung (Wirtschaftsjahr, zu dem die Kosten gehören).',
          },
          {
            label: 'Zahlungsdatum',
            text: 'Entscheidend für die Steuer-Auswertung nach Anlage V (§ 11 EStG Zufluss-/Abflussprinzip).',
          },
          {
            label: 'Zuordnung (Haus / Einheit)',
            text: 'Legt fest, wem die Ausgabe gilt: „Gesamtes Haus (Allgemein)“ für allgemeine Kosten, die auf alle Mieteinheiten verteilt werden (z. B. Grundsteuer, Gebäudeversicherung, Treppenhausstrom). Wählen Sie eine einzelne Einheit, wenn die Rechnung nur diese Wohnung betrifft (z. B. eine wohnungsbezogene Reparatur oder Direktkosten).',
          },
          {
            label: 'Verteilerschlüssel',
            text: 'Bestimmt bei umlagefähigen Haus-Ausgaben, nach welchem Maßstab die Kosten in der Nebenkostenabrechnung verteilt werden: Wohnfläche (m²), Einheiten (pro Wohnung gleich), Personentage (nach Bewohnerzahl und Mietdauer), Verbrauch (Zähler) oder Direkt / Messdienstleister (z. B. Heizung/Warmwasser). Der Standardwert wird automatisch aus der gewählten Kostenart übernommen und kann pro Ausgabe angepasst werden; bei nicht umlagefähigen Ausgaben hat der Schlüssel keine Auswirkung auf die Mieterabrechnung.',
          },
          {
            label: 'Umlagefähig auf Mieter (§ 2 BetrKV)',
            text: 'Legt fest, ob die Ausgabe in die jährliche Nebenkostenabrechnung der Mieter einfließt. Die Option wird automatisch aus der gewählten Kostenart vorbelegt (z. B. laufende Betriebskosten nach § 2 BetrKV = umlagefähig; Instandhaltung/Reparaturen und Verwaltungskosten = nicht umlagefähig) und kann bei Bedarf pro Ausgabe angepasst werden. Auch nicht umlagefähige Ausgaben bleiben für die Steuer-Auswertung (Anlage V) vollständig erfasst.',
          },
          {
            label: 'Entscheidungshilfe: Hinweise, Warnungen & Umlagefähigkeits-Check',
            text: 'Direkt unter der gewählten Kostenart zeigt eine kompakte Infoleiste mit „Beispiele & Stolperfallen“ typische umlagefähige und nicht umlagefähige Positionen sowie Sonderfälle (z. B. TKG-Novelle bei Kabel-TV, Mischrechnungen beim Hauswart oder Mietvertragsvereinbarung bei § 2 Nr. 17 BetrKV). Zusätzlich prüft die Anwendung automatisch Bezeichnung, Notizen, Lieferant und ausgelesene Belegtexte auf kritische Begriffe (z. B. Reparatur, Ersatzteil, Rechtsschutz, Verwaltung) sowie Abweichungen vom Kostenarten-Standard und blendet Warnhinweise samt Direkt-Schaltfläche ein. Bei Widersprüchen zwischen Umlagefähigkeit und gewählter Kostenart erscheint zusätzlich ein Hinweis samt Direkt-Umstellung der Kostenart, damit sowohl die Nebenkostenabrechnung als auch die Zuordnung in der Steuer-Auswertung (Anlage V) stimmen. Bei Grenzfällen hilft der aufklappbare 4-Fragen-Check („Unsicher? Umlagefähigkeits-Check“) mit konkreter Empfehlung (umlagefähig, nicht umlagefähig oder Rechnung aufteilen).',
          },
        ],
        tip: 'Achten Sie besonders bei Jahreswechsel-Rechnungen (z. B. Leistung Dezember, Zahlung Januar) darauf, beide Daten exakt einzutragen. Gescannte PDFs ohne Text-Layer oder Bilddateien können nicht automatisch ausgelesen werden – prüfen Sie vorausgefüllte Werte daher stets kurz vor dem Speichern.',
      },
      {
        id: 'belege-tab',
        heading: 'Tab „Belege & Dokumente“',
        paragraphs: [
          'Die zentrale Dokumentenablage speichert alle hochgeladenen Rechnungen, Bescheide, Verträge, Objektdokumente und archivierten PDF-Auswertungen (z. B. archivierte Anlage-V-Berichte). Alle Dateien liegen unverändert im Ordner data/documents/.',
          'Für Einzugsunterlagen stehen die eigenen Kategorien „Energieausweis“, „Hausordnung“ und „Merkblatt / Anleitung“ zur Verfügung. Werden sie ohne Zuordnung zu einer einzelnen Einheit oder einem Vertrag gespeichert, gelten sie für das gesamte Objekt und fließen automatisch in jedes Einzugspaket (ZIP) ein.',
        ],
      },
      {
        id: 'kostenarten-tab',
        heading: 'Tab „Kostenarten (§ 2 BetrKV)“',
        paragraphs: [
          'Die Standard-Kostenarten nach § 2 BetrKV sowie nicht umlagefähige Kategorien sind bereits vorkonfiguriert. Für jede Kostenart legen Sie fest, ob sie umlagefähig ist, welcher Standard-Verteilerschlüssel gilt und welcher Zeile/Kategorie der Anlage V sie zugeordnet wird.',
        ],
      },
    ],
    relatedTopicIds: ['nebenkosten', 'steuer', 'backup-sicherheit'],
  },
  {
    id: 'zaehler',
    category: 'finanzen',
    title: 'Zähler & Ablesungen',
    shortTitle: 'Zähler & Ablesungen',
    summary:
      'Erfassen Sie Haupt- und Wohnungszähler (Wasser, Strom, Gas, Wärme) sowie alle Ablesestände für einen lückenlosen Verbrauchsverlauf.',
    primaryRoute: '/zaehler',
    routePatterns: ['/zaehler'],
    coveredFiles: ['pages/MetersPage.tsx'],
    keywords: [
      'zähler',
      'ablesung',
      'ablesungen',
      'zählerstand',
      'verbrauch',
      'wasser',
      'strom',
      'gas',
      'heizung',
      'warmwasser',
      'hauptzähler',
    ],
    lastUpdated: '2026-12-28',
    sections: [
      {
        id: 'zaehler-anlegen',
        heading: 'Zähler verwalten',
        paragraphs: [
          'Legen Sie Zähler entweder für das gesamte Haus (Hauptzähler) oder für einzelne Einheiten an. Hinterlegen Sie Zählernummer, Medium/Art, Einheit (z. B. m³, kWh) und optional Einbau- bzw. Eichdaten.',
        ],
      },
      {
        id: 'ablesungen',
        heading: 'Ablesungen erfassen',
        paragraphs: [
          'Dokumentieren Sie Zählerstände zu festen Stichtagen (z. B. Jahresende) sowie bei jedem Ein- und Auszug. Die Verbrauchsdifferenzen werden automatisch aus den aufeinanderfolgenden Ständen berechnet.',
          'Zählerfotos, die über die Android-App „HV Mobil“ aufgenommen wurden, werden direkt an der jeweiligen Ablesung verknüpft und können im Ablesungsverlauf geöffnet werden.',
        ],
        tip: 'Erfassen Sie bei einem Zählerwechsel die Abschlussablesung des alten Zählers und legen Sie für den neuen Zähler einen separaten Eintrag mit dem Startstand an.',
      },
    ],
    relatedTopicIds: ['einheiten', 'nebenkosten', 'schreiben'],
  },
  {
    id: 'nebenkosten',
    category: 'finanzen',
    title: 'Nebenkostenabrechnung',
    shortTitle: 'Nebenkosten',
    summary:
      'Strukturierter 4-Schritte-Assistent für die jährliche Betriebskostenabrechnung mit externen Heizkosten, tagesgenauer Abgrenzung und PDF-Export.',
    primaryRoute: '/nebenkosten',
    routePatterns: ['/nebenkosten', '/nebenkosten/:id'],
    coveredFiles: [
      'pages/UtilitySettlementsPage.tsx',
      'pages/UtilitySettlementDetailPage.tsx',
      'components/utility/CostItemsStep.tsx',
      'components/utility/ExternalCostsStep.tsx',
      'components/utility/OccupancyCalculationStep.tsx',
      'components/utility/StatementsStep.tsx',
    ],
    keywords: [
      'nebenkosten',
      'nebenkostenabrechnung',
      'betriebskosten',
      'betriebskostenabrechnung',
      'heizkosten',
      'warmwasser',
      'messdienstleister',
      'ista',
      'techem',
      'brunata',
      'verteilerschlüssel',
      'tagesgenau',
      'leerstand',
      'nachzahlung',
      'guthaben',
      'abrechnung',
      'pdf',
    ],
    lastUpdated: '2026-12-28',
    sections: [
      {
        id: 'ablauf',
        heading: 'Die 4 Schritte der Jahresabrechnung',
        paragraphs: [
          'Legen Sie unter „Nebenkostenabrechnung“ zunächst das Abrechnungsjahr an und öffnen Sie den Assistenten. Die Bearbeitung ist in vier klare Schritte gegliedert:',
        ],
        steps: [
          '1. Betriebskosten: Umlagefähige Ausgaben des Abrechnungsjahres übernehmen, prüfen und den jeweiligen Verteilerschlüssel (z. B. Fläche, Personen, Einheiten) kontrollieren.',
          '2. Heizung & Warmwasser: Externe Abrechnungsbeträge des Messdienstleisters (z. B. Heizung und Warmwasser pro Einheit/Mietzeitraum) direkt eintragen.',
          '3. Belegung & Berechnung: Mieterwechsel, Ein-/Auszüge und Leerstandszeiträume prüfen und die tagesgenaue Kostenverteilung berechnen lassen.',
          '4. Einzelabrechnungen & PDF: Ergebnisse je Mietvertrag kontrollieren (Kostenanteil abzüglich Vorauszahlungen = Nachzahlung oder Guthaben) und fertige Mieter-PDFs erzeugen.',
        ],
      },
      {
        id: 'hinweise',
        heading: 'Wichtige Prüfpunkte vor dem Versand',
        bullets: [
          {
            label: 'Vollständige Ausgaben',
            text: 'Prüfen Sie, ob alle Rechnungen mit korrektem Leistungszeitraum im Bereich „Ausgaben & Belege“ erfasst sind.',
          },
          {
            label: 'Abrechnungsfrist',
            text: 'Bei Wohnraum muss die Nebenkostenabrechnung dem Mieter in der Regel innerhalb von 12 Monaten nach Ende des Abrechnungszeitraums zugehen.',
          },
          {
            label: 'Erstattungen/Nachzahlungen',
            text: 'Tatsächlich geflossene Nachzahlungen und Guthabenauszahlungen im Folgejahr wirken sich steuerlich in der Anlage V des Zahlungsjahres aus.',
          },
        ],
        tip: 'Nach einer Änderung in Schritt 1 oder 2 führen Sie Schritt 3 einfach erneut aus, damit alle Einzelabrechnungen in Schritt 4 aktualisiert werden.',
      },
    ],
    faqs: [
      {
        question: 'Wie werden Mieterwechsel mitten im Jahr berücksichtigt?',
        answer:
          'Die Berechnung grenzt die Mietzeiträume tagesgenau anhand von Vertragsbeginn und Vertragsende ab. Leerstandstage werden anteilig dem Eigentümer zugeordnet. Auch untermonatige Mietstaffeln, Zählerwechsel sowie Direktkosten auf Stellplätze oder Garagen (ohne Verfälschung der allgemeinen Verteilungsschlüssel) werden automatisch korrekt berücksichtigt.',
      },
    ],
    relatedTopicIds: ['ausgaben', 'zaehler', 'mietvertraege', 'steuer'],
  },
];
