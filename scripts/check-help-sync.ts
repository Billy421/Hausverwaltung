import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELP_CATEGORIES, HELP_TOPICS } from '../client/src/help/helpContent';
import {
  findTopicForPath,
  matchesRoutePattern,
  searchHelpTopics,
} from '../client/src/help/helpUtils';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const clientSrcDir = path.join(rootDir, 'client', 'src');
const appTsxPath = path.join(clientSrcDir, 'App.tsx');
const layoutTsxPath = path.join(clientSrcDir, 'components', 'Layout.tsx');

const errors: string[] = [];
const warnings: string[] = [];

function toPosix(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const date = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === dateStr;
}

// 1. Inhaltliche Integrität prüfen
const categoryIds = new Set(HELP_CATEGORIES.map((c) => c.id));
const topicIds = new Set<string>();

for (const topic of HELP_TOPICS) {
  if (topicIds.has(topic.id)) {
    errors.push(`Doppelte Hilfethemen-ID gefunden: "${topic.id}".`);
  }
  topicIds.add(topic.id);

  if (!categoryIds.has(topic.category)) {
    errors.push(
      `Hilfethema "${topic.id}" nutzt unbekannte Kategorie "${topic.category}".`
    );
  }

  if (!topic.title.trim() || !topic.shortTitle.trim() || !topic.summary.trim()) {
    errors.push(
      `Hilfethema "${topic.id}" hat leere Pflichtfelder (title, shortTitle oder summary).`
    );
  }

  if (!isValidIsoDate(topic.lastUpdated)) {
    errors.push(
      `Hilfethema "${topic.id}" hat ein ungültiges lastUpdated-Datum: "${topic.lastUpdated}" (erwartet YYYY-MM-DD).`
    );
  }

  if (topic.keywords.length === 0) {
    errors.push(
      `Hilfethema "${topic.id}" hat keine Suchbegriffe (keywords).`
    );
  }

  if (topic.sections.length === 0) {
    errors.push(
      `Hilfethema "${topic.id}" hat keine Inhaltsabschnitte (sections).`
    );
  }

  for (const section of topic.sections) {
    const hasContent =
      Boolean(section.paragraphs?.length) ||
      Boolean(section.steps?.length) ||
      Boolean(section.bullets?.length) ||
      Boolean(section.tip) ||
      Boolean(section.warning);
    if (!hasContent) {
      errors.push(
        `Abschnitt "${section.id}" in Hilfethema "${topic.id}" enthält keinen Text.`
      );
    }
  }
}

for (const topic of HELP_TOPICS) {
  for (const relatedId of topic.relatedTopicIds ?? []) {
    if (!topicIds.has(relatedId)) {
      errors.push(
        `Hilfethema "${topic.id}" verweist auf unbekanntes verwandtes Thema "${relatedId}".`
      );
    }
  }
}

// 2. Routen-Abdeckung aus client/src/App.tsx prüfen
const appSource = fs.readFileSync(appTsxPath, 'utf-8');
const routeMatches = [...appSource.matchAll(/<Route\s+path="([^"]+)"/g)].map(
  (m) => m[1]
);
const appRoutes = routeMatches.filter(
  (route) => route !== '*' && route !== '/hilfe' && !route.startsWith('/hilfe/')
);
const appRouteSet = new Set(appRoutes);

for (const route of appRoutes) {
  const isCovered = HELP_TOPICS.some((topic) =>
    topic.routePatterns.includes(route)
  );
  if (!isCovered) {
    errors.push(
      `Route "${route}" aus client/src/App.tsx wird von keinem Hilfethema in routePatterns abgedeckt.`
    );
  }
}

for (const topic of HELP_TOPICS) {
  for (const pattern of topic.routePatterns) {
    if (!appRouteSet.has(pattern)) {
      errors.push(
        `Hilfethema "${topic.id}" referenziert veraltete/unbekannte Route "${pattern}" in routePatterns.`
      );
    }
  }
  if (topic.primaryRoute && !appRouteSet.has(topic.primaryRoute)) {
    errors.push(
      `Hilfethema "${topic.id}" referenziert veraltete/unbekannte primaryRoute "${topic.primaryRoute}".`
    );
  }
}

// 3. Navigations-Abdeckung aus client/src/components/Layout.tsx prüfen
const layoutSource = fs.readFileSync(layoutTsxPath, 'utf-8');
const navBlockMatch = /const\s+PRIMARY_NAV\s*=\s*\[([\s\S]*?)\];/.exec(layoutSource);
if (!navBlockMatch) {
  errors.push('Konnte PRIMARY_NAV in client/src/components/Layout.tsx nicht auslesen.');
} else {
  const navRoutes = [...navBlockMatch[1].matchAll(/to:\s*'([^']+)'/g)]
    .map((m) => m[1])
    .filter((r) => r !== '/hilfe');

  const primaryRoutes = new Set(
    HELP_TOPICS.map((t) => t.primaryRoute).filter((r): r is string => Boolean(r))
  );

  for (const navRoute of navRoutes) {
    if (!primaryRoutes.has(navRoute)) {
      errors.push(
        `Navigationspunkt "${navRoute}" aus PRIMARY_NAV hat kein Hilfethema mit passender primaryRoute.`
      );
    }
  }
}

// 4. Dateien-/Komponenten-Abdeckung prüfen
const pagesDir = path.join(clientSrcDir, 'pages');
const expectedFiles = new Set<string>();

for (const file of fs.readdirSync(pagesDir)) {
  if (file.endsWith('Page.tsx') && file !== 'HelpPage.tsx') {
    expectedFiles.add(`pages/${file}`);
  }
}

const componentsDir = path.join(clientSrcDir, 'components');
for (const entry of fs.readdirSync(componentsDir, { withFileTypes: true })) {
  if (entry.isDirectory() && entry.name !== 'ui' && entry.name !== 'help') {
    const subDir = path.join(componentsDir, entry.name);
    for (const file of fs.readdirSync(subDir)) {
      if (file.endsWith('.tsx')) {
        expectedFiles.add(`components/${entry.name}/${file}`);
      }
    }
  }
}

const coveredFiles = new Set<string>();
for (const topic of HELP_TOPICS) {
  for (const relPath of topic.coveredFiles) {
    coveredFiles.add(relPath);
    const fullPath = path.join(clientSrcDir, relPath);
    if (!fs.existsSync(fullPath)) {
      errors.push(
        `Hilfethema "${topic.id}" referenziert nicht existierende Datei "client/src/${relPath}".`
      );
    }
  }
}

for (const expected of expectedFiles) {
  if (!coveredFiles.has(expected)) {
    errors.push(
      `Datei "client/src/${expected}" ist keinem Hilfethema in coveredFiles zugeordnet.`
    );
  }
}

// 5. Funktionsprüfung: Kontext-Zuordnung & Suche
for (const route of appRoutes) {
  const samplePath = route.replace(/:[^/]+/g, '1');
  const matched = findTopicForPath(samplePath);
  const patternOk = matched.routePatterns.some((p) =>
    matchesRoutePattern(p, samplePath)
  );
  if (!patternOk) {
    errors.push(
      `findTopicForPath("${samplePath}") lieferte "${matched.id}", das nicht zur Route "${route}" passt.`
    );
  }
}

for (const query of ['Anlage V', 'Nebenkosten']) {
  if (searchHelpTopics(query).length === 0) {
    errors.push(`Volltextsuche nach "${query}" lieferte keine Treffer.`);
  }
}

// 6. Informativer Git-Änderungshinweis (kein Abbruch)
try {
  const gitOutput = execFileSync('git', ['status', '--porcelain'], {
    cwd: rootDir,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  const changedFiles = gitOutput
    .split(/\r?\n/)
    .map((line) => line.slice(3).trim())
    .filter(Boolean)
    .map((file) => {
      const arrowIndex = file.lastIndexOf(' -> ');
      return toPosix(arrowIndex >= 0 ? file.slice(arrowIndex + 4) : file);
    });

  const helpTouched = changedFiles.some((file) =>
    file.startsWith('client/src/help/')
  );

  if (!helpTouched) {
    const affectedTopics = new Set<string>();
    for (const file of changedFiles) {
      if (!file.startsWith('client/src/')) continue;
      const relToClientSrc = file.slice('client/src/'.length);
      for (const topic of HELP_TOPICS) {
        if (topic.coveredFiles.includes(relToClientSrc)) {
          affectedTopics.add(`${topic.id} (${topic.shortTitle})`);
        }
      }
    }

    if (affectedTopics.size > 0) {
      warnings.push(
        `Hinweis: Folgende durch die Hilfe abgedeckte Dateien wurden geändert, ohne client/src/help/ zu aktualisieren. Betroffene Themen prüfen: ${[...affectedTopics].join(', ')}.`
      );
    }
  }
} catch {
  // Git nicht verfügbar oder kein Repository – Hinweis überspringen
}

// Ergebnis ausgeben
if (warnings.length > 0) {
  for (const warning of warnings) {
    console.warn(`⚠ ${warning}`);
  }
}

if (errors.length > 0) {
  console.error('✗ Online-Hilfe ist nicht synchron mit der Anwendung:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  console.error(
    '\nBitte aktualisieren Sie die Themen unter client/src/help/topics/ (inkl. routePatterns, coveredFiles und lastUpdated).'
  );
  process.exit(1);
}

console.log(
  `✓ Online-Hilfe ist synchron (${HELP_TOPICS.length} Themen, ${appRoutes.length} Routen, ${coveredFiles.size} abgedeckte Dateien geprüft).`
);
