import type { DatabaseSync } from 'node:sqlite';
import {
  AI_VISION_DEFAULT_MODELS,
  aiVisionProviderSchema,
  type AiVisionConfigStatus,
  type AiVisionModelOption,
  type AiVisionProvider,
  type AiVisionTestResult,
  type ListAiVisionModelsInput,
  type ListAiVisionModelsResult,
  type UpdateAiVisionConfigInput,
} from '@hausverwaltung/shared';
import { toPlainRow } from '../db/connection.js';
import { AppError } from '../errors.js';

export const AI_VISION_SETTING_KEYS = {
  provider: 'ai_vision_provider',
  model: 'ai_vision_model',
  baseUrl: 'ai_vision_base_url',
  apiKey: 'ai_vision_api_key',
} as const;

const DEFAULT_OPENAI_COMPATIBLE_BASE_URL = 'http://127.0.0.1:11434/v1';
const OPENAI_BASE_URL = 'https://api.openai.com/v1';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const DEFAULT_VISION_TIMEOUT_MS = 60_000;
const TEST_CONNECTION_TIMEOUT_MS = 20_000;

export interface AiVisionRuntimeConfig {
  provider: AiVisionProvider;
  model: string;
  baseUrl: string | null;
  apiKey: string | null;
  updatedAt: string | null;
}

export interface AiVisionImageInput {
  mimeType: string;
  base64: string;
}

export interface CallAiVisionJsonOptions {
  systemPrompt: string;
  userPrompt: string;
  images?: AiVisionImageInput[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function getSettingRow(
  db: DatabaseSync,
  key: string
): { value: string; updated_at: string } | null {
  const row = toPlainRow<{ value: string; updated_at: string }>(
    db.prepare('SELECT value, updated_at FROM app_settings WHERE key = ?').get(key)
  );
  return row ?? null;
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

function maskApiKey(apiKey: string | null): string | null {
  if (!apiKey) return null;
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

export function normalizeAndValidateBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, 'Ungültige Basis-URL. Beispiel: http://127.0.0.1:11434/v1');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(400, 'Basis-URL muss mit http:// oder https:// beginnen.');
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new AppError(400, 'Basis-URL darf keine eingebetteten Zugangsdaten enthalten.');
  }

  return trimmed;
}

export function getAiVisionRuntimeConfig(db: DatabaseSync): AiVisionRuntimeConfig {
  const providerRow = getSettingRow(db, AI_VISION_SETTING_KEYS.provider);
  const modelRow = getSettingRow(db, AI_VISION_SETTING_KEYS.model);
  const baseUrlRow = getSettingRow(db, AI_VISION_SETTING_KEYS.baseUrl);
  const apiKeyRow = getSettingRow(db, AI_VISION_SETTING_KEYS.apiKey);

  const parsedProvider = aiVisionProviderSchema.safeParse(providerRow?.value ?? 'disabled');
  const provider: AiVisionProvider = parsedProvider.success ? parsedProvider.data : 'disabled';

  const defaultModel =
    provider === 'disabled' ? '' : AI_VISION_DEFAULT_MODELS[provider];
  const model = modelRow?.value?.trim() || defaultModel;

  const baseUrl =
    provider === 'openai_compatible'
      ? baseUrlRow?.value?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL
      : null;

  const apiKey = apiKeyRow?.value?.trim() || null;

  const timestamps = [
    providerRow?.updated_at,
    modelRow?.updated_at,
    baseUrlRow?.updated_at,
    apiKeyRow?.updated_at,
  ].filter((t): t is string => Boolean(t));
  timestamps.sort();
  const updatedAt = timestamps.length > 0 ? timestamps[timestamps.length - 1] : null;

  return {
    provider,
    model,
    baseUrl,
    apiKey,
    updatedAt,
  };
}

function isRuntimeConfigReady(cfg: AiVisionRuntimeConfig): boolean {
  if (cfg.provider === 'disabled') return false;
  if (!cfg.model) return false;
  if (cfg.provider === 'gemini' || cfg.provider === 'openai') {
    return Boolean(cfg.apiKey);
  }
  if (cfg.provider === 'openai_compatible') {
    return Boolean(cfg.baseUrl);
  }
  return false;
}

export function getAiVisionConfigStatus(db: DatabaseSync): AiVisionConfigStatus {
  const cfg = getAiVisionRuntimeConfig(db);
  return {
    provider: cfg.provider,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    hasApiKey: Boolean(cfg.apiKey),
    apiKeyPreview: maskApiKey(cfg.apiKey),
    configured: isRuntimeConfigReady(cfg),
    updatedAt: cfg.updatedAt,
  };
}

export function updateAiVisionConfig(
  db: DatabaseSync,
  input: UpdateAiVisionConfigInput
): AiVisionConfigStatus {
  const now = new Date().toISOString();
  const provider = input.provider;

  setSetting(db, AI_VISION_SETTING_KEYS.provider, provider, now);

  if (provider === 'disabled') {
    if (input.clearApiKey) {
      deleteSetting(db, AI_VISION_SETTING_KEYS.apiKey);
    }
    if (input.model !== undefined) {
      if (input.model.trim()) {
        setSetting(db, AI_VISION_SETTING_KEYS.model, input.model.trim(), now);
      } else {
        deleteSetting(db, AI_VISION_SETTING_KEYS.model);
      }
    }
    if (input.baseUrl !== undefined) {
      if (input.baseUrl && input.baseUrl.trim()) {
        setSetting(
          db,
          AI_VISION_SETTING_KEYS.baseUrl,
          normalizeAndValidateBaseUrl(input.baseUrl),
          now
        );
      } else {
        deleteSetting(db, AI_VISION_SETTING_KEYS.baseUrl);
      }
    }
    return getAiVisionConfigStatus(db);
  }

  const resolvedModel = input.model?.trim() || AI_VISION_DEFAULT_MODELS[provider];
  setSetting(db, AI_VISION_SETTING_KEYS.model, resolvedModel, now);

  if (provider === 'openai_compatible') {
    const rawBaseUrl = input.baseUrl?.trim() || DEFAULT_OPENAI_COMPATIBLE_BASE_URL;
    const validated = normalizeAndValidateBaseUrl(rawBaseUrl);
    setSetting(db, AI_VISION_SETTING_KEYS.baseUrl, validated, now);
  } else if (input.baseUrl !== undefined) {
    if (input.baseUrl && input.baseUrl.trim()) {
      setSetting(
        db,
        AI_VISION_SETTING_KEYS.baseUrl,
        normalizeAndValidateBaseUrl(input.baseUrl),
        now
      );
    } else {
      deleteSetting(db, AI_VISION_SETTING_KEYS.baseUrl);
    }
  }

  if (input.clearApiKey) {
    deleteSetting(db, AI_VISION_SETTING_KEYS.apiKey);
  } else if (input.apiKey !== undefined && input.apiKey.trim() !== '') {
    setSetting(db, AI_VISION_SETTING_KEYS.apiKey, input.apiKey.trim(), now);
  }

  return getAiVisionConfigStatus(db);
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AppError(
        504,
        'Zeitüberschreitung bei der KI-Anfrage. Bitte prüfen Sie Verbindung oder Modellgröße und versuchen Sie es erneut.'
      );
    }
    throw new AppError(
      502,
      `KI-Endpunkt nicht erreichbar (${err instanceof Error ? err.message : 'Netzwerkfehler'}).`
    );
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonFromAiText(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new AppError(502, 'Die KI hat eine leere Antwort zurückgegeben.');
  }

  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // Fallback: äußeres JSON-Objekt aus Fließtext herausschneiden
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      try {
        return JSON.parse(candidate.slice(startObj, endObj + 1));
      } catch {
        // continue
      }
    }
    const startArr = candidate.indexOf('[');
    const endArr = candidate.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      try {
        return JSON.parse(candidate.slice(startArr, endArr + 1));
      } catch {
        // continue
      }
    }
    throw new AppError(
      502,
      'Die KI-Antwort enthielt kein gültiges JSON-Format. Bitte erneut versuchen oder ein anderes Vision-Modell wählen.'
    );
  }
}

function buildHttpErrorMessage(
  provider: AiVisionProvider,
  status: number,
  bodySnippet: string
): AppError {
  if (status === 401 || status === 403) {
    return new AppError(
      502,
      'KI-Authentifizierung fehlgeschlagen (401/403). Bitte prüfen Sie den API-Schlüssel in den Einstellungen.'
    );
  }
  if (status === 404) {
    return new AppError(
      502,
      'KI-Modell oder Endpunkt wurde nicht gefunden (404). Bitte prüfen Sie Modellname und Basis-URL.'
    );
  }
  if (status === 429) {
    return new AppError(
      429,
      'KI-Kontingent oder Rate-Limit erreicht (429). Bitte kurz warten oder Tarif/Kontingent beim Anbieter prüfen.'
    );
  }
  const cleanSnippet = bodySnippet.replace(/\s+/g, ' ').trim().slice(0, 220);
  const providerHint =
    provider === 'openai_compatible' ? 'Lokaler KI-Endpunkt' : provider.toUpperCase();
  return new AppError(
    502,
    `${providerHint}-Fehler (HTTP ${status})${cleanSnippet ? `: ${cleanSnippet}` : '.'}`
  );
}

async function callGeminiVision(
  cfg: AiVisionRuntimeConfig,
  options: CallAiVisionJsonOptions
): Promise<string> {
  if (!cfg.apiKey) {
    throw new AppError(
      400,
      'Für Google Gemini ist ein API-Schlüssel erforderlich. Bitte in den Einstellungen hinterlegen.'
    );
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_VISION_TIMEOUT_MS;
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(cfg.model)}:generateContent`;

  const userParts: Array<Record<string, unknown>> = [{ text: options.userPrompt }];
  for (const img of options.images ?? []) {
    userParts.push({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64,
      },
    });
  }

  const res = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey,
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: options.systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: userParts,
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    },
    timeoutMs
  );

  const rawBody = await res.text();
  if (!res.ok) {
    throw buildHttpErrorMessage(cfg.provider, res.status, rawBody);
  }

  let parsed: {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
      finishReason?: string;
    }>;
  };
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new AppError(502, 'Ungültige JSON-Antwort von der Google Gemini API.');
  }

  const text = (parsed.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('\n')
    .trim();

  if (!text) {
    throw new AppError(502, 'Google Gemini hat keinen Textinhalt zurückgegeben.');
  }

  return text;
}

async function callOpenAiStyleVision(
  cfg: AiVisionRuntimeConfig,
  options: CallAiVisionJsonOptions
): Promise<string> {
  if (cfg.provider === 'openai' && !cfg.apiKey) {
    throw new AppError(
      400,
      'Für OpenAI ist ein API-Schlüssel erforderlich. Bitte in den Einstellungen hinterlegen.'
    );
  }

  const baseUrl =
    cfg.provider === 'openai'
      ? OPENAI_BASE_URL
      : normalizeAndValidateBaseUrl(cfg.baseUrl ?? DEFAULT_OPENAI_COMPATIBLE_BASE_URL);

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_VISION_TIMEOUT_MS;
  const url = `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const hasImages = Boolean(options.images && options.images.length > 0);
  const userContent: string | Array<Record<string, unknown>> = hasImages
    ? [
        { type: 'text', text: options.userPrompt },
        ...(options.images ?? []).map((img) => ({
          type: 'image_url',
          image_url: {
            url: `data:${img.mimeType};base64,${img.base64}`,
            ...(cfg.provider === 'openai' ? { detail: 'high' } : {}),
          },
        })),
      ]
    : options.userPrompt;

  const buildPayload = (includeResponseFormat: boolean) => ({
    model: cfg.model,
    temperature: 0.1,
    ...(includeResponseFormat ? { response_format: { type: 'json_object' } } : {}),
    messages: [
      { role: 'system', content: options.systemPrompt },
      { role: 'user', content: userContent },
    ],
  });

  let res = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(buildPayload(true)),
    },
    timeoutMs
  );
  let rawBody = await res.text();

  // Manche lokale OpenAI-kompatible Server unterstützen response_format nicht -> einmal ohne testen
  if (
    !res.ok &&
    cfg.provider === 'openai_compatible' &&
    res.status === 400 &&
    /response_format/i.test(rawBody)
  ) {
    res = await fetchWithTimeout(
      fetchImpl,
      url,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(buildPayload(false)),
      },
      timeoutMs
    );
    rawBody = await res.text();
  }

  if (!res.ok) {
    throw buildHttpErrorMessage(cfg.provider, res.status, rawBody);
  }

  let parsed: {
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
  };
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new AppError(502, 'Ungültige JSON-Antwort vom KI-Endpunkt.');
  }

  const content = parsed.choices?.[0]?.message?.content;
  let text = '';
  if (typeof content === 'string') {
    text = content.trim();
  } else if (Array.isArray(content)) {
    text = content
      .map((item) => item.text ?? '')
      .join('\n')
      .trim();
  }

  if (!text) {
    throw new AppError(502, 'Der KI-Endpunkt hat keinen Textinhalt zurückgegeben.');
  }

  return text;
}

export async function callAiVisionJson<T = unknown>(
  db: DatabaseSync,
  options: CallAiVisionJsonOptions
): Promise<{ data: T; provider: AiVisionProvider; model: string }> {
  const cfg = getAiVisionRuntimeConfig(db);
  if (cfg.provider === 'disabled') {
    throw new AppError(
      400,
      'Die KI-Zählererkennung ist deaktiviert. Bitte aktivieren Sie zuerst einen KI-Anbieter unter Einstellungen.'
    );
  }
  if (!isRuntimeConfigReady(cfg)) {
    throw new AppError(
      400,
      'Die KI-Zählererkennung ist noch nicht vollständig konfiguriert. Bitte prüfen Sie Anbieter, Modell und Zugangsdaten unter Einstellungen.'
    );
  }

  const rawText =
    cfg.provider === 'gemini'
      ? await callGeminiVision(cfg, options)
      : await callOpenAiStyleVision(cfg, options);

  const data = extractJsonFromAiText(rawText) as T;
  return {
    data,
    provider: cfg.provider,
    model: cfg.model,
  };
}

export async function testAiVisionConnection(
  db: DatabaseSync,
  fetchImpl?: typeof fetch
): Promise<AiVisionTestResult> {
  const cfg = getAiVisionRuntimeConfig(db);
  if (cfg.provider === 'disabled') {
    throw new AppError(
      400,
      'Bitte wählen Sie zuerst einen KI-Anbieter aus und speichern Sie die Konfiguration.'
    );
  }

  const startedAt = Date.now();
  const result = await callAiVisionJson<{ ok?: boolean }>(db, {
    systemPrompt: 'Antworte ausschließlich mit gültigem JSON.',
    userPrompt: 'Antworte ausschließlich mit dem JSON-Objekt {"ok": true}.',
    timeoutMs: TEST_CONNECTION_TIMEOUT_MS,
    fetchImpl,
  });

  const latencyMs = Math.max(0, Date.now() - startedAt);
  return {
    ok: result.data?.ok !== false,
    provider: result.provider,
    model: result.model,
    message: `Verbindung erfolgreich (${result.model}, ${latencyMs} ms).`,
    latencyMs,
  };
}

const GEMINI_EXCLUDED_MODEL_RE =
  /(embedding|embed|imagen|veo|lyria|aqa|bison|gecko|tts|audio|live|learnlm|robotics|computer-use)/i;

const OPENAI_EXCLUDED_MODEL_RE =
  /(embedding|whisper|tts|dall-e|moderation|audio|realtime|transcribe|sora|babbage|davinci|instruct|search)/i;

function sortModelsNewestFirst(models: AiVisionModelOption[]): AiVisionModelOption[] {
  return [...models].sort((a, b) =>
    b.id.localeCompare(a.id, 'en', { numeric: true, sensitivity: 'base' })
  );
}

export async function listAiVisionModels(
  db: DatabaseSync,
  input: ListAiVisionModelsInput,
  fetchImpl: typeof fetch = fetch
): Promise<ListAiVisionModelsResult> {
  if (input.provider === 'disabled') {
    throw new AppError(400, 'Bitte wählen Sie zuerst einen KI-Anbieter aus.');
  }

  const savedCfg = getAiVisionRuntimeConfig(db);
  // Gespeicherten API-Schlüssel nur wiederverwenden, wenn der Anbieter übereinstimmt
  const effectiveApiKey =
    input.apiKey?.trim() ||
    (savedCfg.provider === input.provider ? savedCfg.apiKey : null);

  if (input.provider === 'gemini') {
    if (!effectiveApiKey) {
      throw new AppError(
        400,
        'Bitte geben Sie zuerst einen Google-Gemini-API-Schlüssel ein, um verfügbare Modelle zu laden.'
      );
    }

    const res = await fetchWithTimeout(
      fetchImpl,
      `${GEMINI_API_BASE}?pageSize=100`,
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': effectiveApiKey,
        },
      },
      TEST_CONNECTION_TIMEOUT_MS
    );
    const rawBody = await res.text();
    if (!res.ok) {
      throw buildHttpErrorMessage('gemini', res.status, rawBody);
    }

    let parsed: {
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new AppError(502, 'Ungültige Modellliste von der Google Gemini API.');
    }

    const options: AiVisionModelOption[] = [];
    for (const item of parsed.models ?? []) {
      const methods = item.supportedGenerationMethods ?? [];
      if (!methods.includes('generateContent')) continue;
      const id = (item.name ?? '').replace(/^models\//, '').trim();
      if (!id || !/^gemini/i.test(id) || GEMINI_EXCLUDED_MODEL_RE.test(id)) continue;
      options.push({
        id,
        displayName: item.displayName?.trim() || null,
      });
    }

    return {
      provider: 'gemini',
      models: sortModelsNewestFirst(options),
    };
  }

  if (input.provider === 'openai' && !effectiveApiKey) {
    throw new AppError(
      400,
      'Bitte geben Sie zuerst einen OpenAI-API-Schlüssel ein, um verfügbare Modelle zu laden.'
    );
  }

  const baseUrl =
    input.provider === 'openai'
      ? OPENAI_BASE_URL
      : normalizeAndValidateBaseUrl(
          input.baseUrl?.trim() ||
            (savedCfg.provider === 'openai_compatible' ? savedCfg.baseUrl : null) ||
            DEFAULT_OPENAI_COMPATIBLE_BASE_URL
        );

  const headers: Record<string, string> = {};
  if (effectiveApiKey) {
    headers.Authorization = `Bearer ${effectiveApiKey}`;
  }

  const res = await fetchWithTimeout(
    fetchImpl,
    `${baseUrl}/models`,
    {
      method: 'GET',
      headers,
    },
    TEST_CONNECTION_TIMEOUT_MS
  );
  const rawBody = await res.text();
  if (!res.ok) {
    throw buildHttpErrorMessage(input.provider, res.status, rawBody);
  }

  let parsed: { data?: Array<{ id?: string }> };
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new AppError(502, 'Ungültige Modellliste vom KI-Endpunkt.');
  }

  const rawIds = (parsed.data ?? [])
    .map((m) => m.id?.trim() ?? '')
    .filter(Boolean);

  if (input.provider === 'openai') {
    const filtered = rawIds
      .filter((id) => /^(gpt-|o[1-9]|chatgpt-)/i.test(id) && !OPENAI_EXCLUDED_MODEL_RE.test(id))
      .map((id) => ({ id, displayName: null }));
    return {
      provider: 'openai',
      models: sortModelsNewestFirst(filtered),
    };
  }

  const localModels = Array.from(new Set(rawIds))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))
    .map((id) => ({ id, displayName: null }));

  return {
    provider: 'openai_compatible',
    models: localModels,
  };
}
