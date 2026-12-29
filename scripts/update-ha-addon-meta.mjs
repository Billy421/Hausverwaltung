import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let addonDir = process.env.HA_ADDON_DIR?.trim() || path.join(rootDir, 'hausverwaltung');
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && i + 1 < argv.length) {
      addonDir = path.resolve(argv[++i]);
    } else if (arg.startsWith('--dir=')) {
      addonDir = path.resolve(arg.slice('--dir='.length));
    } else {
      positional.push(arg);
    }
  }

  const version = (process.env.HA_VERSION ?? positional[0] ?? '').trim();
  const commitSha = (process.env.HA_COMMIT_SHA ?? positional[1] ?? '').trim();
  const commitSubjectRaw = process.env.HA_COMMIT_SUBJECT ?? positional[2] ?? '';

  return { addonDir, version, commitSha, commitSubjectRaw };
}

function sanitizeCommitSubject(raw) {
  const cleaned = String(raw || '')
    .replace(/\[skip\s+ci\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Automatischer Build';
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getCurrentDateIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const { addonDir, version, commitSha, commitSubjectRaw } = parseArgs(process.argv.slice(2));

if (!version) {
  console.error('Fehler: Keine Ziel-Version angegeben (HA_VERSION oder erstes Argument fehlt).');
  process.exit(1);
}

const configPath = path.join(addonDir, 'config.yaml');
const changelogPath = path.join(addonDir, 'CHANGELOG.md');

if (!fs.existsSync(configPath)) {
  console.error(`Fehler: config.yaml nicht gefunden: ${configPath}`);
  process.exit(1);
}

const configRaw = fs.readFileSync(configPath, 'utf8').replace(/\r\n/g, '\n');
const versionLineRegex = /^version:\s*["']?[^\s"']+["']?$/m;

if (!versionLineRegex.test(configRaw)) {
  console.error(`Fehler: Keine "version:"-Zeile in ${configPath} gefunden.`);
  process.exit(1);
}

const nextConfig = configRaw.replace(versionLineRegex, `version: "${version}"`);
if (nextConfig !== configRaw) {
  fs.writeFileSync(configPath, nextConfig, 'utf8');
  console.log(`config.yaml aktualisiert → version: "${version}"`);
} else {
  console.log(`config.yaml ist bereits auf version: "${version}"`);
}

if (fs.existsSync(changelogPath)) {
  const changelogRaw = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
  const versionHeadingRegex = new RegExp(`^##\\s+${escapeRegExp(version)}(?:\\s|$)`, 'm');

  if (versionHeadingRegex.test(changelogRaw)) {
    console.log(`CHANGELOG.md enthält bereits einen Abschnitt für ${version}`);
  } else {
    const subject = sanitizeCommitSubject(commitSubjectRaw);
    const shaSuffix = commitSha ? ` (\`${commitSha}\`)` : '';
    const dateIso = getCurrentDateIso();
    const entryBlock = `## ${version} (${dateIso})\n\n- ${subject}${shaSuffix}`;

    const headerRegex = /^(#\s+Changelog\s*\n+)/i;
    let nextChangelog;
    if (headerRegex.test(changelogRaw)) {
      nextChangelog = changelogRaw.replace(headerRegex, `$1${entryBlock}\n\n`);
    } else {
      nextChangelog = `# Changelog\n\n${entryBlock}\n\n${changelogRaw.trimStart()}`;
    }

    fs.writeFileSync(changelogPath, nextChangelog, 'utf8');
    console.log(`CHANGELOG.md um Abschnitt "${version} (${dateIso})" ergänzt`);
  }
} else {
  const subject = sanitizeCommitSubject(commitSubjectRaw);
  const shaSuffix = commitSha ? ` (\`${commitSha}\`)` : '';
  const dateIso = getCurrentDateIso();
  const nextChangelog = `# Changelog\n\n## ${version} (${dateIso})\n\n- ${subject}${shaSuffix}\n`;
  fs.writeFileSync(changelogPath, nextChangelog, 'utf8');
  console.log(`CHANGELOG.md neu angelegt mit Abschnitt "${version} (${dateIso})"`);
}
