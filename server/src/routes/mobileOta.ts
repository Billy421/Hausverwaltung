import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MobileOtaManifest } from '@hausverwaltung/shared';
import type { FastifyInstance } from 'fastify';
import { getSeaAssetBuffer, isSeaRuntime } from '../sea.js';

const OTA_DOWNLOAD_PATH = '/api/mobile/ota/bundle.zip';
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

function resolveDefaultMobileOtaDir(): string {
  const configured = process.env.MOBILE_OTA_DIR?.trim();
  if (configured) {
    return configured;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../mobile/ota-dist');
}

function emptyManifest(): MobileOtaManifest {
  return {
    available: false,
    version: '',
    sha256: '',
    sizeBytes: 0,
    builtAt: '',
    downloadPath: OTA_DOWNLOAD_PATH,
  };
}

interface ParsedRawManifest {
  version: string;
  sha256: string;
  sizeBytes: number;
  builtAt: string;
}

function parseRawManifest(rawJson: string): ParsedRawManifest | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const version = typeof parsed.version === 'string' ? parsed.version.trim() : '';
    const sha256 = typeof parsed.sha256 === 'string' ? parsed.sha256.trim().toLowerCase() : '';
    const sizeBytes =
      typeof parsed.sizeBytes === 'number' && Number.isFinite(parsed.sizeBytes) && parsed.sizeBytes > 0
        ? Math.floor(parsed.sizeBytes)
        : 0;
    const builtAt = typeof parsed.builtAt === 'string' ? parsed.builtAt.trim() : '';

    if (!version || !SHA256_HEX_REGEX.test(sha256)) {
      return null;
    }

    return { version, sha256, sizeBytes, builtAt };
  } catch {
    return null;
  }
}

function loadOtaPackage(
  mobileOtaDir: string,
  includeBundle: boolean
): { manifest: MobileOtaManifest; bundle: Buffer | null } {
  try {
    if (isSeaRuntime()) {
      const manifestBuf = getSeaAssetBuffer('mobile-ota/manifest.json');
      const parsed = parseRawManifest(manifestBuf.toString('utf-8'));
      if (!parsed) return { manifest: emptyManifest(), bundle: null };

      const bundleBuf = getSeaAssetBuffer('mobile-ota/bundle.zip');
      if (!bundleBuf || bundleBuf.length === 0) {
        return { manifest: emptyManifest(), bundle: null };
      }

      return {
        manifest: {
          available: true,
          version: parsed.version,
          sha256: parsed.sha256,
          sizeBytes: parsed.sizeBytes || bundleBuf.length,
          builtAt: parsed.builtAt,
          downloadPath: OTA_DOWNLOAD_PATH,
        },
        bundle: includeBundle ? bundleBuf : null,
      };
    }

    const manifestPath = path.join(mobileOtaDir, 'manifest.json');
    const bundlePath = path.join(mobileOtaDir, 'bundle.zip');
    if (!fs.existsSync(manifestPath) || !fs.existsSync(bundlePath)) {
      return { manifest: emptyManifest(), bundle: null };
    }

    const parsed = parseRawManifest(fs.readFileSync(manifestPath, 'utf-8'));
    if (!parsed) return { manifest: emptyManifest(), bundle: null };

    const stat = fs.statSync(bundlePath);
    if (!stat.isFile() || stat.size === 0) {
      return { manifest: emptyManifest(), bundle: null };
    }

    const bundle = includeBundle ? fs.readFileSync(bundlePath) : null;
    return {
      manifest: {
        available: true,
        version: parsed.version,
        sha256: parsed.sha256,
        sizeBytes: bundle ? bundle.length : parsed.sizeBytes || stat.size,
        builtAt: parsed.builtAt,
        downloadPath: OTA_DOWNLOAD_PATH,
      },
      bundle,
    };
  } catch {
    return { manifest: emptyManifest(), bundle: null };
  }
}

export function registerMobileOtaRoutes(app: FastifyInstance, mobileOtaDir?: string): void {
  const resolvedDir = mobileOtaDir ?? resolveDefaultMobileOtaDir();

  app.get('/api/mobile/ota/manifest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { manifest } = loadOtaPackage(resolvedDir, false);
    return manifest;
  });

  app.get(OTA_DOWNLOAD_PATH, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { manifest, bundle } = loadOtaPackage(resolvedDir, true);
    if (!manifest.available || !bundle) {
      return reply.status(404).send({ error: 'Kein Mobile-Update-Paket verfügbar.' });
    }

    const safeVersion = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '_');
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename="hv-mobil-${safeVersion}.zip"`);
    reply.header('X-Content-SHA256', manifest.sha256);
    return reply.send(bundle);
  });
}
