import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import {
  authChangePasswordSchema,
  authDisableSchema,
  authLoginSchema,
  authLogoutSchema,
  authSetupSchema,
} from '@hausverwaltung/shared';
import {
  buildClearCookieHeader,
  buildSessionCookieHeader,
  changePassword,
  disablePassword,
  getAuthStatus,
  isAuthEnabled,
  isRequestAuthenticated,
  loginWithPassword,
  MOBILE_SESSION_TTL_SECONDS,
  revokeAllSessions,
  setupPassword,
} from '../services/authService.js';

function isHttpsRequest(request: FastifyRequest): boolean {
  const forwarded = request.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return request.protocol === 'https' || proto === 'https';
}

export function registerAuthRoutes(app: FastifyInstance, db: DatabaseSync): void {
  app.get('/api/auth/status', async (request) => {
    return getAuthStatus(db, request.headers.cookie, request.headers.authorization);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const input = authLoginSchema.parse(request.body);
    const wantsBearer =
      input.returnToken === true ||
      input.mobileSession === true ||
      String(request.headers['x-auth-mode'] ?? '').toLowerCase() === 'bearer';
    const ttlSeconds = wantsBearer ? MOBILE_SESSION_TTL_SECONDS : undefined;
    const { token } = await loginWithPassword(
      db,
      input.password,
      request.ip || 'global',
      ttlSeconds
    );
    return reply
      .header('Set-Cookie', buildSessionCookieHeader(token, isHttpsRequest(request)))
      .send(
        wantsBearer
          ? { enabled: true, authenticated: true, token }
          : { enabled: true, authenticated: true }
      );
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const query = (request.query as { scope?: string } | undefined) ?? {};
    const parsedBody = authLogoutSchema.safeParse(request.body);
    const scope = parsedBody.success && parsedBody.data?.scope
      ? parsedBody.data.scope
      : query.scope === 'device'
        ? 'device'
        : 'all';

    if (
      scope !== 'device' &&
      isAuthEnabled(db) &&
      isRequestAuthenticated(db, request.headers.cookie, request.headers.authorization)
    ) {
      revokeAllSessions(db);
    }
    return reply
      .header('Set-Cookie', buildClearCookieHeader(isHttpsRequest(request)))
      .send({ ok: true });
  });

  app.post('/api/auth/setup', async (request, reply) => {
    const input = authSetupSchema.parse(request.body);
    const { token } = await setupPassword(db, input.password);
    return reply
      .status(201)
      .header('Set-Cookie', buildSessionCookieHeader(token, isHttpsRequest(request)))
      .send({ enabled: true, authenticated: true });
  });

  app.post('/api/auth/change-password', async (request, reply) => {
    const input = authChangePasswordSchema.parse(request.body);
    const { token } = await changePassword(
      db,
      input.currentPassword,
      input.newPassword,
      request.ip || 'global'
    );
    return reply
      .header('Set-Cookie', buildSessionCookieHeader(token, isHttpsRequest(request)))
      .send({ enabled: true, authenticated: true });
  });

  app.post('/api/auth/disable', async (request, reply) => {
    const input = authDisableSchema.parse(request.body);
    await disablePassword(db, input.currentPassword, request.ip || 'global');
    return reply
      .header('Set-Cookie', buildClearCookieHeader(isHttpsRequest(request)))
      .send({ enabled: false, authenticated: true });
  });
}
