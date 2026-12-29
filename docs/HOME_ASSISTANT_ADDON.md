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

1. Prüfe unter **GitHub → Actions → „Home Assistant Add-on Image bauen (GHCR)“**, ob beide Jobs (`aarch64` und `amd64`) erfolgreich durchgelaufen sind.
2. Öffne auf GitHub die beiden erzeugten Pakete unter **Packages**:
   - `hausverwaltung-aarch64`
   - `hausverwaltung-amd64`
3. Falls das Repository öffentlich ist oder Home Assistant ohne Token auf die Images zugreifen soll, stelle beide Pakete unter **Package settings → Change visibility** auf **Public**.

### 2. Repository in Home Assistant hinzufügen

1. Öffne in Home Assistant **Einstellungen → Add-ons → Add-on-Store**.
2. Klicke oben rechts auf **⋮ → Repositories**.
3. Füge die Repository-URL hinzu:
   ```text
   https://github.com/Billy421/Hausverwaltung
   ```
4. Schließe den Dialog, lade den Store neu und installiere das Add-on **Hausverwaltung**.
5. Aktiviere optional **Watchdog** und **Beim Starten ausführen** und starte das Add-on.

### 3. Updates veröffentlichen

Erhöhe in `hausverwaltung/config.yaml` die `version` (z. B. von `"0.1.0"` auf `"0.1.1"`). Nach dem Push baut GitHub Actions das neue Image; anschließend erscheint in Home Assistant direkt ein Update-Hinweis.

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
