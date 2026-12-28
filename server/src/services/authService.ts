import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuthStatus } from '@hausverwaltung/shared';
import { toPlainRow, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';

const KEY_ENABLED = 'auth_enabled';
const KEY_HASH = 'auth_password_hash';
const KEY_SALT = 'auth_password_salt';
const KEY_SECRET = 'auth_session_secret';
const KEY_UPDATED_AT = 'auth_updated_at';

const SESSION_COOKIE_NAME = 'hv_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 Tage
export const MOBILE_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 Tage
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILED_ATTEMPTS = 10;

const failedAuthAttempts = new Map<string, number[]>();

function pruneAttemptTimestamps(timestamps: number[], nowMs: number): number[] {
  return timestamps.filter((ts) => nowMs - ts < AUTH_RATE_WINDOW_MS);
}

function assertAuthRateLimit(clientKey: string): void {
  const nowMs = Date.now();
  if (failedAuthAttempts.size > 500) {
    for (const [k, list] of failedAuthAttempts.entries()) {
      const pruned = pruneAttemptTimestamps(list, nowMs);
      if (pruned.length === 0) failedAuthAttempts.delete(k);
      else failedAuthAttempts.set(k, pruned);
    }
  }
  const recent = pruneAttemptTimestamps(failedAuthAttempts.get(clientKey) ?? [], nowMs);
  if (recent.length === 0) {
    failedAuthAttempts.delete(clientKey);
  } else {
    failedAuthAttempts.set(clientKey, recent);
  }
  if (recent.length >= AUTH_MAX_FAILED_ATTEMPTS) {
    throw new AppError(
      429,
      'Zu viele fehlgeschlagene Anmeldeversuche. Bitte warten Sie einige Minuten und versuchen Sie es erneut.'
    );
  }
}

function recordAuthFailure(clientKey: string): void {
  const nowMs = Date.now();
  const recent = pruneAttemptTimestamps(failedAuthAttempts.get(clientKey) ?? [], nowMs);
  recent.push(nowMs);
  failedAuthAttempts.set(clientKey, recent);
}

function clearAuthFailures(clientKey: string): void {
  failedAuthAttempts.delete(clientKey);
}

export function resetAuthRateLimiter(): void {
  failedAuthAttempts.clear();
}

interface SessionPayload {
  iat: number;
  exp: number;
  v: string;
}

function getSetting(db: DatabaseSync, key: string): string | null {
  const row = toPlainRow<{ value: string }>(
    db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key)
  );
  return row ? row.value : null;
}

function setSetting(db: DatabaseSync, key: string, value: string, now: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

function deleteSetting(db: DatabaseSync, key: string): void {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

function hashPasswordAsync(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString('hex'));
    });
  });
}

async function verifyPasswordHash(
  password: string,
  salt: string,
  expectedHashHex: string
): Promise<boolean> {
  const actualHex = await hashPasswordAsync(password, salt);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signPayload(payloadB64: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function createSessionToken(
  secret: string,
  version: string,
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    iat: nowSec,
    exp: nowSec + ttlSeconds,
    v: version,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function buildSessionCookieHeader(token: string, isSecure = false): string {
  const secureAttr = isSecure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    token
  )}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secureAttr}`;
}

export function buildClearCookieHeader(isSecure = false): string {
  const secureAttr = isSecure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureAttr}`;
}

export function revokeAllSessions(db: DatabaseSync): void {
  if (!isAuthEnabled(db)) return;
  const now = new Date().toISOString();
  const newSecret = crypto.randomBytes(32).toString('hex');
  withTransaction(db, () => {
    setSetting(db, KEY_SECRET, newSecret, now);
  });
}

export function isAuthEnabled(db: DatabaseSync): boolean {
  return getSetting(db, KEY_ENABLED) === 'true' && Boolean(getSetting(db, KEY_HASH));
}

function verifySessionToken(db: DatabaseSync, token: string | undefined | null): boolean {
  if (!token) {
    return false;
  }

  const secret = getSetting(db, KEY_SECRET);
  const version = getSetting(db, KEY_UPDATED_AT);
  if (!secret || !version) {
    return false;
  }

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) {
    return false;
  }

  const payloadB64 = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(payloadB64, secret);

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= nowSec) {
      return false;
    }
    return parsed.v === version;
  } catch {
    return false;
  }
}

export function isRequestAuthenticated(
  db: DatabaseSync,
  cookieHeader: string | undefined,
  authHeader?: string | undefined
): boolean {
  if (!isAuthEnabled(db)) {
    return true;
  }

  const cookies = parseCookieHeader(cookieHeader);
  if (verifySessionToken(db, cookies[SESSION_COOKIE_NAME])) {
    return true;
  }

  const bearerToken = extractBearerToken(authHeader);
  return verifySessionToken(db, bearerToken);
}

export function getAuthStatus(
  db: DatabaseSync,
  cookieHeader: string | undefined,
  authHeader?: string | undefined
): AuthStatus {
  const enabled = isAuthEnabled(db);
  const updatedAt = getSetting(db, KEY_UPDATED_AT);
  return {
    enabled,
    authenticated: enabled ? isRequestAuthenticated(db, cookieHeader, authHeader) : true,
    updatedAt,
  };
}

export async function setupPassword(
  db: DatabaseSync,
  password: string
): Promise<{ token: string }> {
  if (isAuthEnabled(db)) {
    throw new AppError(409, 'Passwortschutz ist bereits aktiviert.');
  }

  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPasswordAsync(password, salt);
  const secret = crypto.randomBytes(32).toString('hex');

  withTransaction(db, () => {
    setSetting(db, KEY_ENABLED, 'true', now);
    setSetting(db, KEY_SALT, salt, now);
    setSetting(db, KEY_HASH, hash, now);
    setSetting(db, KEY_SECRET, secret, now);
    setSetting(db, KEY_UPDATED_AT, now, now);
  });

  return { token: createSessionToken(secret, now) };
}

export async function loginWithPassword(
  db: DatabaseSync,
  password: string,
  clientKey = 'global',
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<{ token: string }> {
  if (!isAuthEnabled(db)) {
    throw new AppError(400, 'Passwortschutz ist nicht aktiviert.');
  }

  assertAuthRateLimit(clientKey);

  const salt = getSetting(db, KEY_SALT);
  const hash = getSetting(db, KEY_HASH);
  let secret = getSetting(db, KEY_SECRET);
  const version = getSetting(db, KEY_UPDATED_AT);

  if (!salt || !hash || !version) {
    throw new AppError(500, 'Authentifizierungskonfiguration ist unvollständig.');
  }

  if (!(await verifyPasswordHash(password, salt, hash))) {
    recordAuthFailure(clientKey);
    throw new AppError(401, 'Ungültiges Passwort.');
  }

  clearAuthFailures(clientKey);

  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    const now = new Date().toISOString();
    withTransaction(db, () => {
      setSetting(db, KEY_SECRET, secret!, now);
    });
  }

  return { token: createSessionToken(secret, version, ttlSeconds) };
}

export async function changePassword(
  db: DatabaseSync,
  currentPassword: string,
  newPassword: string,
  clientKey = 'global'
): Promise<{ token: string }> {
  if (!isAuthEnabled(db)) {
    throw new AppError(400, 'Passwortschutz ist nicht aktiviert.');
  }

  assertAuthRateLimit(clientKey);

  const salt = getSetting(db, KEY_SALT);
  const hash = getSetting(db, KEY_HASH);
  if (!salt || !hash || !(await verifyPasswordHash(currentPassword, salt, hash))) {
    recordAuthFailure(clientKey);
    throw new AppError(401, 'Aktuelles Passwort ist nicht korrekt.');
  }

  clearAuthFailures(clientKey);

  const now = new Date().toISOString();
  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = await hashPasswordAsync(newPassword, newSalt);
  const newSecret = crypto.randomBytes(32).toString('hex');

  withTransaction(db, () => {
    setSetting(db, KEY_SALT, newSalt, now);
    setSetting(db, KEY_HASH, newHash, now);
    setSetting(db, KEY_SECRET, newSecret, now);
    setSetting(db, KEY_UPDATED_AT, now, now);
  });

  return { token: createSessionToken(newSecret, now) };
}

export async function disablePassword(
  db: DatabaseSync,
  currentPassword: string,
  clientKey = 'global'
): Promise<void> {
  if (!isAuthEnabled(db)) {
    throw new AppError(400, 'Passwortschutz ist nicht aktiviert.');
  }

  assertAuthRateLimit(clientKey);

  const salt = getSetting(db, KEY_SALT);
  const hash = getSetting(db, KEY_HASH);
  if (!salt || !hash || !(await verifyPasswordHash(currentPassword, salt, hash))) {
    recordAuthFailure(clientKey);
    throw new AppError(401, 'Aktuelles Passwort ist nicht korrekt.');
  }

  clearAuthFailures(clientKey);

  const now = new Date().toISOString();
  withTransaction(db, () => {
    setSetting(db, KEY_ENABLED, 'false', now);
    setSetting(db, KEY_UPDATED_AT, now, now);
    deleteSetting(db, KEY_HASH);
    deleteSetting(db, KEY_SALT);
    deleteSetting(db, KEY_SECRET);
  });
}
