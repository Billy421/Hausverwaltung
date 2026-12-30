import { useEffect, useId, useMemo, useState } from 'react';
import {
  CONTACT_CATEGORY_LABELS,
  formatDateDe,
  UNIT_STATUS_LABELS,
  UNIT_TYPE_LABELS,
  type Contact,
  type MaintenanceTicketDetail,
  type MeterDetail,
  type TenantWithLeases,
  type UnitWithCurrentLease,
} from '@hausverwaltung/shared';
import { Clock, Mail, Pencil, Phone, Search, Smartphone, Star } from 'lucide-react';
import {
  ContactDetailsDialog,
  type ContactDetailsValues,
} from '../components/ContactDetailsDialog';
import { useApp } from '../context/AppContext';
import { isNetworkOrServerError, mobileApi } from '../lib/api';
import { CACHE_CHANGED_EVENT, enqueueItem, getCache, setCache } from '../lib/offlineDb';
import { collectPhoneEntries } from '../lib/phones';

type SubTab = 'kontakte' | 'einheiten' | 'mieter';

type EditTarget =
  | { kind: 'contact'; contact: Contact }
  | { kind: 'tenant'; tenant: TenantWithLeases };

function contactDisplayName(c: Contact): string {
  const person = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
  if (c.companyName && person) return `${c.companyName} (${person})`;
  return c.companyName || person || 'Unbenannter Kontakt';
}

export function MasterDataPage() {
  const searchId = useId();
  const { isOnline, queueItems, showToast, refreshQueue } = useApp();

  const [subTab, setSubTab] = useState<SubTab>('kontakte');
  const [search, setSearch] = useState('');

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [units, setUnits] = useState<UnitWithCurrentLease[]>([]);
  const [tenants, setTenants] = useState<TenantWithLeases[]>([]);
  const [meters, setMeters] = useState<MeterDetail[]>([]);
  const [tickets, setTickets] = useState<MaintenanceTicketDetail[]>([]);

  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadAll = async () => {
    const [c, u, t, m, tk] = await Promise.all([
      getCache('contacts'),
      getCache('units'),
      getCache('tenants'),
      getCache('meters'),
      getCache('maintenanceTickets'),
    ]);
    if (c?.value) setContacts(c.value);
    if (u?.value) setUnits(u.value);
    if (t?.value) setTenants(t.value);
    if (m?.value) setMeters(m.value);
    if (tk?.value) setTickets(tk.value);
  };

  useEffect(() => {
    void loadAll();
    window.addEventListener(CACHE_CHANGED_EVENT, loadAll);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadAll);
  }, []);

  const pendingContactIds = useMemo(() => {
    const ids = new Set<number>();
    for (const q of queueItems) {
      if (q.payload.type === 'contact_update') {
        ids.add(q.payload.contactId);
      }
    }
    return ids;
  }, [queueItems]);

  const pendingTenantIds = useMemo(() => {
    const ids = new Set<number>();
    for (const q of queueItems) {
      if (q.payload.type === 'tenant_update') {
        ids.add(q.payload.tenantId);
      }
    }
    return ids;
  }, [queueItems]);

  const term = search.trim().toLowerCase();

  const filteredContacts = useMemo(() => {
    return contacts
      .filter((c) => {
        if (!term) return true;
        return (
          contactDisplayName(c).toLowerCase().includes(term) ||
          (c.trade ?? '').toLowerCase().includes(term) ||
          (c.email ?? '').toLowerCase().includes(term) ||
          (c.phone ?? '').toLowerCase().includes(term) ||
          (c.mobile ?? '').toLowerCase().includes(term) ||
          CONTACT_CATEGORY_LABELS[c.category].toLowerCase().includes(term)
        );
      })
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
  }, [contacts, term]);

  const filteredUnits = useMemo(() => {
    return units.filter((u) => {
      if (!term) return true;
      const tenantNames = (u.currentLease?.tenantNames ?? []).join(' ');
      return (
        u.code.toLowerCase().includes(term) ||
        u.name.toLowerCase().includes(term) ||
        tenantNames.toLowerCase().includes(term)
      );
    });
  }, [units, term]);

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      if (!term) return true;
      const fullName = `${t.firstName} ${t.lastName}`.toLowerCase();
      return (
        fullName.includes(term) ||
        (t.email ?? '').toLowerCase().includes(term) ||
        (t.phone ?? '').toLowerCase().includes(term) ||
        (t.mobile ?? '').toLowerCase().includes(term)
      );
    });
  }, [tenants, term]);

  const handleSaveContactDetails = async (values: ContactDetailsValues) => {
    if (!editTarget) return;

    const patch = {
      phone: values.phone,
      mobile: values.mobile,
      email: values.email,
    };

    const current = editTarget.kind === 'contact' ? editTarget.contact : editTarget.tenant;
    const isUnchanged =
      (current.phone ?? null) === patch.phone &&
      (current.mobile ?? null) === patch.mobile &&
      (current.email ?? null) === patch.email;

    if (isUnchanged) {
      setEditTarget(null);
      showToast('Keine Änderungen vorgenommen.', 'info');
      return;
    }

    setSavingEdit(true);
    try {
      if (editTarget.kind === 'contact') {
        const target = editTarget.contact;
        const label = contactDisplayName(target);

        if (isOnline) {
          try {
            const updated = await mobileApi.updateContact(target.id, patch);
            const nextList = contacts.map((c) => (c.id === target.id ? updated : c));
            setContacts(nextList);
            await setCache('contacts', nextList);
            setEditTarget(null);
            showToast('Kontaktdaten gespeichert.', 'success');
            return;
          } catch (err) {
            if (!isNetworkOrServerError(err)) {
              showToast(
                err instanceof Error ? err.message : 'Kontaktdaten konnten nicht gespeichert werden.',
                'error'
              );
              return;
            }
          }
        }

        await enqueueItem(`Kontakt aktualisieren: ${label}`, {
          type: 'contact_update',
          contactId: target.id,
          contactLabel: label,
          patch,
        });
        const optimisticList = contacts.map((c) =>
          c.id === target.id ? { ...c, ...patch } : c
        );
        setContacts(optimisticList);
        await setCache('contacts', optimisticList);
        await refreshQueue();
        setEditTarget(null);
        showToast('Kontaktdaten offline gespeichert – wird synchronisiert.', 'info');
        return;
      }

      const target = editTarget.tenant;
      const label = `${target.firstName} ${target.lastName}`.trim();

      if (isOnline) {
        try {
          const updated = await mobileApi.updateTenant(target.id, patch);
          const nextList = tenants.map((t) => (t.id === target.id ? updated : t));
          setTenants(nextList);
          await setCache('tenants', nextList);
          setEditTarget(null);
          showToast('Mieterdaten gespeichert.', 'success');
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            showToast(
              err instanceof Error ? err.message : 'Mieterdaten konnten nicht gespeichert werden.',
              'error'
            );
            return;
          }
        }
      }

      await enqueueItem(`Mieter aktualisieren: ${label}`, {
        type: 'tenant_update',
        tenantId: target.id,
        tenantLabel: label,
        patch,
      });
      const optimisticList = tenants.map((t) =>
        t.id === target.id ? { ...t, ...patch } : t
      );
      setTenants(optimisticList);
      await setCache('tenants', optimisticList);
      await refreshQueue();
      setEditTarget(null);
      showToast('Mieterdaten offline gespeichert – wird synchronisiert.', 'info');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 rounded-xl bg-slate-200/80 p-1">
        {(
          [
            { id: 'kontakte', label: 'Kontakte' },
            { id: 'einheiten', label: 'Einheiten' },
            { id: 'mieter', label: 'Mieter' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
              subTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <search>
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            Stammdaten durchsuchen
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Suchen…"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm"
          />
        </div>
      </search>

      {subTab === 'kontakte' && (
        <div className="space-y-2.5">
          {filteredContacts.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
              Keine Kontakte gefunden.
            </p>
          ) : (
            filteredContacts.map((c) => {
              const displayName = contactDisplayName(c);
              const phoneEntries = collectPhoneEntries(c.phone, c.mobile);
              const showTypeLabel = phoneEntries.length > 1;
              const isPendingSync = pendingContactIds.has(c.id);
              return (
                <div
                  key={c.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        {c.isFavorite && (
                          <Star
                            className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{displayName}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {CONTACT_CATEGORY_LABELS[c.category]}
                        {c.trade ? ` · ${c.trade}` : ''}
                      </p>
                      {isPendingSync && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Wartet auf Sync
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditTarget({ kind: 'contact', contact: c })}
                      aria-label={`Kontaktdaten bearbeiten: ${displayName}`}
                      className="-mr-2 -mt-2 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-emerald-700"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {(phoneEntries.length > 0 || c.email) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {phoneEntries.map((entry) => (
                        <a
                          key={`${entry.kind}-${entry.number}`}
                          href={`tel:${entry.number}`}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"
                        >
                          {entry.kind === 'mobile' ? (
                            <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {showTypeLabel ? `${entry.label}: ` : ''}
                            {entry.number}
                          </span>
                        </a>
                      ))}
                      {c.email && (
                        <a
                          href={`mailto:${c.email}`}
                          title={c.email}
                          className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{c.email}</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'einheiten' && (
        <div className="space-y-2.5">
          {filteredUnits.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
              Keine Einheiten gefunden.
            </p>
          ) : (
            filteredUnits.map((u) => {
              const meterCount = meters.filter((m) => m.unitId === u.id).length;
              const openTicketCount = tickets.filter(
                (t) => t.unitId === u.id && (t.status === 'open' || t.status === 'in_progress')
              ).length;
              return (
                <div
                  key={u.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {u.code} · {u.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {UNIT_TYPE_LABELS[u.unitType]}
                        {u.floor ? ` · ${u.floor}` : ''}
                        {u.areaSqm ? ` · ${u.areaSqm.toLocaleString('de-DE')} m²` : ''}
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      {UNIT_STATUS_LABELS[u.status]}
                    </span>
                  </div>
                  {u.currentLease && u.currentLease.tenantNames.length > 0 && (
                    <p className="mt-2 text-xs text-slate-700">
                      Mieter: <strong>{u.currentLease.tenantNames.join(', ')}</strong>
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {meterCount} Zähler · {openTicketCount} offene Ticket(s)
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}

      {subTab === 'mieter' && (
        <div className="space-y-2.5">
          {filteredTenants.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
              Keine Mieter gefunden.
            </p>
          ) : (
            filteredTenants.map((t) => {
              const displayName = `${t.firstName} ${t.lastName}`.trim();
              const activeLease = t.leases.find((l) => l.status === 'active') ?? t.leases[0];
              const phoneEntries = collectPhoneEntries(t.phone, t.mobile);
              const showTypeLabel = phoneEntries.length > 1;
              const isPendingSync = pendingTenantIds.has(t.id);
              return (
                <div
                  key={t.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {displayName}
                      </p>
                      {activeLease && (
                        <p className="text-xs text-slate-500">
                          {activeLease.unitCode} · seit {formatDateDe(activeLease.startDate)}
                        </p>
                      )}
                      {isPendingSync && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Wartet auf Sync
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditTarget({ kind: 'tenant', tenant: t })}
                      aria-label={`Kontaktdaten bearbeiten: ${displayName}`}
                      className="-mr-2 -mt-2 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-emerald-700"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {(phoneEntries.length > 0 || t.email) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {phoneEntries.map((entry) => (
                        <a
                          key={`${entry.kind}-${entry.number}`}
                          href={`tel:${entry.number}`}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"
                        >
                          {entry.kind === 'mobile' ? (
                            <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {showTypeLabel ? `${entry.label}: ` : ''}
                            {entry.number}
                          </span>
                        </a>
                      ))}
                      {t.email && (
                        <a
                          href={`mailto:${t.email}`}
                          title={t.email}
                          className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t.email}</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {editTarget && (
        <ContactDetailsDialog
          entityLabel={editTarget.kind === 'contact' ? 'Kontakt' : 'Mieter'}
          displayName={
            editTarget.kind === 'contact'
              ? contactDisplayName(editTarget.contact)
              : `${editTarget.tenant.firstName} ${editTarget.tenant.lastName}`.trim()
          }
          initialPhone={
            editTarget.kind === 'contact' ? editTarget.contact.phone : editTarget.tenant.phone
          }
          initialMobile={
            editTarget.kind === 'contact' ? editTarget.contact.mobile : editTarget.tenant.mobile
          }
          initialEmail={
            editTarget.kind === 'contact' ? editTarget.contact.email : editTarget.tenant.email
          }
          isOnline={isOnline}
          saving={savingEdit}
          onClose={() => {
            if (!savingEdit) setEditTarget(null);
          }}
          onSave={handleSaveContactDetails}
        />
      )}
    </div>
  );
}
