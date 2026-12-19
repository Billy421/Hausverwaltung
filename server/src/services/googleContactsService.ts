import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  contactCategorySchema,
  type ContactCategory,
  type GoogleContactGroup,
  type GoogleContactsConfigStatus,
  type GoogleSyncPreview,
  type GoogleSyncPreviewContactOption,
  type GoogleSyncPreviewNewContact,
  type GoogleSyncPreviewTenantOption,
  type GoogleSyncResult,
  type UpdateGoogleContactsConfigInput,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows, withTransaction } from '../db/connection.js';
import { AppError } from '../errors.js';

const KEY_CLIENT_ID = 'google_contacts_client_id';
const KEY_CLIENT_SECRET = 'google_contacts_client_secret';
const KEY_REFRESH_TOKEN = 'google_contacts_refresh_token';
const KEY_ACCESS_TOKEN = 'google_contacts_access_token';
const KEY_ACCESS_TOKEN_EXPIRES_AT = 'google_contacts_access_token_expires_at';
const KEY_ACCOUNT_EMAIL = 'google_contacts_account_email';
const KEY_GROUP_RESOURCE_NAME = 'google_contacts_group_resource_name';
const KEY_GROUP_NAME = 'google_contacts_group_name';
const KEY_DEFAULT_CATEGORY = 'google_contacts_default_category';
const KEY_AUTO_SYNC_ENABLED = 'google_contacts_auto_sync_enabled';
const KEY_AUTO_SYNC_INTERVAL_MINUTES = 'google_contacts_auto_sync_interval_minutes';
const KEY_LAST_SYNC_AT = 'google_contacts_last_sync_at';
const KEY_LAST_SYNC_STATUS = 'google_contacts_last_sync_status';
const KEY_LAST_SYNC_SUMMARY = 'google_contacts_last_sync_summary';
const KEY_LAST_SYNC_ERROR = 'google_contacts_last_sync_error';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_PEOPLE_BASE_URL = 'https://people.googleapis.com/v1';

const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

const PENDING_STATE_TTL_MS = 10 * 60 * 1000; // 10 Minuten
const MAX_PENDING_OAUTH_STATES = 20;
const GOOGLE_FETCH_TIMEOUT_MS = 15_000;
const TOKEN_EXPIRY_BUFFER_MS = 60 * 1000; // 60 Sekunden Puffer
const DEFAULT_INTERVAL_MINUTES = 60;
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

interface PendingOAuthState {
  codeVerifier: string;
  redirectUri: string;
  browserNonce: string | null;
  createdAt: number;
}

const pendingOAuthStates = new Map<string, PendingOAuthState>();
let syncInProgress = false;

function cleanupExpiredOAuthStates(): void {
  const now = Date.now();
  for (const [state, entry] of pendingOAuthStates.entries()) {
    if (now - entry.createdAt > PENDING_STATE_TTL_MS) {
      pendingOAuthStates.delete(state);
    }
  }
}

function getAllowedOAuthOrigins(): Set<string> {
  const allowed = new Set<string>();
  const raw = [process.env.PUBLIC_ORIGIN ?? '', process.env.CORS_ORIGINS ?? '']
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const item of raw) {
    try {
      const parsed = new URL(item);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore invalid env entries
    }
  }
  return allowed;
}

function validateOAuthOrigin(rawOrigin: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    throw new AppError(400, 'Ungültige Herkunfts-URL (Origin) für Google OAuth.');
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new AppError(400, 'Ungültige Herkunfts-URL (Origin) für Google OAuth.');
  }

  if (
    !LOOPBACK_HOSTNAMES.has(parsed.hostname) &&
    !getAllowedOAuthOrigins().has(parsed.origin)
  ) {
    throw new AppError(400, 'Nicht zulässige Herkunfts-URL (Origin) für Google OAuth.');
  }

  return parsed.origin;
}

function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit
): Promise<Response> {
  return fetchImpl(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(GOOGLE_FETCH_TIMEOUT_MS),
  });
}

function getSetting(db: DatabaseSync, key: string): string | null {
  const row = toPlainRow<{ value: string }>(
    db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key)
  );
  return row ? row.value : null;
}

function setSetting(db: DatabaseSync, key: string, value: string, now = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

function deleteSetting(db: DatabaseSync, key: string): void {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
}

function parseDefaultCategory(raw: string | null): ContactCategory {
  const parsed = contactCategorySchema.safeParse(raw);
  return parsed.success ? parsed.data : 'other';
}

function parseIntervalMinutes(raw: string | null): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 5 || num > 1440) {
    return DEFAULT_INTERVAL_MINUTES;
  }
  return num;
}

function cleanStr(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function computeDisplayName(contact: {
  companyName: string | null;
  firstName: string | null;
  lastName: string | null;
}): string {
  if (contact.companyName) return contact.companyName;
  const personName = [contact.firstName, contact.lastName].filter(Boolean).join(' ');
  return personName || 'Unbenannter Kontakt';
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function getGoogleContactsStatus(db: DatabaseSync): GoogleContactsConfigStatus {
  const clientId = getSetting(db, KEY_CLIENT_ID) ?? '';
  const hasClientSecret = Boolean(getSetting(db, KEY_CLIENT_SECRET));
  const connected = Boolean(getSetting(db, KEY_REFRESH_TOKEN));
  const rawSyncStatus = getSetting(db, KEY_LAST_SYNC_STATUS);
  const lastSyncStatus =
    rawSyncStatus === 'success' || rawSyncStatus === 'error' ? rawSyncStatus : null;

  const linkedRow = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM tenants WHERE google_resource_name IS NOT NULL').get()
  );
  const ignoredRow = toPlainRow<{ cnt: number }>(
    db.prepare('SELECT COUNT(*) AS cnt FROM google_ignored_contacts').get()
  );

  return {
    clientId,
    hasClientSecret,
    connected,
    accountEmail: getSetting(db, KEY_ACCOUNT_EMAIL),
    groupResourceName: getSetting(db, KEY_GROUP_RESOURCE_NAME),
    groupName: getSetting(db, KEY_GROUP_NAME),
    defaultCategory: parseDefaultCategory(getSetting(db, KEY_DEFAULT_CATEGORY)),
    autoSyncEnabled: getSetting(db, KEY_AUTO_SYNC_ENABLED) === '1',
    autoSyncIntervalMinutes: parseIntervalMinutes(getSetting(db, KEY_AUTO_SYNC_INTERVAL_MINUTES)),
    lastSyncAt: getSetting(db, KEY_LAST_SYNC_AT),
    lastSyncStatus,
    lastSyncSummary: getSetting(db, KEY_LAST_SYNC_SUMMARY),
    lastSyncError: getSetting(db, KEY_LAST_SYNC_ERROR),
    linkedTenantsCount: Number(linkedRow?.cnt ?? 0),
    ignoredCount: Number(ignoredRow?.cnt ?? 0),
  };
}

export function clearIgnoredGoogleContacts(db: DatabaseSync): number {
  const res = db.prepare('DELETE FROM google_ignored_contacts').run();
  return Number(res.changes ?? 0);
}

export function updateGoogleContactsConfig(
  db: DatabaseSync,
  input: UpdateGoogleContactsConfigInput
): GoogleContactsConfigStatus {
  const now = new Date().toISOString();
  withTransaction(db, () => {
    if (input.clientId !== undefined) {
      const cleaned = input.clientId.trim();
      if (cleaned) {
        setSetting(db, KEY_CLIENT_ID, cleaned, now);
      } else {
        deleteSetting(db, KEY_CLIENT_ID);
      }
    }

    if (input.clientSecret !== undefined && input.clientSecret.trim() !== '') {
      setSetting(db, KEY_CLIENT_SECRET, input.clientSecret.trim(), now);
    }

    if (input.groupResourceName !== undefined) {
      if (input.groupResourceName && input.groupResourceName.trim() !== '') {
        setSetting(db, KEY_GROUP_RESOURCE_NAME, input.groupResourceName.trim(), now);
      } else {
        deleteSetting(db, KEY_GROUP_RESOURCE_NAME);
      }
    }

    if (input.groupName !== undefined) {
      if (input.groupName && input.groupName.trim() !== '') {
        setSetting(db, KEY_GROUP_NAME, input.groupName.trim(), now);
      } else {
        deleteSetting(db, KEY_GROUP_NAME);
      }
    }

    if (input.defaultCategory !== undefined) {
      setSetting(db, KEY_DEFAULT_CATEGORY, input.defaultCategory, now);
    }

    if (input.autoSyncEnabled !== undefined) {
      setSetting(db, KEY_AUTO_SYNC_ENABLED, input.autoSyncEnabled ? '1' : '0', now);
    }

    if (input.autoSyncIntervalMinutes !== undefined) {
      setSetting(db, KEY_AUTO_SYNC_INTERVAL_MINUTES, String(input.autoSyncIntervalMinutes), now);
    }
  });

  return getGoogleContactsStatus(db);
}

export function startGoogleOAuth(
  db: DatabaseSync,
  origin: string,
  options?: { browserNonce?: string | null }
): { authUrl: string } {
  const clientId = cleanStr(getSetting(db, KEY_CLIENT_ID));
  if (!clientId) {
    throw new AppError(
      400,
      'Bitte speichern Sie zuerst die Google OAuth-Client-ID, bevor Sie die Verbindung starten.'
    );
  }

  const normalizedOrigin = validateOAuthOrigin(origin);
  cleanupExpiredOAuthStates();

  if (pendingOAuthStates.size >= MAX_PENDING_OAUTH_STATES) {
    const oldestKey = pendingOAuthStates.keys().next().value;
    if (oldestKey !== undefined) {
      pendingOAuthStates.delete(oldestKey);
    }
  }

  const redirectUri = `${normalizedOrigin}/api/contacts/google/auth/callback`;
  const state = toBase64Url(crypto.randomBytes(24));
  const { codeVerifier, codeChallenge } = createPkcePair();

  pendingOAuthStates.set(state, {
    codeVerifier,
    redirectUri,
    browserNonce: options?.browserNonce ?? null,
    createdAt: Date.now(),
  });

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', OAUTH_SCOPES);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);

  return { authUrl: url.toString() };
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `HTTP ${response.status}`;
    const parsed = JSON.parse(text) as {
      error_description?: string;
      error?: string | { message?: string };
    };
    if (typeof parsed.error_description === 'string' && parsed.error_description.trim()) {
      return parsed.error_description.trim();
    }
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (
      parsed.error &&
      typeof parsed.error === 'object' &&
      typeof parsed.error.message === 'string' &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message.trim();
    }
    return `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

export async function completeGoogleOAuthCallback(
  db: DatabaseSync,
  params: { code?: string; state?: string; error?: string; browserNonce?: string | null },
  fetchImpl: typeof fetch = fetch
): Promise<{ accountEmail: string | null }> {
  cleanupExpiredOAuthStates();

  if (!params.state || !pendingOAuthStates.has(params.state)) {
    throw new AppError(
      400,
      'Ungültiger oder abgelaufener Anmeldevorgang (OAuth-State). Bitte starten Sie die Verbindung erneut.'
    );
  }

  const pending = pendingOAuthStates.get(params.state)!;
  pendingOAuthStates.delete(params.state);

  if (pending.browserNonce !== null) {
    const providedNonce = typeof params.browserNonce === 'string' ? params.browserNonce : '';
    const expectedBuf = Buffer.from(pending.browserNonce, 'utf8');
    const providedBuf = Buffer.from(providedNonce, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new AppError(
        400,
        'OAuth-Sitzung stimmt nicht überein. Bitte starten Sie die Verbindung erneut.'
      );
    }
  }

  if (params.error) {
    const message =
      params.error === 'access_denied'
        ? 'Zugriff wurde im Google-Konto abgelehnt.'
        : 'Google-Anmeldung wurde abgebrochen oder ist fehlgeschlagen.';
    throw new AppError(400, message);
  }

  if (!params.code) {
    throw new AppError(400, 'Kein Autorisierungscode von Google erhalten.');
  }

  const clientId = cleanStr(getSetting(db, KEY_CLIENT_ID));
  const clientSecret = cleanStr(getSetting(db, KEY_CLIENT_SECRET));
  if (!clientId) {
    throw new AppError(400, 'Google OAuth-Client-ID ist nicht konfiguriert.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    code: params.code,
    code_verifier: pending.codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: pending.redirectUri,
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  const tokenRes = await fetchWithTimeout(fetchImpl, GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await readErrorBody(tokenRes);
    throw new AppError(502, `Token-Austausch mit Google fehlgeschlagen: ${errText}`);
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.access_token) {
    throw new AppError(502, 'Google hat kein Access-Token zurückgegeben.');
  }

  const existingRefreshToken = cleanStr(getSetting(db, KEY_REFRESH_TOKEN));
  const refreshToken = cleanStr(tokenData.refresh_token) ?? existingRefreshToken;
  if (!refreshToken) {
    throw new AppError(
      502,
      'Google hat kein Refresh-Token zurückgegeben. Bitte widerrufen Sie den Zugriff ggf. im Google-Konto und verbinden Sie erneut.'
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === 'number' && tokenData.expires_in > 0
      ? tokenData.expires_in
      : 3600;
  const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();

  let accountEmail: string | null = null;
  try {
    const userRes = await fetchWithTimeout(fetchImpl, GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (userRes.ok) {
      const userData = (await userRes.json()) as { email?: string };
      accountEmail = cleanStr(userData.email);
    }
  } catch {
    // E-Mail-Abfrage ist optional; Verbindung bleibt auch ohne E-Mail gültig.
  }

  const now = new Date().toISOString();
  withTransaction(db, () => {
    setSetting(db, KEY_REFRESH_TOKEN, refreshToken, now);
    setSetting(db, KEY_ACCESS_TOKEN, tokenData.access_token!, now);
    setSetting(db, KEY_ACCESS_TOKEN_EXPIRES_AT, expiresAtIso, now);
    if (accountEmail) {
      setSetting(db, KEY_ACCOUNT_EMAIL, accountEmail, now);
    } else {
      deleteSetting(db, KEY_ACCOUNT_EMAIL);
    }
    deleteSetting(db, KEY_LAST_SYNC_ERROR);
  });

  return { accountEmail };
}

export function disconnectGoogleContacts(db: DatabaseSync): void {
  pendingOAuthStates.clear();
  withTransaction(db, () => {
    deleteSetting(db, KEY_REFRESH_TOKEN);
    deleteSetting(db, KEY_ACCESS_TOKEN);
    deleteSetting(db, KEY_ACCESS_TOKEN_EXPIRES_AT);
    deleteSetting(db, KEY_ACCOUNT_EMAIL);
    deleteSetting(db, KEY_GROUP_RESOURCE_NAME);
    deleteSetting(db, KEY_GROUP_NAME);
    deleteSetting(db, KEY_LAST_SYNC_AT);
    deleteSetting(db, KEY_LAST_SYNC_STATUS);
    deleteSetting(db, KEY_LAST_SYNC_SUMMARY);
    deleteSetting(db, KEY_LAST_SYNC_ERROR);
  });
}

async function getValidAccessToken(
  db: DatabaseSync,
  fetchImpl: typeof fetch
): Promise<string> {
  const refreshToken = cleanStr(getSetting(db, KEY_REFRESH_TOKEN));
  if (!refreshToken) {
    throw new AppError(400, 'Google-Konto ist nicht verbunden.');
  }

  const cachedAccessToken = cleanStr(getSetting(db, KEY_ACCESS_TOKEN));
  const expiresAtRaw = cleanStr(getSetting(db, KEY_ACCESS_TOKEN_EXPIRES_AT));
  if (cachedAccessToken && expiresAtRaw) {
    const expiresAtMs = Date.parse(expiresAtRaw);
    if (Number.isFinite(expiresAtMs) && expiresAtMs - Date.now() > TOKEN_EXPIRY_BUFFER_MS) {
      return cachedAccessToken;
    }
  }

  const clientId = cleanStr(getSetting(db, KEY_CLIENT_ID));
  const clientSecret = cleanStr(getSetting(db, KEY_CLIENT_SECRET));
  if (!clientId) {
    throw new AppError(400, 'Google OAuth-Client-ID fehlt.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  const tokenRes = await fetchWithTimeout(fetchImpl, GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await readErrorBody(tokenRes);
    throw new AppError(
      502,
      `Google-Token konnte nicht aktualisiert werden (${errText}). Bitte verbinden Sie das Konto erneut.`
    );
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.access_token) {
    throw new AppError(502, 'Google hat bei der Token-Aktualisierung kein Access-Token geliefert.');
  }

  const expiresInSec =
    typeof tokenData.expires_in === 'number' && tokenData.expires_in > 0
      ? tokenData.expires_in
      : 3600;
  const now = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();

  setSetting(db, KEY_ACCESS_TOKEN, tokenData.access_token, now);
  setSetting(db, KEY_ACCESS_TOKEN_EXPIRES_AT, expiresAtIso, now);
  if (tokenData.refresh_token) {
    setSetting(db, KEY_REFRESH_TOKEN, tokenData.refresh_token, now);
  }

  return tokenData.access_token;
}

interface GoogleContactGroupsResponse {
  contactGroups?: Array<{
    resourceName?: string;
    name?: string;
    groupType?: string;
    memberCount?: number;
  }>;
  nextPageToken?: string;
}

export async function listGoogleContactGroups(
  db: DatabaseSync,
  fetchImpl: typeof fetch = fetch
): Promise<GoogleContactGroup[]> {
  const accessToken = await getValidAccessToken(db, fetchImpl);
  const groups: GoogleContactGroup[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL(`${GOOGLE_PEOPLE_BASE_URL}/contactGroups`);
    url.searchParams.set('pageSize', '200');
    url.searchParams.set('groupFields', 'name,groupType,memberCount');
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const res = await fetchWithTimeout(fetchImpl, url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const errText = await readErrorBody(res);
      throw new AppError(502, `Google-Labels konnten nicht geladen werden: ${errText}`);
    }

    const data = (await res.json()) as GoogleContactGroupsResponse;
    for (const g of data.contactGroups ?? []) {
      if (g.groupType !== 'USER_CONTACT_GROUP') continue;
      if (!g.resourceName || !g.name) continue;
      groups.push({
        resourceName: g.resourceName,
        name: g.name,
        memberCount: typeof g.memberCount === 'number' && g.memberCount >= 0 ? g.memberCount : 0,
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return groups.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

interface GooglePerson {
  resourceName?: string;
  etag?: string;
  names?: Array<{
    honorificPrefix?: string;
    givenName?: string;
    familyName?: string;
  }>;
  organizations?: Array<{
    name?: string;
    title?: string;
    department?: string;
  }>;
  emailAddresses?: Array<{
    value?: string;
    metadata?: { primary?: boolean };
  }>;
  phoneNumbers?: Array<{
    value?: string;
    type?: string;
    formattedType?: string;
  }>;
  addresses?: Array<{
    streetAddress?: string;
    postalCode?: string;
    city?: string;
  }>;
  urls?: Array<{
    value?: string;
  }>;
  biographies?: Array<{
    value?: string;
  }>;
  memberships?: Array<{
    contactGroupMembership?: {
      contactGroupResourceName?: string;
    };
  }>;
}

interface GoogleConnectionsResponse {
  connections?: GooglePerson[];
  nextPageToken?: string;
}

interface MappedGoogleContact {
  resourceName: string;
  etag: string | null;
  companyName: string | null;
  salutation: string | null;
  firstName: string | null;
  lastName: string | null;
  trade: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  website: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  notes: string | null;
  displayName: string;
}

function isMobilePhoneType(type: string | undefined, formattedType: string | undefined): boolean {
  const combined = `${type ?? ''} ${formattedType ?? ''}`.toLowerCase();
  return /mobile|cell|mobil|handy/.test(combined);
}

function mapGooglePerson(person: GooglePerson): MappedGoogleContact | null {
  const resourceName = cleanStr(person.resourceName);
  if (!resourceName) return null;

  const org = person.organizations?.[0];
  const name = person.names?.[0];

  const companyName = cleanStr(org?.name);
  const trade = cleanStr(org?.title) ?? cleanStr(org?.department);
  const salutation = cleanStr(name?.honorificPrefix);
  const firstName = cleanStr(name?.givenName);
  const lastName = cleanStr(name?.familyName);

  if (!companyName && !firstName && !lastName) {
    return null;
  }

  const primaryEmail =
    person.emailAddresses?.find((e) => e.metadata?.primary && cleanStr(e.value)) ??
    person.emailAddresses?.find((e) => cleanStr(e.value));
  const email = cleanStr(primaryEmail?.value);

  let mobile: string | null = null;
  let phone: string | null = null;
  for (const num of person.phoneNumbers ?? []) {
    const val = cleanStr(num.value);
    if (!val) continue;
    if (isMobilePhoneType(num.type, num.formattedType)) {
      if (!mobile) mobile = val;
    } else if (!phone) {
      phone = val;
    }
  }

  const website = cleanStr(person.urls?.[0]?.value);
  const address = person.addresses?.[0];
  const street = cleanStr(address?.streetAddress);
  const postalCode = cleanStr(address?.postalCode);
  const city = cleanStr(address?.city);
  const notes = cleanStr(person.biographies?.[0]?.value);

  return {
    resourceName,
    etag: cleanStr(person.etag),
    companyName,
    salutation,
    firstName,
    lastName,
    trade,
    email,
    phone,
    mobile,
    website,
    street,
    postalCode,
    city,
    notes,
    displayName: computeDisplayName({ companyName, firstName, lastName }),
  };
}

async function fetchGoogleContactsForSelectedGroup(
  db: DatabaseSync,
  fetchImpl: typeof fetch
): Promise<{
  contacts: MappedGoogleContact[];
  skippedWithoutNameCount: number;
}> {
  const groupResourceName = cleanStr(getSetting(db, KEY_GROUP_RESOURCE_NAME));
  if (!groupResourceName) {
    throw new AppError(400, 'Bitte wählen Sie zuerst ein Google-Label für die Synchronisation aus.');
  }

  const accessToken = await getValidAccessToken(db, fetchImpl);
  const contacts: MappedGoogleContact[] = [];
  let skippedWithoutNameCount = 0;
  let pageToken: string | undefined;

  do {
    const url = new URL(`${GOOGLE_PEOPLE_BASE_URL}/people/me/connections`);
    url.searchParams.set('pageSize', '1000');
    url.searchParams.set(
      'personFields',
      'names,organizations,emailAddresses,phoneNumbers,addresses,urls,biographies,memberships'
    );
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const res = await fetchWithTimeout(fetchImpl, url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const errText = await readErrorBody(res);
      throw new AppError(502, `Google-Kontakte konnten nicht geladen werden: ${errText}`);
    }

    const data = (await res.json()) as GoogleConnectionsResponse;
    for (const person of data.connections ?? []) {
      const inGroup = (person.memberships ?? []).some(
        (m) => m.contactGroupMembership?.contactGroupResourceName === groupResourceName
      );
      if (!inGroup) continue;

      const mapped = mapGooglePerson(person);
      if (!mapped) {
        skippedWithoutNameCount += 1;
        continue;
      }
      contacts.push(mapped);
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return { contacts, skippedWithoutNameCount };
}

interface ExistingContactRow {
  [key: string]: unknown;
  id: number;
  category: ContactCategory;
  google_resource_name: string | null;
  google_etag: string | null;
  company_name: string | null;
  salutation: string | null;
  first_name: string | null;
  last_name: string | null;
  trade: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  website: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  notes: string | null;
}

function getAllExistingContacts(db: DatabaseSync): ExistingContactRow[] {
  return toPlainRows<ExistingContactRow>(
    db
      .prepare(
        `SELECT id, category, google_resource_name, google_etag,
                company_name, salutation, first_name, last_name, trade,
                email, phone, mobile, website, street, postal_code, city, notes
         FROM contacts`
      )
      .all()
  );
}

function findMatchingUnlinkedContact(
  incoming: MappedGoogleContact,
  unlinkedContacts: ExistingContactRow[]
): ExistingContactRow | null {
  const incomingEmail = normalizeMatchValue(incoming.email);
  if (incomingEmail) {
    const emailMatch = unlinkedContacts.find(
      (c) => normalizeMatchValue(c.email) === incomingEmail
    );
    if (emailMatch) return emailMatch;
  }

  const incomingCompany = normalizeMatchValue(incoming.companyName);
  if (incomingCompany) {
    const companyMatch = unlinkedContacts.find(
      (c) => normalizeMatchValue(c.company_name) === incomingCompany
    );
    if (companyMatch) return companyMatch;
  }

  const incomingFirst = normalizeMatchValue(incoming.firstName);
  const incomingLast = normalizeMatchValue(incoming.lastName);
  if (incomingFirst && incomingLast) {
    const nameMatch = unlinkedContacts.find(
      (c) =>
        normalizeMatchValue(c.first_name) === incomingFirst &&
        normalizeMatchValue(c.last_name) === incomingLast
    );
    if (nameMatch) return nameMatch;
  }

  return null;
}

function hasContactChanged(existing: ExistingContactRow, incoming: MappedGoogleContact): boolean {
  if (incoming.etag && existing.google_etag !== incoming.etag) {
    return true;
  }
  const nextTrade = existing.trade ?? incoming.trade;
  return (
    existing.company_name !== incoming.companyName ||
    existing.salutation !== incoming.salutation ||
    existing.first_name !== incoming.firstName ||
    existing.last_name !== incoming.lastName ||
    existing.trade !== nextTrade ||
    existing.email !== incoming.email ||
    existing.phone !== incoming.phone ||
    existing.mobile !== incoming.mobile ||
    existing.website !== incoming.website ||
    existing.street !== incoming.street ||
    existing.postal_code !== incoming.postalCode ||
    existing.city !== incoming.city ||
    existing.notes !== incoming.notes
  );
}

interface ExistingTenantRow {
  [key: string]: unknown;
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  google_resource_name: string | null;
  google_etag: string | null;
}

function getExistingTenants(db: DatabaseSync): ExistingTenantRow[] {
  return toPlainRows<ExistingTenantRow>(
    db
      .prepare(
        `SELECT id, first_name, last_name, email, phone, mobile,
                google_resource_name, google_etag
         FROM tenants`
      )
      .all()
  );
}

function getIgnoredResourceNames(db: DatabaseSync): Set<string> {
  const rows = toPlainRows<{ google_resource_name: string }>(
    db.prepare('SELECT google_resource_name FROM google_ignored_contacts').all()
  );
  return new Set(rows.map((r) => r.google_resource_name));
}

function normalizeMatchValue(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function formatTenantFullName(tenant: Pick<ExistingTenantRow, 'first_name' | 'last_name'>): string {
  return `${tenant.first_name} ${tenant.last_name}`.trim();
}

function findMatchingUnlinkedTenant(
  incoming: MappedGoogleContact,
  unlinkedTenants: ExistingTenantRow[]
): ExistingTenantRow | null {
  const incomingEmail = normalizeMatchValue(incoming.email);
  if (incomingEmail) {
    const emailMatch = unlinkedTenants.find(
      (t) => normalizeMatchValue(t.email) === incomingEmail
    );
    if (emailMatch) return emailMatch;
  }

  const incomingFirst = normalizeMatchValue(incoming.firstName);
  const incomingLast = normalizeMatchValue(incoming.lastName);
  if (incomingFirst && incomingLast) {
    const nameMatch = unlinkedTenants.find(
      (t) =>
        normalizeMatchValue(t.first_name) === incomingFirst &&
        normalizeMatchValue(t.last_name) === incomingLast
    );
    if (nameMatch) return nameMatch;
  }

  return null;
}

function computeNextTenantFields(
  existing: ExistingTenantRow,
  incoming: MappedGoogleContact
): { email: string | null; phone: string | null; mobile: string | null; changed: boolean } {
  const email = incoming.email ?? existing.email;
  const phone = incoming.phone ?? existing.phone;
  const mobile = incoming.mobile ?? existing.mobile;
  const changed =
    email !== existing.email ||
    phone !== existing.phone ||
    mobile !== existing.mobile;
  return { email, phone, mobile, changed };
}

export async function previewGoogleContactsSync(
  db: DatabaseSync,
  fetchImpl: typeof fetch = fetch
): Promise<GoogleSyncPreview> {
  const defaultCategory = parseDefaultCategory(getSetting(db, KEY_DEFAULT_CATEGORY));
  const { contacts, skippedWithoutNameCount } = await fetchGoogleContactsForSelectedGroup(
    db,
    fetchImpl
  );
  const allContacts = getAllExistingContacts(db);
  const existingByResource = new Map<string, ExistingContactRow>();
  const unlinkedContacts: ExistingContactRow[] = [];

  for (const contact of allContacts) {
    if (contact.google_resource_name) {
      existingByResource.set(contact.google_resource_name, contact);
    } else {
      unlinkedContacts.push(contact);
    }
  }

  const availableContacts: GoogleSyncPreviewContactOption[] = allContacts
    .map((c) => ({
      id: c.id,
      displayName: computeDisplayName({
        companyName: c.company_name,
        firstName: c.first_name,
        lastName: c.last_name,
      }),
      email: c.email,
      category: c.category,
      alreadyLinked: Boolean(c.google_resource_name),
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));

  const ignoredSet = getIgnoredResourceNames(db);
  const allTenants = getExistingTenants(db);
  const tenantsByResource = new Map<string, ExistingTenantRow>();
  const unlinkedTenants: ExistingTenantRow[] = [];

  for (const tenant of allTenants) {
    if (tenant.google_resource_name) {
      tenantsByResource.set(tenant.google_resource_name, tenant);
    } else {
      unlinkedTenants.push(tenant);
    }
  }

  const availableTenants: GoogleSyncPreviewTenantOption[] = allTenants
    .map((t) => ({
      id: t.id,
      fullName: formatTenantFullName(t),
      email: t.email,
      alreadyLinked: Boolean(t.google_resource_name),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'de'));

  const seenResources = new Set<string>();
  const newContacts: GoogleSyncPreviewNewContact[] = [];
  let updateCount = 0;
  let tenantUpdateCount = 0;
  let unchangedCount = 0;
  let ignoredCount = 0;

  for (const incoming of contacts) {
    seenResources.add(incoming.resourceName);

    if (ignoredSet.has(incoming.resourceName)) {
      ignoredCount += 1;
      continue;
    }

    const linkedTenant = tenantsByResource.get(incoming.resourceName);
    if (linkedTenant) {
      const nextTenant = computeNextTenantFields(linkedTenant, incoming);
      if (nextTenant.changed) {
        tenantUpdateCount += 1;
      } else {
        unchangedCount += 1;
      }
      continue;
    }

    const existing = existingByResource.get(incoming.resourceName);
    if (!existing) {
      const tenantMatch = findMatchingUnlinkedTenant(incoming, unlinkedTenants);
      const contactMatch = tenantMatch
        ? null
        : findMatchingUnlinkedContact(incoming, unlinkedContacts);

      newContacts.push({
        resourceName: incoming.resourceName,
        displayName: incoming.displayName,
        companyName: incoming.companyName,
        firstName: incoming.firstName,
        lastName: incoming.lastName,
        email: incoming.email,
        phone: incoming.phone,
        mobile: incoming.mobile,
        city: incoming.city,
        suggestedCategory: contactMatch ? contactMatch.category : defaultCategory,
        suggestedAction: tenantMatch ? 'link_tenant' : contactMatch ? 'link_contact' : 'contact',
        suggestedContactId: contactMatch?.id ?? null,
        suggestedContactName: contactMatch
          ? computeDisplayName({
              companyName: contactMatch.company_name,
              firstName: contactMatch.first_name,
              lastName: contactMatch.last_name,
            })
          : null,
        suggestedTenantId: tenantMatch?.id ?? null,
        suggestedTenantName: tenantMatch ? formatTenantFullName(tenantMatch) : null,
      });
    } else if (hasContactChanged(existing, incoming)) {
      updateCount += 1;
    } else {
      unchangedCount += 1;
    }
  }

  let removedFromLabelCount = 0;
  for (const resourceName of existingByResource.keys()) {
    if (!seenResources.has(resourceName)) {
      removedFromLabelCount += 1;
    }
  }

  newContacts.sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));

  return {
    newContacts,
    updateCount,
    tenantUpdateCount,
    unchangedCount,
    removedFromLabelCount,
    skippedWithoutNameCount,
    ignoredCount,
    availableContacts,
    availableTenants,
  };
}

function buildSyncSummary(counts: {
  createdCount: number;
  updatedCount: number;
  linkedContactsCount: number;
  linkedTenantsCount: number;
  updatedTenantsCount: number;
  unchangedCount: number;
  removedFromLabelCount: number;
  skippedWithoutNameCount: number;
  ignoredCount: number;
}): string {
  const parts: string[] = [];
  parts.push(counts.createdCount === 1 ? '1 neu' : `${counts.createdCount} neu`);
  parts.push(
    counts.updatedCount === 1 ? '1 aktualisiert' : `${counts.updatedCount} aktualisiert`
  );
  if (counts.linkedContactsCount > 0) {
    parts.push(
      counts.linkedContactsCount === 1
        ? '1 Kontakt verknüpft'
        : `${counts.linkedContactsCount} Kontakte verknüpft`
    );
  }
  if (counts.linkedTenantsCount > 0) {
    parts.push(
      counts.linkedTenantsCount === 1
        ? '1 Mieter verknüpft'
        : `${counts.linkedTenantsCount} Mieter verknüpft`
    );
  }
  if (counts.updatedTenantsCount > 0) {
    parts.push(
      counts.updatedTenantsCount === 1
        ? '1 Mieter aktualisiert'
        : `${counts.updatedTenantsCount} Mieter aktualisiert`
    );
  }
  parts.push(`${counts.unchangedCount} unverändert`);
  if (counts.ignoredCount > 0) {
    parts.push(`${counts.ignoredCount} ignoriert`);
  }
  if (counts.removedFromLabelCount > 0) {
    parts.push(`${counts.removedFromLabelCount} nicht mehr im Label`);
  }
  if (counts.skippedWithoutNameCount > 0) {
    parts.push(`${counts.skippedWithoutNameCount} ohne Name übersprungen`);
  }
  return parts.join(', ');
}

export async function syncGoogleContacts(
  db: DatabaseSync,
  options: {
    categoryOverrides?: Record<string, ContactCategory>;
    contactLinks?: Record<string, number>;
    tenantLinks?: Record<string, number>;
    ignoreResourceNames?: string[];
    source?: 'manual' | 'auto';
    fetchImpl?: typeof fetch;
  } = {}
): Promise<GoogleSyncResult> {
  if (syncInProgress) {
    throw new AppError(409, 'Eine Google-Synchronisation läuft bereits. Bitte kurz warten.');
  }

  syncInProgress = true;
  const fetchImpl = options.fetchImpl ?? fetch;
  const source = options.source ?? 'manual';
  const defaultCategory = parseDefaultCategory(getSetting(db, KEY_DEFAULT_CATEGORY));

  try {
    const { contacts, skippedWithoutNameCount } = await fetchGoogleContactsForSelectedGroup(
      db,
      fetchImpl
    );
    const allContacts = getAllExistingContacts(db);
    const existingByResource = new Map<string, ExistingContactRow>();
    const contactsById = new Map<number, ExistingContactRow>();
    const unlinkedContacts: ExistingContactRow[] = [];

    for (const contact of allContacts) {
      contactsById.set(contact.id, contact);
      if (contact.google_resource_name) {
        existingByResource.set(contact.google_resource_name, contact);
      } else {
        unlinkedContacts.push(contact);
      }
    }

    const ignoredSet = getIgnoredResourceNames(db);
    const newlyIgnoredSet = new Set(options.ignoreResourceNames ?? []);
    const allTenants = getExistingTenants(db);
    const tenantsByResource = new Map<string, ExistingTenantRow>();
    const tenantsById = new Map<number, ExistingTenantRow>();
    const unlinkedTenants: ExistingTenantRow[] = [];

    for (const tenant of allTenants) {
      tenantsById.set(tenant.id, tenant);
      if (tenant.google_resource_name) {
        tenantsByResource.set(tenant.google_resource_name, tenant);
      } else {
        unlinkedTenants.push(tenant);
      }
    }

    const seenResources = new Set<string>();
    const syncedAt = new Date().toISOString();

    let createdCount = 0;
    let updatedCount = 0;
    let linkedContactsCount = 0;
    let linkedTenantsCount = 0;
    let updatedTenantsCount = 0;
    let unchangedCount = 0;
    let ignoredCount = 0;

    withTransaction(db, () => {
      const insertStmt = db.prepare(
        `INSERT INTO contacts (
          category, contact_type, company_name, salutation, first_name, last_name,
          trade, email, phone, mobile, website, street, postal_code, city,
          iban, bic, customer_number, creditor_number, notes, is_favorite,
          google_resource_name, google_etag, google_synced_at, google_needs_category,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?,
          NULL, NULL, NULL, NULL, ?, 0,
          ?, ?, ?, ?,
          datetime('now'), datetime('now')
        )`
      );

      const updateStmt = db.prepare(
        `UPDATE contacts
         SET company_name = ?,
             salutation = ?,
             first_name = ?,
             last_name = ?,
             trade = ?,
             email = ?,
             phone = ?,
             mobile = ?,
             website = ?,
             street = ?,
             postal_code = ?,
             city = ?,
             notes = ?,
             google_etag = ?,
             google_synced_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      );

      const linkContactStmt = db.prepare(
        `UPDATE contacts
         SET company_name = ?,
             salutation = ?,
             first_name = ?,
             last_name = ?,
             trade = ?,
             email = ?,
             phone = ?,
             mobile = ?,
             website = ?,
             street = ?,
             postal_code = ?,
             city = ?,
             notes = ?,
             google_resource_name = ?,
             google_etag = ?,
             google_synced_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      );

      const updateTenantStmt = db.prepare(
        `UPDATE tenants
         SET email = ?,
             phone = ?,
             mobile = ?,
             google_etag = ?,
             google_synced_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      );

      const linkTenantStmt = db.prepare(
        `UPDATE tenants
         SET email = ?,
             phone = ?,
             mobile = ?,
             google_resource_name = ?,
             google_etag = ?,
             google_synced_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      );

      const ignoreStmt = db.prepare(
        `INSERT OR REPLACE INTO google_ignored_contacts (
          google_resource_name, display_name, ignored_at
        ) VALUES (?, ?, ?)`
      );

      for (const incoming of contacts) {
        seenResources.add(incoming.resourceName);

        if (ignoredSet.has(incoming.resourceName)) {
          ignoredCount += 1;
          continue;
        }

        if (newlyIgnoredSet.has(incoming.resourceName)) {
          ignoreStmt.run(incoming.resourceName, incoming.displayName, syncedAt);
          ignoredSet.add(incoming.resourceName);
          ignoredCount += 1;
          continue;
        }

        // 1. Bereits mit einem Mieter verknüpft -> nur email, phone, mobile aktualisieren
        const linkedTenant = tenantsByResource.get(incoming.resourceName);
        if (linkedTenant) {
          const nextTenant = computeNextTenantFields(linkedTenant, incoming);
          if (nextTenant.changed) {
            updateTenantStmt.run(
              nextTenant.email,
              nextTenant.phone,
              nextTenant.mobile,
              incoming.etag,
              syncedAt,
              linkedTenant.id
            );
            updatedTenantsCount += 1;
          } else {
            unchangedCount += 1;
          }
          continue;
        }

        // 2. Neu mit einem Mieter verknüpfen (kein Kontakt-Duplikat anlegen)
        const targetTenantId = options.tenantLinks?.[incoming.resourceName];
        if (targetTenantId !== undefined) {
          const targetTenant = tenantsById.get(targetTenantId);
          if (!targetTenant) {
            throw new AppError(400, `Mieter mit ID ${targetTenantId} wurde nicht gefunden.`);
          }
          const nextTenant = computeNextTenantFields(targetTenant, incoming);
          linkTenantStmt.run(
            nextTenant.email,
            nextTenant.phone,
            nextTenant.mobile,
            incoming.resourceName,
            incoming.etag,
            syncedAt,
            targetTenant.id
          );
          targetTenant.google_resource_name = incoming.resourceName;
          tenantsByResource.set(incoming.resourceName, targetTenant);
          linkedTenantsCount += 1;
          if (nextTenant.changed) {
            updatedTenantsCount += 1;
          }
          continue;
        }

        // 3. Neu mit einem bestehenden unverknüpften Kontakt verknüpfen (kein Duplikat anlegen)
        const targetContactId = options.contactLinks?.[incoming.resourceName];
        if (targetContactId !== undefined) {
          const targetContact = contactsById.get(targetContactId);
          if (!targetContact) {
            throw new AppError(400, `Kontakt mit ID ${targetContactId} wurde nicht gefunden.`);
          }
          const changed = hasContactChanged(targetContact, incoming);
          linkContactStmt.run(
            incoming.companyName,
            incoming.salutation,
            incoming.firstName,
            incoming.lastName,
            targetContact.trade ?? incoming.trade,
            incoming.email,
            incoming.phone,
            incoming.mobile,
            incoming.website,
            incoming.street,
            incoming.postalCode,
            incoming.city,
            incoming.notes,
            incoming.resourceName,
            incoming.etag,
            syncedAt,
            targetContact.id
          );
          targetContact.google_resource_name = incoming.resourceName;
          existingByResource.set(incoming.resourceName, targetContact);
          linkedContactsCount += 1;
          if (changed) {
            updatedCount += 1;
          }
          continue;
        }

        // 4. Bestehender oder neuer Kontakt
        const existing = existingByResource.get(incoming.resourceName);
        if (!existing) {
          // Beim Auto-Sync mögliche Mieter- oder Kontakt-Treffer nicht blind als Duplikat anlegen
          if (
            source === 'auto' &&
            (findMatchingUnlinkedTenant(incoming, unlinkedTenants) ||
              findMatchingUnlinkedContact(incoming, unlinkedContacts))
          ) {
            continue;
          }

          const overrideCategory = options.categoryOverrides?.[incoming.resourceName];
          const category = overrideCategory ?? defaultCategory;
          const needsCategory = overrideCategory ? 0 : source === 'auto' ? 1 : 0;
          const contactType = incoming.companyName ? 'company' : 'person';

          insertStmt.run(
            category,
            contactType,
            incoming.companyName,
            incoming.salutation,
            incoming.firstName,
            incoming.lastName,
            incoming.trade,
            incoming.email,
            incoming.phone,
            incoming.mobile,
            incoming.website,
            incoming.street,
            incoming.postalCode,
            incoming.city,
            incoming.notes,
            incoming.resourceName,
            incoming.etag,
            syncedAt,
            needsCategory
          );
          createdCount += 1;
        } else if (hasContactChanged(existing, incoming)) {
          updateStmt.run(
            incoming.companyName,
            incoming.salutation,
            incoming.firstName,
            incoming.lastName,
            existing.trade ?? incoming.trade,
            incoming.email,
            incoming.phone,
            incoming.mobile,
            incoming.website,
            incoming.street,
            incoming.postalCode,
            incoming.city,
            incoming.notes,
            incoming.etag,
            syncedAt,
            existing.id
          );
          updatedCount += 1;
        } else {
          unchangedCount += 1;
        }
      }
    });

    let removedFromLabelCount = 0;
    for (const resourceName of existingByResource.keys()) {
      if (!seenResources.has(resourceName)) {
        removedFromLabelCount += 1;
      }
    }

    const summary = buildSyncSummary({
      createdCount,
      updatedCount,
      linkedContactsCount,
      linkedTenantsCount,
      updatedTenantsCount,
      unchangedCount,
      removedFromLabelCount,
      skippedWithoutNameCount,
      ignoredCount,
    });

    withTransaction(db, () => {
      setSetting(db, KEY_LAST_SYNC_AT, syncedAt, syncedAt);
      setSetting(db, KEY_LAST_SYNC_STATUS, 'success', syncedAt);
      setSetting(db, KEY_LAST_SYNC_SUMMARY, summary, syncedAt);
      deleteSetting(db, KEY_LAST_SYNC_ERROR);
    });

    return {
      createdCount,
      updatedCount,
      linkedContactsCount,
      linkedTenantsCount,
      updatedTenantsCount,
      unchangedCount,
      removedFromLabelCount,
      skippedWithoutNameCount,
      ignoredCount,
      syncedAt,
      summary,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unbekannter Fehler bei der Google-Synchronisation.';
    const now = new Date().toISOString();
    withTransaction(db, () => {
      setSetting(db, KEY_LAST_SYNC_AT, now, now);
      setSetting(db, KEY_LAST_SYNC_STATUS, 'error', now);
      setSetting(db, KEY_LAST_SYNC_ERROR, message, now);
    });
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(502, message);
  } finally {
    syncInProgress = false;
  }
}

export function startGoogleContactsAutoSync(db: DatabaseSync): () => void {
  let stopped = false;

  const tick = async () => {
    if (stopped || syncInProgress) return;
    try {
      const status = getGoogleContactsStatus(db);
      if (!status.connected || !status.groupResourceName || !status.autoSyncEnabled) {
        return;
      }

      if (status.lastSyncAt) {
        const lastSyncMs = Date.parse(status.lastSyncAt);
        const intervalMs = status.autoSyncIntervalMinutes * 60 * 1000;
        if (Number.isFinite(lastSyncMs) && Date.now() - lastSyncMs < intervalMs) {
          return;
        }
      }

      await syncGoogleContacts(db, { source: 'auto' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Google-Kontakte Auto-Sync] Fehler: ${msg}`);
    }
  };

  const initialTimer = setTimeout(() => {
    void tick();
  }, 15_000);
  initialTimer.unref();

  const intervalTimer = setInterval(() => {
    void tick();
  }, 60_000);
  intervalTimer.unref();

  return () => {
    stopped = true;
    clearTimeout(initialTimer);
    clearInterval(intervalTimer);
  };
}
