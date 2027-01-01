import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrations.js';
import {
  extractJsonFromAiText,
  getAiVisionConfigStatus,
  listAiVisionModels,
  testAiVisionConnection,
  updateAiVisionConfig,
} from '../src/services/aiVisionService.js';
import { extractMeterReadingsFromPhotos } from '../src/services/meterPhotoExtractionService.js';
import { createMeter, createMeterReading } from '../src/services/meterService.js';
import { extractZipEntries } from '../src/services/zipReader.js';

// 1x1 transparent PNG
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('KI-Vision-Einstellungen & Zählerfoto-Extraktion', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;
  let tmpDbPath: string;

  beforeEach(() => {
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-ai-meter-docs-'));
    tmpDbPath = path.join(tmpDocsDir, 'test.db');
    app = buildApp({
      dbPath: tmpDbPath,
      documentsDir: tmpDocsDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tmpDocsDir, { recursive: true, force: true });
  });

  it('speichert KI-Einstellungen, maskiert den API-Schlüssel und schließt ihn aus Backups aus', async () => {
    const initial = await app.inject({ method: 'GET', url: '/api/settings/ai-vision' });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({
      provider: 'disabled',
      configured: false,
      hasApiKey: false,
      apiKeyPreview: null,
    });

    const saveGemini = await app.inject({
      method: 'PUT',
      url: '/api/settings/ai-vision',
      payload: {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        apiKey: 'AIzaSySecretTestKey123456',
      },
    });
    expect(saveGemini.statusCode).toBe(200);
    const saved = saveGemini.json();
    expect(saved.provider).toBe('gemini');
    expect(saved.model).toBe('gemini-2.5-flash');
    expect(saved.configured).toBe(true);
    expect(saved.hasApiKey).toBe(true);
    expect(saved.apiKeyPreview).toBe('AIza…3456');
    expect(JSON.stringify(saved)).not.toContain('AIzaSySecretTestKey123456');

    // Sicherstellen, dass der API-Key nicht im ZIP-Backup landet
    const backupRes = await app.inject({ method: 'GET', url: '/api/backup/download' });
    expect(backupRes.statusCode).toBe(200);
    const entries = extractZipEntries(backupRes.rawPayload);
    const dbBuffer = entries.get('hausverwaltung.db');
    expect(dbBuffer).toBeDefined();
    expect(dbBuffer!.toString('utf8')).not.toContain('AIzaSySecretTestKey123456');

    // Schlüssel entfernen
    const cleared = await app.inject({
      method: 'PUT',
      url: '/api/settings/ai-vision',
      payload: {
        provider: 'gemini',
        clearApiKey: true,
      },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().hasApiKey).toBe(false);
    expect(cleared.json().configured).toBe(false);

    // Ungültige Base-URL bei openai_compatible ablehnen
    const badUrl = await app.inject({
      method: 'PUT',
      url: '/api/settings/ai-vision',
      payload: {
        provider: 'openai_compatible',
        baseUrl: 'ftp://localhost:11434/v1',
      },
    });
    expect(badUrl.statusCode).toBe(400);
  });

  it('extrahiert mehrere Zähler aus einem Foto über Gemini, matcht exakt/normalisiert/fuzzy und prüft Plausibilität', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      const m1 = createMeter(db, {
        unitId: null,
        meterType: 'electricity',
        meterNumber: '1EMH0012345678',
        location: 'Keller Zählerschrank',
        measurementUnit: 'kWh',
        isActive: true,
      });
      createMeterReading(db, m1.id, {
        readingDate: '2026-01-01',
        readingValue: 14000,
        readingType: 'initial',
      });

      const m2 = createMeter(db, {
        unitId: null,
        meterType: 'cold_water',
        meterNumber: '00-987654',
        location: 'Keller Wasserleiste',
        measurementUnit: 'm³',
        isActive: true,
      });
      createMeterReading(db, m2.id, {
        readingDate: '2026-01-01',
        readingValue: 120.5,
        readingType: 'initial',
      });

      const m3 = createMeter(db, {
        unitId: null,
        meterType: 'gas',
        meterNumber: 'G4-5500881',
        location: 'Heizungsraum',
        measurementUnit: 'm³',
        isActive: true,
      });
      createMeterReading(db, m3.id, {
        readingDate: '2026-01-01',
        readingValue: 500,
        readingType: 'initial',
      });

      updateAiVisionConfig(db, {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        apiKey: 'AIzaTestKey9999',
      });

      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toContain('generativelanguage.googleapis.com');
        expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe(
          'AIzaTestKey9999'
        );
        const body = JSON.parse(String(init?.body));
        expect(body.contents[0].parts[1].inline_data.mime_type).toBe('image/png');

        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        meters: [
                          {
                            meterNumber: '1EMH0012345678',
                            readingValue: 14520.5,
                            unit: 'kWh',
                            meterType: 'electricity',
                            obisCode: '1.8.0',
                            confidence: 'high',
                            note: null,
                          },
                          {
                            meterNumber: '987654',
                            readingValue: 110.2,
                            unit: 'm³',
                            meterType: 'cold_water',
                            obisCode: null,
                            confidence: 'medium',
                            note: 'Leichte Spiegelung',
                          },
                          {
                            meterNumber: 'G4-55O0881',
                            readingValue: 5400,
                            unit: 'm³',
                            meterType: 'gas',
                            obisCode: null,
                            confidence: 'low',
                            note: 'Komma schwer lesbar',
                          },
                          {
                            meterNumber: 'UNBEKANNT-999',
                            readingValue: 42.1,
                            unit: 'm³',
                            meterType: 'hot_water',
                            obisCode: null,
                            confidence: 'medium',
                            note: null,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const result = await extractMeterReadingsFromPhotos(
        db,
        {
          photos: [
            {
              fileName: 'IMG_20261231_101500.png',
              mimeType: 'image/png',
              contentBase64: TINY_PNG_BASE64,
            },
          ],
        },
        { fetchImpl: mockFetch }
      );

      expect(result.provider).toBe('gemini');
      expect(result.photoCount).toBe(1);
      expect(result.candidates).toHaveLength(4);

      // 1. Exakt + plausibler Verbrauch
      expect(result.candidates[0]).toMatchObject({
        matchedMeterId: m1.id,
        matchMethod: 'exact',
        detectedReadingValue: 14520.5,
        computedConsumption: 520.5,
        capturedDate: '2026-12-31',
      });
      expect(result.candidates[0].warnings).toHaveLength(0);

      // 2. Normalisiert (führende Nullen & Bindestrich ignoriert) + Rückwärtsgang-Warnung
      expect(result.candidates[1]).toMatchObject({
        matchedMeterId: m2.id,
        matchMethod: 'normalized',
      });
      expect(
        result.candidates[1].warnings.some((w) => w.includes('unter dem letzten Stand'))
      ).toBe(true);

      // 3. Fuzzy (O statt 0) + Faktor-10-Sprung-Warnung + low confidence
      expect(result.candidates[2]).toMatchObject({
        matchedMeterId: m3.id,
        matchMethod: 'fuzzy',
      });
      expect(
        result.candidates[2].warnings.some((w) => w.includes('Kommastelle'))
      ).toBe(true);

      // 4. Unbekannte Nummer
      expect(result.candidates[3]).toMatchObject({
        matchedMeterId: null,
        matchMethod: 'unmatched',
      });
    } finally {
      db.close();
    }
  });

  it('unterstützt OpenAI und lokale OpenAI-kompatible Endpunkte (inkl. response_format-Fallback) sowie Verbindungstest', async () => {
    const db = openDatabase(':memory:');
    runMigrations(db);
    try {
      updateAiVisionConfig(db, {
        provider: 'openai_compatible',
        model: 'qwen2.5vl:7b',
        baseUrl: 'http://127.0.0.1:11434/v1/',
      });
      expect(getAiVisionConfigStatus(db)).toMatchObject({
        provider: 'openai_compatible',
        baseUrl: 'http://127.0.0.1:11434/v1',
        configured: true,
      });

      let callCount = 0;
      const mockLocalFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        callCount += 1;
        expect(String(input)).toBe('http://127.0.0.1:11434/v1/chat/completions');
        const body = JSON.parse(String(init?.body));
        if (callCount === 1 && body.response_format) {
          return new Response('response_format is not supported by this backend', {
            status: 400,
          });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '```json\n{"ok": true}\n```',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const testRes = await testAiVisionConnection(db, mockLocalFetch);
      expect(testRes.ok).toBe(true);
      expect(callCount).toBe(2);

      // JSON-Extraktor mit Markdown-Fence prüfen
      expect(extractJsonFromAiText('Ergebnis:\n```json\n{"meters": []}\n```')).toEqual({
        meters: [],
      });

      // Live-Modellliste für Gemini (filtert Embedding/TTS raus, neueste zuerst)
      const mockGeminiModelsFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toContain('generativelanguage.googleapis.com/v1beta/models');
        expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIzaLiveKey');
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3-flash-preview',
                displayName: 'Gemini 3 Flash Preview',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/text-embedding-004',
                displayName: 'Embedding',
                supportedGenerationMethods: ['embedContent'],
              },
              {
                name: 'models/gemini-2.5-flash-tts',
                displayName: 'TTS',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const geminiModels = await listAiVisionModels(
        db,
        { provider: 'gemini', apiKey: 'AIzaLiveKey' },
        mockGeminiModelsFetch
      );
      expect(geminiModels.models.map((m) => m.id)).toEqual([
        'gemini-3-flash-preview',
        'gemini-2.5-flash',
      ]);

      // Gespeicherter Schlüssel eines anderen Anbieters wird nicht fremdverwendet
      updateAiVisionConfig(db, { provider: 'gemini', apiKey: 'AIzaSavedOnlyForGemini' });
      await expect(
        listAiVisionModels(db, { provider: 'openai' }, mockGeminiModelsFetch)
      ).rejects.toThrow(/OpenAI-API-Schlüssel/);
    } finally {
      db.close();
    }
  });

  it('speichert Batch-Ablesungen transaktional und verknüpft ein Mehrfach-Zählerfoto ohne Datei-Duplikat mit allen Ablesungen', async () => {
    const m1Res = await app.inject({
      method: 'POST',
      url: '/api/meters',
      payload: {
        meterType: 'electricity',
        meterNumber: 'STROM-01',
        measurementUnit: 'kWh',
      },
    });
    const m2Res = await app.inject({
      method: 'POST',
      url: '/api/meters',
      payload: {
        meterType: 'electricity',
        meterNumber: 'STROM-02',
        measurementUnit: 'kWh',
      },
    });
    const m1 = m1Res.json();
    const m2 = m2Res.json();

    const batchRes = await app.inject({
      method: 'POST',
      url: '/api/meters/readings/batch',
      payload: {
        attachPhotos: true,
        photos: [
          {
            fileName: 'zaehlerschrank.png',
            mimeType: 'image/png',
            contentBase64: TINY_PNG_BASE64,
            capturedDate: '2026-12-31',
          },
        ],
        entries: [
          {
            meterId: m1.id,
            readingDate: '2026-12-31',
            readingValue: 1234.5,
            readingType: 'initial',
            readerName: 'Michael',
            photoIndex: 0,
          },
          {
            meterId: m2.id,
            readingDate: '2026-12-31',
            readingValue: 6789.0,
            readingType: 'initial',
            readerName: 'Michael',
            photoIndex: 0,
          },
        ],
      },
    });

    expect(batchRes.statusCode).toBe(201);
    const batch = batchRes.json();
    expect(batch.createdCount).toBe(2);
    expect(batch.attachedPhotoCount).toBe(1);
    expect(batch.createdReadingIds).toHaveLength(2);
    expect(batch.attachedDocumentIds).toHaveLength(1);

    // Beide Ablesungen finden dasselbe Belegfoto über GET /api/documents?meterReadingId=...
    const docsForFirst = await app.inject({
      method: 'GET',
      url: `/api/documents?meterReadingId=${batch.createdReadingIds[0]}`,
    });
    const docsForSecond = await app.inject({
      method: 'GET',
      url: `/api/documents?meterReadingId=${batch.createdReadingIds[1]}`,
    });

    expect(docsForFirst.json()).toHaveLength(1);
    expect(docsForSecond.json()).toHaveLength(1);
    expect(docsForFirst.json()[0].id).toBe(docsForSecond.json()[0].id);
    expect(docsForFirst.json()[0].meterReadingIds).toEqual(
      expect.arrayContaining(batch.createdReadingIds)
    );

    // Chronologie-Fehler im zweiten Eintrag rollt den gesamten Batch zurück
    const invalidBatch = await app.inject({
      method: 'POST',
      url: '/api/meters/readings/batch',
      payload: {
        attachPhotos: true,
        photos: [
          {
            fileName: 'neu.png',
            mimeType: 'image/png',
            contentBase64: TINY_PNG_BASE64,
            capturedDate: '2027-01-15',
          },
        ],
        entries: [
          {
            meterId: m1.id,
            readingDate: '2027-01-15',
            readingValue: 1300,
            readingType: 'regular',
            photoIndex: 0,
          },
          {
            meterId: m2.id,
            readingDate: '2027-01-15',
            readingValue: 100, // kleiner als 6789 -> Fehler!
            readingType: 'regular',
            photoIndex: 0,
          },
        ],
      },
    });
    expect(invalidBatch.statusCode).toBe(400);

    // Sicherstellen, dass m1 keinen neuen Stand erhalten hat
    const m1After = (await app.inject({ method: 'GET', url: `/api/meters/${m1.id}` })).json();
    expect(m1After.readings).toHaveLength(1);
  });
});
