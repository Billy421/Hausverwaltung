# Android-App „HV Mobil“

**HV Mobil** ist die mobile Begleit-App für die lokale Hausverwaltung. Sie basiert auf **Capacitor 7 + React/TypeScript** und nutzt die gemeinsamen Schemas, Validierungen und Formatierungen aus `@hausverwaltung/shared`.

## 1. Funktionsumfang

| Bereich | Funktionen | Offline-Unterstützung |
|---|---|---|
| **Übersicht** | Kennzahlen (Einheiten, offene Tickets), Schnellaktionen, Termine der nächsten 14 Tage, Sync-Status | Lesecache + Terminabschluss in Queue |
| **Zähler** | Gruppierung nach Haus/Einheit, Filter nach Zählerart, Vorwert- & Plausibilitätswarnung, Zählerfoto per Kamera/Galerie | Vollständig offline nutzbar (Queue inkl. Foto) |
| **Belege** | Beleg fotografieren oder PDF/XML wählen (auch über das Android Teilen-Menü), automatische Beleg-Erkennung für Text-PDF/ZUGFeRD/XRechnung (online), Cent-genaue Ausgabe | Ausgabe + komprimierter Anhang in Queue |
| **Tickets** | Reparatur-Tickets filtern, anlegen (mit mehreren Schadensfotos), Status wechseln, Handwerker direkt anrufen/mailen; Termine verwalten | Neue Tickets, Fotos, Statuswechsel & Termine in Queue |
| **Objekt** | Nachschlagewerk für Kontakte/Handwerker (Favoriten, 1-Tap-Anruf/E-Mail), Einheiten und Mieter | Vollständiger Lesecache |

> **Hinweis zur Beleg-Erkennung bei Papierfotos:** Die serverseitige Beleg-Erkennung liest Text-PDFs sowie ZUGFeRD-/XRechnung-XML automatisch aus, enthält jedoch noch kein Bild-OCR. Abfotografierte Papierbelege werden komprimiert hochgeladen und können kurz manuell ergänzt werden.

## 2. Server für LAN / VPN erreichbar machen

Standardmäßig startet der Hausverwaltung-Server nur auf `127.0.0.1` (nur auf dem PC selbst erreichbar).

1. **Passwortschutz aktivieren:** Öffnen Sie im Desktop-Browser **Backup & Sicherheit** und aktivieren Sie den Passwortschutz, bevor Sie den Server im Heimnetz/VPN freigeben.
2. **Server im LAN/VPN starten:** Starten Sie die Anwendung über `start-lan.bat` (setzt `HOST=0.0.0.0` und `PORT=3000`).
3. **Adresse in der App eintragen:** Unter **Backup & Sicherheit → Mobiler Zugriff (Android-App)** werden die erkannten LAN-/VPN-Adressen (z. B. `http://192.168.178.50:3000` oder Tailscale-IP `http://100.x.y.z:3000`) angezeigt.
4. **Zugriff von unterwegs:** Empfohlen wird ein privates VPN (**Tailscale**, **WireGuard** oder **Fritz!Box-VPN**) statt einer direkten Portfreigabe ins Internet.

> **Sicherheitshinweis (`network_security_config.xml`):** Da Androids Network Security Config keine privaten CIDR-Bereiche wie `192.168.0.0/16` oder `100.64.0.0/10` als Muster unterstützt, erlaubt `HV Mobil` HTTP-Verbindungen (`cleartextTrafficPermitted="true"`), damit lokale LAN-/VPN-IPs funktionieren. Nutzen Sie unverschlüsseltes HTTP ausschließlich im vertrauenswürdigen Heimnetz oder über ein verschlüsseltes VPN (WireGuard/Tailscale).

## 3. Updates & APK erzeugen

### Option A: Self-Hosted Live-Updates (OTA) über den eigenen Server (Alltag)

Für Änderungen an der Benutzeroberfläche (`mobile/src`, `shared`) ist **keine neue APK** nötig:

1. Auf dem PC bauen:
   ```powershell
   npm.cmd run build:mobile
   # oder komplett:
   npm.cmd run build
   ```
   Dadurch entstehen automatisch `mobile/ota-dist/bundle.zip` und `mobile/ota-dist/manifest.json` (außerhalb von `mobile/dist/`, sodass sie nicht in der APK landen).
2. Der laufende Hausverwaltung-Server liefert das Paket sofort unter `/api/mobile/ota/manifest` und `/api/mobile/ota/bundle.zip` aus – **ohne Server-Neustart**.
3. **HV Mobil** prüft im Heimnetz/VPN automatisch beim Start (sowie manuell unter **Einstellungen → App-Version & Live-Updates**) auf neue Versionen und installiert sie mit einem Tippen inklusive SHA-256-Prüfung und automatischem Rollback.

> **Wann ist doch eine neue APK nötig?** Nur bei nativen Änderungen (Java-Code, neue Capacitor-Plugins oder `AndroidManifest.xml`).
>
> **Hinweis für Home Assistant Add-on (Option A via GitHub/GHCR):** Bei jedem Push auf `main` baut GitHub Actions das neue OTA-Bundle automatisch in das neue Add-on-Image mit ein. Für den Raspberry Pi ist dann kein lokales `npm.cmd run build:mobile` mehr nötig.

### Option B: Automatische Release-APKs via GitHub Actions & Obtainium (empfohlen)

Der Workflow `.github/workflows/android-apk.yml` zählt `versionCode` automatisch über `github.run_number` hoch und veröffentlicht die fertige APK direkt als **GitHub Release** (`mobile-v0.1.<nr>`).

#### Einmalig: Festen Release-Keystore anlegen (damit Drüberinstallieren ohne Datenverlust klappt)

```powershell
keytool -genkeypair -v -keystore hv-mobil-release.keystore -alias hv-mobil -keyalg RSA -keysize 2048 -validity 10000
[Convert]::ToBase64String([IO.File]::ReadAllBytes("hv-mobil-release.keystore")) | Set-Clipboard
```

> **Wichtig:** Die Datei `hv-mobil-release.keystore` sicher extern aufbewahren (nicht ins Git-Repository einchecken!).

Hinterlegen Sie anschließend im GitHub-Repository unter **Settings → Secrets and variables → Actions** folgende Secrets:

| Secret | Inhalt |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Base64-String aus der Zwischenablage |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore-Passwort |
| `ANDROID_KEY_ALIAS` | `hv-mobil` |
| `ANDROID_KEY_PASSWORD` | Key-Passwort |

Solange diese Secrets noch nicht gesetzt sind, baut der Workflow automatisch eine Debug-APK (`hv-mobil-debug.apk`) als Fallback.

#### Automatische APK-Updates mit Obtainium

1. Die kostenlose Open-Source-App **Obtainium** auf Android installieren.
2. GitHub-Repository-URL hinzufügen (bei öffentlichem Repository ist kein GitHub-Token nötig; bei privatem Repo ein Token mit Lesezugriff hinterlegen).
3. Obtainium erkennt neue `mobile-v*`-Releases und aktualisiert **HV Mobil** mit einem Tippen.

### Option C: Lokal auf Windows bauen

Voraussetzungen:
- **JDK 21** (`JAVA_HOME` gesetzt)
- **Android SDK** (`ANDROID_HOME` gesetzt, z. B. über Android Studio)

Befehle im Projektverzeichnis:

```powershell
npm.cmd run build -w shared
npm.cmd run build -w mobile
Set-Location mobile
npx.cmd cap sync android
Set-Location android
.\gradlew.bat assembleDebug
```

Die fertige APK liegt anschließend unter:
`mobile/android/app/build/outputs/apk/debug/app-debug.apk`

## 4. Lokale Entwicklung & Tests (ohne Android SDK)

```powershell
# Mobile Web-App im Browser starten (Proxy zu http://127.0.0.1:3000)
npm.cmd run dev:mobile

# Unit- & Komponententests ausführen
npm.cmd run test:mobile

# Produktions-Build
npm.cmd run build:mobile
```

## 5. Authentifizierung & Offline-Queue

- Die Android-App verwendet ein **Bearer-Token** (30 Tage gültig, `Authorization: Bearer <token>`), das unabhängig von Desktop-Browser-Cookies arbeitet.
- **„Auf diesem Gerät abmelden“** (`scope: 'device'`) entfernt nur die lokale Anmeldung auf dem Smartphone, ohne den Desktop-Browser abzumelden.
- Bei Verbindungsverlust (z. B. im Heizungskeller) werden Zählerstände, Fotos, Ausgaben, Ticket-Änderungen und Termine sicher in **IndexedDB** gespeichert und bei Netzrückkehr automatisch in FIFO-Reihenfolge synchronisiert.
