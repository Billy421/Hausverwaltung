import { useEffect, useMemo, useState } from 'react';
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
import { Mail, Phone, Search, Smartphone, Star } from 'lucide-react';
import { CACHE_CHANGED_EVENT, getCache } from '../lib/offlineDb';
import { collectPhoneEntries } from '../lib/phones';

type SubTab = 'kontakte' | 'einheiten' | 'mieter';

function contactDisplayName(c: Contact): string {
  const person = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
  if (c.companyName && person) return `${c.companyName} (${person})`;
  return c.companyName || person || 'Unbenannter Kontakt';
}

export function MasterDataPage() {
  const [subTab, setSubTab] = useState<SubTab>('kontakte');
  const [search, setSearch] = useState('');

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [units, setUnits] = useState<UnitWithCurrentLease[]>([]);
  const [tenants, setTenants] = useState<TenantWithLeases[]>([]);
  const [meters, setMeters] = useState<MeterDetail[]>([]);
  const [tickets, setTickets] = useState<MaintenanceTicketDetail[]>([]);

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

  const term = search.trim().toLowerCase();

  const filteredContacts = useMemo(() => {
    return contacts
      .filter((c) => {
        if (!term) return true;
        return (
          contactDisplayName(c).toLowerCase().includes(term) ||
          (c.trade ?? '').toLowerCase().includes(term) ||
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

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Suchen…"
          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm"
        />
      </div>

      {subTab === 'kontakte' && (
        <div className="space-y-2.5">
          {filteredContacts.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
              Keine Kontakte gefunden.
            </p>
          ) : (
            filteredContacts.map((c) => {
              const phoneEntries = collectPhoneEntries(c.phone, c.mobile);
              const showTypeLabel = phoneEntries.length > 1;
              return (
                <div
                  key={c.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        {c.isFavorite && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />}
                        <span className="truncate">{contactDisplayName(c)}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {CONTACT_CATEGORY_LABELS[c.category]}
                        {c.trade ? ` · ${c.trade}` : ''}
                      </p>
                    </div>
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
                            <Smartphone className="h-3.5 w-3.5" />
                          ) : (
                            <Phone className="h-3.5 w-3.5" />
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
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          E-Mail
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
              const activeLease = t.leases.find((l) => l.status === 'active') ?? t.leases[0];
              const phoneEntries = collectPhoneEntries(t.phone, t.mobile);
              const showTypeLabel = phoneEntries.length > 1;
              return (
                <div
                  key={t.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {t.firstName} {t.lastName}
                  </p>
                  {activeLease && (
                    <p className="text-xs text-slate-500">
                      {activeLease.unitCode} · seit {formatDateDe(activeLease.startDate)}
                    </p>
                  )}
                  {(phoneEntries.length > 0 || t.email) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {phoneEntries.map((entry) => (
                        <a
                          key={`${entry.kind}-${entry.number}`}
                          href={`tel:${entry.number}`}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"
                        >
                          {entry.kind === 'mobile' ? (
                            <Smartphone className="h-3.5 w-3.5" />
                          ) : (
                            <Phone className="h-3.5 w-3.5" />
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
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          E-Mail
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
    </div>
  );
}
