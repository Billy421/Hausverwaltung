import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { resetAuthRateLimiter } from '../src/services/authService.js';

describe('Mobile OTA Endpoints (/api/mobile/ota/*)', () => {
  let app: FastifyInstance;
  let tempDir: string;
  let otaDir: string;

  beforeEach(() => {
    resetAuthRateLimiter();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-mobile-ota-'));
    otaDir = path.join(tempDir, 'ota-dist');
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: path.join(tempDir, 'documents'),
      safetyBackupsDir: path.join(tempDir, 'backups'),
      mobileOtaDir: otaDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns available: false and 404 when no OTA package exists', async () => {
    const manifestRes = await app.inject({
      method: 'GET',
      url: '/api/mobile/ota/manifest',
    });
    expect(manifestRes.statusCode).toBe(200);
    expect(manifestRes.headers['cache-control']).toBe('no-store');
    expect(manifestRes.json()).toEqual({
      available: false,
      version: '',
      sha256: '',
      sizeBytes: 0,
      builtAt: '',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });

    const bundleRes = await app.inject({
      method: 'GET',
      url: '/api/mobile/ota/bundle.zip',
    });
    expect(bundleRes.statusCode).toBe(404);
  });

  it('serves manifest and zip bundle with SHA-256 header when present', async () => {
    const fakeZip = Buffer.from('PK\x03\x04fake-ota-bundle-content');
    const sha256 = crypto.createHash('sha256').update(fakeZip).digest('hex');
    fs.mkdirSync(otaDir, { recursive: true });
    fs.writeFileSync(path.join(otaDir, 'bundle.zip'), fakeZip);
    fs.writeFileSync(
      path.join(otaDir, 'manifest.json'),
      JSON.stringify({
        version: '0.1.0-abc123def456',
        sha256,
        sizeBytes: fakeZip.length,
        builtAt: '2026-12-28T18:00:00.000Z',
      })
    );

    const manifestRes = await app.inject({
      method: 'GET',
      url: '/api/mobile/ota/manifest',
    });
    expect(manifestRes.statusCode).toBe(200);
    expect(manifestRes.json()).toEqual({
      available: true,
      version: '0.1.0-abc123def456',
      sha256,
      sizeBytes: fakeZip.length,
      builtAt: '2026-12-28T18:00:00.000Z',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });

    const bundleRes = await app.inject({
      method: 'GET',
      url: '/api/mobile/ota/bundle.zip',
    });
    expect(bundleRes.statusCode).toBe(200);
    expect(bundleRes.headers['cache-control']).toBe('no-store');
    expect(bundleRes.headers['content-type']).toBe('application/zip');
    expect(bundleRes.headers['x-content-sha256']).toBe(sha256);
    expect(bundleRes.rawPayload.equals(fakeZip)).toBe(true);
  });

  it('keeps OTA manifest and bundle accessible when password protection is enabled', async () => {
    const fakeZip = Buffer.from('PK\x03\x04public-ota-bundle');
    const sha256 = crypto.createHash('sha256').update(fakeZip).digest('hex');
    fs.mkdirSync(otaDir, { recursive: true });
    fs.writeFileSync(path.join(otaDir, 'bundle.zip'), fakeZip);
    fs.writeFileSync(
      path.join(otaDir, 'manifest.json'),
      JSON.stringify({
        version: '0.1.0-public123456',
        sha256,
        sizeBytes: fakeZip.length,
        builtAt: '2026-12-28T18:05:00.000Z',
      })
    );

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'secret-password-123' },
    });
    expect(setupRes.statusCode).toBe(201);

    // Protected route still requires auth
    const propRes = await app.inject({ method: 'GET', url: '/api/property' });
    expect(propRes.statusCode).toBe(401);

    // OTA routes stay accessible for native updater download
    const manifestRes = await app.inject({ method: 'GET', url: '/api/mobile/ota/manifest' });
    expect(manifestRes.statusCode).toBe(200);
    expect(manifestRes.json().available).toBe(true);

    const bundleRes = await app.inject({ method: 'GET', url: '/api/mobile/ota/bundle.zip' });
    expect(bundleRes.statusCode).toBe(200);
    expect(bundleRes.rawPayload.equals(fakeZip)).toBe(true);
  });

  it('uses MOBILE_OTA_DIR env var when mobileOtaDir option is omitted', async () => {
    const envOtaDir = path.join(tempDir, 'env-ota-dist');
    const fakeZip = Buffer.from('PK\x03\x04env-ota-bundle');
    const sha256 = crypto.createHash('sha256').update(fakeZip).digest('hex');
    fs.mkdirSync(envOtaDir, { recursive: true });
    fs.writeFileSync(path.join(envOtaDir, 'bundle.zip'), fakeZip);
    fs.writeFileSync(
      path.join(envOtaDir, 'manifest.json'),
      JSON.stringify({
        version: '0.1.0-env123456789',
        sha256,
        sizeBytes: fakeZip.length,
        builtAt: '2026-12-29T08:00:00.000Z',
      })
    );

    const previousEnv = process.env.MOBILE_OTA_DIR;
    process.env.MOBILE_OTA_DIR = envOtaDir;
    let envApp: FastifyInstance | undefined;
    try {
      envApp = buildApp({
        dbPath: ':memory:',
        documentsDir: path.join(tempDir, 'documents-env'),
        safetyBackupsDir: path.join(tempDir, 'backups-env'),
        serveStatic: false,
      });

      const manifestRes = await envApp.inject({
        method: 'GET',
        url: '/api/mobile/ota/manifest',
      });
      expect(manifestRes.statusCode).toBe(200);
      expect(manifestRes.json()).toEqual({
        available: true,
        version: '0.1.0-env123456789',
        sha256,
        sizeBytes: fakeZip.length,
        builtAt: '2026-12-29T08:00:00.000Z',
        downloadPath: '/api/mobile/ota/bundle.zip',
      });
    } finally {
      if (envApp) {
        await envApp.close();
      }
      if (previousEnv === undefined) {
        delete process.env.MOBILE_OTA_DIR;
      } else {
        process.env.MOBILE_OTA_DIR = previousEnv;
      }
    }
  });
});
