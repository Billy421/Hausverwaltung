import { useEffect, useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AI_VISION_DEFAULT_MODELS,
  AI_VISION_PROVIDER_LABELS,
  type AiVisionModelOption,
  type AiVisionProvider,
  type AiVisionTestResult,
} from '@hausverwaltung/shared';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

const PROVIDERS: AiVisionProvider[] = ['disabled', 'gemini', 'openai', 'openai_compatible'];

export function AiVisionSettingsCard() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const idPrefix = useId();

  const { data: config, isLoading } = useQuery({
    queryKey: ['ai-vision-config'],
    queryFn: api.getAiVisionConfig,
  });

  const [provider, setProvider] = useState<AiVisionProvider>('disabled');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434/v1');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [testResult, setTestResult] = useState<AiVisionTestResult | null>(null);
  const [liveModels, setLiveModels] = useState<AiVisionModelOption[] | null>(null);

  useEffect(() => {
    if (!config) return;
    setProvider(config.provider);
    setModel(config.model);
    setBaseUrl(config.baseUrl ?? 'http://127.0.0.1:11434/v1');
    setApiKey('');
  }, [config]);

  const handleProviderChange = (next: AiVisionProvider) => {
    setProvider(next);
    setTestResult(null);
    setLiveModels(null);
    if (next !== 'disabled') {
      setModel(
        config?.provider === next && config.model
          ? config.model
          : AI_VISION_DEFAULT_MODELS[next]
      );
      if (next === 'openai_compatible' && !baseUrl.trim()) {
        setBaseUrl('http://127.0.0.1:11434/v1');
      }
    }
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      api.updateAiVisionConfig({
        provider,
        model: provider === 'disabled' ? model.trim() : model.trim() || AI_VISION_DEFAULT_MODELS[provider],
        baseUrl: provider === 'openai_compatible' ? baseUrl.trim() : null,
        apiKey: apiKey.trim() || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ai-vision-config'] });
      setApiKey('');
      setTestResult(null);
      showSuccess('KI-Einstellungen gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const clearKeyMutation = useMutation({
    mutationFn: () =>
      api.updateAiVisionConfig({
        provider,
        model: model.trim() || undefined,
        baseUrl: provider === 'openai_compatible' ? baseUrl.trim() : null,
        clearApiKey: true,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ai-vision-config'] });
      setApiKey('');
      setTestResult(null);
      showSuccess('Gespeicherter API-Schlüssel wurde entfernt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Schlüssel konnte nicht entfernt werden.');
    },
  });

  const testMutation = useMutation({
    mutationFn: api.testAiVisionConnection,
    onSuccess: (res) => {
      setTestResult(res);
      showSuccess(res.message);
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.';
      setTestResult({
        ok: false,
        provider,
        model,
        message,
        latencyMs: 0,
      });
      showError(message);
    },
  });

  const loadModelsMutation = useMutation({
    mutationFn: () =>
      api.listAiVisionModels({
        provider,
        baseUrl: provider === 'openai_compatible' ? baseUrl.trim() : null,
        apiKey: apiKey.trim() || undefined,
      }),
    onSuccess: (res) => {
      setLiveModels(res.models);
      if (res.models.length === 0) {
        showError('Keine passenden Modelle beim Anbieter gefunden.');
        return;
      }
      if (!res.models.some((m) => m.id === model.trim())) {
        const preferred =
          res.models.find((m) => /flash/i.test(m.id) && !/lite/i.test(m.id)) ?? res.models[0];
        if (preferred) {
          setModel(preferred.id);
        }
      }
      showSuccess(`${res.models.length} verfügbare Modelle geladen.`);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Modelle konnten nicht geladen werden.');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  const providerId = `${idPrefix}-provider`;
  const modelId = `${idPrefix}-model`;
  const liveModelSelectId = `${idPrefix}-live-model`;
  const baseUrlId = `${idPrefix}-baseurl`;
  const apiKeyId = `${idPrefix}-apikey`;
  const apiKeyHintId = `${idPrefix}-apikey-hint`;

  const needsApiKey = provider === 'gemini' || provider === 'openai';
  const canLoadModels =
    provider !== 'disabled' &&
    (!needsApiKey ||
      apiKey.trim() !== '' ||
      Boolean(config?.hasApiKey && config.provider === provider));
  const hasUnsavedChanges =
    Boolean(config) &&
    (provider !== config!.provider ||
      model.trim() !== config!.model ||
      (provider === 'openai_compatible' &&
        baseUrl.trim() !== (config!.baseUrl ?? 'http://127.0.0.1:11434/v1')) ||
      apiKey.trim() !== '');

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-100 text-violet-800">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              KI-Zählererkennung (Fotos)
            </h2>
            <p className="text-sm text-slate-500">
              Extrahiert Zählernummern und Zählerstände automatisch aus einem oder mehreren Fotos – in der Web-App und in „HV Mobil“.
            </p>
          </div>
        </div>

        {config && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              config.configured
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                config.configured ? 'bg-emerald-600' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            {config.configured
              ? `Aktiv · ${AI_VISION_PROVIDER_LABELS[config.provider]}`
              : 'Nicht aktiviert'}
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="mt-4 h-32 animate-pulse rounded-lg bg-slate-100" />
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor={providerId} className="block text-xs font-medium text-slate-700">
                KI-Anbieter
              </label>
              <select
                id={providerId}
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as AiVisionProvider)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {AI_VISION_PROVIDER_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>

            {provider !== 'disabled' && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={modelId} className="block text-xs font-medium text-slate-700">
                    Vision-Modell
                  </label>
                  <button
                    type="button"
                    disabled={loadModelsMutation.isPending || !canLoadModels}
                    onClick={() => loadModelsMutation.mutate()}
                    title={
                      !canLoadModels
                        ? 'Bitte zuerst einen API-Schlüssel eingeben'
                        : 'Aktuell verfügbare Modelle direkt vom Anbieter abrufen'
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadModelsMutation.isPending ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {loadModelsMutation.isPending ? 'Lade…' : 'Verfügbare Modelle laden'}
                  </button>
                </div>
                <input
                  id={modelId}
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={AI_VISION_DEFAULT_MODELS[provider]}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                {liveModels && liveModels.length > 0 ? (
                  <div className="mt-1.5">
                    <label htmlFor={liveModelSelectId} className="sr-only">
                      Geladene Modelle vom Anbieter
                    </label>
                    <select
                      id={liveModelSelectId}
                      value={liveModels.some((m) => m.id === model.trim()) ? model.trim() : ''}
                      onChange={(e) => {
                        if (e.target.value) setModel(e.target.value);
                      }}
                      className="w-full rounded-lg border border-emerald-300 bg-emerald-50/50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="">
                        — Aus {liveModels.length} live geladenen Modellen wählen —
                      </option>
                      {liveModels.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.displayName && opt.displayName !== opt.id
                            ? `${opt.id} (${opt.displayName})`
                            : opt.id}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Klicken Sie auf „Verfügbare Modelle laden“, um aktuelle Modelle direkt vom
                    Anbieter abzurufen, oder geben Sie eine Modell-ID manuell ein.
                  </p>
                )}
              </div>
            )}
          </div>

          {provider === 'openai_compatible' && (
            <div>
              <label htmlFor={baseUrlId} className="block text-xs font-medium text-slate-700">
                API-Basis-URL (OpenAI-kompatibel)
              </label>
              <input
                id={baseUrlId}
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:11434/v1"
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Beispiele: <code>http://127.0.0.1:11434/v1</code> (Ollama) oder{' '}
                <code>http://127.0.0.1:1234/v1</code> (LM Studio). Das gewählte Modell muss
                Bilder (Vision) unterstützen.
              </p>
            </div>
          )}

          {provider !== 'disabled' && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={apiKeyId} className="block text-xs font-medium text-slate-700">
                  API-Schlüssel {needsApiKey ? '(erforderlich)' : '(optional für lokale Server)'}
                </label>
                {config?.hasApiKey && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                      Gespeichert: {config.apiKeyPreview}
                    </span>
                    <button
                      type="button"
                      disabled={clearKeyMutation.isPending}
                      onClick={() => clearKeyMutation.mutate()}
                      className="inline-flex items-center gap-1 text-rose-700 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Entfernen
                    </button>
                  </div>
                )}
              </div>
              <p id={apiKeyHintId} className="mt-0.5 text-xs text-slate-500">
                {config?.hasApiKey
                  ? 'Leer lassen, um den gespeicherten Schlüssel unverändert zu behalten.'
                  : needsApiKey
                    ? 'Wird ausschließlich lokal in Ihrer Datenbank gespeichert und nicht in Backups exportiert.'
                    : 'Bei lokalem Ollama/LM Studio meist nicht erforderlich.'}
              </p>
              <div className="relative mt-1">
                <input
                  id={apiKeyId}
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  aria-describedby={apiKeyHintId}
                  autoComplete="off"
                  placeholder={config?.hasApiKey ? 'Neuen Schlüssel zum Überschreiben eingeben…' : 'API-Schlüssel eingeben…'}
                  className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? 'API-Schlüssel verbergen' : 'API-Schlüssel anzeigen'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showApiKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Datenschutz-Hinweis */}
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <p>
              <strong>Datenschutz:</strong> Bei der Analyse werden ausschließlich die gewählten
              Zählerfotos sowie anonyme Zähler-Metadaten (Zählernummer, Art, Einheit, Standort und
              letzter Stand) übertragen – <strong>keine Mieter-, Adress- oder Vertragsdaten</strong>.
              Mit „Lokal / OpenAI-kompatibel“ bleiben auch die Fotos vollständig im eigenen Netz.
            </p>
          </div>

          {testResult && (
            <div
              role="status"
              aria-live="polite"
              className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            {provider !== 'disabled' && (
              <button
                type="button"
                disabled={testMutation.isPending || saveMutation.isPending || hasUnsavedChanges || !config?.configured}
                onClick={() => testMutation.mutate()}
                title={
                  hasUnsavedChanges
                    ? 'Bitte Änderungen zuerst speichern'
                    : !config?.configured
                      ? 'Bitte Konfiguration zuerst vollständig speichern'
                      : undefined
                }
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PlugZap className="h-4 w-4" aria-hidden="true" />
                {testMutation.isPending ? 'Teste Verbindung…' : 'Verbindung testen'}
              </button>
            )}
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Einstellungen speichern'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
