# Home Assistant OS Add-on (Raspberry Pi & amd64)

Der **Hausverwaltung-Server** lässt sich dauerhaft als **Home Assistant Add-on** betreiben. Sämtliche Daten (SQLite-Datenbank, hochgeladene Belege, PDFs und Sicherheitsbackups) liegen persistent in `/data` und werden automatisch in normale Home-Assistant-Backups aufgenommen.

## Voraussetzungen

- **Home Assistant OS (64-Bit)**:
  - Raspberry Pi 4 oder 5 (`aarch64` – Standard bei aktuellen HAOS-Images)
  - oder Mini-PC / VM (`amd64`)
- **Speicher:** Funktioniert auch auf SD-Karte; für den langfristigen Dauerbetrieb wird eine SSD empfohlen.
- **Hinweis zur Datensicherheit:** Das Add-on nutzt `backup: cold`, sodass Home Assistant den Server bei einem HA-Backup kurz sauber beendet (SQLite-WAL wird dabei vollständig geflusht).

---

## Option A: Installation über GitHub Add-on-Repository & GHCR (empfohlen)

Bei dieser Methode baut GitHub Actions automatisch fertige Container-Images für `aarch64` (Raspberry Pi) und `amd64` und veröffentlicht sie in der GitHub Container Registry (GHCR). Dein Raspberry Pi muss nichts selbst kompilieren und erhält Updates bequem per 1-Klick in Home Assistant.

> **Hinweis zu privaten Repositories:** Home Assistant klont Add-on-Repositories ohne Anmeldung. Sowohl das GitHub-Repository als auch die beiden GHCR-Pakete müssen für den anonymen Abruf **Public** sein – andernfalls nutze **Option B (lokales Add-on)**.

### 1. Einmalig nach dem ersten Push auf GitHub

1. Prüfe unter **GitHub → Actions → „Home Assistant Add-on Image bauen (GHCR)“**, ob beide Build-Jobs (`aarch64` und `amd64`) sowie `publish-config` erfolgreich durchgelaufen sind.
2. Stelle die beiden erzeugten Container-Pakete unter **Package settings → Change visibility** auf **Public** (damit Home Assistant sie ohne Token abrufen kann):
   - `hausverwaltung-aarch64`: <https://github.com/users/Billy421/packages/container/hausverwaltung-aarch64/settings>
   - `hausverwaltung-amd64`: <https://github.com/users/Billy421/packages/container/hausverwaltung-amd64/settings>
3. Stelle sicher, dass auch das GitHub-Repository `Billy421/Hausverwaltung` auf **Public** steht, damit Home Assistant das Add-on-Repository klonen und **Obtainium** Releases ohne Token verfolgen kann.

### 2. Repository in Home Assistant hinzufügen

1. Öffne in Home Assistant **Einstellungen → Add-ons → Add-on-Store**.
2. Klicke oben rechts auf **⋮ → Repositories**.
3. Füge die Repository-URL hinzu:
   ```text
   https://github.com/Billy421/Hausverwaltung
   ```
4. Schließe den Dialog, lade den Store neu und installiere das Add-on **Hausverwaltung**.
5. Aktiviere optional **Watchdog** und **Beim Starten ausführen** und starte das Add-on.

### 3. Updates veröffentlichen (vollautomatisch)

Bei jedem `git push` auf `main` erledigt GitHub Actions (`.github/workflows/ha-addon.yml`) automatisch alle Schritte:

1. Berechnet die neue Add-on-Version automatisch als `0.1.<Build-Nr>` (analog zu den Android-APK-Releases).
2. Baut die Container-Images für `aarch64` und `amd64` – inklusive des aktuellen `HV Mobil` OTA-Web-Bundles – und veröffentlicht sie in GHCR unter `0.1.<Build-Nr>` und `latest`.
3. Aktualisiert `hausverwaltung/config.yaml` und `hausverwaltung/CHANGELOG.md` automatisch mit `[skip ci]` auf die neue Version, sodass Home Assistant sofort ein Update erkennt (bzw. bei aktiviertem **Automatische Updates** selbstständig installiert).

> **Tipp für den Entwicklungs-PC:** Da der Workflow die neue Version zurück auf `main` committet, empfiehlt sich einmalig `git config pull.rebase true` (bzw. `git pull --rebase` vor dem nächsten Push).

### Umzug von Option B (Lokales Add-on) auf Option A (ohne Datenverlust)

1. Öffne im bisherigen lokalen Add-on **Einstellungen → Backup & Sicherheit** und lade ein aktuelles **ZIP-Backup** herunter.
2. **Stoppe** das lokale Add-on `local_hausverwaltung`, damit Port `3000` frei wird.
3. Füge das GitHub-Repository `https://github.com/Billy421/Hausverwaltung` im Add-on-Store hinzu, installiere das neue Add-on **Hausverwaltung**, aktiviere **Watchdog**, **Beim Starten ausführen** und **Automatische Updates**, und starte es.
4. Spiele das zuvor heruntergeladene ZIP-Backup unter **Einstellungen → Backup & Sicherheit → Backup wiederherstellen** ein und prüfe Web-UI sowie **HV Mobil**.
5. Erst nach erfolgreicher Prüfung kannst du das alte lokale Add-on deinstallieren und den Ordner `/addons/hausverwaltung` löschen.

### Alltags-Workflow nach einer Codeänderung

| Was wurde geändert? | Server (Home Assistant) | Mobile App (`HV Mobil`) |
|---|---|---|
| **Server / Web-UI** (`server/`, `client/`) | `git push` → GHCR baut automatisch → 1-Klick- oder Auto-Update in HA | Keine Aktion nötig |
| **Mobile UI / Shared** (`mobile/src/`, `shared/`) | `git push` → neues OTA-Bundle ist automatisch im Add-on-Image enthalten | Nach HA-Update meldet HV Mobil das neue **OTA-Update** (1 Tippen, ohne neue APK) |
| **Natives Android** (`mobile/android/`, neue Plugins) | `git push` → GHCR baut automatisch mit | `android-apk.yml` baut signierte Release-APK → **Obtainium** installiert sie (ohne Token bei öffentlichem Repo) |

---

## Option B: Lokales Add-on auf dem Raspberry Pi (ohne GHCR)

Ideal für den sofortigen Start oder wenn du ein privates Repository ohne öffentliche GHCR-Pakete nutzen möchtest. Der Build von Frontend, Server und Mobile-OTA passiert dabei auf deinem PC – der Pi installiert nur noch die fertigen Artefakte.

1. Auf dem PC im Projektverzeichnis ausführen:
   ```powershell
   npm.cmd run build:ha-addon
   ```
   Dadurch entsteht der fertige Ordner:
   ```text
   dist-ha-addon/hausverwaltung/
   ```
2. Kopiere diesen Ordner auf deinen Raspberry Pi nach `/addons/hausverwaltung/`:
   - **Per Samba-Share:** `\\homeassistant\addons\hausverwaltung`
   - **Oder per SSH/SCP** in `/addons/hausverwaltung`
3. Öffne in Home Assistant **Einstellungen → Add-ons → Add-on-Store → ⋮ → Nach Updates suchen**.
4. Installiere unter **Lokale Add-ons** das Add-on **Hausverwaltung** und starte es.

> **Hinweis:** Bei einem späteren Update wiederholst du einfach `npm.cmd run build:ha-addon`, ersetzt den Inhalt von `/addons/hausverwaltung/` (die Daten in `/data/` bleiben dabei unangetastet) und klickst im Add-on auf **Neu erstellen (Rebuild)**.

---

## Ersteinrichtung, Sicherheit & Daten-Umzug

1. **Web-UI öffnen:** Über den Button **„Web-UI öffnen“** im Add-on oder direkt im Browser unter `http://<homeassistant-ip>:3000`.
2. **Passwortschutz aktivieren (dringend empfohlen):** Gehe zu **Einstellungen → Backup & Sicherheit** und aktiviere den Passwortschutz, da der Server im Heimnetz auf Port `3000` erreichbar ist.
3. **Bestehende Daten vom PC umziehen:**
   - Auf dem bisherigen PC unter **Einstellungen → Backup & Sicherheit** ein **ZIP-Backup herunterladen**.
   - Auf dem Raspberry Pi unter **Einstellungen → Backup & Sicherheit → Backup wiederherstellen** dieses ZIP einspielen.

## Zugriff mit der Android-App „HV Mobil“

- Trage in **HV Mobil** als Server-Adresse `http://<homeassistant-ip>:3000` ein.
- Für den Zugriff von unterwegs wird ein privates VPN (**Tailscale**, **WireGuard** oder **Fritz!Box-VPN**) empfohlen – keine direkte Portfreigabe im Router.
- Weitere Details zur App findest du in [ANDROID_APP.md](./ANDROID_APP.md).

## Optionale Add-on-Konfiguration

| Option | Standard | Beschreibung |
|---|---|---|
| `public_origin` | `""` | Optionale Basis-URL (z. B. `https://hv.beispiel.de` für Reverse-Proxy oder Google-Kontakte-OAuth). |
| `cors_origins` | `""` | Optionale kommagetrennte Liste weiterer erlaubter CORS-Origins. |
| `timezone` | `Europe/Berlin` | IANA-Zeitzone für Datumsangaben, Logs und Backup-Zeitstempel. |

## Betrieb mit normalem Docker / Docker Compose

Das Root-`Dockerfile` lässt sich auch unabhängig von Home Assistant OS verwenden:

```bash
docker build -t hausverwaltung:local .
docker run -d \
  --name hausverwaltung \
  --restart unless-stopped \
  -p 3000:3000 \
  -v hausverwaltung-data:/data \
  -e TZ=Europe/Berlin \
  hausverwaltung:local
```
