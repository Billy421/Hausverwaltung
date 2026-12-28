import { Capacitor } from '@capacitor/core';
import { useEffect, useState, type FormEvent } from 'react';
import { formatDateDe } from '@hausverwaltung/shared';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { mobileApi } from '../lib/api';
import { clearCache, removeQueueItem, retryQueueItem } from '../lib/offlineDb';
import { normalizeServerUrl, storage, type ThemePreference } from '../lib/storage';

export function SettingsPage() {
  const navigate = useNavigate();
  const {
    serverUrl,
    authEnabled,
    isSyncing,
    queueItems,
    lastSyncAt,
    themePreference,
    otaState,
    configureServer,
    logoutDevice,
    syncNow,
    refreshQueue,
    setThemePreference,
    checkOtaUpdate,
    installOtaUpdate,
    resetOtaBundle,
    showToast,
  } = useApp();
  const isNativeApp = Capacitor.isNativePlatform();

  const [urlInput, setUrlInput] = useState(serverUrl);
  const [testingUrl, setTestingUrl] = useState(false);
  const [readerName, setReaderName] = useState('');

  useEffect(() => {
    setUrlInput(serverUrl);
  }, [serverUrl]);

  useEffect(() => {
    void storage.getDefaultReaderName().then(setReaderName);
  }, []);

  const handleSaveServerUrl = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeServerUrl(urlInput);
    if (!normalized) {
      showToast('Bitte gültige Server-URL eingeben.', 'error');
      return;
    }
    setTestingUrl(true);
    try {
      await mobileApi.checkHealth(normalized);
      await configureServer(normalized);
      showToast('Server-Verbindung gespeichert.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Server nicht erreichbar.', 'error');
    } finally {
      setTestingUrl(false);
    }
  };

  const handleRetryItem = async (id: string) => {
    await retryQueueItem(id);
    await refreshQueue();
    await syncNow();
  };

  const handleDeleteItem = async (id: string) => {
    await removeQueueItem(id);
    await refreshQueue();
    showToast('Eintrag aus der Warteschlange entfernt.', 'info');
  };

  const handleClearCache = async () => {
    await clearCache();
    showToast('Lokaler Lesecache geleert.', 'info');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Zurück"
          className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-base font-semibold">Einstellungen &amp; Sync</h2>
      </div>

      {/* Offline-Warteschlange */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            Offline-Warteschlange ({queueItems.length})
          </h3>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void syncNow()}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Jetzt syncen
          </button>
        </div>

        {queueItems.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />
            Alle Änderungen sind synchronisiert.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {queueItems.map((item) => (
              <li
                key={item.id}
                className={`rounded-xl border p-3 text-xs ${
                  item.status === 'failed'
                    ? 'border-rose-200 bg-rose-50'
                    : 'border-amber-200 bg-amber-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">{item.label}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {formatDateDe(item.createdAt.slice(0, 10))} · Versuche: {item.attempts}
                    </p>
                  </div>
                  <span className="font-semibold">
                    {item.status === 'failed' ? 'Fehler' : item.status === 'syncing' ? 'Läuft' : 'Wartet'}
                  </span>
                </div>
                {item.lastError && (
                  <p className="mt-1.5 flex items-start gap-1 text-[11px] text-rose-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{item.lastError}</span>
                  </p>
                )}
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRetryItem(item.id)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Erneut
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteItem(item.id)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 font-medium text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Verwerfen
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Server-Verbindung */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="mb-3 text-sm font-semibold">Server-Verbindung</h3>
        <form onSubmit={handleSaveServerUrl} className="space-y-3">
          <input
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="http://192.168.178.50:3000"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
          <button
            type="submit"
            disabled={testingUrl}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {testingUrl ? 'Prüfe Verbindung…' : 'Verbindung testen & speichern'}
          </button>
        </form>

        {authEnabled && (
          <button
            type="button"
            onClick={() => void logoutDevice()}
            className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700"
          >
            <LogOut className="h-4 w-4" />
            Auf diesem Gerät abmelden
          </button>
        )}
      </section>

      {/* Darstellung & Komfort */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Darstellung &amp; Zähler</h3>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'system', label: 'System' },
              { id: 'light', label: 'Hell' },
              { id: 'dark', label: 'Dunkel' },
            ] as Array<{ id: ThemePreference; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void setThemePreference(opt.id)}
              className={`min-h-[40px] rounded-xl border text-xs font-semibold ${
                themePreference === opt.id
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Standard-Ablesername
          </label>
          <input
            type="text"
            value={readerName}
            onChange={(e) => {
              setReaderName(e.target.value);
              void storage.setDefaultReaderName(e.target.value);
            }}
            placeholder="z. B. Michael"
            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
        </div>
      </section>

      {/* Cache */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Offline-Lesecache</h3>
        <p className="mt-1 text-xs text-slate-500">
          Letzte Aktualisierung: {lastSyncAt ? formatDateDe(lastSyncAt.slice(0, 10)) : 'Noch nie'}
        </p>
        <button
          type="button"
          onClick={() => void handleClearCache()}
          className="mt-3 min-h-[40px] w-full rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
        >
          Lesecache leeren
        </button>
      </section>

      {/* App-Version & Live-Updates */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">App-Version &amp; Live-Updates</h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              otaState.isOtaBundle
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {otaState.isOtaBundle ? 'Live-Update (OTA)' : 'APK-Basis'}
          </span>
        </div>

        <dl className="space-y-1 text-xs text-slate-600">
          <div className="flex items-center justify-between gap-2">
            <dt>Web-Version</dt>
            <dd className="font-mono font-semibold text-slate-900">{otaState.currentVersion}</dd>
          </div>
          {otaState.nativeVersion && (
            <div className="flex items-center justify-between gap-2">
              <dt>Native APK-Version</dt>
              <dd className="font-mono font-medium text-slate-800">{otaState.nativeVersion}</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <dt>Zuletzt geprüft</dt>
            <dd>
              {otaState.lastCheckedAt
                ? formatDateDe(otaState.lastCheckedAt.slice(0, 10))
                : 'Noch nie'}
            </dd>
          </div>
        </dl>

        {otaState.status === 'up-to-date' && (
          <p className="flex items-center gap-1.5 text-xs text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />
            Die App ist auf dem neuesten Stand.
          </p>
        )}

        {otaState.status === 'unavailable' && (
          <p className="text-xs text-slate-500">
            Auf dem Server ist derzeit kein Live-Update-Paket vorhanden.
          </p>
        )}

        {otaState.error && (
          <p className="flex items-start gap-1.5 text-xs text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{otaState.error}</span>
          </p>
        )}

        {otaState.availableUpdate && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
            <p className="font-semibold">
              Update verfügbar: {otaState.availableUpdate.version}
            </p>
            <p className="text-[11px] text-emerald-800">
              Größe: {(otaState.availableUpdate.sizeBytes / 1024).toFixed(0)} KB
              {otaState.availableUpdate.builtAt
                ? ` · Erstellt: ${formatDateDe(otaState.availableUpdate.builtAt.slice(0, 10))}`
                : ''}
            </p>
            {isNativeApp ? (
              <button
                type="button"
                disabled={otaState.status === 'downloading'}
                onClick={() => void installOtaUpdate()}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 text-xs font-semibold text-white disabled:opacity-60"
              >
                {otaState.status === 'downloading' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {otaState.status === 'downloading'
                  ? 'Installiere Update…'
                  : 'Update jetzt installieren & neu starten'}
              </button>
            ) : (
              <p className="text-[11px] text-emerald-900">
                Hinweis: Live-Updates können nur in der installierten Android-App angewendet werden.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={otaState.status === 'checking' || otaState.status === 'downloading'}
            onClick={() => void checkOtaUpdate({ silent: false })}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${otaState.status === 'checking' ? 'animate-spin' : ''}`}
            />
            {otaState.status === 'checking' ? 'Prüfe…' : 'Nach Update suchen'}
          </button>

          {isNativeApp && otaState.isOtaBundle && (
            <button
              type="button"
              onClick={() => void resetOtaBundle()}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Auf APK-Standardversion zurücksetzen
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
