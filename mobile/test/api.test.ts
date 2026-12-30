import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildApiUrl, isNetworkOrServerError, mobileApi, UNAUTHORIZED_EVENT } from '../src/lib/api';
import { normalizeServerUrl, storage } from '../src/lib/storage';

describe('mobile API client', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    localStorage.clear();
    await storage.setServerUrl('http://192.168.178.50:3000/');
    await storage.setAuthToken('test-bearer-token');
  });

  it('normalizes server URLs and builds API paths cleanly', () => {
    expect(normalizeServerUrl('192.168.178.50:3000/')).toBe('http://192.168.178.50:3000');
    expect(buildApiUrl('https://hv.example.com/', '/api/health')).toBe(
      'https://hv.example.com/api/health'
    );
    expect(buildApiUrl('', 'api/health')).toBe('/api/health');
  });

  it('sends Bearer token header on requests', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ name: 'Testobjekt' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await mobileApi.getProperty();
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://192.168.178.50:3000/api/property',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-bearer-token',
        }),
      })
    );
  });

  it('dispatches unauthorized event on 401 response', async () => {
    const onUnauthorized = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Anmeldung erforderlich.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(mobileApi.getProperty()).rejects.toThrow('Anmeldung erforderlich.');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  });

  it('validates /api/health payload', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', app: 'hausverwaltung', version: '0.1.0' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const health = await mobileApi.checkHealth('http://100.64.1.2:3000');
    expect(health.status).toBe('ok');
    expect(health.app).toBe('hausverwaltung');
  });

  it('classifies AbortError and TimeoutError as network/server errors', () => {
    expect(
      isNetworkOrServerError(new DOMException('The operation was aborted.', 'AbortError'))
    ).toBe(true);
    expect(
      isNetworkOrServerError(new DOMException('The operation timed out.', 'TimeoutError'))
    ).toBe(true);
    expect(isNetworkOrServerError(new ApiError(400, 'Bad Request'))).toBe(false);
  });

  it('sends PUT /api/contacts/:id when updating a contact', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 3, email: 'neu@firma.de' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await mobileApi.updateContact(3, {
      phone: '0251 999888',
      mobile: null,
      email: 'neu@firma.de',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://192.168.178.50:3000/api/contacts/3',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          phone: '0251 999888',
          mobile: null,
          email: 'neu@firma.de',
        }),
      })
    );
  });

  it('sends PUT /api/tenants/:id when updating a tenant', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 12, mobile: '0172 1112223' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await mobileApi.updateTenant(12, {
      phone: null,
      mobile: '0172 1112223',
      email: 'mieter@beispiel.de',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://192.168.178.50:3000/api/tenants/12',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          phone: null,
          mobile: '0172 1112223',
          email: 'mieter@beispiel.de',
        }),
      })
    );
  });
});
