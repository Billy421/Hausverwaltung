import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  Gauge,
  History,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  METER_READING_TYPE_LABELS,
  METER_TYPE_DEFAULT_UNITS,
  METER_TYPE_LABELS,
  addDaysIso,
  formatDateDe,
  formatMeterValue,
  todayIsoDate,
  type MeterDetail,
  type MeterReadingDetail,
  type MeterReadingType,
  type MeterType,
} from '@hausverwaltung/shared';
import { MeterPhotoImportModal } from '../components/meters/MeterPhotoImportModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { MeterReadingTypeBadge, MeterTypeBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

export function MetersPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [typeFilter, setTypeFilter] = useState<string>('');
  const [unitFilter, setUnitFilter] = useState<string>('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [search, setSearch] = useState('');

  const [meterModalOpen, setMeterModalOpen] = useState(false);
  const [photoImportOpen, setPhotoImportOpen] = useState(false);
  const [editingMeter, setEditingMeter] = useState<MeterDetail | null>(null);
  const [deleteMeterTarget, setDeleteMeterTarget] = useState<MeterDetail | null>(null);

  const [readingTargetMeter, setReadingTargetMeter] = useState<MeterDetail | null>(null);
  const [editingReading, setEditingReading] = useState<MeterReadingDetail | null>(null);
  const [historyMeterId, setHistoryMeterId] = useState<number | null>(null);
  const [deleteReadingTarget, setDeleteReadingTarget] = useState<MeterReadingDetail | null>(null);

  // Meter form state
  const [unitId, setUnitId] = useState<string>('');
  const [meterType, setMeterType] = useState<MeterType>('cold_water');
  const [meterNumber, setMeterNumber] = useState('');
  const [location, setLocation] = useState('');
  const [measurementUnit, setMeasurementUnit] = useState(METER_TYPE_DEFAULT_UNITS.cold_water);
  const [installedAt, setInstalledAt] = useState('');
  const [deinstalledAt, setDeinstalledAt] = useState('');
  const [calibrationValidUntil, setCalibrationValidUntil] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [meterNotes, setMeterNotes] = useState('');

  // Reading form state
  const [readingDate, setReadingDate] = useState(todayIsoDate());
  const [readingValue, setReadingValue] = useState('');
  const [readingType, setReadingType] = useState<MeterReadingType>('regular');
  const [readerName, setReaderName] = useState('');
  const [readingNotes, setReadingNotes] = useState('');

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: meters = [], isLoading } = useQuery({
    queryKey: ['meters', { typeFilter, unitFilter, includeInactive, search }],
    queryFn: () =>
      api.listMeters({
        meterType: (typeFilter as MeterType) || undefined,
        unitId:
          unitFilter === 'house'
            ? 'house'
            : unitFilter
              ? Number(unitFilter)
              : undefined,
        includeInactive,
        search: search.trim() || undefined,
      }),
  });

  const { data: historyMeter } = useQuery({
    queryKey: ['meter', historyMeterId],
    queryFn: () => api.getMeter(historyMeterId!),
    enabled: historyMeterId !== null,
  });

  const { data: meterPhotos = [] } = useQuery({
    queryKey: ['documents', 'meter_reading'],
    queryFn: () => api.listDocuments({ category: 'meter_reading' }),
    enabled: historyMeterId !== null,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['meters'] });
    queryClient.invalidateQueries({ queryKey: ['meter'] });
    queryClient.invalidateQueries({ queryKey: ['documents'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMeterMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        unitId: unitId ? Number(unitId) : null,
        meterType,
        meterNumber: meterNumber.trim(),
        location: location.trim() || null,
        measurementUnit: measurementUnit.trim(),
        installedAt: installedAt || null,
        deinstalledAt: deinstalledAt || null,
        calibrationValidUntil: calibrationValidUntil || null,
        isActive,
        notes: meterNotes.trim() || null,
      };
      if (editingMeter) {
        return api.updateMeter(editingMeter.id, payload);
      }
      return api.createMeter(payload);
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess(editingMeter ? 'Zähler aktualisiert.' : 'Zähler angelegt.');
      setMeterModalOpen(false);
      setEditingMeter(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    },
  });

  const deleteMeterMutation = useMutation({
    mutationFn: (id: number) => api.deleteMeter(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Zähler gelöscht.');
      setDeleteMeterTarget(null);
      if (historyMeterId === deleteMeterTarget?.id) {
        setHistoryMeterId(null);
      }
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const saveReadingMutation = useMutation({
    mutationFn: async () => {
      const parsedVal = Number(readingValue.replace(',', '.'));
      if (!Number.isFinite(parsedVal) || parsedVal < 0) {
        throw new Error('Bitte einen gültigen, nicht-negativen Zählerstand eingeben.');
      }
      const payload = {
        readingDate,
        readingValue: parsedVal,
        readingType,
        readerName: readerName.trim() || null,
        notes: readingNotes.trim() || null,
      };
      if (editingReading) {
        return api.updateMeterReading(editingReading.id, payload);
      }
      if (!readingTargetMeter) throw new Error('Zähler fehlt.');
      return api.createMeterReading(readingTargetMeter.id, payload);
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess(editingReading ? 'Ablesung aktualisiert.' : 'Ablesung erfasst.');
      setReadingTargetMeter(null);
      setEditingReading(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    },
  });

  const deleteReadingMutation = useMutation({
    mutationFn: (id: number) => api.deleteMeterReading(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Ablesung gelöscht.');
      setDeleteReadingTarget(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreateMeterModal = () => {
    setEditingMeter(null);
    setUnitId('');
    setMeterType('cold_water');
    setMeterNumber('');
    setLocation('');
    setMeasurementUnit(METER_TYPE_DEFAULT_UNITS.cold_water);
    setInstalledAt('');
    setDeinstalledAt('');
    setCalibrationValidUntil('');
    setIsActive(true);
    setMeterNotes('');
    setMeterModalOpen(true);
  };

  const openEditMeterModal = (m: MeterDetail) => {
    setEditingMeter(m);
    setUnitId(m.unitId ? String(m.unitId) : '');
    setMeterType(m.meterType);
    setMeterNumber(m.meterNumber);
    setLocation(m.location ?? '');
    setMeasurementUnit(m.measurementUnit);
    setInstalledAt(m.installedAt ?? '');
    setDeinstalledAt(m.deinstalledAt ?? '');
    setCalibrationValidUntil(m.calibrationValidUntil ?? '');
    setIsActive(m.isActive);
    setMeterNotes(m.notes ?? '');
    setMeterModalOpen(true);
  };

  const openCreateReadingModal = (m: MeterDetail) => {
    setEditingReading(null);
    setReadingTargetMeter(m);
    setReadingDate(todayIsoDate());
    setReadingValue('');
    setReadingType(m.readingCount === 0 ? 'initial' : 'regular');
    setReaderName('');
    setReadingNotes('');
  };

  const openEditReadingModal = (m: MeterDetail, r: MeterReadingDetail) => {
    setReadingTargetMeter(m);
    setEditingReading(r);
    setReadingDate(r.readingDate);
    setReadingValue(String(r.readingValue));
    setReadingType(r.readingType);
    setReaderName(r.readerName ?? '');
    setReadingNotes(r.notes ?? '');
  };

  const today = todayIsoDate();
  const soonLimit = addDaysIso(today, 90);
  const activeMeters = meters.filter((m) => m.isActive);
  const houseMetersCount = activeMeters.filter((m) => m.unitId === null).length;
  const unitMetersCount = activeMeters.filter((m) => m.unitId !== null).length;
  const calibrationAlertCount = activeMeters.filter(
    (m) => m.calibrationValidUntil && m.calibrationValidUntil <= soonLimit
  ).length;

  const parsedPreviewValue = Number(readingValue.replace(',', '.'));
  const previewConsumption =
    !editingReading &&
    readingTargetMeter?.latestReading &&
    readingType !== 'initial' &&
    Number.isFinite(parsedPreviewValue)
      ? Math.round((parsedPreviewValue - readingTargetMeter.latestReading.readingValue) * 1000) /
        1000
      : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Zähler & Ablesungen
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Strom-, Wasser-, Gas- und Wärmezähler für das Haus und einzelne Wohneinheiten inkl. Eichfristen und Verbrauchsverlauf.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Aktive Zähler
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {activeMeters.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Im Bestand erfasst</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Hauptzähler (Haus)
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {houseMetersCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Allgemeinzähler</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Wohnungszähler
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {unitMetersCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Einheiten zugeordnet</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Eichfrist-Hinweise
          </p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              calibrationAlertCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {calibrationAlertCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Abgelaufen oder &le; 90 Tage</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Zählerarten</option>
            {Object.entries(METER_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Zuordnungen</option>
            <option value="house">Hauptzähler (Haus)</option>
            {units.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.code} · {u.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Zählernummer, Standort..."
              className="w-52 rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700"
            />
            Inaktive anzeigen
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPhotoImportOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            Aus Fotos erkennen
          </button>
          <button
            type="button"
            onClick={openCreateMeterModal}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Neuer Zähler
          </button>
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : meters.length === 0 ? (
        <EmptyState
          icon={<Gauge className="h-6 w-6" />}
          title="Keine Zähler erfasst"
          description="Legen Sie Haupt- und Wohnungszähler an, um Zählerstände und Verbräuche lückenlos zu dokumentieren."
          action={
            <button
              type="button"
              onClick={openCreateMeterModal}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Ersten Zähler anlegen
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Zählernummer & Ort</th>
                <th className="px-4 py-3">Art</th>
                <th className="px-4 py-3">Zuordnung</th>
                <th className="px-4 py-3 text-right">Letzter Stand</th>
                <th className="px-4 py-3 text-right">Letzter Verbrauch</th>
                <th className="px-4 py-3">Eichfrist</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {meters.map((m) => {
                const isExpired =
                  m.calibrationValidUntil && m.calibrationValidUntil < today;
                const isExpiringSoon =
                  m.calibrationValidUntil &&
                  !isExpired &&
                  m.calibrationValidUntil <= soonLimit;

                return (
                  <tr
                    key={m.id}
                    className={`hover:bg-slate-50/60 ${!m.isActive ? 'opacity-60' : ''}`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{m.meterNumber}</div>
                      {m.location && (
                        <div className="text-xs text-slate-500">{m.location}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <MeterTypeBadge type={m.meterType} />
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {m.unitCode ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                          {m.unitCode} · {m.unitName}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-emerald-800">
                          Haus (Allgemein)
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {m.latestReading ? (
                        <div>
                          <div className="font-semibold tabular-nums text-slate-900">
                            {formatMeterValue(m.latestReading.readingValue, m.measurementUnit)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatDateDe(m.latestReading.readingDate)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Keine Ablesung</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                      {m.lastConsumption !== null ? (
                        <span className="font-medium text-emerald-800">
                          +{formatMeterValue(m.lastConsumption, m.measurementUnit)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {m.calibrationValidUntil ? (
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium ${
                            isExpired
                              ? 'text-rose-700'
                              : isExpiringSoon
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {(isExpired || isExpiringSoon) && (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          )}
                          {formatDateDe(m.calibrationValidUntil)}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openCreateReadingModal(m)}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          + Ablesung
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryMeterId(m.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title={`Verlauf (${m.readingCount})`}
                        >
                          <History className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditMeterModal(m)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Zähler bearbeiten"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteMeterTarget(m)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          title="Zähler löschen"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Meter Modal */}
      <Modal
        open={meterModalOpen}
        onClose={() => setMeterModalOpen(false)}
        title={editingMeter ? 'Zähler bearbeiten' : 'Neuen Zähler anlegen'}
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveMeterMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Zählerart *</label>
              <select
                value={meterType}
                onChange={(e) => {
                  const nextType = e.target.value as MeterType;
                  setMeterType(nextType);
                  if (!editingMeter) {
                    setMeasurementUnit(METER_TYPE_DEFAULT_UNITS[nextType]);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(METER_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Zuordnung</label>
              <select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Haus (Allgemeinzähler)</option>
                {units.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.code} · {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Zählernummer *</label>
              <input
                type="text"
                value={meterNumber}
                onChange={(e) => setMeterNumber(e.target.value)}
                placeholder="z. B. KW-102938"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Messeinheit *</label>
              <input
                type="text"
                value={measurementUnit}
                onChange={(e) => setMeasurementUnit(e.target.value)}
                placeholder="z. B. m³, kWh, MWh"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">
                Einbauort / Standort
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="z. B. Kellerraum 1, Bad EG links"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Einbaudatum</label>
              <input
                type="date"
                value={installedAt}
                onChange={(e) => setInstalledAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Eichfrist bis</label>
              <input
                type="date"
                value={calibrationValidUntil}
                onChange={(e) => setCalibrationValidUntil(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Ausbaudatum</label>
              <input
                type="date"
                value={deinstalledAt}
                onChange={(e) => setDeinstalledAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                Zähler ist aktiv
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notizen</label>
            <textarea
              rows={2}
              value={meterNotes}
              onChange={(e) => setMeterNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setMeterModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMeterMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMeterMutation.isPending ? 'Speichern...' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Reading Modal */}
      <Modal
        open={Boolean(readingTargetMeter)}
        onClose={() => {
          setReadingTargetMeter(null);
          setEditingReading(null);
        }}
        title={
          editingReading
            ? `Ablesung bearbeiten (${readingTargetMeter?.meterNumber ?? ''})`
            : `Neue Ablesung (${readingTargetMeter?.meterNumber ?? ''})`
        }
      >
        {readingTargetMeter && (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveReadingMutation.mutate();
            }}
            className="space-y-4"
          >
            {!editingReading && readingTargetMeter.latestReading && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                Letzter Stand vom{' '}
                <span className="font-medium">
                  {formatDateDe(readingTargetMeter.latestReading.readingDate)}
                </span>
                :{' '}
                <span className="font-semibold text-slate-900">
                  {formatMeterValue(
                    readingTargetMeter.latestReading.readingValue,
                    readingTargetMeter.measurementUnit
                  )}
                </span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Ablesedatum *</label>
                <input
                  type="date"
                  value={readingDate}
                  onChange={(e) => setReadingDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Zählerstand ({readingTargetMeter.measurementUnit}) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={readingValue}
                  onChange={(e) => setReadingValue(e.target.value)}
                  placeholder="z. B. 1245,5"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Ableseart</label>
                <select
                  value={readingType}
                  onChange={(e) => setReadingType(e.target.value as MeterReadingType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {Object.entries(METER_READING_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Ableser</label>
                <input
                  type="text"
                  value={readerName}
                  onChange={(e) => setReaderName(e.target.value)}
                  placeholder="Name (optional)"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {previewConsumption !== null && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  previewConsumption < 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                Berechneter Verbrauch seit letzter Ablesung:{' '}
                <span className="font-semibold">
                  {formatMeterValue(previewConsumption, readingTargetMeter.measurementUnit)}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700">Notizen</label>
              <textarea
                rows={2}
                value={readingNotes}
                onChange={(e) => setReadingNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => {
                  setReadingTargetMeter(null);
                  setEditingReading(null);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={saveReadingMutation.isPending}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {saveReadingMutation.isPending ? 'Speichern...' : 'Speichern'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Readings History Modal */}
      <Modal
        open={historyMeterId !== null}
        onClose={() => setHistoryMeterId(null)}
        title={
          historyMeter
            ? `Ablesungsverlauf · ${historyMeter.meterNumber}`
            : 'Ablesungsverlauf'
        }
        maxWidthClass="max-w-3xl"
      >
        {historyMeter && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <MeterTypeBadge type={historyMeter.meterType} />
                <span>
                  {historyMeter.unitCode
                    ? `${historyMeter.unitCode} · ${historyMeter.unitName}`
                    : 'Haus (Allgemein)'}
                </span>
                {historyMeter.location && <span>· {historyMeter.location}</span>}
              </div>
              <button
                type="button"
                onClick={() => openCreateReadingModal(historyMeter)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Ablesung erfassen
              </button>
            </div>

            {historyMeter.readings.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Für diesen Zähler liegen noch keine Ablesungen vor.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Datum</th>
                      <th className="px-3 py-2.5">Art</th>
                      <th className="px-3 py-2.5 text-right">Stand</th>
                      <th className="px-3 py-2.5 text-right">Verbrauch</th>
                      <th className="px-3 py-2.5">Ableser / Notiz</th>
                      <th className="px-3 py-2.5 text-right">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyMeter.readings.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">
                          {formatDateDe(r.readingDate)}
                        </td>
                        <td className="px-3 py-2.5">
                          <MeterReadingTypeBadge type={r.readingType} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                          {formatMeterValue(r.readingValue, historyMeter.measurementUnit)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-emerald-800">
                          {r.consumptionSincePrevious !== null
                            ? `+${formatMeterValue(
                                r.consumptionSincePrevious,
                                historyMeter.measurementUnit
                              )}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-500">
                          <div>{[r.readerName, r.notes].filter(Boolean).join(' · ') || '—'}</div>
                          {meterPhotos
                            .filter(
                              (doc) =>
                                doc.meterReadingId === r.id ||
                                (doc.meterReadingIds ?? []).includes(r.id)
                            )
                            .map((doc) => (
                              <a
                                key={doc.id}
                                href={api.getDocumentFileUrl(doc.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 inline-flex items-center gap-1 rounded border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[11px] font-medium text-cyan-800 hover:bg-cyan-100"
                              >
                                Foto: {doc.originalFilename}
                              </a>
                            ))}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditReadingModal(historyMeter, r)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              title="Bearbeiten"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteReadingTarget(r)}
                              className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              title="Löschen"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <MeterPhotoImportModal
        open={photoImportOpen}
        onClose={() => setPhotoImportOpen(false)}
        meters={meters}
        onSaved={invalidateAll}
      />

      <ConfirmDialog
        open={Boolean(deleteMeterTarget)}
        onClose={() => setDeleteMeterTarget(null)}
        onConfirm={() => deleteMeterTarget && deleteMeterMutation.mutate(deleteMeterTarget.id)}
        title="Zähler löschen"
        message={`Möchten Sie den Zähler "${deleteMeterTarget?.meterNumber ?? ''}" inklusive aller Ablesungen wirklich löschen?`}
        confirmLabel="Löschen"
        isLoading={deleteMeterMutation.isPending}
      />

      <MeterPhotoImportModal
        open={photoImportOpen}
        onClose={() => setPhotoImportOpen(false)}
        meters={meters}
        onSaved={invalidateAll}
      />

      <ConfirmDialog
        open={Boolean(deleteReadingTarget)}
        onClose={() => setDeleteReadingTarget(null)}
        onConfirm={() =>
          deleteReadingTarget && deleteReadingMutation.mutate(deleteReadingTarget.id)
        }
        title="Ablesung löschen"
        message={`Möchten Sie die Ablesung vom ${formatDateDe(deleteReadingTarget?.readingDate)} wirklich löschen?`}
        confirmLabel="Löschen"
        isLoading={deleteReadingMutation.isPending}
      />
    </div>
  );
}
