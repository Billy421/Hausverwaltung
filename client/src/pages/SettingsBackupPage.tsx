import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  HardDriveDownload,
  History,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  formatDateDe,
  formatDateTimeDe,
  formatFileSize,
  type BackupInspectResult,
  type BackupRestoreResult,
  type SafetyBackupItem,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { AiVisionSettingsCard } from '../components/settings/AiVisionSettingsCard';
import { useToast } from '../components/ui/ToastProvider';
import { api, ApiError } from '../lib/api';
import { useTheme, type ThemePreference } from '../lib/theme';

const MAX_BACKUP_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB

type RestoreTarget =
  | { kind: 'upload'; file: File; password?: string; label: string }
  | { kind: 'safety'; item: SafetyBackupItem; label: string };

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
  const [encryptBackup, setEncryptBackup] = useState(false);
  const [backupPw, setBackupPw] = useState('');
  const [backupPwConfirm, setBackupPwConfirm] = useState('');
  const [showBackupPw, setShowBackupPw] = useState(false);
  const backupPwRef = useRef<HTMLInputElement>(null);
  const backupPwConfirmRef = useRef<HTMLInputElement>(null);

  // Restore state
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [showRestorePw, setShowRestorePw] = useState(false);
  const [inspectingBackup, setInspectingBackup] = useState(false);
  const [inspectResult, setInspectResult] = useState<BackupInspectResult | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget | null>(null);
  const [lastRestoreResult, setLastRestoreResult] = useState<BackupRestoreResult | null>(null);
  const [safetyToDelete, setSafetyToDelete] = useState<SafetyBackupItem | null>(null);
  const [downloadingSafety, setDownloadingSafety] = useState<string | null>(null);

  const restoreFileInputRef = useRef<HTMLInputElement>(null);
  const restorePasswordRef = useRef<HTMLInputElement>(null);
  const restoreDialogRef = useRef<HTMLDialogElement>(null);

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

  const { data: networkInfo } = useQuery({
    queryKey: ['network-info'],
    queryFn: api.getNetworkInfo,
  });

  const { data: mobileOtaManifest } = useQuery({
    queryKey: ['mobile-ota-manifest'],
    queryFn: api.getMobileOtaManifest,
  });

  const { data: safetyBackups = [] } = useQuery({
    queryKey: ['safety-backups'],
    queryFn: api.listSafetyBackups,
  });

  const { data: authStatus } = useQuery({
    queryKey: ['auth-status'],
    queryFn: api.getAuthStatus,
  });

  const handleDownloadBackup = async (e?: React.FormEvent) => {
    e?.preventDefault();

    if (encryptBackup) {
      if (backupPw.length < 8) {
        showError('Das Backup-Passwort muss mindestens 8 Zeichen lang sein.');
        backupPwRef.current?.focus();
        return;
      }
      if (backupPw !== backupPwConfirm) {
        showError('Die Backup-Passwörter stimmen nicht überein.');
        backupPwConfirmRef.current?.focus();
        return;
      }
    }

    setDownloadingBackup(true);
    try {
      const { blob, filename, encrypted } = await api.downloadBackup(
        encryptBackup ? backupPw : undefined
      );

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      if (encryptBackup) {
        setBackupPw('');
        setBackupPwConfirm('');
        setShowBackupPw(false);
      }

      showSuccess(
        encrypted
          ? 'AES-256-verschlüsseltes ZIP-Backup erfolgreich heruntergeladen.'
          : 'ZIP-Backup erfolgreich heruntergeladen.'
      );
      await queryClient.invalidateQueries({ queryKey: ['backup-status'] });
    } catch (err) {
      showError(
        err instanceof Error ? err.message : 'Backup konnte nicht erstellt werden.'
      );
    } finally {
      setDownloadingBackup(false);
    }
  };

  const resetRestoreForm = () => {
    setRestoreFile(null);
    setRestorePassword('');
    setShowRestorePw(false);
    setInspectResult(null);
    setRestoreError(null);
    if (restoreFileInputRef.current) {
      restoreFileInputRef.current.value = '';
    }
  };

  const handleRestoreFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setInspectResult(null);
    setRestorePassword('');
    setShowRestorePw(false);
    setRestoreError(null);

    if (!file) {
      setRestoreFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.zip')) {
      setRestoreFile(null);
      setRestoreError('Bitte wählen Sie eine ZIP-Datei (.zip) aus.');
      e.target.value = '';
      return;
    }

    if (file.size === 0) {
      setRestoreFile(null);
      setRestoreError('Die ausgewählte ZIP-Datei ist leer.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_BACKUP_UPLOAD_BYTES) {
      setRestoreFile(null);
      setRestoreError('Die ausgewählte Datei überschreitet die maximale Größe von 250 MB.');
      e.target.value = '';
      return;
    }

    setRestoreFile(file);
  };

  const handleInspectBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreFile) {
      setRestoreError('Bitte wählen Sie zunächst eine Backup-ZIP-Datei aus.');
      restoreFileInputRef.current?.focus();
      return;
    }

    const needsPassword = Boolean(inspectResult?.encrypted && !inspectResult.decrypted);
    if (needsPassword && !restorePassword) {
      setRestoreError('Bitte geben Sie das Backup-Passwort ein.');
      restorePasswordRef.current?.focus();
      return;
    }

    setInspectingBackup(true);
    setRestoreError(null);
    try {
      const result = await api.inspectBackup(
        restoreFile,
        needsPassword ? restorePassword : undefined
      );
      setInspectResult(result);
      if (result.encrypted && !result.decrypted) {
        setTimeout(() => {
          restorePasswordRef.current?.focus();
        }, 0);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Das Backup konnte nicht geprüft werden.';
      setRestoreError(message);
      if (needsPassword) {
        restorePasswordRef.current?.focus();
      }
    } finally {
      setInspectingBackup(false);
    }
  };

  const openRestoreConfirm = (target: RestoreTarget) => {
    setRestoreTarget(target);
    restoreDialogRef.current?.showModal();
  };

  const closeRestoreConfirm = () => {
    if (restoring) return;
    restoreDialogRef.current?.close();
    setRestoreTarget(null);
  };

  const executeRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      const result =
        restoreTarget.kind === 'upload'
          ? await api.restoreBackup(restoreTarget.file, restoreTarget.password)
          : await api.restoreSafetyBackup(restoreTarget.item.filename);

      restoreDialogRef.current?.close();
      setRestoreTarget(null);
      setLastRestoreResult(result);
      resetRestoreForm();

      showSuccess(
        result.requiresRelogin
          ? 'Backup erfolgreich wiederhergestellt. Bitte melden Sie sich erneut an.'
          : 'Backup erfolgreich wiederhergestellt. Der vorherige Stand wurde als Sicherheitsbackup gesichert.'
      );
      await queryClient.invalidateQueries();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Wiederherstellung fehlgeschlagen.';
      restoreDialogRef.current?.close();
      setRestoreTarget(null);
      setRestoreError(message);
      showError(message);
    } finally {
      setRestoring(false);
    }
  };

  const handleDownloadSafetyBackup = async (filename: string) => {
    setDownloadingSafety(filename);
    try {
      const { blob } = await api.downloadSafetyBackup(filename);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : 'Sicherheitsbackup konnte nicht heruntergeladen werden.'
      );
    } finally {
      setDownloadingSafety(null);
    }
  };

  const deleteSafetyMutation = useMutation({
    mutationFn: (filename: string) => api.deleteSafetyBackup(filename),
    onSuccess: async () => {
      setSafetyToDelete(null);
      showSuccess('Sicherheitsbackup gelöscht.');
      await queryClient.invalidateQueries({ queryKey: ['safety-backups'] });
    },
    onError: (err) => {
      showError(
        err instanceof ApiError
          ? err.message
          : 'Sicherheitsbackup konnte nicht gelöscht werden.'
      );
    },
  });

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
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <HardDriveDownload className="h-5 w-5" />
          </div>
          <div>
            <h2 id="backup-section-heading" className="text-lg font-semibold text-slate-900">
              Ein-Klick-ZIP-Backup
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Erstellt einen konsistenten SQLite-Snapshot (<code>VACUUM INTO</code>) zusammen mit allen hochgeladenen Belegen und einem <code>manifest.json</code>.
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            <strong className="font-semibold">Datenschutz-Hinweis (DSGVO):</strong> Das Backup
            enthält personenbezogene Daten (Namen, Kontakte, IBANs, Kontoauszüge, Verträge und
            Belege). Wenn Sie Backups auf USB-Stick, NAS oder in einer Cloud (z. B. OneDrive,
            Google Drive, Dropbox) speichern, aktivieren Sie bitte unbedingt die
            AES-256-Verschlüsselung.
          </p>
        </div>

        <form
          aria-labelledby="backup-section-heading"
          onSubmit={handleDownloadBackup}
          className="mt-4 space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <input
                id="hv-backup-encrypt"
                name="encrypt-backup"
                type="checkbox"
                checked={encryptBackup}
                onChange={(e) => setEncryptBackup(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <label
                htmlFor="hv-backup-encrypt"
                className="cursor-pointer text-sm font-medium text-slate-800"
              >
                ZIP-Backup mit Passwort verschlüsseln (AES-256)
              </label>
            </div>

            <button
              type="submit"
              disabled={downloadingBackup}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {encryptBackup ? (
                <Lock className="h-4 w-4" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {downloadingBackup
                ? 'Erstelle Backup…'
                : encryptBackup
                  ? 'Verschlüsseltes Backup herunterladen'
                  : 'ZIP-Backup herunterladen'}
            </button>
          </div>

          {encryptBackup && (
            <fieldset className="space-y-3 border-t border-slate-200 pt-4">
              <legend className="sr-only">Passwort für Backup-Verschlüsselung</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="hv-backup-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Backup-Passwort (min. 8 Zeichen) <span aria-hidden="true">*</span>
                  </label>
                  <div className="relative mt-1">
                    <input
                      ref={backupPwRef}
                      id="hv-backup-password"
                      name="backup-password"
                      type={showBackupPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      aria-describedby="hv-backup-password-hint"
                      value={backupPw}
                      onChange={(e) => setBackupPw(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBackupPw((prev) => !prev)}
                      aria-pressed={showBackupPw}
                      aria-label={showBackupPw ? 'Passwort verbergen' : 'Passwort anzeigen'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    >
                      {showBackupPw ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="hv-backup-password-confirm"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Backup-Passwort wiederholen <span aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={backupPwConfirmRef}
                    id="hv-backup-password-confirm"
                    name="backup-password-confirm"
                    type={showBackupPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={backupPwConfirm}
                    onChange={(e) => setBackupPwConfirm(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
              <p id="hv-backup-password-hint" className="text-xs text-slate-600">
                Verwendet <strong>WinZip AES-256 (AE-2)</strong>. Ein verlorenes Passwort kann
                nicht wiederhergestellt werden. Zum Entpacken unter Windows wird ein
                AES-256-fähiges Programm benötigt (z. B. kostenloses <strong>7-Zip</strong>).
              </p>
            </fieldset>
          )}
        </form>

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
          <strong className="text-slate-800">Wiederherstellung:</strong> Sie können ein Backup
          direkt im Abschnitt <strong>„Backup wiederherstellen“</strong> darunter einspielen – der
          aktuelle Stand wird dabei automatisch vorher gesichert. Für den Notfall (wenn der Server
          nicht startet) lässt sich das ZIP-Archiv auch manuell entpacken (bei
          AES-256-Verschlüsselung z. B. mit <strong>7-Zip</strong>) und{' '}
          <code>hausverwaltung.db</code> nach <code>data/hausverwaltung.db</code> sowie{' '}
          <code>documents/</code> nach <code>data/documents/</code> kopieren.
        </div>
      </div>

      {/* Section 3: Backup wiederherstellen */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <ArchiveRestore className="h-5 w-5" />
          </div>
          <div>
            <h2 id="restore-section-heading" className="text-lg font-semibold text-slate-900">
              Backup wiederherstellen
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Stellt Datenbank und Belegarchiv aus einem unverschlüsselten oder
              AES-256-verschlüsselten Hausverwaltungs-ZIP wieder her. Vor dem Überschreiben wird
              automatisch ein Sicherheitsbackup des aktuellen Stands angelegt.
            </p>
          </div>
        </div>

        <form
          aria-labelledby="restore-section-heading"
          onSubmit={handleInspectBackup}
          className="mt-5 space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="hv-restore-file"
                className="block text-sm font-medium text-slate-800"
              >
                Backup-ZIP-Datei auswählen
              </label>
              <input
                ref={restoreFileInputRef}
                id="hv-restore-file"
                name="backup-file"
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                aria-describedby="hv-restore-file-hint"
                onChange={handleRestoreFileChange}
                className="mt-1.5 block w-full cursor-pointer rounded-lg border border-slate-300 bg-white text-sm text-slate-700 file:mr-3 file:cursor-pointer file:border-0 file:bg-slate-100 file:px-3.5 file:py-2 file:text-sm file:font-medium file:text-slate-800 hover:file:bg-slate-200 focus:border-emerald-600 focus:outline-none"
              />
              <p id="hv-restore-file-hint" className="mt-1 text-xs text-slate-500">
                Unterstützt ZIP-Backups der Hausverwaltung bis 250 MB (unverschlüsselt oder WinZip
                AES-256).
              </p>
            </div>

            {!inspectResult?.decrypted && (
              <button
                type="submit"
                disabled={inspectingBackup || !restoreFile}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0f172a] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1e293b] disabled:opacity-50 dark:bg-[#3f3f46] dark:hover:bg-[#52525b]"
              >
                <FileArchive className="h-4 w-4" />
                {inspectingBackup
                  ? 'Prüfe Backup…'
                  : inspectResult?.encrypted && !inspectResult.decrypted
                    ? 'Entschlüsseln & prüfen'
                    : 'Backup prüfen'}
              </button>
            )}
          </div>

          {inspectResult?.encrypted && !inspectResult.decrypted && (
            <div className="border-t border-slate-200 pt-4">
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <p>
                  Dieses Archiv ist verschlüsselt ({inspectResult.encryptionMethod ?? 'WinZip AES'}
                  ). Bitte geben Sie das Backup-Passwort ein, um den Inhalt vor der
                  Wiederherstellung zu prüfen.
                </p>
              </div>
              <div className="mt-3 max-w-md">
                <label
                  htmlFor="hv-restore-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Backup-Passwort <span aria-hidden="true">*</span>
                </label>
                <div className="relative mt-1">
                  <input
                    ref={restorePasswordRef}
                    id="hv-restore-password"
                    name="backup-restore-password"
                    type={showRestorePw ? 'text' : 'password'}
                    autoComplete="off"
                    required
                    aria-invalid={restoreError ? 'true' : undefined}
                    value={restorePassword}
                    onChange={(e) => {
                      setRestorePassword(e.target.value);
                      if (restoreError) setRestoreError(null);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePw((prev) => !prev)}
                    aria-pressed={showRestorePw}
                    aria-label={showRestorePw ? 'Passwort verbergen' : 'Passwort anzeigen'}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {showRestorePw ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {restoreError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{restoreError}</span>
            </div>
          )}

          {inspectResult?.decrypted && (
            <div
              role="status"
              className="space-y-4 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  <span>Backup erfolgreich geprüft</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 border border-slate-200">
                  {inspectResult.encrypted ? (
                    <>
                      <Lock className="h-3 w-3 text-emerald-700" />
                      {inspectResult.encryptionMethod ?? 'AES-256'}
                    </>
                  ) : (
                    'Unverschlüsselt'
                  )}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Objekt</dt>
                  <dd className="mt-0.5 truncate font-semibold text-slate-900">
                    {inspectResult.propertyName ?? '—'}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Erstellt am</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.createdAt ? formatDateTimeDe(inspectResult.createdAt) : 'Unbekannt'}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Datenbankgröße</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.dbSizeBytes !== null
                      ? formatFileSize(inspectResult.dbSizeBytes)
                      : '—'}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Belege</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.documentFilesCount ?? 0} Dateien
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Einheiten</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.unitsCount ?? 0}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Mieter</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.tenantsCount ?? 0}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Mietverträge</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.leasesCount ?? 0}
                  </dd>
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2.5">
                  <dt className="text-slate-500">Ausgaben</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {inspectResult.expensesCount ?? 0}
                  </dd>
                </div>
              </dl>

              {inspectResult.warnings.length > 0 && (
                <ul className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {inspectResult.warnings.map((warning, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={restoring || !restoreFile}
                  onClick={() => {
                    if (!restoreFile) return;
                    openRestoreConfirm({
                      kind: 'upload',
                      file: restoreFile,
                      password: inspectResult.encrypted ? restorePassword : undefined,
                      label: restoreFile.name,
                    });
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  Wiederherstellung starten…
                </button>
                <button
                  type="button"
                  onClick={resetRestoreForm}
                  disabled={restoring}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Auswahl zurücksetzen
                </button>
              </div>
            </div>
          )}
        </form>

        {lastRestoreResult && (
          <div
            role="status"
            className="mt-4 flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div className="space-y-0.5 text-xs">
                <p className="text-sm font-semibold text-emerald-900">
                  Wiederherstellung abgeschlossen ({lastRestoreResult.propertyName})
                </p>
                <p>
                  {lastRestoreResult.unitsCount} Einheiten, {lastRestoreResult.tenantsCount} Mieter,{' '}
                  {lastRestoreResult.leasesCount} Verträge, {lastRestoreResult.expensesCount}{' '}
                  Ausgaben und {lastRestoreResult.documentFilesCount} Belege wiederhergestellt.
                </p>
                <p>
                  Sicherheitsbackup des vorherigen Stands:{' '}
                  <code className="font-mono">{lastRestoreResult.safetyBackup.filename}</code> (
                  {formatFileSize(lastRestoreResult.safetyBackup.sizeBytes)})
                </p>
              </div>
            </div>
            {!lastRestoreResult.requiresRelogin && (
              <button
                type="button"
                disabled={downloadingSafety === lastRestoreResult.safetyBackup.filename}
                onClick={() =>
                  void handleDownloadSafetyBackup(lastRestoreResult.safetyBackup.filename)
                }
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Sicherheitsbackup laden
              </button>
            )}
          </div>
        )}

        {/* Automatische Sicherheitsbackups */}
        <div className="mt-6 border-t border-slate-200 pt-5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Automatische Sicherheitsbackups
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Gespeichert unter <code>data/pre-restore-backups/</code>. Vor jeder Wiederherstellung
            wird der bisherige Stand hier automatisch als unverschlüsseltes ZIP-Archiv abgelegt.
          </p>

          {safetyBackups.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
              Noch keine automatischen Sicherheitsbackups vorhanden.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200">
              {safetyBackups.map((item) => (
                <li
                  key={item.filename}
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium text-slate-900">
                      {item.filename}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDateTimeDe(item.createdAt)} · {formatFileSize(item.sizeBytes)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={downloadingSafety === item.filename}
                      onClick={() => void handleDownloadSafetyBackup(item.filename)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() =>
                        openRestoreConfirm({
                          kind: 'safety',
                          item,
                          label: item.filename,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Wiederherstellen
                    </button>
                    <button
                      type="button"
                      disabled={deleteSafetyMutation.isPending}
                      onClick={() => setSafetyToDelete(item)}
                      aria-label={`Sicherheitsbackup ${item.filename} löschen`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Löschen
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Section 4: Optionaler Passwortschutz */}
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

      {/* KI-Zählererkennung */}
      <AiVisionSettingsCard />

      {/* Mobiler Zugriff (Android-App) */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Mobiler Zugriff (Android-App „HV Mobil“)
            </h2>
            <p className="text-sm text-slate-500">
              Verbindungsinformationen für die Android-App im Heimnetz oder über VPN (z. B. Tailscale, WireGuard, Fritz!Box-VPN).
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3 text-sm text-slate-700">
          {networkInfo?.isLoopbackOnly && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Der Server ist aktuell nur lokal gebunden (<code>{networkInfo.host}</code>). Starten Sie
                die Hausverwaltung über <code>start-lan.bat</code> (oder <code>HOST=0.0.0.0</code>), damit
                die Android-App über LAN/VPN darauf zugreifen kann.
              </span>
            </div>
          )}

          {!authStatus?.enabled && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Empfehlung: Aktivieren Sie oben den Passwortschutz, bevor Sie den Server im Heimnetz oder
                VPN freigeben.
              </span>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-slate-500">Erkannte LAN- / VPN-Adressen</p>
            {networkInfo && networkInfo.urls.length > 0 ? (
              <ul className="mt-1.5 space-y-1">
                {networkInfo.urls.map((url) => (
                  <li key={url}>
                    <code className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-900">
                      {url}
                    </code>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-slate-500">
                Keine privaten IPv4-Adressen erkannt.
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-semibold text-slate-900">Live-Update-Paket (OTA)</p>
            {mobileOtaManifest?.available ? (
              <div className="mt-1 space-y-1 text-slate-700">
                <p>
                  Version <code className="font-semibold text-slate-900">{mobileOtaManifest.version}</code>{' '}
                  · {(mobileOtaManifest.sizeBytes / 1024).toFixed(0)} KB
                  {mobileOtaManifest.builtAt
                    ? ` · erstellt am ${formatDateDe(mobileOtaManifest.builtAt.slice(0, 10))}`
                    : ''}
                </p>
                <p className="text-slate-600">
                  „HV Mobil“ erkennt dieses Update im Heimnetz oder VPN automatisch und kann es
                  direkt ohne neue APK installieren.
                </p>
              </div>
            ) : (
              <p className="mt-1 text-slate-600">
                Noch kein OTA-Paket vorhanden. Führen Sie <code>npm.cmd run build:mobile</code>{' '}
                (oder <code>npm.cmd run build</code>) aus, um das Live-Update-Paket zu erzeugen.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Nativer Bestätigungsdialog für Wiederherstellung */}
      <dialog
        ref={restoreDialogRef}
        aria-labelledby="restore-confirm-title"
        aria-describedby="restore-confirm-desc"
        onCancel={(e) => {
          if (restoring) {
            e.preventDefault();
            return;
          }
          setRestoreTarget(null);
        }}
        onClose={() => {
          if (!restoring) {
            setRestoreTarget(null);
          }
        }}
        className="m-auto w-full max-w-lg rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/50 dark:backdrop:bg-black/70"
      >
        <div className="p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 id="restore-confirm-title" className="text-lg font-semibold text-slate-900">
                Backup wirklich wiederherstellen?
              </h1>
              <p id="restore-confirm-desc" className="mt-2 text-sm text-slate-600">
                Vor der Wiederherstellung von{' '}
                <strong className="break-all font-mono text-xs text-slate-900">
                  {restoreTarget?.label ?? 'Backup'}
                </strong>{' '}
                wird automatisch ein vollständiges Sicherheitsbackup Ihres aktuellen Stands unter{' '}
                <code>data/pre-restore-backups/</code> gespeichert. Anschließend werden die aktuelle
                Datenbank und alle Dateien im Belegarchiv vollständig durch den Inhalt des gewählten
                Backups ersetzt.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              autoFocus
              disabled={restoring}
              onClick={closeRestoreConfirm}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Abbrechen
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => void executeRestore()}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {restoring ? 'Stelle wieder her…' : 'Jetzt sichern & wiederherstellen'}
            </button>
          </div>
        </div>
      </dialog>

      <ConfirmDialog
        open={Boolean(safetyToDelete)}
        onClose={() => setSafetyToDelete(null)}
        onConfirm={() => {
          if (safetyToDelete) {
            deleteSafetyMutation.mutate(safetyToDelete.filename);
          }
        }}
        title="Sicherheitsbackup löschen?"
        message={`Möchten Sie das automatische Sicherheitsbackup „${safetyToDelete?.filename ?? ''}“ dauerhaft entfernen?`}
        confirmLabel="Löschen"
        isLoading={deleteSafetyMutation.isPending}
      />
    </div>
  );
}
