import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  LEASE_STATUS_LABELS,
  TENANT_ROLE_LABELS,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type CreateLeaseInput,
  type DepositStatus,
  type LeaseStatus,
  type LeaseTenantInput,
  type TenantRole,
} from '@hausverwaltung/shared';
import { EuroInput } from '../components/ui/EuroInput';
import { Modal } from '../components/ui/Modal';
import { DepositStatusBadge, LeaseStatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

export function LeasesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [statusFilter, setStatusFilter] = useState<LeaseStatus | ''>('');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [unitId, setUnitId] = useState<string>('');
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [endDate, setEndDate] = useState('');
  const [paymentDay, setPaymentDay] = useState('3');
  const [personCount, setPersonCount] = useState('1');
  const [status, setStatus] = useState<LeaseStatus>('active');
  const [depositCents, setDepositCents] = useState(0);
  const [depositPaidCents, setDepositPaidCents] = useState(0);
  const [depositStatus, setDepositStatus] = useState<DepositStatus>('open');
  const [depositAccountInfo, setDepositAccountInfo] = useState('');
  const [coldRentCents, setColdRentCents] = useState(0);
  const [operatingCostAdvanceCents, setOperatingCostAdvanceCents] = useState(0);
  const [heatingAdvanceCents, setHeatingAdvanceCents] = useState(0);
  const [otherCostsCents, setOtherCostsCents] = useState(0);
  const [notes, setNotes] = useState('');
  const [selectedTenants, setSelectedTenants] = useState<LeaseTenantInput[]>([
    { tenantId: 0, role: 'primary' },
  ]);

  useEffect(() => {
    if (searchParams.get('neu') === '1') {
      const preUnit = searchParams.get('unitId');
      if (preUnit) setUnitId(preUnit);
      setModalOpen(true);
      searchParams.delete('neu');
      searchParams.delete('unitId');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: leases = [], isLoading } = useQuery({
    queryKey: ['leases', { statusFilter, search }],
    queryFn: () =>
      api.listLeases({
        status: statusFilter || undefined,
        search: search || undefined,
      }),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: tenants = [] } = useQuery({
    queryKey: ['tenants'],
    queryFn: () => api.listTenants(),
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreateLeaseInput) => api.createLease(payload),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['leases'] });
      queryClient.invalidateQueries({ queryKey: ['units'] });
      queryClient.invalidateQueries({ queryKey: ['tenants'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setModalOpen(false);
      showSuccess('Mietvertrag wurde angelegt.');
      navigate(`/vertraege/${created.id}`);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Anlegen fehlgeschlagen.');
    },
  });

  const openCreate = () => {
    const firstVacant = units.find((u) => u.status === 'vacant') ?? units[0];
    setUnitId(firstVacant ? String(firstVacant.id) : '');
    setStartDate(todayIsoDate());
    setEndDate('');
    setPaymentDay('3');
    setPersonCount('1');
    setStatus('active');
    setDepositCents(0);
    setDepositPaidCents(0);
    setDepositStatus('open');
    setDepositAccountInfo('');
    setColdRentCents(0);
    setOperatingCostAdvanceCents(0);
    setHeatingAdvanceCents(0);
    setOtherCostsCents(0);
    setNotes('');
    setSelectedTenants([
      { tenantId: tenants[0]?.id ?? 0, role: 'primary' },
    ]);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validTenants = selectedTenants.filter((t) => t.tenantId > 0);
    if (validTenants.length === 0) {
      showError('Bitte mindestens einen Mieter auswählen.');
      return;
    }
    createMutation.mutate({
      unitId: Number(unitId),
      startDate,
      endDate: endDate || null,
      noticeDate: null,
      paymentDay: Number(paymentDay) || 3,
      personCount: Number(personCount) || 1,
      status,
      depositCents,
      depositPaidCents,
      depositStatus,
      depositAccountInfo: depositAccountInfo.trim() || null,
      notes: notes.trim() || null,
      tenants: validTenants,
      initialRentSchedule: {
        coldRentCents,
        operatingCostAdvanceCents,
        heatingAdvanceCents,
        otherCostsCents,
        reason: 'Vertragsbeginn',
      },
    });
  };

  const warmRentPreview =
    coldRentCents + operatingCostAdvanceCents + heatingAdvanceCents + otherCostsCents;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mietverträge</h1>
          <p className="mt-1 text-sm text-slate-500">
            Laufende, gekündigte und beendete Verträge inkl. Mietkonditionen & Kautionen.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Mietvertrag anlegen
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Suche nach Einheit oder Mietername…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as LeaseStatus | '')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        >
          <option value="">Alle Status</option>
          {(Object.keys(LEASE_STATUS_LABELS) as LeaseStatus[]).map((s) => (
            <option key={s} value={s}>
              {LEASE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Einheit</th>
                <th className="px-4 py-3">Mieter</th>
                <th className="px-4 py-3">Laufzeit</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Kaution</th>
                <th className="px-4 py-3 text-right">Kaltmiete</th>
                <th className="px-4 py-3 text-right">Warmmiete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Lade Mietverträge…
                  </td>
                </tr>
              ) : leases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Keine Mietverträge gefunden.
                  </td>
                </tr>
              ) : (
                leases.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => navigate(`/vertraege/${l.id}`)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-medium text-emerald-700">
                      <Link
                        to={`/vertraege/${l.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:underline"
                      >
                        {l.unitCode} · {l.unitName}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-900">
                      {l.tenants.map((t) => t.fullName).join(', ')}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDateDe(l.startDate)} – {l.endDate ? formatDateDe(l.endDate) : 'unbefristet'}
                    </td>
                    <td className="px-4 py-3">
                      <LeaseStatusBadge status={l.status} />
                    </td>
                    <td className="px-4 py-3">
                      <DepositStatusBadge status={l.depositStatus} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {l.currentRent ? formatCents(l.currentRent.coldRentCents) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {l.currentRent ? formatCents(l.currentRent.totalWarmRentCents) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Lease Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Neuen Mietvertrag anlegen"
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Einheit *</label>
              <select
                required
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Bitte wählen…</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} – {u.name} ({u.status === 'vacant' ? 'Leerstand' : 'Vermietet'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Vertragsstatus</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LeaseStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="active">Aktiv</option>
                <option value="draft">Entwurf</option>
                <option value="terminated">Gekündigt</option>
                <option value="ended">Beendet</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mietbeginn *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Mietende (leer = unbefristet)
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Zahlungstag (1.–28.)</label>
              <input
                type="number"
                min={1}
                max={28}
                value={paymentDay}
                onChange={(e) => setPaymentDay(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Personenzahl</label>
              <input
                type="number"
                min={1}
                value={personCount}
                onChange={(e) => setPersonCount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Mieter */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Mieter im Vertrag</h3>
              <button
                type="button"
                onClick={() =>
                  setSelectedTenants((prev) => [...prev, { tenantId: 0, role: 'co_tenant' }])
                }
                className="text-xs font-medium text-emerald-700 hover:underline"
              >
                + Weiteren Mieter hinzufügen
              </button>
            </div>
            {tenants.length === 0 ? (
              <p className="mt-2 text-xs text-amber-700">
                Noch keine Mieter vorhanden. Bitte zuerst unter „Mieter“ anlegen.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {selectedTenants.map((entry, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={entry.tenantId}
                      onChange={(e) => {
                        const next = [...selectedTenants];
                        next[idx] = { ...entry, tenantId: Number(e.target.value) };
                        setSelectedTenants(next);
                      }}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                    >
                      <option value={0}>Mieter auswählen…</option>
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.lastName}, {t.firstName}
                        </option>
                      ))}
                    </select>
                    <select
                      value={entry.role}
                      onChange={(e) => {
                        const next = [...selectedTenants];
                        next[idx] = { ...entry, role: e.target.value as TenantRole };
                        setSelectedTenants(next);
                      }}
                      className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                    >
                      {(Object.keys(TENANT_ROLE_LABELS) as TenantRole[]).map((r) => (
                        <option key={r} value={r}>
                          {TENANT_ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    {selectedTenants.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTenants((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Initial Rent */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Anfängliche Mietkonditionen (gültig ab Mietbeginn)
              </h3>
              <span className="text-sm font-semibold tabular-nums text-emerald-800">
                Warmmiete: {formatCents(warmRentPreview)}
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Kaltmiete *</label>
                <div className="mt-1">
                  <EuroInput valueCents={coldRentCents} onChangeCents={setColdRentCents} required />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">BK-Vorausz.</label>
                <div className="mt-1">
                  <EuroInput
                    valueCents={operatingCostAdvanceCents}
                    onChangeCents={setOperatingCostAdvanceCents}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">HK-Vorausz.</label>
                <div className="mt-1">
                  <EuroInput
                    valueCents={heatingAdvanceCents}
                    onChangeCents={setHeatingAdvanceCents}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Sonstiges</label>
                <div className="mt-1">
                  <EuroInput valueCents={otherCostsCents} onChangeCents={setOtherCostsCents} />
                </div>
              </div>
            </div>
          </div>

          {/* Kaution */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Kaution (Soll)</label>
              <div className="mt-1">
                <EuroInput valueCents={depositCents} onChangeCents={setDepositCents} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kaution (gezahlt)</label>
              <div className="mt-1">
                <EuroInput valueCents={depositPaidCents} onChangeCents={setDepositPaidCents} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kautionsstatus</label>
              <select
                value={depositStatus}
                onChange={(e) => setDepositStatus(e.target.value as DepositStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="open">Offen</option>
                <option value="partial">Teilweise bezahlt</option>
                <option value="paid">Vollständig bezahlt</option>
                <option value="returned">Zurückgezahlt</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700">
                Kautionskonto / Verwahrform
              </label>
              <input
                type="text"
                placeholder="z. B. Mietkautionskonto Sparkasse"
                value={depositAccountInfo}
                onChange={(e) => setDepositAccountInfo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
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
              disabled={createMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {createMutation.isPending ? 'Anlegen…' : 'Mietvertrag anlegen'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
