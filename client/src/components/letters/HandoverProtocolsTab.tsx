import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  ClipboardCheck,
  FileText,
  Gauge,
  Pencil,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import {
  HANDOVER_PROTOCOL_TYPE_LABELS,
  HANDOVER_ROOM_CONDITION_LABELS,
  METER_TYPE_LABELS,
  formatDateDe,
  todayIsoDate,
  type CreateHandoverProtocolInput,
  type HandoverInventoryItem,
  type HandoverKeyItem,
  type HandoverMeterItem,
  type HandoverProtocolDetail,
  type HandoverProtocolType,
  type HandoverRoomCondition,
  type HandoverRoomItem,
  type MeterType,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { HandoverProtocolTypeBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

const PROTOCOL_TYPES = Object.keys(HANDOVER_PROTOCOL_TYPE_LABELS) as HandoverProtocolType[];
const ROOM_CONDITIONS = Object.keys(HANDOVER_ROOM_CONDITION_LABELS) as HandoverRoomCondition[];
const METER_TYPES = Object.keys(METER_TYPE_LABELS) as MeterType[];

const DEFAULT_KEYS: HandoverKeyItem[] = [
  { label: 'Haustürschlüssel', count: 2, keyNumber: '', notes: '' },
  { label: 'Wohnungstürschlüssel', count: 2, keyNumber: '', notes: '' },
  { label: 'Briefkastenschlüssel', count: 2, keyNumber: '', notes: '' },
  { label: 'Kellerschlüssel', count: 1, keyNumber: '', notes: '' },
];

const DEFAULT_ROOMS: HandoverRoomItem[] = [
  { roomName: 'Flur / Diele', condition: 'good', defects: '', notes: '' },
  { roomName: 'Wohnzimmer', condition: 'good', defects: '', notes: '' },
  { roomName: 'Schlafzimmer', condition: 'good', defects: '', notes: '' },
  { roomName: 'Küche', condition: 'good', defects: '', notes: '' },
  { roomName: 'Badezimmer', condition: 'good', defects: '', notes: '' },
  { roomName: 'Balkon / Terrasse', condition: 'good', defects: '', notes: '' },
  { roomName: 'Kellerraum', condition: 'good', defects: '', notes: '' },
];

const KITCHEN_INVENTORY_TEMPLATE: HandoverInventoryItem[] = [
  { itemName: 'Herd / Backofen', quantity: 1, brandModel: '', condition: 'good', notes: '' },
  { itemName: 'Kühlschrank / Gefrierkombi', quantity: 1, brandModel: '', condition: 'good', notes: '' },
  { itemName: 'Geschirrspüler', quantity: 1, brandModel: '', condition: 'good', notes: '' },
  { itemName: 'Dunstabzugshaube', quantity: 1, brandModel: '', condition: 'good', notes: '' },
  { itemName: 'Spüle & Armatur', quantity: 1, brandModel: '', condition: 'good', notes: '' },
];

interface ProtocolFormState {
  unitId: string;
  leaseId: string;
  protocolType: HandoverProtocolType;
  protocolDate: string;
  landlordRepresentative: string;
  tenantNames: string;
  witnessNames: string;
  keys: HandoverKeyItem[];
  meters: HandoverMeterItem[];
  rooms: HandoverRoomItem[];
  inventory: HandoverInventoryItem[];
  generalNotes: string;
  agreements: string;
  syncMeterReadings: boolean;
}

export function HandoverProtocolsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const autoOpenedFromQueryRef = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<HandoverProtocolDetail | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HandoverProtocolDetail | null>(null);

  const { data: protocols = [], isLoading } = useQuery({
    queryKey: ['handover-protocols'],
    queryFn: () => api.listHandoverProtocols(),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: leases = [] } = useQuery({
    queryKey: ['leases'],
    queryFn: () => api.listLeases(),
  });

  const { data: meters = [] } = useQuery({
    queryKey: ['meters'],
    queryFn: () => api.listMeters({ includeInactive: false }),
  });

  const { data: property } = useQuery({
    queryKey: ['property'],
    queryFn: api.getProperty,
  });

  const [form, setForm] = useState<ProtocolFormState>({
    unitId: '',
    leaseId: '',
    protocolType: 'move_in',
    protocolDate: todayIsoDate(),
    landlordRepresentative: '',
    tenantNames: '',
    witnessNames: '',
    keys: DEFAULT_KEYS,
    meters: [],
    rooms: DEFAULT_ROOMS,
    inventory: [],
    generalNotes: '',
    agreements: '',
    syncMeterReadings: true,
  });

  const invalidateProtocols = () => {
    queryClient.invalidateQueries({ queryKey: ['handover-protocols'] });
    queryClient.invalidateQueries({ queryKey: ['documents'] });
    queryClient.invalidateQueries({ queryKey: ['meters'] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: CreateHandoverProtocolInput) =>
      editing
        ? api.updateHandoverProtocol(editing.id, payload)
        : api.createHandoverProtocol(payload),
    onSuccess: () => {
      invalidateProtocols();
      setModalOpen(false);
      showSuccess(editing ? 'Übergabeprotokoll aktualisiert.' : 'Übergabeprotokoll gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: number) => api.archiveHandoverProtocol(id),
    onSuccess: () => {
      invalidateProtocols();
      showSuccess('Übergabeprotokoll in der Dokumentenablage archiviert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Archivierung fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteHandoverProtocol(id),
    onSuccess: () => {
      invalidateProtocols();
      setDeleteTarget(null);
      showSuccess('Übergabeprotokoll gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const loadMetersForUnit = (unitIdStr: string) => {
    const unitId = Number(unitIdStr);
    if (!unitId) return;
    const unitMeters = meters.filter((m) => m.unitId === unitId);
    if (unitMeters.length === 0) {
      showError('Für diese Einheit sind keine aktiven Zähler hinterlegt.');
      return;
    }
    const mapped: HandoverMeterItem[] = unitMeters.map((m) => ({
      meterId: m.id,
      meterType: m.meterType,
      meterNumber: m.meterNumber,
      readingValue: m.latestReading?.readingValue ?? 0,
      measurementUnit: m.measurementUnit,
      location: m.location ?? '',
    }));
    setForm((prev) => ({ ...prev, meters: mapped }));
    showSuccess(`${mapped.length} Zähler der Einheit geladen.`);
  };

  const openCreate = () => {
    setEditing(null);
    const firstUnit = units[0];
    setForm({
      unitId: firstUnit ? String(firstUnit.id) : '',
      leaseId: '',
      protocolType: 'move_in',
      protocolDate: todayIsoDate(),
      landlordRepresentative: property?.landlordName ?? '',
      tenantNames: '',
      witnessNames: '',
      keys: DEFAULT_KEYS.map((k) => ({ ...k })),
      meters: [],
      rooms: DEFAULT_ROOMS.map((r) => ({ ...r })),
      inventory: [],
      generalNotes: '',
      agreements: '',
      syncMeterReadings: true,
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (autoOpenedFromQueryRef.current) return;
    const rawLeaseId = searchParams.get('createForLeaseId');
    if (!rawLeaseId) return;
    const leaseIdNum = Number(rawLeaseId);
    if (!Number.isInteger(leaseIdNum) || leaseIdNum <= 0) return;
    if (leases.length === 0 || units.length === 0) return;

    const lease = leases.find((l) => l.id === leaseIdNum);
    if (!lease) return;

    autoOpenedFromQueryRef.current = true;
    const unitMeters = meters
      .filter((m) => m.unitId === lease.unitId)
      .map((m) => ({
        meterId: m.id,
        meterType: m.meterType,
        meterNumber: m.meterNumber,
        readingValue: m.latestReading?.readingValue ?? 0,
        measurementUnit: m.measurementUnit,
        location: m.location ?? '',
      }));

    setEditing(null);
    setForm({
      unitId: String(lease.unitId),
      leaseId: String(lease.id),
      protocolType: 'move_in',
      protocolDate: todayIsoDate(),
      landlordRepresentative: property?.landlordName ?? '',
      tenantNames: lease.tenants.map((t) => t.fullName).join(', '),
      witnessNames: '',
      keys: DEFAULT_KEYS.map((k) => ({ ...k })),
      meters: unitMeters,
      rooms: DEFAULT_ROOMS.map((r) => ({ ...r })),
      inventory: [],
      generalNotes: '',
      agreements: '',
      syncMeterReadings: true,
    });
    setModalOpen(true);

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('createForLeaseId');
    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, leases, units, meters, property]);

  const openEdit = (p: HandoverProtocolDetail) => {
    setEditing(p);
    setForm({
      unitId: String(p.unitId),
      leaseId: p.leaseId ? String(p.leaseId) : '',
      protocolType: p.protocolType,
      protocolDate: p.protocolDate,
      landlordRepresentative: p.landlordRepresentative ?? '',
      tenantNames: p.tenantNames ?? '',
      witnessNames: p.witnessNames ?? '',
      keys: p.keys.length > 0 ? p.keys : [],
      meters: p.meters.length > 0 ? p.meters : [],
      rooms: p.rooms.length > 0 ? p.rooms : [],
      inventory: p.inventory.length > 0 ? p.inventory : [],
      generalNotes: p.generalNotes ?? '',
      agreements: p.agreements ?? '',
      syncMeterReadings: false,
    });
    setModalOpen(true);
  };

  const handleLeaseSelect = (leaseIdStr: string) => {
    const lease = leases.find((l) => String(l.id) === leaseIdStr);
    setForm((prev) => ({
      ...prev,
      leaseId: leaseIdStr,
      unitId: lease ? String(lease.unitId) : prev.unitId,
      tenantNames: lease ? lease.tenants.map((t) => t.fullName).join(', ') : prev.tenantNames,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.unitId) {
      showError('Bitte eine Einheit auswählen.');
      return;
    }
    saveMutation.mutate({
      unitId: Number(form.unitId),
      leaseId: form.leaseId ? Number(form.leaseId) : null,
      protocolType: form.protocolType,
      protocolDate: form.protocolDate,
      landlordRepresentative: form.landlordRepresentative.trim() || null,
      tenantNames: form.tenantNames.trim() || null,
      witnessNames: form.witnessNames.trim() || null,
      keys: form.keys.filter((k) => k.label.trim() !== ''),
      meters: form.meters.filter((m) => m.meterNumber.trim() !== ''),
      rooms: form.rooms.filter((r) => r.roomName.trim() !== ''),
      inventory: form.inventory.filter((item) => item.itemName.trim() !== ''),
      generalNotes: form.generalNotes.trim() || null,
      agreements: form.agreements.trim() || null,
      syncMeterReadings: !editing && form.syncMeterReadings,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-600">
          Strukturierte Einzugs-, Auszugs- und Zwischenprotokolle inkl. Schlüssel, Zählerstände &amp; Mängel.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neues Übergabeprotokoll
        </button>
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : protocols.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="Noch keine Übergabeprotokolle vorhanden"
          description="Dokumentieren Sie Wohnungsübergaben bei Ein- oder Auszug inkl. Schlüsselanzahl, Zählerständen und Raumzustand als PDF."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Erstes Protokoll anlegen
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Datum</th>
                  <th className="px-4 py-3">Protokollart</th>
                  <th className="px-4 py-3">Einheit</th>
                  <th className="px-4 py-3">Beteiligte</th>
                  <th className="px-4 py-3">Umfang</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {protocols.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {formatDateDe(p.protocolDate)}
                    </td>
                    <td className="px-4 py-3">
                      <HandoverProtocolTypeBadge type={p.protocolType} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.unitCode}</div>
                      <div className="text-xs text-slate-500">{p.unitName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <div>Mieter: {p.tenantNames || '—'}</div>
                      <div className="text-slate-500">
                        Vermieter: {p.landlordRepresentative || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {p.keys.length} Schlüssel · {p.meters.length} Zähler · {p.rooms.length} Räume
                      {p.inventory.length > 0 ? ` · ${p.inventory.length} Inventar` : ''}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <a
                          href={api.handoverProtocolPdfUrl(p.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>PDF</span>
                        </a>

                        {!p.documentId ? (
                          <button
                            type="button"
                            onClick={() => archiveMutation.mutate(p.id)}
                            disabled={archiveMutation.isPending}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>Archivieren</span>
                          </button>
                        ) : (
                          <a
                            href={api.getDocumentFileUrl(p.documentId)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Archiviert</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          title="Bearbeiten"
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          title="Löschen"
                          className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Übergabeprotokoll bearbeiten' : 'Neues Übergabeprotokoll'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Protokollart *</label>
              <select
                value={form.protocolType}
                onChange={(e) =>
                  setForm({ ...form, protocolType: e.target.value as HandoverProtocolType })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {PROTOCOL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {HANDOVER_PROTOCOL_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Datum *</label>
              <input
                type="date"
                required
                value={form.protocolDate}
                onChange={(e) => setForm({ ...form, protocolDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Einheit *</label>
              <select
                required
                value={form.unitId}
                onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Bitte wählen…</option>
                {units.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.code} ({u.name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mietvertrag (optional)</label>
              <select
                value={form.leaseId}
                onChange={(e) => handleLeaseSelect(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Vertrag —</option>
                {leases.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.unitCode} · {l.tenants.map((t) => t.fullName).join(', ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Vermieter / Vertreter</label>
              <input
                type="text"
                value={form.landlordRepresentative}
                onChange={(e) => setForm({ ...form, landlordRepresentative: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mieter</label>
              <input
                type="text"
                value={form.tenantNames}
                onChange={(e) => setForm({ ...form, tenantNames: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Zeugen (optional)</label>
              <input
                type="text"
                value={form.witnessNames}
                onChange={(e) => setForm({ ...form, witnessNames: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Schlüssel */}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                1. Schlüsselübergabe
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    keys: [...form.keys, { label: '', count: 1, keyNumber: '', notes: '' }],
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Schlüssel hinzufügen
              </button>
            </div>
            <div className="space-y-2">
              {form.keys.map((k, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    placeholder="Schlüsselart"
                    value={k.label}
                    onChange={(e) => {
                      const next = [...form.keys];
                      next[idx] = { ...k, label: e.target.value };
                      setForm({ ...form, keys: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-4"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Anzahl"
                    value={k.count}
                    onChange={(e) => {
                      const next = [...form.keys];
                      next[idx] = { ...k, count: Math.max(0, Number(e.target.value) || 0) };
                      setForm({ ...form, keys: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    placeholder="Schlüssel-Nr."
                    value={k.keyNumber ?? ''}
                    onChange={(e) => {
                      const next = [...form.keys];
                      next[idx] = { ...k, keyNumber: e.target.value };
                      setForm({ ...form, keys: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    placeholder="Bemerkung"
                    value={k.notes ?? ''}
                    onChange={(e) => {
                      const next = [...form.keys];
                      next[idx] = { ...k, notes: e.target.value };
                      setForm({ ...form, keys: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-3"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, keys: form.keys.filter((_, i) => i !== idx) })
                    }
                    className="flex items-center justify-center rounded text-slate-400 hover:text-rose-600 sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Zähler */}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                2. Zählerstände
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => loadMetersForUnit(form.unitId)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Gauge className="h-3.5 w-3.5" /> Zähler der Einheit laden
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      meters: [
                        ...form.meters,
                        {
                          meterId: null,
                          meterType: 'electricity',
                          meterNumber: '',
                          readingValue: 0,
                          measurementUnit: 'kWh',
                          location: '',
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Zeile
                </button>
              </div>
            </div>

            {form.meters.map((m, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <select
                  value={m.meterType}
                  onChange={(e) => {
                    const next = [...form.meters];
                    next[idx] = { ...m, meterType: e.target.value as MeterType };
                    setForm({ ...form, meters: next });
                  }}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-3"
                >
                  {METER_TYPES.map((mt) => (
                    <option key={mt} value={mt}>
                      {METER_TYPE_LABELS[mt]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Zählernummer"
                  value={m.meterNumber}
                  onChange={(e) => {
                    const next = [...form.meters];
                    next[idx] = { ...m, meterNumber: e.target.value };
                    setForm({ ...form, meters: next });
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-3"
                />
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  placeholder="Stand"
                  value={m.readingValue}
                  onChange={(e) => {
                    const next = [...form.meters];
                    next[idx] = { ...m, readingValue: Math.max(0, Number(e.target.value) || 0) };
                    setForm({ ...form, meters: next });
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder="Einheit"
                  value={m.measurementUnit}
                  onChange={(e) => {
                    const next = [...form.meters];
                    next[idx] = { ...m, measurementUnit: e.target.value };
                    setForm({ ...form, meters: next });
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-1"
                />
                <input
                  type="text"
                  placeholder="Standort"
                  value={m.location ?? ''}
                  onChange={(e) => {
                    const next = [...form.meters];
                    next[idx] = { ...m, location: e.target.value };
                    setForm({ ...form, meters: next });
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <button
                  type="button"
                  onClick={() =>
                    setForm({ ...form, meters: form.meters.filter((_, i) => i !== idx) })
                  }
                  className="flex items-center justify-center rounded text-slate-400 hover:text-rose-600 sm:col-span-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {!editing && form.meters.some((m) => m.meterId) && (
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={form.syncMeterReadings}
                  onChange={(e) => setForm({ ...form, syncMeterReadings: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                <span>Zählerstände beim Speichern automatisch als Ablesung übernehmen</span>
              </label>
            )}
          </div>

          {/* Räume */}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                3. Zustand der Räume &amp; Mängel
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    rooms: [
                      ...form.rooms,
                      { roomName: '', condition: 'good', defects: '', notes: '' },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Raum hinzufügen
              </button>
            </div>
            <div className="space-y-2">
              {form.rooms.map((r, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    placeholder="Raum"
                    value={r.roomName}
                    onChange={(e) => {
                      const next = [...form.rooms];
                      next[idx] = { ...r, roomName: e.target.value };
                      setForm({ ...form, rooms: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-3"
                  />
                  <select
                    value={r.condition}
                    onChange={(e) => {
                      const next = [...form.rooms];
                      next[idx] = { ...r, condition: e.target.value as HandoverRoomCondition };
                      setForm({ ...form, rooms: next });
                    }}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-3"
                  >
                    {ROOM_CONDITIONS.map((rc) => (
                      <option key={rc} value={rc}>
                        {HANDOVER_ROOM_CONDITION_LABELS[rc]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Mängel / Feststellungen"
                    value={r.defects ?? ''}
                    onChange={(e) => {
                      const next = [...form.rooms];
                      next[idx] = { ...r, defects: e.target.value };
                      setForm({ ...form, rooms: next });
                    }}
                    className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-5"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, rooms: form.rooms.filter((_, i) => i !== idx) })
                    }
                    className="flex items-center justify-center rounded text-slate-400 hover:text-rose-600 sm:col-span-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Inventar */}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                4. Mitvermietetes Inventar &amp; Ausstattung (optional)
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      inventory: [
                        ...prev.inventory,
                        ...KITCHEN_INVENTORY_TEMPLATE.map((item) => ({ ...item })),
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" /> Einbauküche-Vorlage
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      inventory: [
                        ...prev.inventory,
                        { itemName: '', quantity: 1, brandModel: '', condition: 'good', notes: '' },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Position hinzufügen
                </button>
              </div>
            </div>
            {form.inventory.length === 0 ? (
              <p className="text-xs text-slate-500">
                Keine Inventarpositionen erfasst (z. B. für Einbauküche oder Möbel).
              </p>
            ) : (
              <div className="space-y-2">
                {form.inventory.map((item, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      aria-label={`Inventarbezeichnung Position ${idx + 1}`}
                      placeholder="Gegenstand / Gerät"
                      value={item.itemName}
                      onChange={(e) => {
                        const next = [...form.inventory];
                        next[idx] = { ...item, itemName: e.target.value };
                        setForm({ ...form, inventory: next });
                      }}
                      className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-3"
                    />
                    <input
                      type="number"
                      min={1}
                      aria-label={`Anzahl Position ${idx + 1}`}
                      placeholder="Anz."
                      value={item.quantity}
                      onChange={(e) => {
                        const next = [...form.inventory];
                        next[idx] = {
                          ...item,
                          quantity: Math.max(1, Number(e.target.value) || 1),
                        };
                        setForm({ ...form, inventory: next });
                      }}
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-1"
                    />
                    <input
                      type="text"
                      aria-label={`Hersteller oder Modell Position ${idx + 1}`}
                      placeholder="Hersteller / Modell"
                      value={item.brandModel ?? ''}
                      onChange={(e) => {
                        const next = [...form.inventory];
                        next[idx] = { ...item, brandModel: e.target.value };
                        setForm({ ...form, inventory: next });
                      }}
                      className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                    />
                    <select
                      aria-label={`Zustand Position ${idx + 1}`}
                      value={item.condition}
                      onChange={(e) => {
                        const next = [...form.inventory];
                        next[idx] = {
                          ...item,
                          condition: e.target.value as HandoverRoomCondition,
                        };
                        setForm({ ...form, inventory: next });
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-2"
                    >
                      {ROOM_CONDITIONS.map((rc) => (
                        <option key={rc} value={rc}>
                          {HANDOVER_ROOM_CONDITION_LABELS[rc]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label={`Bemerkungen Position ${idx + 1}`}
                      placeholder="Bemerkung"
                      value={item.notes ?? ''}
                      onChange={(e) => {
                        const next = [...form.inventory];
                        next[idx] = { ...item, notes: e.target.value };
                        setForm({ ...form, inventory: next });
                      }}
                      className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-3"
                    />
                    <button
                      type="button"
                      aria-label={`Inventarposition ${idx + 1} entfernen`}
                      onClick={() =>
                        setForm({
                          ...form,
                          inventory: form.inventory.filter((_, i) => i !== idx),
                        })
                      }
                      className="flex items-center justify-center rounded text-slate-400 hover:text-rose-600 sm:col-span-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Allgemeine Hinweise</label>
              <textarea
                rows={2}
                value={form.generalNotes}
                onChange={(e) => setForm({ ...form, generalNotes: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Vereinbarungen / Nacharbeiten
              </label>
              <textarea
                rows={2}
                value={form.agreements}
                onChange={(e) => setForm({ ...form, agreements: e.target.value })}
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
        title="Übergabeprotokoll löschen"
        message={`Möchten Sie das Protokoll für ${deleteTarget?.unitCode} vom ${formatDateDe(deleteTarget?.protocolDate)} wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
