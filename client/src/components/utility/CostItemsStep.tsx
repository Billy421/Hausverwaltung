import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, CheckSquare, Square, Pencil } from 'lucide-react';
import {
  ALLOCATION_KEY_LABELS,
  formatCents,
  type AllocationKey,
  type UtilitySettlementCostItem,
  type UtilitySettlementDetail,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { EuroInput } from '../ui/EuroInput';
import { useToast } from '../ui/ToastProvider';

const EDITABLE_KEYS: AllocationKey[] = [
  'area_sqm',
  'units',
  'person_days',
  'consumption',
];

interface CostItemsStepProps {
  settlement: UtilitySettlementDetail;
  onNext: () => void;
}

export function CostItemsStep({ settlement, onNext }: CostItemsStepProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const isLocked = settlement.status === 'finalized';

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editAmountCents, setEditAmountCents] = useState(0);
  const [editKey, setEditKey] = useState<AllocationKey>('area_sqm');
  const [editLabel, setEditLabel] = useState('');

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['utility-settlement', settlement.id] });
    queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
  };

  const syncMut = useMutation({
    mutationFn: () => api.syncUtilitySettlementExpenses(settlement.id),
    onSuccess: () => {
      invalidate();
      showSuccess('Ausgaben wurden aus dem Zeitraum neu eingelesen.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const updateMut = useMutation({
    mutationFn: (payload: {
      itemId: number;
      included?: boolean;
      allocationKey?: AllocationKey;
      totalAmountCents?: number;
      label?: string;
    }) =>
      api.updateUtilityCostItem(settlement.id, payload.itemId, {
        included: payload.included,
        allocationKey: payload.allocationKey,
        totalAmountCents: payload.totalAmountCents,
        label: payload.label,
      }),
    onSuccess: () => {
      invalidate();
      setEditingId(null);
      showSuccess('Kostenposition aktualisiert.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const startEdit = (item: UtilitySettlementCostItem) => {
    setEditingId(item.id);
    setEditAmountCents(item.totalAmountCents);
    setEditKey(item.allocationKey);
    setEditLabel(item.label);
  };

  const includedTotal = settlement.costItems
    .filter((c) => c.included)
    .reduce((sum, c) => sum + c.totalAmountCents, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Schritt 1: Umlagefähige Betriebskosten (§ 2 BetrKV)
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Alle umlagefähigen Ausgaben (ohne externe Messdienstleister) wurden tagesgenau auf den
            Abrechnungszeitraum abgegrenzt.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isLocked && (
            <button
              type="button"
              onClick={() => syncMut.mutate()}
              disabled={syncMut.isPending}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${syncMut.isPending ? 'animate-spin' : ''}`} />
              Ausgaben neu einlesen
            </button>
          )}
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            Weiter zu Heizung & Warmwasser
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {settlement.costItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Keine umlagefähigen Ausgaben im Zeitraum gefunden. Erfassen Sie Ausgaben unter{' '}
            <span className="font-medium text-slate-700">Ausgaben & Belege</span> und klicken Sie
            dann auf „Ausgaben neu einlesen“.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Einbeziehen</th>
                  <th className="px-4 py-3">Kostenart / Bezeichnung</th>
                  <th className="px-4 py-3">Bezug</th>
                  <th className="px-4 py-3">Umlageschlüssel</th>
                  <th className="px-4 py-3 text-right">Anteiliger Betrag</th>
                  <th className="px-4 py-3 text-right">Aktion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlement.costItems.map((item) => {
                  const isEditing = editingId === item.id;
                  return (
                    <tr
                      key={item.id}
                      className={item.included ? 'bg-white' : 'bg-slate-50/60 opacity-60'}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={isLocked || updateMut.isPending}
                          onClick={() =>
                            updateMut.mutate({ itemId: item.id, included: !item.included })
                          }
                          className="text-slate-600 hover:text-emerald-700 disabled:opacity-40"
                          title={item.included ? 'Ausschließen' : 'Einbeziehen'}
                        >
                          {item.included ? (
                            <CheckSquare className="h-5 w-5 text-emerald-700" />
                          ) : (
                            <Square className="h-5 w-5 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                          />
                        ) : (
                          <div>
                            <p className="font-medium text-slate-900">{item.label}</p>
                            <p className="text-xs text-slate-500">
                              {item.betrkvParagraph ?? 'Sonstige'} · {item.sourceExpenseIds.length}{' '}
                              Ausgabe(n)
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.unitId ? `${item.unitCode} (${item.unitName})` : 'Gesamtobjekt'}
                      </td>
                      <td className="px-4 py-3">
                        {isEditing ? (
                          <select
                            value={editKey}
                            onChange={(e) => setEditKey(e.target.value as AllocationKey)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                          >
                            {EDITABLE_KEYS.map((k) => (
                              <option key={k} value={k}>
                                {ALLOCATION_KEY_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="inline-flex rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                            {ALLOCATION_KEY_LABELS[item.allocationKey]}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900">
                        {isEditing ? (
                          <div className="ml-auto w-36">
                            <EuroInput
                              valueCents={editAmountCents}
                              onChangeCents={setEditAmountCents}
                            />
                          </div>
                        ) : (
                          formatCents(item.totalAmountCents)
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isLocked ? (
                          <span className="text-xs text-slate-400">Gesperrt</span>
                        ) : isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updateMut.mutate({
                                  itemId: item.id,
                                  label: editLabel.trim() || item.label,
                                  allocationKey: editKey,
                                  totalAmountCents: editAmountCents,
                                })
                              }
                              disabled={updateMut.isPending}
                              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                            >
                              Speichern
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Abbrechen
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Bearbeiten
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50">
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-right font-semibold text-slate-700">
                    Summe einbezogene Betriebskosten:
                  </td>
                  <td className="px-4 py-3 text-right text-base font-bold text-slate-900">
                    {formatCents(includedTotal)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
