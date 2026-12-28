import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const esbuild = require(path.join(rootDir, 'node_modules', 'esbuild'));

const clientDistDir = path.join(rootDir, 'client', 'dist');
const migrationsDir = path.join(rootDir, 'server', 'src', 'db', 'migrations');
const outDir = path.join(rootDir, 'dist-exe');
const bundlePath = path.join(outDir, 'server.cjs');
const seaConfigPath = path.join(outDir, 'sea-config.json');
const exePath = path.join(outDir, 'Hausverwaltung.exe');

if (!fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  throw new Error(`Frontend-Build nicht gefunden: ${path.join(clientDistDir, 'index.html')}`);
}
if (!fs.existsSync(migrationsDir)) {
  throw new Error(`Migrationsverzeichnis nicht gefunden: ${migrationsDir}`);
}

fs.mkdirSync(outDir, { recursive: true });

const seaBundlePlugin = {
  name: 'sea-bundle-compat',
  setup(build) {
    // Force pdfkit CJS build so standard-fonts/*.cjs are statically bundled instead of createRequire(import.meta.url).
    build.onResolve({ filter: /^pdfkit$/ }, () => ({
      path: path.join(rootDir, 'node_modules', 'pdfkit', 'js', 'pdfkit.js'),
    }));

    // Force unicode-properties embedded base64 trie instead of fs.readFileSync(new URL('./data.trie', import.meta.url)).
    build.onResolve({ filter: /^#binary-trie$/ }, (args) => {
      if (args.importer.includes('unicode-properties')) {
        return {
          path: path.join(rootDir, 'node_modules', 'unicode-properties', 'binaryTrie.browser.js'),
        };
      }
      return undefined;
    });
  },
};

console.log('Bündle Server mit esbuild...');
await esbuild.build({
  entryPoints: [path.join(rootDir, 'server', 'src', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node26',
  outfile: bundlePath,
  plugins: [seaBundlePlugin],
  logLevel: 'info',
});

const assets = {};

function collectFiles(dir, prefix) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, `${prefix}/${entry.name}`);
    } else if (entry.isFile()) {
      assets[`${prefix}/${entry.name}`] = fullPath;
    }
  }
}

collectFiles(clientDistDir, 'client');

for (const file of fs.readdirSync(migrationsDir).sort()) {
  if (file.endsWith('.sql')) {
    assets[`migrations/${file}`] = path.join(migrationsDir, file);
  }
}

const mobileOtaDir = path.join(rootDir, 'mobile', 'ota-dist');
const mobileOtaManifest = path.join(mobileOtaDir, 'manifest.json');
const mobileOtaBundle = path.join(mobileOtaDir, 'bundle.zip');
if (fs.existsSync(mobileOtaManifest) && fs.existsSync(mobileOtaBundle)) {
  assets['mobile-ota/manifest.json'] = mobileOtaManifest;
  assets['mobile-ota/bundle.zip'] = mobileOtaBundle;
}

const seaConfig = {
  main: bundlePath,
  output: exePath,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  assets,
};

fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2), 'utf-8');

console.log('Erstelle Single Executable Application mit node --build-sea...');
const seaResult = spawnSync(process.execPath, ['--build-sea', seaConfigPath], {
  cwd: rootDir,
  stdio: 'inherit',
});
if (seaResult.status !== 0) {
  process.exit(seaResult.status ?? 1);
}

if (!fs.existsSync(exePath)) {
  throw new Error(`Ausführbare Datei wurde nicht erstellt: ${exePath}`);
}

const stats = fs.statSync(exePath);
const sizeMb = (stats.size / (1024 * 1024)).toFixed(1);
console.log(`Fertig: ${exePath} (${sizeMb} MB)`);
