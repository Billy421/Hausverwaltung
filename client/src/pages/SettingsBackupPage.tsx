import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Database,
  Download,
  HardDriveDownload,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Moon,
  ShieldCheck,
  ShieldOff,
  Sun,
} from 'lucide-react';
import { formatDateTimeDe, formatFileSize } from '@hausverwaltung/shared';
import { useToast } from '../components/ui/ToastProvider';
import { api, ApiError } from '../lib/api';
import { useTheme, type ThemePreference } from '../lib/theme';

export function SettingsBackupPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const { preference, systemTheme, setPreference } = useTheme();

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    description: string;
    icon: typeof Monitor;
  }> = [
    {
      value: 'system',
      label: 'System',
      description: `Automatisch (aktuell ${systemTheme === 'dark' ? 'dunkel' : 'hell'})`,
      icon: Monitor,
    },
    {
      value: 'light',
      label: 'Hell',
      description: 'Immer helles Design',
      icon: Sun,
    },
    {
      value: 'dark',
      label: 'Dunkel',
      description: 'Immer dunkles Design',
      icon: Moon,
    },
  ];

  const [downloadingBackup, setDownloadingBackup] = useState(false);

  // Setup password form
  const [setupPw, setSetupPw] = useState('');
  const [setupPwConfirm, setSetupPwConfirm] = useState('');

  // Change password form
  const [currentPwForChange, setCurrentPwForChange] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPwConfirm, setNewPwConfirm] = useState('');

  // Disable password form
  const [currentPwForDisable, setCurrentPwForDisable] = useState('');

  const { data: backupStatus } = useQuery({
    queryKey: ['backup-status'],
    queryFn: api.getBackupStatus,
  });

  const { data: authStatus } = useQuery({
    queryKey: ['auth-status'],
    queryFn: api.getAuthStatus,
  });

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      const res = await fetch(api.getBackupDownloadUrl());
      if (!res.ok) {
        throw new Error('Backup-Download fehlgeschlagen.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? 'hausverwaltung-backup.zip';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showSuccess('ZIP-Backup erfolgreich heruntergeladen.');
      await queryClient.invalidateQueries({ queryKey: ['backup-status'] });
    } catch (err) {
      showError(
        err instanceof Error ? err.message : 'Backup konnte nicht erstellt werden.'
      );
    } finally {
      setDownloadingBackup(false);
    }
  };

  const setupMutation = useMutation({
    mutationFn: (password: string) => api.setupPassword(password),
    onSuccess: async () => {
      setSetupPw('');
      setSetupPwConfirm('');
      showSuccess('Passwortschutz aktiviert.');
      await queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err) => {
      showError(err instanceof ApiError ? err.message : 'Fehler beim Aktivieren.');
    },
  });

  const changeMutation = useMutation({
    mutationFn: ({ current, next }: { current: string; next: string }) =>
      api.changePassword(current, next),
    onSuccess: async () => {
      setCurrentPwForChange('');
      setNewPw('');
      setNewPwConfirm('');
      showSuccess('Passwort erfolgreich geändert.');
      await queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err) => {
      showError(err instanceof ApiError ? err.message : 'Fehler beim Ändern.');
    },
  });

  const disableMutation = useMutation({
    mutationFn: (current: string) => api.disablePassword(current),
    onSuccess: async () => {
      setCurrentPwForDisable('');
      showSuccess('Passwortschutz deaktiviert.');
      await queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err) => {
      showError(err instanceof ApiError ? err.message : 'Fehler beim Deaktivieren.');
    },
  });

  const logoutMutation = useMutation({
    mutationFn: api.logout,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Backup & Sicherheit</h1>
        <p className="mt-1 text-sm text-slate-500">
          Darstellung, vollständige Datensicherung (Datenbank + Belegarchiv) und optionaler lokaler Passwortschutz
        </p>
      </div>

      {/* Section 1: Darstellung */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Monitor className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Darstellung</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Wählen Sie das Farbschema der Oberfläche. Standardmäßig folgt die Anwendung automatisch Ihrer Systemeinstellung.
            </p>
          </div>
        </div>

        <fieldset className="mt-5">
          <legend className="sr-only">Farbschema wählen</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = preference === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`relative flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20 ${
                    selected
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="radio"
                    name="theme-preference"
                    value={opt.value}
                    checked={selected}
                    onChange={() => setPreference(opt.value)}
                    className="sr-only"
                  />
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                      selected
                        ? 'border-emerald-300 bg-emerald-100 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          selected ? 'text-emerald-900' : 'text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-emerald-700" />}
                    </div>
                    <p
                      className={`mt-0.5 text-xs ${
                        selected ? 'text-emerald-800/80' : 'text-slate-500'
                      }`}
                    >
                      {opt.description}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      {/* Section 2: ZIP-Backup */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <HardDriveDownload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Ein-Klick-ZIP-Backup</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Erstellt einen konsistenten SQLite-Snapshot (<code>VACUUM INTO</code>) zusammen mit allen hochgeladenen Belegen und einem <code>manifest.json</code>.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadBackup}
            disabled={downloadingBackup}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloadingBackup ? 'Erstelle Backup…' : 'ZIP-Backup herunterladen'}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Database className="h-3.5 w-3.5" />
              Datenbankgröße
            </div>
            <p className="mt-1 text-base font-semibold text-slate-900">
              {backupStatus ? formatFileSize(backupStatus.dbSizeBytes) : '—'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-xs font-medium text-slate-500">Belege & Dokumente</p>
            <p className="mt-1 text-base font-semibold text-slate-900">
              {backupStatus
                ? `${backupStatus.documentCount} Dateien (${formatFileSize(
                    backupStatus.documentsTotalBytes
                  )})`
                : '—'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-xs font-medium text-slate-500">Letztes Backup</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {backupStatus
                ? backupStatus.lastBackupAt
                  ? formatDateTimeDe(backupStatus.lastBackupAt)
                  : 'Noch kein Backup erstellt'
                : '—'}
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-stone-50 p-3.5 text-xs text-slate-600">
          <strong className="text-slate-800">Wiederherstellung:</strong> Server beenden, das ZIP-Archiv entpacken und{' '}
          <code>hausverwaltung.db</code> nach <code>data/hausverwaltung.db</code> sowie den Ordner{' '}
          <code>documents/</code> nach <code>data/documents/</code> kopieren.
        </div>
      </div>

      {/* Section 3: Optionaler Passwortschutz */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Optionaler Passwortschutz</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Schützt alle API-Endpunkte und die Weboberfläche mit einem lokalen Zugangspasswort (z. B. bei Betrieb im Heimnetzwerk).
              </p>
            </div>
          </div>

          {authStatus?.enabled ? (
            <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              Aktiviert
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              <ShieldOff className="h-3.5 w-3.5" />
              Deaktiviert
            </span>
          )}
        </div>

        {!authStatus?.enabled ? (
          <form
            className="mt-6 max-w-md space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (setupPw.length < 6) {
                showError('Passwort muss mindestens 6 Zeichen lang sein.');
                return;
              }
              if (setupPw !== setupPwConfirm) {
                showError('Die Passwörter stimmen nicht überein.');
                return;
              }
              setupMutation.mutate(setupPw);
            }}
          >
            <div>
              <label
                htmlFor="hv-setup-password"
                className="block text-sm font-medium text-slate-700"
              >
                Neues Zugangspasswort (min. 6 Zeichen)
              </label>
              <input
                id="hv-setup-password"
                name="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={setupPw}
                onChange={(e) => setSetupPw(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="hv-setup-password-confirm"
                className="block text-sm font-medium text-slate-700"
              >
                Passwort wiederholen
              </label>
              <input
                id="hv-setup-password-confirm"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={setupPwConfirm}
                onChange={(e) => setSetupPwConfirm(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={setupMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              {setupMutation.isPending ? 'Aktiviert…' : 'Passwortschutz aktivieren'}
            </button>
          </form>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Change password */}
            <form
              className="space-y-3 rounded-lg border border-slate-200 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (newPw.length < 6) {
                  showError('Neues Passwort muss mindestens 6 Zeichen lang sein.');
                  return;
                }
                if (newPw !== newPwConfirm) {
                  showError('Die neuen Passwörter stimmen nicht überein.');
                  return;
                }
                changeMutation.mutate({ current: currentPwForChange, next: newPw });
              }}
            >
              <h3 className="text-sm font-semibold text-slate-900">Passwort ändern</h3>
              <div>
                <label
                  htmlFor="hv-change-current-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Aktuelles Passwort
                </label>
                <input
                  id="hv-change-current-password"
                  name="current-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={currentPwForChange}
                  onChange={(e) => setCurrentPwForChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="hv-change-new-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Neues Passwort (min. 6 Zeichen)
                </label>
                <input
                  id="hv-change-new-password"
                  name="new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="hv-change-new-password-confirm"
                  className="block text-xs font-medium text-slate-700"
                >
                  Neues Passwort wiederholen
                </label>
                <input
                  id="hv-change-new-password-confirm"
                  name="confirm-new-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPwConfirm}
                  onChange={(e) => setNewPwConfirm(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
                <button
                  type="submit"
                  disabled={changeMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0f172a] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e293b] disabled:opacity-50 dark:bg-[#3f3f46] dark:hover:bg-[#52525b]"
                >
                <KeyRound className="h-4 w-4" />
                {changeMutation.isPending ? 'Speichert…' : 'Passwort ändern'}
              </button>
            </form>

            {/* Disable password + Logout */}
            <div className="space-y-4">
              <form
                className="space-y-3 rounded-lg border border-rose-200 bg-rose-50/40 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  disableMutation.mutate(currentPwForDisable);
                }}
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Passwortschutz deaktivieren
                </h3>
                <p className="text-xs text-slate-600">
                  Nach dem Deaktivieren ist die Anwendung wieder ohne Anmeldung erreichbar.
                </p>
                <div>
                  <label
                    htmlFor="hv-disable-current-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Aktuelles Passwort bestätigen
                  </label>
                  <input
                    id="hv-disable-current-password"
                    name="current-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={currentPwForDisable}
                    onChange={(e) => setCurrentPwForDisable(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={disableMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  <ShieldOff className="h-4 w-4" />
                  {disableMutation.isPending ? 'Deaktiviert…' : 'Passwortschutz deaktivieren'}
                </button>
              </form>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 p-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">Aktuelle Sitzung</p>
                  <p className="text-xs text-slate-500">
                    Sperrt die Oberfläche sofort bis zur nächsten Passworteingabe.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  disabled={logoutMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-4 w-4" />
                  Abmelden
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
