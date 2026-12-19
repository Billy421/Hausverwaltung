import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  contactCategorySchema,
  createContactSchema,
  runGoogleSyncInputSchema,
  updateContactSchema,
  updateGoogleContactsConfigSchema,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { parseCookieHeader } from '../services/authService.js';
import {
  createContact,
  deleteContact,
  getContact,
  listContacts,
  updateContact,
} from '../services/contactService.js';
import {
  clearIgnoredGoogleContacts,
  completeGoogleOAuthCallback,
  disconnectGoogleContacts,
  getGoogleContactsStatus,
  listGoogleContactGroups,
  previewGoogleContactsSync,
  startGoogleOAuth,
  syncGoogleContacts,
  updateGoogleContactsConfig,
} from '../services/googleContactsService.js';

function parseId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, 'Ungültige ID.');
  }
  return n;
}

const listQuerySchema = z.object({
  category: contactCategorySchema.optional(),
  search: z.string().optional(),
  favoritesOnly: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

const GOOGLE_OAUTH_NONCE_COOKIE = 'hv_google_oauth_nonce';

const googleAuthStartBodySchema = z
  .object({
    origin: z.string().trim().min(1).optional(),
  })
  .optional();

const googleAuthCallbackQuerySchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
});

function isHttpsRequest(request: FastifyRequest): boolean {
  const forwarded = request.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return request.protocol === 'https' || proto === 'https';
}

function buildOAuthNonceCookieHeader(nonce: string, isSecure: boolean): string {
  const secureAttr = isSecure ? '; Secure' : '';
  return `${GOOGLE_OAUTH_NONCE_COOKIE}=${encodeURIComponent(
    nonce
  )}; HttpOnly; SameSite=Lax; Path=/api/contacts/google/auth/callback; Max-Age=600${secureAttr}`;
}

function buildClearOAuthNonceCookieHeader(isSecure: boolean): string {
  const secureAttr = isSecure ? '; Secure' : '';
  return `${GOOGLE_OAUTH_NONCE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/contacts/google/auth/callback; Max-Age=0${secureAttr}`;
}

export function registerContactRoutes(app: FastifyInstance, db: DatabaseSync): void {
  // Google Kontakte Einweg-Sync (vor /api/contacts/:id registrieren)
  app.get('/api/contacts/google/status', async () => {
    return getGoogleContactsStatus(db);
  });

  app.put('/api/contacts/google/config', async (request) => {
    const body = updateGoogleContactsConfigSchema.parse(request.body);
    return updateGoogleContactsConfig(db, body);
  });

  app.post('/api/contacts/google/auth/start', async (request, reply) => {
    const body = googleAuthStartBodySchema.parse(request.body) ?? {};
    const headerOrigin =
      typeof request.headers.origin === 'string' && request.headers.origin.trim()
        ? request.headers.origin.trim()
        : null;
    const protocol = isHttpsRequest(request) ? 'https' : 'http';
    const hostOrigin = request.headers.host
      ? `${protocol}://${request.headers.host}`
      : 'http://localhost:3000';
    const origin = body.origin ?? headerOrigin ?? hostOrigin;
    const browserNonce = crypto.randomBytes(24).toString('base64url');
    const result = startGoogleOAuth(db, origin, { browserNonce });
    return reply
      .header('Set-Cookie', buildOAuthNonceCookieHeader(browserNonce, isHttpsRequest(request)))
      .send(result);
  });

  app.get('/api/contacts/google/auth/callback', async (request, reply) => {
    const query = googleAuthCallbackQuerySchema.parse(request.query);
    const cookies = parseCookieHeader(request.headers.cookie);
    const browserNonce = cookies[GOOGLE_OAUTH_NONCE_COOKIE] ?? null;
    const clearCookie = buildClearOAuthNonceCookieHeader(isHttpsRequest(request));
    try {
      await completeGoogleOAuthCallback(db, {
        code: query.code,
        state: query.state,
        error: query.error,
        browserNonce,
      });
      return reply
        .header('Set-Cookie', clearCookie)
        .redirect('/kontakte?googleAuth=success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Google-Anmeldung fehlgeschlagen.';
      return reply
        .header('Set-Cookie', clearCookie)
        .redirect(`/kontakte?googleAuth=error&message=${encodeURIComponent(message)}`);
    }
  });

  app.post('/api/contacts/google/disconnect', async (_request, reply) => {
    disconnectGoogleContacts(db);
    return reply.status(200).send(getGoogleContactsStatus(db));
  });

  app.get('/api/contacts/google/labels', async () => {
    return listGoogleContactGroups(db);
  });

  app.post('/api/contacts/google/preview', async () => {
    return previewGoogleContactsSync(db);
  });

  app.post('/api/contacts/google/sync', async (request) => {
    const body = request.body ? runGoogleSyncInputSchema.parse(request.body) : {};
    return syncGoogleContacts(db, {
      categoryOverrides: body.categoryOverrides,
      contactLinks: body.contactLinks,
      tenantLinks: body.tenantLinks,
      ignoreResourceNames: body.ignoreResourceNames,
      source: 'manual',
    });
  });

  app.delete('/api/contacts/google/ignored', async () => {
    clearIgnoredGoogleContacts(db);
    return getGoogleContactsStatus(db);
  });

  app.get('/api/contacts', async (request) => {
    const query = listQuerySchema.parse(request.query);
    return listContacts(db, query);
  });

  app.get('/api/contacts/:id', async (request) => {
    const { id } = request.params as { id: string };
    return getContact(db, parseId(id));
  });

  app.post('/api/contacts', async (request, reply) => {
    const body = createContactSchema.parse(request.body);
    const created = createContact(db, body);
    return reply.status(201).send(created);
  });

  app.put('/api/contacts/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = updateContactSchema.parse(request.body);
    return updateContact(db, parseId(id), body);
  });

  app.delete('/api/contacts/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    deleteContact(db, parseId(id));
    return reply.status(204).send();
  });
}
