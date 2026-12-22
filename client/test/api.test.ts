import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api';

function mockFetch(status: number, body: string, headers?: Record<string, string>) {
  const fn = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(status === 204 ? null : body, {
        status,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
      })
    )
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('client api helper', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns parsed JSON on success and undefined on 204', async () => {
    mockFetch(200, JSON.stringify({ name: 'Musterhaus' }));
    await expect(api.getProperty()).resolves.toEqual({ name: 'Musterhaus' });

    mockFetch(204, '');
    await expect(api.deleteUnit(1)).resolves.toBeUndefined();
  });

  it('throws ApiError with server message on JSON errors', async () => {
    mockFetch(400, JSON.stringify({ error: 'Ungültige Eingabe' }));
    await expect(api.getProperty()).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Ungültige Eingabe',
    });
  });

  it('handles non-JSON error responses cleanly without SyntaxError', async () => {
    mockFetch(502, '<html><body>Bad Gateway</body></html>', { 'Content-Type': 'text/html' });
    await expect(api.getProperty()).rejects.toBeInstanceOf(ApiError);
    await expect(api.getProperty()).rejects.toMatchObject({
      status: 502,
      message: 'Anfrage fehlgeschlagen (502)',
    });
  });

  it('dispatches hv:unauthorized on 401 for protected endpoints', async () => {
    const listener = vi.fn();
    window.addEventListener('hv:unauthorized', listener);
    try {
      mockFetch(401, JSON.stringify({ error: 'Anmeldung erforderlich.' }));
      await expect(api.getProperty()).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('hv:unauthorized', listener);
    }
  });

  it('does not dispatch hv:unauthorized on 401 for password-check auth endpoints', async () => {
    const listener = vi.fn();
    window.addEventListener('hv:unauthorized', listener);
    try {
      mockFetch(401, JSON.stringify({ error: 'Falsches Passwort' }));
      await expect(api.login('wrong')).rejects.toMatchObject({ status: 401 });
      await expect(api.changePassword('wrong', 'NewPass123')).rejects.toMatchObject({ status: 401 });
      await expect(api.disablePassword('wrong')).rejects.toMatchObject({ status: 401 });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('hv:unauthorized', listener);
    }
  });

  it('downloads unencrypted and encrypted backups via POST and handles 401', async () => {
    const fetchPlain = mockFetch(200, 'PK-plain', {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="backup-plain.zip"',
      'X-Backup-Encrypted': 'false',
    });
    const plain = await api.downloadBackup();
    expect(plain.filename).toBe('backup-plain.zip');
    expect(plain.encrypted).toBe(false);
    expect(plain.blob.size).toBeGreaterThan(0);
    expect(fetchPlain).toHaveBeenCalledWith(
      '/api/backup/download',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({}),
      })
    );

    const fetchEnc = mockFetch(200, 'PK-enc', {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="backup-aes256.zip"',
      'X-Backup-Encrypted': 'true',
    });
    const enc = await api.downloadBackup('MeinStarkesPasswort1');
    expect(enc.filename).toBe('backup-aes256.zip');
    expect(enc.encrypted).toBe(true);
    expect(fetchEnc).toHaveBeenCalledWith(
      '/api/backup/download',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ password: 'MeinStarkesPasswort1' }),
      })
    );

    const listener = vi.fn();
    window.addEventListener('hv:unauthorized', listener);
    try {
      mockFetch(401, JSON.stringify({ error: 'Anmeldung erforderlich.' }));
      await expect(api.downloadBackup()).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('hv:unauthorized', listener);
    }
  });

  it('inspects and restores backups with UTF-8 password header and handles 400 vs 401', async () => {
    const file = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'backup.zip', {
      type: 'application/zip',
    });

    const inspectFetch = mockFetch(
      200,
      JSON.stringify({ encrypted: true, decrypted: false, encryptionMethod: 'WinZip AES-256 (AE-2)' })
    );
    await api.inspectBackup(file, 'Bäckerei€123');
    const [, init] = inspectFetch.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/octet-stream');
    expect(headers['X-Backup-Password-B64']).toBeTruthy();

    // Wrong ZIP password returns 400 and must NOT trigger hv:unauthorized
    const listener = vi.fn();
    window.addEventListener('hv:unauthorized', listener);
    try {
      mockFetch(400, JSON.stringify({ error: 'Falsches Backup-Passwort.' }));
      await expect(api.restoreBackup(file, 'wrong')).rejects.toMatchObject({
        status: 400,
        message: 'Falsches Backup-Passwort.',
      });
      expect(listener).not.toHaveBeenCalled();

      mockFetch(401, JSON.stringify({ error: 'Anmeldung erforderlich.' }));
      await expect(api.restoreBackup(file)).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('hv:unauthorized', listener);
    }
  });

  it('manages safety backups via API helpers', async () => {
    mockFetch(200, JSON.stringify([{ filename: 'safety.zip', sizeBytes: 123, createdAt: '2026-12-22T10:00:00.000Z' }]));
    await expect(api.listSafetyBackups()).resolves.toHaveLength(1);

    mockFetch(200, 'PK-safety', { 'Content-Type': 'application/zip' });
    const dl = await api.downloadSafetyBackup('safety.zip');
    expect(dl.filename).toBe('safety.zip');
    expect(dl.blob.size).toBeGreaterThan(0);

    mockFetch(200, JSON.stringify({ propertyName: 'Musterhaus', requiresRelogin: false }));
    await expect(api.restoreSafetyBackup('safety.zip')).resolves.toMatchObject({
      propertyName: 'Musterhaus',
    });

    mockFetch(204, '');
    await expect(api.deleteSafetyBackup('safety.zip')).resolves.toBeUndefined();
  });
});
