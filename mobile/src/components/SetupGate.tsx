import { useState, type FormEvent, type ReactNode } from 'react';
import { CheckCircle2, Home, Lock, RefreshCw, WifiOff } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { mobileApi } from '../lib/api';
import { normalizeServerUrl } from '../lib/storage';

export function SetupGate({ children }: { children: ReactNode }) {
  const {
    initialized,
    isConfigured,
    isOnline,
    authEnabled,
    isAuthenticated,
    lastSyncAt,
    serverUrl,
    configureServer,
    completeLogin,
  } = useApp();

  const [urlInput, setUrlInput] = useState(serverUrl || 'http://192.168.178.10:3000');
  const [testing, setTesting] = useState(false);
  const [testSuccess, setTestSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  if (!initialized) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-stone-50 p-6 text-slate-700">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow">
          <Home className="h-6 w-6" />
        </div>
        <p className="text-sm font-medium">HV Mobil wird gestartet…</p>
      </div>
    );
  }

  // Offline mit vorhandenem Cache niemals blockieren (z. B. im Heizungskeller)
  const allowOfflineBypass = !isOnline && Boolean(lastSyncAt);

  if (!isConfigured) {
    const handleConnect = async (e: FormEvent) => {
      e.preventDefault();
      setError(null);
      setTestSuccess(null);
      const normalized = normalizeServerUrl(urlInput);
      if (!normalized) {
        setError('Bitte geben Sie die Server-Adresse ein.');
        return;
      }

      setTesting(true);
      try {
        const health = await mobileApi.checkHealth(normalized);
        setTestSuccess(
          `Verbunden mit ${health.app ?? 'Hausverwaltung'} (v${health.version ?? '0.1.0'}).`
        );
        await configureServer(normalized);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Der Server konnte unter dieser Adresse nicht erreicht werden.'
        );
      } finally {
        setTesting(false);
      }
    };

    return (
      <div className="safe-top safe-bottom flex min-h-screen flex-col justify-center bg-stone-50 px-5 py-8">
        <div className="mx-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Home className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                HV Mobil einrichten
              </h1>
              <p className="text-xs text-slate-500">
                Mit Ihrem Hausverwaltung-Server verbinden
              </p>
            </div>
          </div>

          <form onSubmit={handleConnect} className="space-y-4">
            <div>
              <label
                htmlFor="hv-server-url"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Server-Adresse (LAN oder VPN)
              </label>
              <input
                id="hv-server-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="http://192.168.178.50:3000"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Die Adresse finden Sie auf dem PC unter „Backup &amp; Sicherheit → Mobiler Zugriff“.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {error}
              </div>
            )}

            {testSuccess && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{testSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={testing}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition active:scale-[0.99] hover:bg-emerald-800 disabled:opacity-60"
            >
              {testing && <RefreshCw className="h-4 w-4 animate-spin" />}
              <span>{testing ? 'Verbindung wird geprüft…' : 'Verbindung testen & speichern'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (authEnabled && !isAuthenticated && !allowOfflineBypass) {
    const handleLogin = async (e: FormEvent) => {
      e.preventDefault();
      setError(null);
      if (!password) {
        setError('Bitte Passwort eingeben.');
        return;
      }

      setLoggingIn(true);
      try {
        await completeLogin(password);
        setPassword('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
      } finally {
        setLoggingIn(false);
      }
    };

    return (
      <div className="safe-top safe-bottom flex min-h-screen flex-col justify-center bg-stone-50 px-5 py-8">
        <div className="mx-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Anmeldung
              </h1>
              <p className="truncate text-xs text-slate-500">
                {serverUrl || 'Lokaler Server'}
              </p>
            </div>
          </div>

          {!isOnline && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>Keine Internet-/VPN-Verbindung erkannt.</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="hv-login-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Hausverwaltung-Passwort
              </label>
              <input
                id="hv-login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition active:scale-[0.99] hover:bg-emerald-800 disabled:opacity-60"
            >
              {loggingIn && <RefreshCw className="h-4 w-4 animate-spin" />}
              <span>{loggingIn ? 'Wird angemeldet…' : 'Anmelden'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
