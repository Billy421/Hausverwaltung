import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { resetAuthRateLimiter } from '../src/services/authService.js';

const TINY_JPEG_B64 = Buffer.from('fake-jpeg-data').toString('base64');

describe('Mobile API Extensions (Bearer Auth, Document Links, Health, Network Info)', () => {
  let app: FastifyInstance;
  let tempDir: string;

  beforeEach(() => {
    resetAuthRateLimiter();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-mobile-api-'));
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: path.join(tempDir, 'documents'),
      safetyBackupsDir: path.join(tempDir, 'backups'),
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns app identifier and version on /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.phase).toBe(6);
    expect(body.app).toBe('hausverwaltung');
    expect(typeof body.version).toBe('string');
  });

  it('returns structured network info on /api/system/network-info', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/system/network-info' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.host).toBe('string');
    expect(typeof body.port).toBe('number');
    expect(Array.isArray(body.urls)).toBe(true);
    expect(typeof body.isLoopbackOnly).toBe('boolean');
  });

  it('supports bearer token login, device-scoped logout, and global logout', async () => {
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { password: 'secret-password-123' },
    });
    expect(setupRes.statusCode).toBe(201);
    const desktopCookie = setupRes.headers['set-cookie'] as string;
    expect(desktopCookie).toBeTruthy();

    // Unauthenticated call rejected
    const unauth = await app.inject({ method: 'GET', url: '/api/property' });
    expect(unauth.statusCode).toBe(401);

    // Invalid bearer token rejected
    const invalidBearer = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { authorization: 'Bearer invalid.token' },
    });
    expect(invalidBearer.statusCode).toBe(401);

    // Mobile login returns bearer token
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'secret-password-123', returnToken: true },
    });
    expect(loginRes.statusCode).toBe(200);
    const loginBody = loginRes.json();
    expect(loginBody.authenticated).toBe(true);
    expect(typeof loginBody.token).toBe('string');
    const mobileToken = loginBody.token as string;

    // Access protected route via Bearer token without cookie
    const propRes = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { authorization: `Bearer ${mobileToken}` },
    });
    expect(propRes.statusCode).toBe(200);

    // Status endpoint recognizes Bearer token
    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/auth/status',
      headers: { authorization: `Bearer ${mobileToken}` },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().authenticated).toBe(true);

    // Device-scoped logout does NOT revoke desktop session
    const deviceLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { authorization: `Bearer ${mobileToken}` },
      payload: { scope: 'device' },
    });
    expect(deviceLogout.statusCode).toBe(200);

    const desktopStillValid = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: desktopCookie.split(';')[0] },
    });
    expect(desktopStillValid.statusCode).toBe(200);

    // Global logout revokes all sessions
    const globalLogout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { authorization: `Bearer ${mobileToken}` },
      payload: { scope: 'all' },
    });
    expect(globalLogout.statusCode).toBe(200);

    const desktopRevoked = await app.inject({
      method: 'GET',
      url: '/api/property',
      headers: { cookie: desktopCookie.split(';')[0] },
    });
    expect(desktopRevoked.statusCode).toBe(401);
  });

  it('links documents to meter readings and maintenance tickets with category maintenance', async () => {
    const meterRes = await app.inject({
      method: 'POST',
      url: '/api/meters',
      payload: {
        meterType: 'electricity',
        meterNumber: 'EL-1001',
        measurementUnit: 'kWh',
      },
    });
    expect(meterRes.statusCode).toBe(201);
    const meter = meterRes.json();

    const readingRes = await app.inject({
      method: 'POST',
      url: `/api/meters/${meter.id}/readings`,
      payload: {
        readingDate: '2026-12-28',
        readingValue: 1234.5,
        readingType: 'regular',
        readerName: 'Mobil Test',
      },
    });
    expect(readingRes.statusCode).toBe(201);
    const readingId = readingRes.json().readings[0].id as number;

    const meterPhotoRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Zählerfoto EL-1001',
        category: 'meter_reading',
        fileName: 'zaehler.jpg',
        mimeType: 'image/jpeg',
        contentBase64: TINY_JPEG_B64,
        documentDate: '2026-12-28',
        meterReadingId: readingId,
      },
    });
    expect(meterPhotoRes.statusCode).toBe(201);
    expect(meterPhotoRes.json().meterReadingId).toBe(readingId);

    const filteredMeterDocs = await app.inject({
      method: 'GET',
      url: `/api/documents?meterReadingId=${readingId}`,
    });
    expect(filteredMeterDocs.statusCode).toBe(200);
    expect(filteredMeterDocs.json()).toHaveLength(1);

    const ticketRes = await app.inject({
      method: 'POST',
      url: '/api/maintenance-tickets',
      payload: {
        title: 'Wasserhahn tropft',
        category: 'repair',
        priority: 'high',
        reportedDate: '2026-12-28',
      },
    });
    expect(ticketRes.statusCode).toBe(201);
    const ticketId = ticketRes.json().id as number;

    const ticketPhotoRes = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Schadensfoto Wasserhahn',
        category: 'maintenance',
        fileName: 'schaden.jpg',
        mimeType: 'image/jpeg',
        contentBase64: TINY_JPEG_B64,
        documentDate: '2026-12-28',
        maintenanceTicketId: ticketId,
      },
    });
    expect(ticketPhotoRes.statusCode).toBe(201);
    expect(ticketPhotoRes.json().maintenanceTicketId).toBe(ticketId);
    expect(ticketPhotoRes.json().maintenanceTicketTitle).toBe('Wasserhahn tropft');

    const filteredTicketDocs = await app.inject({
      method: 'GET',
      url: `/api/documents?maintenanceTicketId=${ticketId}`,
    });
    expect(filteredTicketDocs.statusCode).toBe(200);
    expect(filteredTicketDocs.json()).toHaveLength(1);

    // Invalid references fail with 404
    const badReadingDoc = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Ungültig',
        category: 'meter_reading',
        fileName: 'x.jpg',
        mimeType: 'image/jpeg',
        contentBase64: TINY_JPEG_B64,
        meterReadingId: 999999,
      },
    });
    expect(badReadingDoc.statusCode).toBe(404);

    const badTicketDoc = await app.inject({
      method: 'POST',
      url: '/api/documents',
      payload: {
        title: 'Ungültig',
        category: 'maintenance',
        fileName: 'x.jpg',
        mimeType: 'image/jpeg',
        contentBase64: TINY_JPEG_B64,
        maintenanceTicketId: 999999,
      },
    });
    expect(badTicketDoc.statusCode).toBe(404);
  });
});
