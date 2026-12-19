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
});
