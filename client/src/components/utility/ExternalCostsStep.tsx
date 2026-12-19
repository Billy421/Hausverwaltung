import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flame, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  formatCents,
  formatDateDe,
  type UtilityExternalCost,
  type UtilitySettlementDetail,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

interface ExternalCostsStepProps {
  settlement: UtilitySettlementDetail;
  onPrev: () => void;
  onNext: () => void;
}

export function ExternalCostsStep({ settlement, onPrev, onNext }: ExternalCostsStepProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const isLocked = settlement.status === 'finalized';

  const { data: costCategories = [] } = useQuery({
    queryKey: ['cost-categories'],
    queryFn: () => api.listCostCategories(),
  });
  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const externalCategories = costCategories.filter(
    (c) =>
      c.isAllocatable &&
      (c.defaultAllocationKey === 'direct_external' ||
        c.code.includes('heiz') ||
        c.code.includes('warmwasser'))
  );
  const selectableCategories = externalCategories.length > 0 ? externalCategories : costCategories;
  const apartmentUnits = units.filter(
    (u) => u.unitType === 'apartment' || u.unitType === 'commercial'
  );

  const [prefillCategoryId, setPrefillCategoryId] = useState<number>(() =>
    selectableCategories[0]?.id ?? 0
  );
  const [prefillProvider, setPrefillProvider] = useState('Techem');
  const [prefillUnit, setPrefillUnit] = useState('kWh');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExt, setEditingExt] = useState<UtilityExternalCost | null>(null);
  const [formCategoryId, setFormCategoryId] = useState<number>(0);
  const [formUnitId, setFormUnitId] = useState<number>(0);
  const [formLeaseId, setFormLeaseId] = useState<string>('');
  const [formProvider, setFormProvider] = useState('');
  const [formConsumption, setFormConsumption] = useState('');
  const [formConsumptionUnit, setFormConsumptionUnit] = useState('kWh');
  const [formBaseCents, setFormBaseCents] = useState(0);
  const [formConsCents, setFormConsCents] = useState(0);
  const [formNotes, setFormNotes] = useState('');

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['utility-settlement', settlement.id] });
    queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
  };

  const prefillMut = useMutation({
    mutationFn: () =>
      api.prefillUtilityExternalCosts(settlement.id, {
        costCategoryId: prefillCategoryId || selectableCategories[0]?.id,
        providerName: prefillProvider.trim() || null,
        consumptionUnit: prefillUnit.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      showSuccess('Einheiten für die Messdienstleister-Erfassung vorbefüllt.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const saveMut = useMutation({
    mutationFn: () => {
      const parsedConsumption =
        formConsumption.trim() !== ''
          ? Number(formConsumption.replace(',', '.'))
          : null;
      const payload = {
        costCategoryId: formCategoryId,
        unitId: formUnitId,
        leaseId: formLeaseId ? Number(formLeaseId) : null,
        providerName: formProvider.trim() || null,
        consumptionValue:
          parsedConsumption !== null && Number.isFinite(parsedConsumption)
            ? parsedConsumption
            : null,
        consumptionUnit: formConsumptionUnit.trim() || null,
        baseCostCents: formBaseCents,
        consumptionCostCents: formConsCents,
        totalCostCents: formBaseCents + formConsCents,
        notes: formNotes.trim() || null,
      };
      if (editingExt) {
        return api.updateUtilityExternalCost(settlement.id, editingExt.id, payload);
      }
      return api.createUtilityExternalCost(settlement.id, payload);
    },
    onSuccess: () => {
      invalidate();
      setModalOpen(false);
      showSuccess(
        editingExt ? 'Messdienstleister-Position aktualisiert.' : 'Position hinzugefügt.'
      );
    },
    onError: (err: Error) => showError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (extId: number) => api.deleteUtilityExternalCost(settlement.id, extId),
    onSuccess: () => {
      invalidate();
      showSuccess('Position gelöscht.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const openNewModal = () => {
    setEditingExt(null);
    setFormCategoryId(selectableCategories[0]?.id ?? 0);
    setFormUnitId(apartmentUnits[0]?.id ?? 0);
    setFormLeaseId('');
    setFormProvider('Techem');
    setFormConsumption('');
    setFormConsumptionUnit('kWh');
    setFormBaseCents(0);
    setFormConsCents(0);
    setFormNotes('');
    setModalOpen(true);
  };

  const openEditModal = (ext: UtilityExternalCost) => {
    setEditingExt(ext);
    setFormCategoryId(ext.costCategoryId);
    setFormUnitId(ext.unitId);
    setFormLeaseId(ext.leaseId ? String(ext.leaseId) : '');
    setFormProvider(ext.providerName ?? '');
    setFormConsumption(ext.consumptionValue !== null ? String(ext.consumptionValue) : '');
    setFormConsumptionUnit(ext.consumptionUnit ?? 'kWh');
    setFormBaseCents(ext.baseCostCents);
    setFormConsCents(ext.consumptionCostCents);
    setFormNotes(ext.notes ?? '');
    setModalOpen(true);
  };

  const unitLeases = settlement.occupancyPreview.filter(
    (s) => s.unitId === formUnitId && !s.isVacancy && s.leaseId !== null
  );

  const booked = settlement.externalBookedSummary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Schritt 2: Externe Messdienstleister (Heizung & Warmwasser)
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Erfassen Sie die Einzelabrechnungen von Techem, ista, Brunata & Co. pro Einheit (oder
            direkt pro Mietvertrag bei Zwischenablesung).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrev}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Zurück
          </button>
          <button
            type="button"
            onClick={onNext}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            Weiter zu Belegung & Berechnung
          </button>
        </div>
      </div>

      {/* Abgleich-Banner */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Gebuchte Messdienst-Ausgaben
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatCents(booked.totalBookedCents)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Aus {booked.expenseCount} Ausgabe(n) mit Schlüssel „Direkt / Messdienstleister“
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Erfasste Einzelbeträge
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatCents(booked.totalEnteredCents)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {settlement.externalCosts.length} Position(en) erfasst
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Differenz</p>
          <p
            className={`mt-1 text-xl font-bold ${
              Math.abs(booked.differenceCents) <= 5 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {booked.differenceCents >= 0 ? '+' : ''}
            {formatCents(booked.differenceCents)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Erfasst minus gebuchte Ausgaben</p>
        </div>
      </div>

      {/* Schnellaktionen */}
      {!isLocked && (
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Kostenart</label>
              <select
                value={prefillCategoryId || selectableCategories[0]?.id || ''}
                onChange={(e) => setPrefillCategoryId(Number(e.target.value))}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              >
                {selectableCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Dienstleister</label>
              <input
                type="text"
                value={prefillProvider}
                onChange={(e) => setPrefillProvider(e.target.value)}
                placeholder="z. B. Techem"
                className="mt-1 w-36 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Einheit</label>
              <input
                type="text"
                value={prefillUnit}
                onChange={(e) => setPrefillUnit(e.target.value)}
                placeholder="kWh"
                className="mt-1 w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => prefillMut.mutate()}
              disabled={prefillMut.isPending || selectableCategories.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <Sparkles className="h-4 w-4 text-amber-600" />
              Alle Einheiten vorbefüllen
            </button>
          </div>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Einzelposition hinzufügen
          </button>
        </div>
      )}

      {/* Tabelle */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {settlement.externalCosts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            <Flame className="mx-auto mb-2 h-7 w-7 text-slate-300" />
            Noch keine Heiz- oder Warmwasserkosten eines Messdienstleisters erfasst.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Einheit</th>
                  <th className="px-4 py-3">Kostenart / Dienstleister</th>
                  <th className="px-4 py-3">Vertragszuordnung</th>
                  <th className="px-4 py-3 text-right">Verbrauch</th>
                  <th className="px-4 py-3 text-right">Grundkosten</th>
                  <th className="px-4 py-3 text-right">Verbrauchskosten</th>
                  <th className="px-4 py-3 text-right">Gesamt</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlement.externalCosts.map((ext) => (
                  <tr key={ext.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {ext.unitCode}{' '}
                      <span className="text-xs font-normal text-slate-500">({ext.unitName})</span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{ext.costCategoryName}</p>
                      {ext.providerName && (
                        <p className="text-xs text-slate-500">{ext.providerName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {ext.leaseId
                        ? `Direkt: ${ext.leaseTenantNames.join(', ') || `MV-${ext.leaseId}`}`
                        : 'Tagesgenau auf Einheit (inkl. Leerstand)'}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {ext.consumptionValue !== null
                        ? `${ext.consumptionValue} ${ext.consumptionUnit ?? ''}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {formatCents(ext.baseCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {formatCents(ext.consumptionCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">
                      {formatCents(ext.totalCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!isLocked && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(ext)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                            title="Bearbeiten"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMut.mutate(ext.id)}
                            disabled={deleteMut.isPending}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingExt
            ? 'Messdienstleister-Position bearbeiten'
            : 'Messdienstleister-Position hinzufügen'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Kostenart</label>
              <select
                value={formCategoryId}
                onChange={(e) => setFormCategoryId(Number(e.target.value))}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {selectableCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Einheit</label>
              <select
                value={formUnitId}
                onChange={(e) => {
                  setFormUnitId(Number(e.target.value));
                  setFormLeaseId('');
                }}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {apartmentUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} – {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Zuordnung bei Mieterwechsel
              </label>
              <select
                value={formLeaseId}
                onChange={(e) => setFormLeaseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Tagesgenau auf Einheit aufteilen</option>
                {unitLeases.map((s) => (
                  <option key={s.leaseId!} value={String(s.leaseId)}>
                    {s.label} ({formatDateDe(s.periodStart)} – {formatDateDe(s.periodEnd)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Messdienstleister</label>
              <input
                type="text"
                value={formProvider}
                onChange={(e) => setFormProvider(e.target.value)}
                placeholder="z. B. Techem, ista"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Verbrauchswert</label>
              <input
                type="text"
                value={formConsumption}
                onChange={(e) => setFormConsumption(e.target.value)}
                placeholder="z. B. 4250"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Messeinheit</label>
              <input
                type="text"
                value={formConsumptionUnit}
                onChange={(e) => setFormConsumptionUnit(e.target.value)}
                placeholder="kWh / m³ / Einh."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Grundkosten (€)</label>
              <div className="mt-1">
                <EuroInput valueCents={formBaseCents} onChangeCents={setFormBaseCents} />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Verbrauchskosten (€)
              </label>
              <div className="mt-1">
                <EuroInput valueCents={formConsCents} onChangeCents={setFormConsCents} />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Gesamtbetrag</label>
              <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900">
                {formatCents(formBaseCents + formConsCents)}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">Notiz (optional)</label>
            <input
              type="text"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMut.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Speichern
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
