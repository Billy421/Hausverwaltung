import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.html',
  '.svg',
]);

function collectFilesRecursive(dir, rootDir, out) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(fullPath, rootDir, out);
    } else if (entry.isFile()) {
      if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db') continue;
      out.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
    }
  }
}

export function computeMobileBundleVersion(rootDir) {
  const pkgPath = path.join(rootDir, 'mobile', 'package.json');
  let pkgVersion = '0.1.0';
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        pkgVersion = pkg.version.trim();
      }
    } catch {
      // Fallback to default version
    }
  }

  const relPaths = [];
  collectFilesRecursive(path.join(rootDir, 'mobile', 'src'), rootDir, relPaths);
  collectFilesRecursive(path.join(rootDir, 'shared', 'src'), rootDir, relPaths);

  for (const singleRel of [
    'mobile/index.html',
    'mobile/package.json',
    'shared/package.json',
  ]) {
    const fullPath = path.join(rootDir, singleRel);
    if (fs.existsSync(fullPath)) {
      relPaths.push(singleRel);
    }
  }

  const uniqueSorted = Array.from(new Set(relPaths)).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );

  const hash = crypto.createHash('sha256');
  for (const rel of uniqueSorted) {
    const fullPath = path.join(rootDir, rel);
    const ext = path.extname(rel).toLowerCase();
    hash.update(rel);
    hash.update('\0');
    if (TEXT_EXTENSIONS.has(ext)) {
      const text = fs.readFileSync(fullPath, 'utf-8').replace(/\r\n/g, '\n');
      hash.update(text, 'utf-8');
    } else {
      hash.update(fs.readFileSync(fullPath));
    }
    hash.update('\0');
  }

  return `${pkgVersion}-${hash.digest('hex').slice(0, 12)}`;
}
