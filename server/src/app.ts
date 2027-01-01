import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import {
  openDatabase,
  resolveDefaultDbPath,
  resolveDefaultDocumentsDir,
  resolveDefaultSafetyBackupsDir,
} from './db/connection.js';
import { runMigrations } from './db/migrations.js';
import { AppError } from './errors.js';
import { registerAiVisionRoutes } from './routes/aiVision.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerCalendarRoutes } from './routes/calendar.js';
import { registerContactRoutes } from './routes/contacts.js';
import { registerCostCategoryRoutes } from './routes/costCategories.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerDepositRoutes } from './routes/deposits.js';
import { registerDocumentRoutes } from './routes/documents.js';
import { registerDunningRoutes } from './routes/dunning.js';
import { registerExpenseRoutes } from './routes/expenses.js';
import { registerHandoverProtocolRoutes } from './routes/handoverProtocols.js';
import { registerLeaseRoutes } from './routes/leases.js';
import { registerLetterRoutes } from './routes/letters.js';
import { registerMaintenanceRoutes } from './routes/maintenance.js';
import { registerMeterRoutes } from './routes/meters.js';
import { registerMobileOtaRoutes } from './routes/mobileOta.js';
import { registerPaymentRoutes } from './routes/payments.js';
import { registerPropertyRoutes } from './routes/property.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerTaxRoutes } from './routes/tax.js';
import { registerTenantRoutes } from './routes/tenants.js';
import { registerUnitRoutes } from './routes/units.js';
import { registerUtilitySettlementRoutes } from './routes/utilitySettlements.js';
import { getSeaAssetBuffer, getSeaAssetKeys, isSeaRuntime } from './sea.js';
import { isAuthEnabled, isRequestAuthenticated } from './services/authService.js';
import { startGoogleContactsAutoSync } from './services/googleContactsService.js';

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/contacts/google/auth/callback',
  '/api/mobile/ota/manifest',
  '/api/mobile/ota/bundle.zip',
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function getConfiguredCorsOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawList = [process.env.PUBLIC_ORIGIN ?? '', process.env.CORS_ORIGINS ?? '']
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const item of rawList) {
    try {
      const parsed = new URL(item);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed env entries
    }
  }
  return allowed;
}

function isAllowedCorsOrigin(origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol === 'capacitor:' && parsed.hostname === 'localhost') {
    return true;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (LOOPBACK_HOSTNAMES.has(parsed.hostname)) {
    return true;
  }
  return getConfiguredCorsOrigins().has(parsed.origin);
}

export interface BuildAppOptions {
  dbPath?: string;
  documentsDir?: string;
  safetyBackupsDir?: string;
  mobileOtaDir?: string;
  serveStatic?: boolean;
  logger?: boolean;
  enableBackgroundTasks?: boolean;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const resolvedDbPath = options.dbPath ?? resolveDefaultDbPath();
  const db = openDatabase(resolvedDbPath);
  runMigrations(db);
  const documentsDir = options.documentsDir ?? resolveDefaultDocumentsDir();
  const safetyBackupsDir =
    options.safetyBackupsDir ?? resolveDefaultSafetyBackupsDir(resolvedDbPath, documentsDir);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 35 * 1024 * 1024,
  });

  app.register(cors, {
    credentials: true,
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      cb(null, isAllowedCorsOrigin(origin));
    },
  });

  app.addHook('onRequest', async (request, reply) => {
    const pathname = request.url.split('?')[0];
    if (!pathname.startsWith('/api/') || PUBLIC_API_PATHS.has(pathname)) {
      return;
    }
    if (
      isAuthEnabled(db) &&
      !isRequestAuthenticated(db, request.headers.cookie, request.headers.authorization)
    ) {
      return reply.status(401).send({ error: 'Anmeldung erforderlich.' });
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      return reply.status(400).send({
        error: firstIssue?.message ?? 'Ungültige Eingabedaten.',
        details: error.issues,
      });
    }

    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        details: error.details,
      });
    }

    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    const errorMessage = error instanceof Error ? error.message : 'Unbekannter Fehler.';
    const message =
      statusCode >= 500 ? 'Interner Serverfehler.' : errorMessage || 'Unbekannter Fehler.';

    return reply.status(statusCode).send({ error: message });
  });

  registerSystemRoutes(app, db);
  registerMobileOtaRoutes(app, options.mobileOtaDir);
  registerPropertyRoutes(app, db);
  registerUnitRoutes(app, db);
  registerTenantRoutes(app, db);
  registerContactRoutes(app, db);
  registerLeaseRoutes(app, db, documentsDir);
  registerPaymentRoutes(app, db);
  registerDepositRoutes(app, db);
  registerDunningRoutes(app, db);
  registerCostCategoryRoutes(app, db);
  registerExpenseRoutes(app, db);
  registerDocumentRoutes(app, db, documentsDir);
  registerMeterRoutes(app, db, documentsDir);
  registerAiVisionRoutes(app, db);
  registerUtilitySettlementRoutes(app, db, documentsDir);
  registerMaintenanceRoutes(app, db);
  registerCalendarRoutes(app, db);
  registerHandoverProtocolRoutes(app, db, documentsDir);
  registerLetterRoutes(app, db, documentsDir);
  registerDashboardRoutes(app, db);
  registerAuthRoutes(app, db);
  registerTaxRoutes(app, db, documentsDir);
  registerBackupRoutes(app, db, resolvedDbPath, documentsDir, safetyBackupsDir);

  if (options.serveStatic) {
    if (isSeaRuntime()) {
      const seaAssets = new Map<string, { buffer: Buffer; contentType: string }>();
      for (const key of getSeaAssetKeys()) {
        if (!key.startsWith('client/')) continue;
        const urlPath = `/${key.slice('client/'.length)}`;
        seaAssets.set(urlPath, {
          buffer: getSeaAssetBuffer(key),
          contentType: getContentType(urlPath),
        });
      }

      app.setNotFoundHandler((request, reply) => {
        const pathname = request.url.split('?')[0] || '/';
        if (pathname.startsWith('/api')) {
          return reply.status(404).send({ error: 'Endpunkt nicht gefunden.' });
        }

        if (request.method === 'GET' || request.method === 'HEAD') {
          const lookupPath = pathname === '/' ? '/index.html' : pathname;
          const exactAsset = seaAssets.get(lookupPath);
          if (exactAsset) {
            reply.header('Content-Type', exactAsset.contentType);
            return reply.send(request.method === 'HEAD' ? undefined : exactAsset.buffer);
          }

          if (request.method === 'GET') {
            const indexAsset = seaAssets.get('/index.html');
            if (indexAsset) {
              reply.header('Content-Type', indexAsset.contentType);
              return reply.send(indexAsset.buffer);
            }
          }
        }

        return reply.status(404).send({ error: 'Endpunkt nicht gefunden.' });
      });
    } else {
      const clientDistDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
      if (fs.existsSync(clientDistDir)) {
        app.register(fastifyStatic, {
          root: clientDistDir,
          prefix: '/',
        });

        app.setNotFoundHandler((request, reply) => {
          if (request.method === 'GET' && !request.url.startsWith('/api')) {
            return reply.sendFile('index.html');
          }
          return reply.status(404).send({ error: 'Endpunkt nicht gefunden.' });
        });
      }
    }
  }

  const stopGoogleAutoSync = options.enableBackgroundTasks
    ? startGoogleContactsAutoSync(db)
    : null;

  app.addHook('onClose', async () => {
    stopGoogleAutoSync?.();
    db.close();
  });

  return app;
}
