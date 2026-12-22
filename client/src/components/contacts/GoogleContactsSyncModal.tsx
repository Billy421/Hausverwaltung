import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Unplug,
} from 'lucide-react';
import {
  CONTACT_CATEGORY_LABELS,
  type ContactCategory,
  type GoogleContactsConfigStatus,
  type GoogleSyncPreview,
  type RunGoogleSyncInput,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

const CATEGORIES = Object.keys(CONTACT_CATEGORY_LABELS) as ContactCategory[];

const INTERVAL_OPTIONS = [
  { value: 15, label: 'Alle 15 Minuten' },
  { value: 30, label: 'Alle 30 Minuten' },
  { value: 60, label: 'Stündlich' },
  { value: 180, label: 'Alle 3 Stunden' },
  { value: 360, label: 'Alle 6 Stunden' },
];

function formatDateTimeDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type PreviewRowAction = 'contact' | 'link_contact' | 'link_tenant' | 'ignore';

interface PreviewRowChoice {
  action: PreviewRowAction;
  category: ContactCategory;
  contactId: number | null;
  tenantId: number | null;
}

export interface GoogleContactsSyncModalProps {
  open: boolean;
  onClose: () => void;
  status: GoogleContactsConfigStatus | undefined;
  initialPreview?: GoogleSyncPreview | null;
}

export function GoogleContactsSyncModal({
  open,
  onClose,
  status,
  initialPreview = null,
}: GoogleContactsSyncModalProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [mode, setMode] = useState<'config' | 'preview'>('config');
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [groupResourceName, setGroupResourceName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [defaultCategory, setDefaultCategory] = useState<ContactCategory>('other');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [autoSyncIntervalMinutes, setAutoSyncIntervalMinutes] = useState(60);

  const [preview, setPreview] = useState<GoogleSyncPreview | null>(null);
  const [rowChoices, setRowChoices] = useState<Record<string, PreviewRowChoice>>({});
  const [bulkCategory, setBulkCategory] = useState<ContactCategory>('craftsman');

  const initializedOpenRef = useRef(false);
  const hydratedFromStatusRef = useRef(false);

  const initPreviewChoices = (data: GoogleSyncPreview) => {
    const next: Record<string, PreviewRowChoice> = {};
    for (const item of data.newContacts) {
      next[item.resourceName] = {
        action: item.suggestedAction,
        category: item.suggestedCategory,
        contactId: item.suggestedContactId,
        tenantId: item.suggestedTenantId,
      };
    }
    setPreview(data);
    setRowChoices(next);
    setMode('preview');
  };

  useEffect(() => {
    if (!open) {
      initializedOpenRef.current = false;
      hydratedFromStatusRef.current = false;
      return;
    }

    if (!initializedOpenRef.current) {
      initializedOpenRef.current = true;
      if (initialPreview) {
        initPreviewChoices(initialPreview);
      } else {
        setPreview(null);
        setRowChoices({});
        setMode('config');
      }
    }

    if (!hydratedFromStatusRef.current && status) {
      hydratedFromStatusRef.current = true;
      setClientId(status.clientId);
      setClientSecret('');
      setGroupResourceName(status.groupResourceName ?? '');
      setGroupName(status.groupName ?? '');
      setDefaultCategory(status.defaultCategory);
      setBulkCategory(status.defaultCategory);
      setAutoSyncEnabled(status.autoSyncEnabled);
      setAutoSyncIntervalMinutes(status.autoSyncIntervalMinutes);
    }
  }, [open, status, initialPreview]);

  const labelsQuery = useQuery({
    queryKey: ['google-contact-labels'],
    queryFn: () => api.listGoogleContactGroups(),
    enabled: open && Boolean(status?.connected) && mode === 'config',
    retry: false,
  });

  const saveConfigMutation = useMutation({
    mutationFn: (payload: {
      clientId?: string;
      clientSecret?: string;
      groupResourceName?: string | null;
      groupName?: string | null;
      defaultCategory?: ContactCategory;
      autoSyncEnabled?: boolean;
      autoSyncIntervalMinutes?: number;
    }) => api.updateGoogleContactsConfig(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      setClientSecret('');
      showSuccess('Google-Sync-Einstellungen gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const connectMutation = useMutation({
    mutationFn: async () => {
      await api.updateGoogleContactsConfig({
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || undefined,
      });
      return api.startGoogleContactsAuth(window.location.origin);
    },
    onSuccess: ({ authUrl }) => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      window.location.assign(authUrl);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Google-Anmeldung konnte nicht gestartet werden.');
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () => api.disconnectGoogleContacts(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      queryClient.removeQueries({ queryKey: ['google-contact-labels'] });
      setGroupResourceName('');
      setGroupName('');
      showSuccess('Verbindung zu Google Kontakte getrennt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Trennen fehlgeschlagen.');
    },
  });

  const clearIgnoredMutation = useMutation({
    mutationFn: () => api.clearIgnoredGoogleContacts(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      showSuccess('Ignorier-Liste wurde zurückgesetzt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.');
    },
  });

  const syncMutation = useMutation({
    mutationFn: (payload?: RunGoogleSyncInput) => api.syncGoogleContacts(payload),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['tenants'] });
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      showSuccess(`Synchronisation abgeschlossen: ${result.summary}.`);
      onClose();
    },
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      showError(err instanceof Error ? err.message : 'Synchronisation fehlgeschlagen.');
    },
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      await api.updateGoogleContactsConfig({
        groupResourceName: groupResourceName || null,
        groupName: groupName || null,
        defaultCategory,
        autoSyncEnabled,
        autoSyncIntervalMinutes,
      });
      return api.previewGoogleContactsSync();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      if (data.newContacts.length > 0) {
        initPreviewChoices(data);
      } else {
        syncMutation.mutate(undefined);
      }
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.');
    },
  });

  const applyBulkCategory = () => {
    if (!preview) return;
    setRowChoices((prev) => {
      const next = { ...prev };
      for (const item of preview.newContacts) {
        const current = next[item.resourceName] ?? {
          action: item.suggestedAction,
          category: item.suggestedCategory,
          contactId: item.suggestedContactId,
          tenantId: item.suggestedTenantId,
        };
        if (current.action === 'contact') {
          next[item.resourceName] = { ...current, category: bulkCategory };
        }
      }
      return next;
    });
  };

  const handleConfirmPreviewSync = () => {
    if (!preview) return;
    const categoryOverrides: Record<string, ContactCategory> = {};
    const contactLinks: Record<string, number> = {};
    const tenantLinks: Record<string, number> = {};
    const ignoreResourceNames: string[] = [];

    for (const item of preview.newContacts) {
      const choice = rowChoices[item.resourceName] ?? {
        action: item.suggestedAction,
        category: item.suggestedCategory,
        contactId: item.suggestedContactId,
        tenantId: item.suggestedTenantId,
      };
      if (choice.action === 'link_contact') {
        if (!choice.contactId) {
          showError(`Bitte wählen Sie für „${item.displayName}“ einen bestehenden Kontakt aus.`);
          return;
        }
        contactLinks[item.resourceName] = choice.contactId;
      } else if (choice.action === 'link_tenant') {
        if (!choice.tenantId) {
          showError(`Bitte wählen Sie für „${item.displayName}“ einen Mieter aus.`);
          return;
        }
        tenantLinks[item.resourceName] = choice.tenantId;
      } else if (choice.action === 'ignore') {
        ignoreResourceNames.push(item.resourceName);
      } else {
        categoryOverrides[item.resourceName] = choice.category;
      }
    }

    syncMutation.mutate({ categoryOverrides, contactLinks, tenantLinks, ignoreResourceNames });
  };

  const handleSaveCredentials = () => {
    saveConfigMutation.mutate({
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim() || undefined,
    });
  };

  const handleSaveSyncSettings = () => {
    saveConfigMutation.mutate({
      groupResourceName: groupResourceName || null,
      groupName: groupName || null,
      defaultCategory,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
    });
  };

  const handleLabelChange = (value: string) => {
    setGroupResourceName(value);
    const match = labelsQuery.data?.find((g) => g.resourceName === value);
    setGroupName(match?.name ?? '');
  };

  const redirectUri = `${window.location.origin}/api/contacts/google/auth/callback`;
  const isBusy =
    saveConfigMutation.isPending ||
    connectMutation.isPending ||
    disconnectMutation.isPending ||
    clearIgnoredMutation.isPending ||
    previewMutation.isPending ||
    syncMutation.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === 'preview'
          ? 'Neue Google-Einträge zuordnen'
          : 'Google Kontakte synchronisieren'
      }
      maxWidthClass="max-w-4xl"
    >
      {mode === 'config' ? (
        <div className="space-y-5">
          {/* Status Box */}
          <div
            className={`rounded-xl border p-4 ${
              status?.connected
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                {status?.connected ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                ) : (
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                )}
                <div className="text-sm">
                  <div className="font-semibold text-slate-900">
                    {status?.connected
                      ? `Verbunden${status.accountEmail ? ` als ${status.accountEmail}` : ''}`
                      : 'Nicht mit Google verbunden'}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">
                    Einweg-Synchronisation (Google → Hausverwaltung). Lokale Felder wie Kategorie,
                    Gewerk, IBAN, Kundennummer, Favoriten und Tickets werden nicht überschrieben.
                  </div>
                  {status?.lastSyncAt && (
                    <div className="mt-1.5 text-xs text-slate-600">
                      Letzter Sync: {formatDateTimeDe(status.lastSyncAt)}
                      {status.lastSyncStatus === 'success' && status.lastSyncSummary
                        ? ` · ${status.lastSyncSummary}`
                        : ''}
                    </div>
                  )}
                  {status?.lastSyncStatus === 'error' && status.lastSyncError && (
                    <div className="mt-1 text-xs font-medium text-rose-700">
                      Fehler: {status.lastSyncError}
                    </div>
                  )}
                  {status && (status.linkedTenantsCount > 0 || status.ignoredCount > 0) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      {status.linkedTenantsCount > 0 && (
                        <span>
                          Verknüpfte Mieter: <strong>{status.linkedTenantsCount}</strong> (E-Mail,
                          Telefon, Mobil werden automatisch aktualisiert)
                        </span>
                      )}
                      {status.ignoredCount > 0 && (
                        <span className="inline-flex items-center gap-1.5">
                          Ignorierte Einträge: <strong>{status.ignoredCount}</strong>
                          <button
                            type="button"
                            onClick={() => clearIgnoredMutation.mutate()}
                            disabled={isBusy}
                            className="font-medium text-emerald-700 hover:underline disabled:opacity-50"
                          >
                            Zurücksetzen
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {status?.connected && (
                <button
                  type="button"
                  onClick={() => disconnectMutation.mutate()}
                  disabled={isBusy}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Trennen
                </button>
              )}
            </div>
          </div>

          {/* DSGVO Notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              <strong className="font-semibold">Datenschutz-Hinweis (DSGVO):</strong> Die
              Hausverwaltung liest ausschließlich lesend aus Google (
              <code>contacts.readonly</code>) und überträgt keine lokalen Daten an Google. Die
              Speicherung personenbezogener Mieterdaten in einem privaten Google-Konto erfolgt
              jedoch bei Google (ggf. Drittland USA, ohne Auftragsverarbeitungsvertrag). Für
              Handwerker- und Firmenkontakte ist das in der Regel unproblematisch; private
              Mieterdaten sollten aus Datenschutzgründen bevorzugt ausschließlich lokal in der
              Hausverwaltung gepflegt werden.
            </p>
          </div>

          {/* Setup Guide */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setShowSetupGuide((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span>Schritt-für-Schritt-Anleitung: Google Cloud OAuth einrichten</span>
              {showSetupGuide ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>
            {showSetupGuide && (
              <div className="space-y-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>
                    Öffnen Sie die Google Cloud Console und erstellen Sie ein kostenloses Projekt
                    (z. B. „Hausverwaltung“).
                  </li>
                  <li>
                    Aktivieren Sie unter <strong>APIs &amp; Dienste → Bibliothek</strong> die{' '}
                    <strong>Google People API</strong>.
                  </li>
                  <li>
                    Konfigurieren Sie den <strong>OAuth-Zustimmungsbildschirm</strong> (Typ
                    „Extern“, ggf. Ihre E-Mail-Adresse als Testnutzer hinzufügen).
                  </li>
                  <li>
                    Erstellen Sie unter <strong>Anmeldedaten → OAuth-Client-ID</strong> einen Client
                    vom Typ <strong>Desktop-App</strong> (oder Webanwendung mit Weiterleitungs-URI:{' '}
                    <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">
                      {redirectUri}
                    </code>
                    ).
                  </li>
                  <li>
                    Kopieren Sie Client-ID und (falls vorhanden) Client-Secret unten in die Felder
                    und klicken Sie auf <strong>Mit Google verbinden</strong>.
                  </li>
                </ol>
                <a
                  href="https://console.cloud.google.com/apis/library/people.googleapis.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 pt-1 font-medium text-emerald-700 hover:underline"
                >
                  Google People API in der Cloud Console öffnen
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>

          {/* Credentials */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900">1. OAuth-Zugangsdaten</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Client-ID</label>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="123456-abc.apps.googleusercontent.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Client-Secret{' '}
                  {status?.hasClientSecret && (
                    <span className="font-normal text-emerald-700">(gespeichert)</span>
                  )}
                </label>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={
                    status?.hasClientSecret
                      ? 'Leer lassen, um gespeichertes Secret zu behalten'
                      : 'Optional bei Desktop-App'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveCredentials}
                disabled={isBusy}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Zugangsdaten speichern
              </button>
              <button
                type="button"
                onClick={() => connectMutation.mutate()}
                disabled={isBusy || !clientId.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {status?.connected ? 'Erneut mit Google verbinden' : 'Mit Google verbinden'}
              </button>
            </div>
          </div>

          {/* Sync Settings (when connected) */}
          {status?.connected && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-900">
                2. Google-Label &amp; Synchronisation
              </h3>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700">Google-Label</label>
                    <button
                      type="button"
                      onClick={() => labelsQuery.refetch()}
                      disabled={labelsQuery.isFetching}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${labelsQuery.isFetching ? 'animate-spin' : ''}`}
                      />
                      Aktualisieren
                    </button>
                  </div>
                  <select
                    value={groupResourceName}
                    onChange={(e) => handleLabelChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="">Bitte Label wählen…</option>
                    {labelsQuery.data?.map((group) => (
                      <option key={group.resourceName} value={group.resourceName}>
                        {group.name} ({group.memberCount})
                      </option>
                    ))}
                    {groupResourceName &&
                      !labelsQuery.data?.some((g) => g.resourceName === groupResourceName) && (
                        <option value={groupResourceName}>
                          {groupName || groupResourceName}
                        </option>
                      )}
                  </select>
                  {labelsQuery.isError && (
                    <p className="mt-1 text-xs text-rose-700">
                      {labelsQuery.error instanceof Error
                        ? labelsQuery.error.message
                        : 'Labels konnten nicht geladen werden.'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Standard-Kategorie für neue Kontakte
                  </label>
                  <select
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value as ContactCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CONTACT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Beim manuellen Sync können Sie die Kategorie für jeden neuen Kontakt einzeln
                    wählen. Beim Auto-Sync werden neue Kontakte zur Prüfung markiert.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-lg bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoSyncEnabled}
                    onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>Automatisch im Hintergrund synchronisieren</span>
                </label>

                <select
                  value={autoSyncIntervalMinutes}
                  onChange={(e) => setAutoSyncIntervalMinutes(Number(e.target.value))}
                  disabled={!autoSyncEnabled}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-emerald-600 focus:outline-none disabled:opacity-50"
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Schließen
            </button>
            {status?.connected && (
              <>
                <button
                  type="button"
                  onClick={handleSaveSyncSettings}
                  disabled={isBusy}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Einstellungen speichern
                </button>
                <button
                  type="button"
                  onClick={() => previewMutation.mutate()}
                  disabled={isBusy || !groupResourceName}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${
                      previewMutation.isPending || syncMutation.isPending ? 'animate-spin' : ''
                    }`}
                  />
                  Jetzt synchronisieren
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {preview && (
            <>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <strong>
                  {preview.newContacts.length}{' '}
                  {preview.newContacts.length === 1 ? 'neuer Eintrag' : 'neue Einträge'}
                </strong>
                , {preview.updateCount}{' '}
                {preview.updateCount === 1 ? 'Kontakt-Aktualisierung' : 'Kontakt-Aktualisierungen'}
                {preview.tenantUpdateCount > 0
                  ? `, ${preview.tenantUpdateCount} Mieter ${
                      preview.tenantUpdateCount === 1 ? 'wird aktualisiert' : 'werden aktualisiert'
                    }`
                  : ''}
                , {preview.unchangedCount} unverändert
                {preview.ignoredCount > 0 ? `, ${preview.ignoredCount} ignoriert` : ''}
                {preview.removedFromLabelCount > 0
                  ? `, ${preview.removedFromLabelCount} nicht mehr im Label (bleiben lokal erhalten)`
                  : ''}
                {preview.skippedWithoutNameCount > 0
                  ? `, ${preview.skippedWithoutNameCount} ohne Name übersprungen`
                  : ''}
                .
              </div>

              {preview.availableTenants.length > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>
                    DSGVO-Hinweis: Private Mieterdaten sollten bevorzugt lokal in der Hausverwaltung
                    statt in einem privaten Google-Konto gepflegt werden.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">
                  Schnellauswahl für alle als „Kontakt importieren“ markierten Zeilen:
                </span>
                <div className="flex items-center gap-2">
                  <select
                    value={bulkCategory}
                    onChange={(e) => setBulkCategory(e.target.value as ContactCategory)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs focus:border-emerald-600 focus:outline-none"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CONTACT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={applyBulkCategory}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Alle zuweisen
                  </button>
                </div>
              </div>

              <div className="max-h-96 overflow-y-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Google-Eintrag</th>
                      <th className="w-48 px-3 py-2">Aktion</th>
                      <th className="w-56 px-3 py-2">Kategorie / Mieter</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {preview.newContacts.map((item) => {
                      const details = [item.email, item.phone ?? item.mobile, item.city]
                        .filter(Boolean)
                        .join(' · ');
                      const choice: PreviewRowChoice = rowChoices[item.resourceName] ?? {
                        action: item.suggestedAction,
                        category: item.suggestedCategory,
                        contactId: item.suggestedContactId,
                        tenantId: item.suggestedTenantId,
                      };
                      const unlinkedContacts = preview.availableContacts.filter(
                        (c) => !c.alreadyLinked || c.id === choice.contactId
                      );
                      const unlinkedTenants = preview.availableTenants.filter(
                        (t) => !t.alreadyLinked || t.id === choice.tenantId
                      );

                      return (
                        <tr key={item.resourceName}>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-slate-900">{item.displayName}</span>
                              {item.suggestedAction === 'link_tenant' && (
                                <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700">
                                  Mieter erkannt
                                </span>
                              )}
                              {item.suggestedAction === 'link_contact' && (
                                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                  Kontakt erkannt
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">{details || '—'}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={choice.action}
                              onChange={(e) => {
                                const nextAction = e.target.value as PreviewRowAction;
                                setRowChoices((prev) => ({
                                  ...prev,
                                  [item.resourceName]: {
                                    ...choice,
                                    action: nextAction,
                                    contactId:
                                      nextAction === 'link_contact'
                                        ? choice.contactId ??
                                          item.suggestedContactId ??
                                          unlinkedContacts[0]?.id ??
                                          null
                                        : choice.contactId,
                                    tenantId:
                                      nextAction === 'link_tenant'
                                        ? choice.tenantId ??
                                          item.suggestedTenantId ??
                                          unlinkedTenants[0]?.id ??
                                          null
                                        : choice.tenantId,
                                  },
                                }));
                              }}
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                            >
                              <option value="contact">Als Kontakt importieren</option>
                              <option value="link_contact" disabled={unlinkedContacts.length === 0}>
                                Mit bestehendem Kontakt verknüpfen
                              </option>
                              <option value="link_tenant" disabled={unlinkedTenants.length === 0}>
                                Mit Mieter verknüpfen
                              </option>
                              <option value="ignore">Ignorieren</option>
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            {choice.action === 'contact' ? (
                              <select
                                value={choice.category}
                                onChange={(e) =>
                                  setRowChoices((prev) => ({
                                    ...prev,
                                    [item.resourceName]: {
                                      ...choice,
                                      category: e.target.value as ContactCategory,
                                    },
                                  }))
                                }
                                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                              >
                                {CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {CONTACT_CATEGORY_LABELS[cat]}
                                  </option>
                                ))}
                              </select>
                            ) : choice.action === 'link_contact' ? (
                              <select
                                value={choice.contactId ?? ''}
                                onChange={(e) =>
                                  setRowChoices((prev) => ({
                                    ...prev,
                                    [item.resourceName]: {
                                      ...choice,
                                      contactId: e.target.value ? Number(e.target.value) : null,
                                    },
                                  }))
                                }
                                className="w-full rounded-md border border-emerald-300 bg-emerald-50/40 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                              >
                                <option value="">Bitte Kontakt wählen…</option>
                                {unlinkedContacts.map((contact) => (
                                  <option key={contact.id} value={contact.id}>
                                    {contact.displayName} ({CONTACT_CATEGORY_LABELS[contact.category]})
                                  </option>
                                ))}
                              </select>
                            ) : choice.action === 'link_tenant' ? (
                              <select
                                value={choice.tenantId ?? ''}
                                onChange={(e) =>
                                  setRowChoices((prev) => ({
                                    ...prev,
                                    [item.resourceName]: {
                                      ...choice,
                                      tenantId: e.target.value ? Number(e.target.value) : null,
                                    },
                                  }))
                                }
                                className="w-full rounded-md border border-sky-300 bg-sky-50/40 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                              >
                                <option value="">Bitte Mieter wählen…</option>
                                {unlinkedTenants.map((tenant) => (
                                  <option key={tenant.id} value={tenant.id}>
                                    {tenant.fullName}
                                    {tenant.email ? ` (${tenant.email})` : ''}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Wird künftig übersprungen
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setMode('config')}
              disabled={syncMutation.isPending}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Zurück
            </button>
            <button
              type="button"
              onClick={handleConfirmPreviewSync}
              disabled={syncMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncMutation.isPending ? 'animate-spin' : ''}`}
              />
              {syncMutation.isPending ? 'Synchronisiere…' : 'Übernehmen & synchronisieren'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
