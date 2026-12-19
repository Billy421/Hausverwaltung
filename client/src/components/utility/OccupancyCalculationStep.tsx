import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Calculator, Calendar, Users } from 'lucide-react';
import {
  UTILITY_ADVANCE_BASIS_LABELS,
  formatCents,
  formatDateDe,
  type UtilityAdvanceBasis,
  type UtilitySettlementDetail,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { useToast } from '../ui/ToastProvider';

interface OccupancyCalculationStepProps {
  settlement: UtilitySettlementDetail;
  onPrev: () => void;
  onCalculated: () => void;
}

export function OccupancyCalculationStep({
  settlement,
  onPrev,
  onCalculated,
}: OccupancyCalculationStepProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const isLocked = settlement.status === 'finalized';

  const [settlementDate, setSettlementDate] = useState(settlement.settlementDate);
  const [paymentDueDate, setPaymentDueDate] = useState(settlement.paymentDueDate);
  const [advanceBasis, setAdvanceBasis] = useState<UtilityAdvanceBasis>(settlement.advanceBasis);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['utility-settlement', settlement.id] });
    queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
  };

  const saveMetaMut = useMutation({
    mutationFn: () =>
      api.updateUtilitySettlement(settlement.id, {
        settlementDate,
        paymentDueDate,
        advanceBasis,
      }),
    onSuccess: () => {
      invalidate();
      showSuccess('Einstellungen gespeichert.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const calcMut = useMutation({
    mutationFn: async () => {
      if (
        settlementDate !== settlement.settlementDate ||
        paymentDueDate !== settlement.paymentDueDate ||
        advanceBasis !== settlement.advanceBasis
      ) {
        await api.updateUtilitySettlement(settlement.id, {
          settlementDate,
          paymentDueDate,
          advanceBasis,
        });
      }
      return api.calculateUtilitySettlement(settlement.id);
    },
    onSuccess: () => {
      invalidate();
      showSuccess('Nebenkostenabrechnung wurde vollständig berechnet.');
      onCalculated();
    },
    onError: (err: Error) => showError(err.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Schritt 3: Belegung, Leerstand & Berechnung
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Prüfen Sie die tagesgenaue Aufteilung auf Mietverträge und Leerstandszeiträume und
            starten Sie die Berechnung.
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
          {!isLocked && (
            <button
              type="button"
              onClick={() => calcMut.mutate()}
              disabled={calcMut.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Calculator className="h-4 w-4" />
              {calcMut.isPending ? 'Berechne...' : 'Abrechnung jetzt berechnen'}
            </button>
          )}
        </div>
      </div>

      {/* Parameter */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Calendar className="h-4 w-4 text-emerald-700" />
          Abrechnungsparameter & Vorauszahlungsbasis
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-600">Abrechnungsdatum</label>
            <input
              type="date"
              value={settlementDate}
              disabled={isLocked}
              onChange={(e) => setSettlementDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Zahlungsziel</label>
            <input
              type="date"
              value={paymentDueDate}
              disabled={isLocked}
              onChange={(e) => setPaymentDueDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600">
              Anrechnung Vorauszahlungen
            </label>
            <div className="mt-1 flex gap-2">
              <select
                value={advanceBasis}
                disabled={isLocked}
                onChange={(e) => setAdvanceBasis(e.target.value as UtilityAdvanceBasis)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                {(['scheduled', 'paid'] as const).map((b) => (
                  <option key={b} value={b}>
                    {UTILITY_ADVANCE_BASIS_LABELS[b]}
                  </option>
                ))}
              </select>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => saveMetaMut.mutate()}
                  disabled={saveMetaMut.isPending}
                  className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Übernehmen
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Belegungs-Vorschau */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Users className="h-4 w-4 text-emerald-700" />
            Ermittelte Nutzungs- & Leerstandszeiträume ({settlement.occupancyPreview.length})
          </div>
          <span className="text-xs text-slate-500">
            Gesamtkosten zur Verteilung: {formatCents(settlement.totalCostCents)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Einheit</th>
                <th className="px-4 py-3">Nutzer / Leerstand</th>
                <th className="px-4 py-3">Zeitraum</th>
                <th className="px-4 py-3 text-right">Tage</th>
                <th className="px-4 py-3 text-right">Fläche</th>
                <th className="px-4 py-3 text-right">Personen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {settlement.occupancyPreview.map((slice, idx) => (
                <tr
                  key={`${slice.unitId}-${slice.leaseId ?? 'vac'}-${idx}`}
                  className={slice.isVacancy ? 'bg-amber-50/40' : 'bg-white'}
                >
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    {slice.unitCode}{' '}
                    <span className="text-xs font-normal text-slate-500">({slice.unitName})</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={
                        slice.isVacancy
                          ? 'inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800'
                          : 'font-medium text-slate-800'
                      }
                    >
                      {slice.label}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {formatDateDe(slice.periodStart)} – {formatDateDe(slice.periodEnd)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium text-slate-900">
                    {slice.occupancyDays} / {slice.totalPeriodDays}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-600">
                    {slice.unitAreaSqm.toFixed(2).replace('.', ',')} m²
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-600">{slice.personCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
