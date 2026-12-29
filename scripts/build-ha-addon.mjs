import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const sourceAddonDir = path.join(rootDir, 'hausverwaltung');
const outAddonDir = path.join(rootDir, 'dist-ha-addon', 'hausverwaltung');
const appOutDir = path.join(outAddonDir, 'app');

const requiredPaths = [
  { label: 'Shared-Build', fullPath: path.join(rootDir, 'shared', 'dist', 'index.js') },
  { label: 'Server-Build', fullPath: path.join(rootDir, 'server', 'dist', 'index.js') },
  { label: 'Client-Build', fullPath: path.join(rootDir, 'client', 'dist', 'index.html') },
];

for (const item of requiredPaths) {
  if (!fs.existsSync(item.fullPath)) {
    console.error(
      `Fehler: ${item.label} fehlt (${path.relative(rootDir, item.fullPath)}). Bitte zuerst "npm run build" ausführen.`
    );
    process.exit(1);
  }
}

function copyFileEnsuringLf(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const content = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(dest, content, 'utf8');
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

fs.rmSync(outAddonDir, { recursive: true, force: true });
fs.mkdirSync(outAddonDir, { recursive: true });

// 1. Add-on-Metadaten kopieren
for (const fileName of ['build.yaml', 'DOCS.md', 'CHANGELOG.md']) {
  copyFile(path.join(sourceAddonDir, fileName), path.join(outAddonDir, fileName));
}
copyDir(path.join(sourceAddonDir, 'translations'), path.join(outAddonDir, 'translations'));

// 2. Startskript strikt mit LF-Zeilenenden kopieren
copyFileEnsuringLf(
  path.join(sourceAddonDir, 'rootfs', 'usr', 'bin', 'run-hausverwaltung.sh'),
  path.join(outAddonDir, 'rootfs', 'usr', 'bin', 'run-hausverwaltung.sh')
);

// 3. config.yaml ohne image:-Zeile schreiben (damit HA lokal baut)
const rawConfig = fs.readFileSync(path.join(sourceAddonDir, 'config.yaml'), 'utf8');
const localConfig = rawConfig
  .replace(/\r\n/g, '\n')
  .split('\n')
  .filter((line) => !/^image:\s*/.test(line))
  .join('\n');
fs.writeFileSync(path.join(outAddonDir, 'config.yaml'), localConfig, 'utf8');

// 4. Vorgebaute App-Artefakte kopieren
copyFile(path.join(rootDir, 'package.json'), path.join(appOutDir, 'package.json'));
copyFile(path.join(rootDir, 'package-lock.json'), path.join(appOutDir, 'package-lock.json'));

copyFile(path.join(rootDir, 'shared', 'package.json'), path.join(appOutDir, 'shared', 'package.json'));
copyDir(path.join(rootDir, 'shared', 'dist'), path.join(appOutDir, 'shared', 'dist'));

copyFile(path.join(rootDir, 'server', 'package.json'), path.join(appOutDir, 'server', 'package.json'));
copyDir(path.join(rootDir, 'server', 'dist'), path.join(appOutDir, 'server', 'dist'));

copyFile(path.join(rootDir, 'client', 'package.json'), path.join(appOutDir, 'client', 'package.json'));
copyDir(path.join(rootDir, 'client', 'dist'), path.join(appOutDir, 'client', 'dist'));

copyFile(path.join(rootDir, 'mobile', 'package.json'), path.join(appOutDir, 'mobile', 'package.json'));
const mobileOtaDist = path.join(rootDir, 'mobile', 'ota-dist');
if (fs.existsSync(mobileOtaDist)) {
  copyDir(mobileOtaDist, path.join(appOutDir, 'mobile', 'ota-dist'));
} else {
  fs.mkdirSync(path.join(appOutDir, 'mobile', 'ota-dist'), { recursive: true });
}

// 5. Schlankes Dockerfile für den lokalen Build auf dem Raspberry Pi erzeugen
const localDockerfile = `ARG BUILD_FROM=node:24-alpine
FROM \${BUILD_FROM}

RUN apk add --no-cache tzdata jq wget

WORKDIR /app

COPY app/package.json app/package-lock.json ./
COPY app/shared/package.json ./shared/
COPY app/server/package.json ./server/
COPY app/client/package.json ./client/
COPY app/mobile/package.json ./mobile/

RUN npm ci --omit=dev --workspace=@hausverwaltung/shared --workspace=@hausverwaltung/server

COPY app/shared/dist ./shared/dist
COPY app/server/dist ./server/dist
COPY app/client/dist ./client/dist
COPY app/mobile/ota-dist ./mobile/ota-dist

COPY rootfs/usr/bin/run-hausverwaltung.sh /usr/bin/run-hausverwaltung.sh
RUN sed -i 's/\\r$//' /usr/bin/run-hausverwaltung.sh && chmod a+x /usr/bin/run-hausverwaltung.sh

ENV NODE_ENV=production \\
    HOST=0.0.0.0 \\
    PORT=3000 \\
    DB_PATH=/data/hausverwaltung.db \\
    DOCUMENTS_DIR=/data/documents \\
    SAFETY_BACKUPS_DIR=/data/pre-restore-backups \\
    MOBILE_OTA_DIR=/app/mobile/ota-dist \\
    NO_BROWSER=1 \\
    NO_PAUSE=1 \\
    TZ=Europe/Berlin

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \\
  CMD wget -q -O /dev/null http://127.0.0.1:\${PORT:-3000}/api/health || exit 1

CMD ["/usr/bin/run-hausverwaltung.sh"]
`;
fs.writeFileSync(path.join(outAddonDir, 'Dockerfile'), localDockerfile, 'utf8');

console.log('');
console.log('✓ Lokales Home Assistant Add-on erstellt unter: dist-ha-addon/hausverwaltung/');
console.log('');
console.log('Nächste Schritte auf dem Raspberry Pi (Home Assistant OS):');
console.log('  1. Ordner "dist-ha-addon/hausverwaltung" nach "/addons/hausverwaltung" kopieren');
console.log('     (z. B. per Samba nach \\\\homeassistant\\addons\\hausverwaltung oder per SSH/SCP).');
console.log('  2. In Home Assistant: Einstellungen → Add-ons → Add-on-Store → ⋮ → Nach Updates suchen.');
console.log('  3. Unter "Lokale Add-ons" das Add-on "Hausverwaltung" installieren und starten.');
console.log('  4. Web-UI öffnen (Port 3000) und Passwortschutz unter Einstellungen aktivieren.');
console.log('');
