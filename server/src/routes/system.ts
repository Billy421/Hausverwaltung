import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import type { NetworkInfoResponse } from '@hausverwaltung/shared';
import { seedDemoData } from '../db/seed.js';

function isPrivateOrVpnIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale / CGNAT
  return false;
}

function collectNetworkInfo(app: FastifyInstance): NetworkInfoResponse {
  const addressInfo = app.server.address();
  const port =
    addressInfo && typeof addressInfo === 'object'
      ? addressInfo.port
      : Number(process.env.PORT || 3000);
  const host =
    addressInfo && typeof addressInfo === 'object'
      ? addressInfo.address
      : process.env.HOST?.trim() || '127.0.0.1';

  const isLoopbackOnly = host === '127.0.0.1' || host === '::1' || host === 'localhost';
  const urls: string[] = [];
  const seen = new Set<string>();

  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (!isPrivateOrVpnIpv4(entry.address)) continue;
      const url = `http://${entry.address}:${port}`;
      if (!seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    }
  }

  return {
    host,
    port,
    urls,
    isLoopbackOnly,
  };
}

export function registerSystemRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/health', async () => {
    return {
      status: 'ok',
      app: 'hausverwaltung',
      version: '0.1.0',
      phase: 6,
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/api/system/network-info', async () => {
    return collectNetworkInfo(app);
  });

  app.post('/api/system/seed-demo', async (_request, reply) => {
    const result = seedDemoData(db);
    return reply.status(201).send(result);
  });
}
