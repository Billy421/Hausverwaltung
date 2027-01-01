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
      'Wählen Sie das Farbschema (Hell-/Dunkelmodus), erstellen oder stellen Sie vollständige ZIP-Backups (inkl. automatischem Sicherheitsbackup vor jeder Wiederherstellung) wieder her und richten Sie bei Bedarf einen lokalen Passwortschutz ein.',
    primaryRoute: '/einstellungen',
    routePatterns: ['/einstellungen'],
    coveredFiles: [
      'pages/SettingsBackupPage.tsx',
      'components/AuthGate.tsx',
      'components/settings/AiVisionSettingsCard.tsx',
    ],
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
      'verschlüsselung',
      'aes-256',
      'dsgvo',
      'datenschutz',
      '7-zip',
      'wiederherstellung',
      'restore',
      'sicherheitsbackup',
      'pre-restore',
      'einspielen',
      'zurücksetzen',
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
      'android',
      'hv mobil',
      'mobile app',
      'ota',
      'live-update',
      'lan',
      'vpn',
      'home assistant',
      'raspberry pi',
      'docker',
      'ki',
      'vision',
      'gemini',
      'openai',
      'ollama',
      'zählerfoto',
      'api-schlüssel',
    ],
    lastUpdated: '2027-01-01',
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
          'Ein Klick auf „ZIP-Backup herunterladen“ erzeugt ein vollständiges ZIP-Archiv mit einem konsistenten SQLite-Snapshot (VACUUM INTO), allen hochgeladenen Dateien aus data/documents/ sowie einer manifest.json-Prüfdatei.',
          'Optional können Sie das ZIP-Archiv direkt mit einem Passwort (mindestens 8 Zeichen) nach dem Standard WinZip AES-256 (AE-2) verschlüsseln. Ein verlorenes Passwort kann nicht wiederhergestellt werden.',
          'Sensible Zugangsdaten (das aktive Session-Secret, gespeicherte Google-OAuth-Secrets/Tokens sowie der KI-API-Schlüssel) werden aus Sicherheitsgründen nicht im ZIP-Backup gespeichert. Nach einer Wiederherstellung melden Sie sich ggf. erneut mit Ihrem Passwort an und hinterlegen OAuth- bzw. KI-Schlüssel neu.',
        ],
        warning:
          'Das Backup enthält personenbezogene Daten (Namen, Kontakte, IBANs, Kontoauszüge, Verträge und Belege). Aktivieren Sie bei der Speicherung auf USB-Stick, NAS oder in einer Cloud (z. B. OneDrive, Google Drive, Dropbox) unbedingt die AES-256-Verschlüsselung.',
        tip: 'Sichern Sie das ZIP-Backup regelmäßig an einem zweiten Ort (z. B. USB-Stick, NAS oder externer Festplatte) – besonders nach Monatsabschlüssen, Nebenkostenabrechnungen und vor Updates.',
      },
      {
        id: 'wiederherstellung',
        heading: 'Backup wiederherstellen & Sicherheitsbackups',
        paragraphs: [
          'Im Abschnitt „Backup wiederherstellen“ können Sie ein unverschlüsseltes oder mit WinZip AES-256 verschlüsseltes Hausverwaltungs-ZIP direkt im laufenden Betrieb einspielen.',
          'Bevor die aktuelle Datenbank und das Belegarchiv ersetzt werden, erstellt die Anwendung automatisch ein vollständiges Sicherheitsbackup des bisherigen Stands unter data/pre-restore-backups/. Schlägt dieses Sicherheitsbackup fehl, wird die Wiederherstellung abgebrochen.',
        ],
        steps: [
          'Unter „Backup wiederherstellen“ die gewünschte .zip-Backup-Datei auswählen und auf „Backup prüfen“ klicken.',
          'Ist das Archiv verschlüsselt, das Backup-Passwort eingeben und auf „Entschlüsseln & prüfen“ klicken.',
          'Die angezeigte Vorschau (Objektname, Erstellungsdatum, Anzahl Einheiten, Mieter, Verträge, Ausgaben, Belege und etwaige Warnungen) kontrollieren.',
          'Auf „Wiederherstellung starten…“ klicken und im Bestätigungsdialog „Jetzt sichern & wiederherstellen“ bestätigen.',
        ],
        bullets: [
          {
            label: 'Automatische Sicherheitsbackups',
            text: 'Alle vor einer Wiederherstellung angelegten Sicherungen erscheinen darunter mit Zeitstempel und Dateigröße. Sie können sie dort herunterladen, erneut wiederherstellen (wobei wiederum zuerst ein neues Sicherheitsbackup entsteht) oder dauerhaft löschen.',
          },
          {
            label: 'Passwortschutz im Backup',
            text: 'War im wiederhergestellten Backup ein Passwortschutz aktiviert, müssen Sie sich nach Abschluss mit dem Passwort aus diesem Backup neu anmelden.',
          },
          {
            label: 'Manuelle Notfall-Wiederherstellung',
            text: 'Falls der Server nicht mehr startet, kann das ZIP-Archiv auch offline entpackt werden (bei AES-256 unter Windows z. B. mit 7-Zip). Kopieren Sie hausverwaltung.db nach data/hausverwaltung.db und den Ordner documents/ nach data/documents/.',
          },
        ],
        tip: 'Löschen Sie alte Sicherheitsbackups erst, wenn Sie geprüft haben, dass der wiederhergestellte Stand vollständig und korrekt ist.',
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
      {
        id: 'ki-zaehlererkennung',
        heading: 'KI-Zählererkennung (Fotos)',
        paragraphs: [
          'Unter „KI-Zählererkennung (Fotos)“ legen Sie fest, welcher KI-Anbieter für das automatische Auslesen von Zählernummern und Zählerständen auf Fotos genutzt wird. Die Einstellung gilt sowohl für die Web-App als auch für die Android-App „HV Mobil“.',
        ],
        bullets: [
          {
            label: 'Google Gemini & OpenAI (Cloud)',
            text: 'Bieten die höchste Erkennungsgenauigkeit, besonders bei mehreren Zählern auf einem Foto, Spiegelungen oder roten Nachkommastellen. Erfordern einen eigenen API-Schlüssel des gewählten Anbieters.',
          },
          {
            label: 'Lokal / OpenAI-kompatibel (z. B. Ollama, LM Studio)',
            text: 'Für 100 % lokalen Betrieb im eigenen Netzwerk ohne Cloud-Übertragung. Tragen Sie die Basis-URL (z. B. http://127.0.0.1:11434/v1) und ein bildfähiges Vision-Modell ein.',
          },
          {
            label: 'Datenschutz & Sicherheit',
            text: 'Es werden ausschließlich die Zählerfotos und anonyme Zähler-Metadaten (Zählernummer, Art, Einheit, Standort, letzter Stand) gesendet – niemals Mieter-, Adress- oder Vertragsdaten. Gespeicherte API-Schlüssel werden nicht in ZIP-Backups exportiert.',
          },
          {
            label: 'Modelle live laden & Verbindung testen',
            text: 'Über „Verfügbare Modelle laden“ ruft die App direkt die aktuell freigeschalteten Modelle Ihres Anbieters (bzw. lokalen Servers) ab. Nach dem Speichern prüft „Verbindung testen“, ob Endpunkt, API-Schlüssel und Modell erreichbar sind.',
          },
        ],
      },
      {
        id: 'mobiler-zugriff',
        heading: 'Mobiler Zugriff (Android-App „HV Mobil“)',
        paragraphs: [
          'Im Abschnitt „Mobiler Zugriff (Android-App)“ sehen Sie die erkannten LAN- und VPN-Adressen dieses Rechners (z. B. Heimnetz-IP oder Tailscale-Adresse) für die Einrichtung von HV Mobil.',
          'Starten Sie den Server bei Bedarf über start-lan.bat (HOST=0.0.0.0), damit das Smartphone über WLAN oder VPN (z. B. Tailscale, WireGuard, Fritz!Box-VPN) zugreifen kann. Die mobile App authentifiziert sich über ein separates Bearer-Token, sodass ein Abmelden am Smartphone die Desktop-Sitzung nicht beendet.',
          'Darunter wird der Status des selbst gehosteten Live-Update-Pakets (OTA) angezeigt. Bei Betrieb auf dem PC stellt der Server nach npm.cmd run build:mobile (oder npm.cmd run build) das neue Web-Bundle automatisch ohne Neustart bereit. Bei Betrieb als Home Assistant Add-on (Option A über GitHub/GHCR) wird das aktuelle OTA-Bundle bei jedem Update automatisch mitgeliefert. HV Mobil erkennt es im Heimnetz/VPN und installiert es mit einem Tippen – ohne neue APK.',
          'Für den dauerhaften 24/7-Betrieb ohne eingeschalteten PC läuft der Server als Home Assistant Add-on (z. B. auf einem Raspberry Pi mit 64-Bit-HAOS) oder per Docker. Über das GitHub/GHCR-Repository erfolgen Server-Updates automatisch bzw. per 1-Klick in Home Assistant; native Android-App-Updates werden parallel als signierte GitHub-Releases bereitgestellt (z. B. für Obtainium). Datenbank und Belege liegen persistent unter /data und werden automatisch in Home-Assistant-Backups aufgenommen. Bestehende Daten übertragen Sie bequem über ZIP-Backup und „Backup wiederherstellen“.',
        ],
        tip: 'Aktivieren Sie vor der Freigabe im Heimnetz oder VPN unbedingt den Passwortschutz.',
      },
    ],
    relatedTopicIds: ['schnellstart', 'ausgaben', 'zaehler'],
  },
];
