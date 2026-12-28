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

## 3. APK erzeugen & installieren

### Option A: Automatisch via GitHub Actions (empfohlen, kein Android SDK nötig)

1. Push auf GitHub oder manueller Start unter **Actions → Android APK bauen (HV Mobil) → Run workflow**.
2. Nach dem Durchlauf das Artefakt **`hv-mobil-debug-apk`** herunterladen.
3. Die enthaltene `app-debug.apk` auf das Android-Smartphone übertragen und installieren (Installation aus unbekannten Quellen für den Browser/Dateimanager erlauben).

### Option B: Lokal auf Windows bauen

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
