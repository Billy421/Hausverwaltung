import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookUser,
  Globe,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Star,
  Trash2,
  Wrench,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CONTACT_CATEGORY_LABELS,
  CONTACT_TYPE_LABELS,
  type Contact,
  type ContactCategory,
  type ContactType,
  type CreateContactInput,
  type GoogleSyncPreview,
} from '@hausverwaltung/shared';
import { GoogleContactsSyncModal } from '../components/contacts/GoogleContactsSyncModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { ContactCategoryBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

const CATEGORIES = Object.keys(CONTACT_CATEGORY_LABELS) as ContactCategory[];

interface ContactFormState {
  category: ContactCategory;
  contactType: ContactType;
  companyName: string;
  salutation: string;
  firstName: string;
  lastName: string;
  trade: string;
  email: string;
  phone: string;
  mobile: string;
  website: string;
  street: string;
  postalCode: string;
  city: string;
  iban: string;
  bic: string;
  customerNumber: string;
  creditorNumber: string;
  notes: string;
  isFavorite: boolean;
}

const EMPTY_FORM: ContactFormState = {
  category: 'craftsman',
  contactType: 'company',
  companyName: '',
  salutation: '',
  firstName: '',
  lastName: '',
  trade: '',
  email: '',
  phone: '',
  mobile: '',
  website: '',
  street: '',
  postalCode: '',
  city: '',
  iban: '',
  bic: '',
  customerNumber: '',
  creditorNumber: '',
  notes: '',
  isFavorite: false,
};

export function ContactsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [categoryFilter, setCategoryFilter] = useState<ContactCategory | ''>('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [needsCategoryOnly, setNeedsCategoryOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState<ContactFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);

  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [googleInitialPreview, setGoogleInitialPreview] = useState<GoogleSyncPreview | null>(null);

  // Fetch all contacts once for live category counts + client-side instant filtering,
  // or also pass filters? Fetching unfiltered list gives exact live counts per category pill.
  const { data: allContacts = [], isLoading } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => api.listContacts(),
  });

  const { data: googleStatus } = useQuery({
    queryKey: ['google-contacts-status'],
    queryFn: () => api.getGoogleContactsStatus(),
  });

  useEffect(() => {
    const authResult = searchParams.get('googleAuth');
    if (!authResult) return;

    const message = searchParams.get('message');
    if (authResult === 'success') {
      showSuccess('Erfolgreich mit Google Kontakte verbunden. Bitte wählen Sie nun Ihr Label aus.');
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      setGoogleInitialPreview(null);
      setGoogleModalOpen(true);
    } else if (authResult === 'error') {
      showError(message ? decodeURIComponent(message) : 'Google-Anmeldung fehlgeschlagen.');
    }

    const next = new URLSearchParams(searchParams);
    next.delete('googleAuth');
    next.delete('message');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, queryClient, showSuccess, showError]);

  const needsCategoryCount = useMemo(
    () => allContacts.filter((c) => c.googleNeedsCategory).length,
    [allContacts]
  );

  useEffect(() => {
    if (needsCategoryOnly && needsCategoryCount === 0) {
      setNeedsCategoryOnly(false);
    }
  }, [needsCategoryOnly, needsCategoryCount]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allContacts.length, favorites: 0 };
    for (const c of CATEGORIES) counts[c] = 0;
    for (const item of allContacts) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
      if (item.isFavorite) counts.favorites++;
    }
    return counts;
  }, [allContacts]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allContacts.filter((c) => {
      if (categoryFilter && c.category !== categoryFilter) return false;
      if (favoritesOnly && !c.isFavorite) return false;
      if (needsCategoryOnly && !c.googleNeedsCategory) return false;
      if (q) {
        const haystack = [
          c.displayName,
          c.companyName,
          c.firstName,
          c.lastName,
          c.trade,
          c.email,
          c.phone,
          c.mobile,
          c.city,
          c.customerNumber,
          c.creditorNumber,
          c.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allContacts, categoryFilter, favoritesOnly, search]);

  const saveMutation = useMutation({
    mutationFn: (payload: CreateContactInput) =>
      editing ? api.updateContact(editing.id, payload) : api.createContact(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setModalOpen(false);
      showSuccess(editing ? 'Kontakt aktualisiert.' : 'Kontakt angelegt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const toggleFavoriteMutation = useMutation({
    mutationFn: (contact: Contact) =>
      api.updateContact(contact.id, { isFavorite: !contact.isFavorite }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    },
  });

  const quickCategoryMutation = useMutation({
    mutationFn: ({ id, category }: { id: number; category: ContactCategory }) =>
      api.updateContact(id, { category }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      showSuccess('Kategorie gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Kategorie konnte nicht gespeichert werden.');
    },
  });

  const quickGoogleSyncMutation = useMutation({
    mutationFn: async () => {
      const preview = await api.previewGoogleContactsSync();
      if (preview.newContacts.length > 0) {
        return { mode: 'preview' as const, preview };
      }
      const result = await api.syncGoogleContacts();
      return { mode: 'synced' as const, result };
    },
    onSuccess: (outcome) => {
      if (outcome.mode === 'preview') {
        setGoogleInitialPreview(outcome.preview);
        setGoogleModalOpen(true);
      } else {
        queryClient.invalidateQueries({ queryKey: ['contacts'] });
        queryClient.invalidateQueries({ queryKey: ['tenants'] });
        queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
        showSuccess(`Google-Sync abgeschlossen: ${outcome.result.summary}.`);
      }
    },
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: ['google-contacts-status'] });
      showError(err instanceof Error ? err.message : 'Google-Synchronisation fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteContact(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      setDeleteTarget(null);
      showSuccess('Kontakt gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      category: categoryFilter || 'craftsman',
      contactType:
        categoryFilter === 'owner' || categoryFilter === 'property_manager' ? 'person' : 'company',
    });
    setModalOpen(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setForm({
      category: c.category,
      contactType: c.contactType,
      companyName: c.companyName ?? '',
      salutation: c.salutation ?? '',
      firstName: c.firstName ?? '',
      lastName: c.lastName ?? '',
      trade: c.trade ?? '',
      email: c.email ?? '',
      phone: c.phone ?? '',
      mobile: c.mobile ?? '',
      website: c.website ?? '',
      street: c.street ?? '',
      postalCode: c.postalCode ?? '',
      city: c.city ?? '',
      iban: c.iban ?? '',
      bic: c.bic ?? '',
      customerNumber: c.customerNumber ?? '',
      creditorNumber: c.creditorNumber ?? '',
      notes: c.notes ?? '',
      isFavorite: c.isFavorite,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      category: form.category,
      contactType: form.contactType,
      companyName: form.companyName.trim() || null,
      salutation: form.salutation.trim() || null,
      firstName: form.firstName.trim() || null,
      lastName: form.lastName.trim() || null,
      trade: form.trade.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      mobile: form.mobile.trim() || null,
      website: form.website.trim() || null,
      street: form.street.trim() || null,
      postalCode: form.postalCode.trim() || null,
      city: form.city.trim() || null,
      iban: form.iban.trim() || null,
      bic: form.bic.trim() || null,
      customerNumber: form.customerNumber.trim() || null,
      creditorNumber: form.creditorNumber.trim() || null,
      notes: form.notes.trim() || null,
      isFavorite: form.isFavorite,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Kontakte</h1>
          <p className="mt-1 text-sm text-slate-500">
            Hausverwaltung, Handwerker, Dienstleister, Versorger, Versicherungen und Eigentümer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {googleStatus?.connected && googleStatus.groupResourceName ? (
            <>
              <button
                type="button"
                onClick={() => quickGoogleSyncMutation.mutate()}
                disabled={quickGoogleSyncMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${quickGoogleSyncMutation.isPending ? 'animate-spin' : ''}`}
                />
                Google synchronisieren
              </button>
              <button
                type="button"
                onClick={() => {
                  setGoogleInitialPreview(null);
                  setGoogleModalOpen(true);
                }}
                title="Google-Sync-Einstellungen"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Settings2 className="h-4 w-4" />
                <span className="hidden sm:inline">Google-Sync</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setGoogleInitialPreview(null);
                setGoogleModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" />
              Google Kontakte
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Kontakt anlegen
          </button>
        </div>
      </div>

      {/* Hinweis-Banner für neue Kontakte aus dem automatischen Google-Sync */}
      {needsCategoryCount > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <strong>
              {needsCategoryCount}{' '}
              {needsCategoryCount === 1
                ? 'neuer Google-Kontakt wartet'
                : 'neue Google-Kontakte warten'}{' '}
              auf die Kategorie-Zuweisung.
            </strong>{' '}
            Wählen Sie die passende Kategorie direkt in der Tabelle aus.
          </div>
          <button
            type="button"
            onClick={() => setNeedsCategoryOnly((prev) => !prev)}
            className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
          >
            {needsCategoryOnly ? 'Alle Kontakte anzeigen' : 'Nur neue Google-Kontakte'}
          </button>
        </div>
      )}

      {/* Category Filter Pills + Search */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              categoryFilter === ''
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>Alle</span>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[11px] ${
                categoryFilter === '' ? 'bg-emerald-800 text-emerald-50' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {categoryCounts.all ?? 0}
            </span>
          </button>

          {CATEGORIES.map((cat) => {
            const count = categoryCounts[cat] ?? 0;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(active ? '' : cat)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{CONTACT_CATEGORY_LABELS[cat]}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[11px] ${
                    active ? 'bg-emerald-800 text-emerald-50' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Suche nach Name, Firma, Gewerk, Telefon, E-Mail, Ort oder Kundennummer…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>
          <button
            type="button"
            onClick={() => setFavoritesOnly((prev) => !prev)}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
              favoritesOnly
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Star
              className={`h-4 w-4 ${favoritesOnly ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`}
            />
            <span>Nur Favoriten ({categoryCounts.favorites ?? 0})</span>
          </button>
        </div>
      </div>

      {/* Contacts Table / Empty State */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : allContacts.length === 0 ? (
        <EmptyState
          icon={<BookUser className="h-6 w-6" />}
          title="Noch keine Kontakte vorhanden"
          description="Legen Sie Hausverwalter, Handwerker, Dienstleister, Versorger oder Versicherungen an, um alle Ansprechpartner griffbereit zu haben."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Ersten Kontakt anlegen
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-3 text-center" title="Favorit">
                    ★
                  </th>
                  <th className="px-4 py-3">Name / Firma</th>
                  <th className="px-4 py-3">Kategorie</th>
                  <th className="px-4 py-3">Gewerk / Bereich</th>
                  <th className="px-4 py-3">Kommunikation</th>
                  <th className="px-4 py-3">Adresse / Nr.</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredContacts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Keine Kontakte für den aktuellen Filter gefunden.
                    </td>
                  </tr>
                ) : (
                  filteredContacts.map((c) => {
                    const personFullName = [c.salutation, c.firstName, c.lastName]
                      .filter(Boolean)
                      .join(' ');
                    const showContactPerson = Boolean(c.companyName && personFullName);
                    const phoneDisplay = c.phone ?? c.mobile;
                    const addressLine = [
                      c.street,
                      [c.postalCode, c.city].filter(Boolean).join(' '),
                    ]
                      .filter(Boolean)
                      .join(', ');

                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => toggleFavoriteMutation.mutate(c)}
                            title={c.isFavorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren'}
                            className="rounded p-1 hover:bg-slate-100"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                c.isFavorite
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-slate-300 hover:text-amber-400'
                              }`}
                            />
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-900">{c.displayName}</span>
                            {c.googleResourceName && (
                              <span
                                title="Aus Google Kontakte synchronisiert"
                                className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700"
                              >
                                Google
                              </span>
                            )}
                            {(c.openTicketsCount ?? 0) > 0 && (
                              <Link
                                to={`/instandhaltung?contactId=${c.id}`}
                                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                              >
                                <Wrench className="h-3 w-3" />
                                {c.openTicketsCount} {c.openTicketsCount === 1 ? 'offenes Ticket' : 'offene Tickets'}
                              </Link>
                            )}
                          </div>
                          {showContactPerson && (
                            <div className="text-xs text-slate-500">
                              Ansprechpartner: {personFullName}
                            </div>
                          )}
                          {c.notes && (
                            <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                              {c.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {c.googleNeedsCategory ? (
                            <div className="flex flex-col gap-1">
                              <span className="inline-flex w-fit items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Neu – Kategorie wählen
                              </span>
                              <select
                                value={c.category}
                                disabled={quickCategoryMutation.isPending}
                                onChange={(e) =>
                                  quickCategoryMutation.mutate({
                                    id: c.id,
                                    category: e.target.value as ContactCategory,
                                  })
                                }
                                className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
                              >
                                {CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {CONTACT_CATEGORY_LABELS[cat]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <ContactCategoryBadge category={c.category} />
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{c.trade ?? '—'}</td>
                        <td className="px-4 py-3">
                          <div className="space-y-1 text-xs">
                            {phoneDisplay && (
                              <a
                                href={`tel:${phoneDisplay}`}
                                className="flex items-center gap-1.5 text-slate-700 hover:text-emerald-700"
                              >
                                <Phone className="h-3.5 w-3.5 text-slate-400" />
                                <span>{phoneDisplay}</span>
                              </a>
                            )}
                            {c.mobile && c.phone && (
                              <a
                                href={`tel:${c.mobile}`}
                                className="flex items-center gap-1.5 text-slate-500 hover:text-emerald-700"
                              >
                                <Phone className="h-3.5 w-3.5 text-slate-400" />
                                <span>{c.mobile} (Mobil)</span>
                              </a>
                            )}
                            {c.email && (
                              <a
                                href={`mailto:${c.email}`}
                                className="flex items-center gap-1.5 text-emerald-700 hover:underline"
                              >
                                <Mail className="h-3.5 w-3.5" />
                                <span>{c.email}</span>
                              </a>
                            )}
                            {c.website && (
                              <div className="flex items-center gap-1.5 text-slate-500">
                                <Globe className="h-3.5 w-3.5 text-slate-400" />
                                <span>{c.website}</span>
                              </div>
                            )}
                            {!phoneDisplay && !c.email && !c.website && (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <div>{addressLine || '—'}</div>
                          {(c.customerNumber || c.creditorNumber) && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              {[
                                c.customerNumber ? `Kd-Nr: ${c.customerNumber}` : '',
                                c.creditorNumber ? `Kreditor: ${c.creditorNumber}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => navigate(`/instandhaltung?neu=1&contactId=${c.id}`)}
                              title="Reparatur-Ticket anlegen"
                              className="rounded p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              <Wrench className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              title="Bearbeiten"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(c)}
                              title="Löschen"
                              className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `${editing.displayName} bearbeiten` : 'Neuen Kontakt anlegen'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Kategorie *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ContactCategory })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CONTACT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kontakttyp</label>
              <select
                value={form.contactType}
                onChange={(e) => setForm({ ...form, contactType: e.target.value as ContactType })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(CONTACT_TYPE_LABELS) as ContactType[]).map((t) => (
                  <option key={t} value={t}>
                    {CONTACT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isFavorite}
                  onChange={(e) => setForm({ ...form, isFavorite: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Als Favorit / Notfallkontakt markieren</span>
              </label>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Firmenname {form.contactType === 'company' ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                placeholder="z. B. Sanitär Müller GmbH"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Gewerk / Fachbereich</label>
              <input
                type="text"
                placeholder="z. B. Sanitär & Heizung, Elektriker, Schornsteinfeger"
                value={form.trade}
                onChange={(e) => setForm({ ...form, trade: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Anrede</label>
              <select
                value={form.salutation}
                onChange={(e) => setForm({ ...form, salutation: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Keine Angabe</option>
                <option value="Frau">Frau</option>
                <option value="Herr">Herr</option>
                <option value="Divers">Divers</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                {form.contactType === 'company' ? 'Ansprechpartner Vorname' : 'Vorname'}
              </label>
              <input
                type="text"
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                {form.contactType === 'company' ? 'Ansprechpartner Nachname' : 'Nachname'}
              </label>
              <input
                type="text"
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">E-Mail</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Website</label>
              <input
                type="text"
                placeholder="https://..."
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Telefon</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mobil / Notdienst</label>
              <input
                type="text"
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Straße & Hausnummer</label>
              <input
                type="text"
                value={form.street}
                onChange={(e) => setForm({ ...form, street: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">PLZ</label>
              <input
                type="text"
                value={form.postalCode}
                onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Ort</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">IBAN</label>
              <input
                type="text"
                value={form.iban}
                onChange={(e) => setForm({ ...form, iban: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kunden-/Vertragsnr.</label>
              <input
                type="text"
                value={form.customerNumber}
                onChange={(e) => setForm({ ...form, customerNumber: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kreditorennummer</label>
              <input
                type="text"
                value={form.creditorNumber}
                onChange={(e) => setForm({ ...form, creditorNumber: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notizen</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <GoogleContactsSyncModal
        open={googleModalOpen}
        onClose={() => {
          setGoogleModalOpen(false);
          setGoogleInitialPreview(null);
        }}
        status={googleStatus}
        initialPreview={googleInitialPreview}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Kontakt löschen"
        message={`Möchten Sie den Kontakt "${deleteTarget?.displayName}" wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
