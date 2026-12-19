import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  UNIT_STATUS_LABELS,
  UNIT_TYPE_LABELS,
  formatAreaSqm,
  formatCents,
  type CreateUnitInput,
  type UnitStatus,
  type UnitType,
  type UnitWithCurrentLease,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { UnitStatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

interface UnitFormState {
  code: string;
  name: string;
  unitType: UnitType;
  floor: string;
  areaSqm: string;
  rooms: string;
  status: UnitStatus;
  features: string;
  notes: string;
  sortOrder: string;
}

const EMPTY_FORM: UnitFormState = {
  code: '',
  name: '',
  unitType: 'apartment',
  floor: '',
  areaSqm: '0',
  rooms: '',
  status: 'vacant',
  features: '',
  notes: '',
  sortOrder: '0',
};

export function UnitsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<UnitType | ''>('');
  const [statusFilter, setStatusFilter] = useState<UnitStatus | ''>('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitWithCurrentLease | null>(null);
  const [form, setForm] = useState<UnitFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<UnitWithCurrentLease | null>(null);

  useEffect(() => {
    if (searchParams.get('neu') === '1') {
      setEditingUnit(null);
      setForm(EMPTY_FORM);
      setModalOpen(true);
      searchParams.delete('neu');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: units = [], isLoading } = useQuery({
    queryKey: ['units', { search, typeFilter, statusFilter }],
    queryFn: () =>
      api.listUnits({
        search: search || undefined,
        unitType: typeFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const saveMutation = useMutation({
    mutationFn: (payload: CreateUnitInput) =>
      editingUnit ? api.updateUnit(editingUnit.id, payload) : api.createUnit(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['units'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['property'] });
      setModalOpen(false);
      showSuccess(editingUnit ? 'Einheit aktualisiert.' : 'Einheit angelegt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteUnit(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['units'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setDeleteTarget(null);
      showSuccess('Einheit gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreate = () => {
    setEditingUnit(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: String(units.length + 1),
    });
    setModalOpen(true);
  };

  const openEdit = (u: UnitWithCurrentLease) => {
    setEditingUnit(u);
    setForm({
      code: u.code,
      name: u.name,
      unitType: u.unitType,
      floor: u.floor ?? '',
      areaSqm: String(u.areaSqm),
      rooms: u.rooms !== null ? String(u.rooms) : '',
      status: u.status,
      features: u.features ?? '',
      notes: u.notes ?? '',
      sortOrder: String(u.sortOrder),
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      code: form.code.trim(),
      name: form.name.trim(),
      unitType: form.unitType,
      floor: form.floor.trim() || null,
      areaSqm: Number(form.areaSqm.replace(',', '.')) || 0,
      rooms: form.rooms.trim() ? Number(form.rooms.replace(',', '.')) : null,
      status: form.status,
      features: form.features.trim() || null,
      notes: form.notes.trim() || null,
      sortOrder: Number(form.sortOrder) || 0,
    });
  };

  const totalArea = units.reduce((s, u) => s + u.areaSqm, 0);
  const totalWarmRent = units.reduce(
    (s, u) => s + (u.currentLease?.currentRent?.totalWarmRentCents ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Einheiten</h1>
          <p className="mt-1 text-sm text-slate-500">
            Wohnungen, Stellplätze, Garagen und sonstige Einheiten des Objekts.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Einheit anlegen
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Suche nach Kürzel, Bezeichnung oder Etage…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as UnitType | '')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        >
          <option value="">Alle Typen</option>
          {(Object.keys(UNIT_TYPE_LABELS) as UnitType[]).map((t) => (
            <option key={t} value={t}>
              {UNIT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as UnitStatus | '')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
        >
          <option value="">Alle Status</option>
          {(Object.keys(UNIT_STATUS_LABELS) as UnitStatus[]).map((s) => (
            <option key={s} value={s}>
              {UNIT_STATUS_LABELS[s]}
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
                <th className="px-4 py-3">Kürzel</th>
                <th className="px-4 py-3">Bezeichnung</th>
                <th className="px-4 py-3">Typ</th>
                <th className="px-4 py-3">Etage</th>
                <th className="px-4 py-3 text-right">Fläche</th>
                <th className="px-4 py-3 text-right">Zimmer</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Mieter</th>
                <th className="px-4 py-3 text-right">Warmmiete</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                    Lade Einheiten…
                  </td>
                </tr>
              ) : units.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Keine Einheiten gefunden.
                  </td>
                </tr>
              ) : (
                units.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">
                      <Link to={`/einheiten/${u.id}`} className="text-emerald-700 hover:underline">
                        {u.code}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-900">{u.name}</td>
                    <td className="px-4 py-3 text-slate-600">{UNIT_TYPE_LABELS[u.unitType]}</td>
                    <td className="px-4 py-3 text-slate-600">{u.floor ?? '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatAreaSqm(u.areaSqm)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {u.rooms ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <UnitStatusBadge status={u.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {u.currentLease ? u.currentLease.tenantNames.join(', ') : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {u.currentLease?.currentRent
                        ? formatCents(u.currentLease.currentRent.totalWarmRentCents)
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="Bearbeiten"
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(u)}
                          title="Löschen"
                          className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {units.length > 0 && (
              <tfoot className="bg-slate-50 font-semibold text-slate-800">
                <tr>
                  <td colSpan={4} className="px-4 py-3">
                    Summe ({units.length} Einheiten)
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatAreaSqm(totalArea)}</td>
                  <td colSpan={3} />
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatCents(totalWarmRent)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUnit ? `Einheit ${editingUnit.code} bearbeiten` : 'Neue Einheit anlegen'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Kürzel *</label>
              <input
                type="text"
                required
                placeholder="z. B. WE 01"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Bezeichnung *</label>
              <input
                type="text"
                required
                placeholder="z. B. EG links"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Typ</label>
              <select
                value={form.unitType}
                onChange={(e) => setForm({ ...form, unitType: e.target.value as UnitType })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(UNIT_TYPE_LABELS) as UnitType[]).map((t) => (
                  <option key={t} value={t}>
                    {UNIT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Etage / Lage</label>
              <input
                type="text"
                placeholder="z. B. 1. OG"
                value={form.floor}
                onChange={(e) => setForm({ ...form, floor: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Fläche (m²)</label>
              <input
                type="text"
                inputMode="decimal"
                value={form.areaSqm}
                onChange={(e) => setForm({ ...form, areaSqm: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Zimmer</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="z. B. 2.5"
                value={form.rooms}
                onChange={(e) => setForm({ ...form, rooms: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as UnitStatus })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(UNIT_STATUS_LABELS) as UnitStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {UNIT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Sortierung</label>
              <input
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Ausstattung / Merkmale</label>
              <input
                type="text"
                placeholder="z. B. Balkon, Einbauküche, Kellerraum 1"
                value={form.features}
                onChange={(e) => setForm({ ...form, features: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Notizen</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
              disabled={saveMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Einheit löschen"
        message={`Möchten Sie die Einheit "${deleteTarget?.code} (${deleteTarget?.name})" wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
