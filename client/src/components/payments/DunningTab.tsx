import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileDown, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DUNNING_LEVEL_LABELS,
  DUNNING_STATUS_LABELS,
  addDaysIso,
  formatBillingMonthDe,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type DunningLevel,
  type DunningStatus,
  type OverdueLeaseSummary,
} from '@hausverwaltung/shared';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { DunningLevelBadge, DunningStatusBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

export function DunningTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  // Create Dunning Modal
  const [dunningTarget, setDunningTarget] = useState<OverdueLeaseSummary | null>(null);
  const [level, setLevel] = useState<DunningLevel>(1);
  const [noticeDate, setNoticeDate] = useState(todayIsoDate());
  const [dueDate, setDueDate] = useState(addDaysIso(todayIsoDate(), 10));
  const [feeCents, setFeeCents] = useState(0);
  const [selectedChargeIds, setSelectedChargeIds] = useState<number[]>([]);
  const [notes, setNotes] = useState('');

  const { data: overdueLeases = [], isLoading: loadingOverdue } = useQuery({
    queryKey: ['dunning', 'overdue'],
    queryFn: api.listOverdueLeases,
  });

  const { data: notices = [], isLoading: loadingNotices } = useQuery({
    queryKey: ['dunning', 'notices'],
    queryFn: () => api.listDunningNotices(),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['dunning'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: () => {
      if (!dunningTarget) throw new Error('Kein Mietvertrag ausgewählt.');
      return api.createDunningNotice({
        leaseId: dunningTarget.leaseId,
        level,
        noticeDate,
        dueDate,
        feeCents,
        chargeIds: selectedChargeIds,
        notes: notes.trim() || null,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setDunningTarget(null);
      showSuccess('Mahnung wurde erstellt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Mahnung konnte nicht erstellt werden.');
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: DunningStatus }) =>
      api.updateDunningNotice(id, { status }),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Mahnungsstatus aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteDunningNotice(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Mahnung gelöscht.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreateModal = (ol: OverdueLeaseSummary) => {
    const today = todayIsoDate();
    setDunningTarget(ol);
    setLevel(ol.recommendedLevel);
    setNoticeDate(today);
    setDueDate(addDaysIso(today, 10));
    setFeeCents(ol.recommendedLevel === 1 ? 0 : 500);
    setSelectedChargeIds(ol.overdueCharges.map((c) => c.chargeId));
    setNotes('');
  };

  const toggleChargeId = (chargeId: number) => {
    setSelectedChargeIds((prev) =>
      prev.includes(chargeId) ? prev.filter((id) => id !== chargeId) : [...prev, chargeId]
    );
  };

  return (
    <div className="space-y-6">
      {/* Overdue Leases */}
      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Überfällige Mietverträge</h2>
          <p className="text-xs text-slate-500">
            Verträge mit fälligen, nicht vollständig ausgeglichenen Sollstellungen.
          </p>
        </div>

        {loadingOverdue ? (
          <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
        ) : overdueLeases.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="h-6 w-6 text-emerald-700" />}
            title="Keine überfälligen Mietforderungen"
            description="Alle fälligen Sollstellungen sind ausgeglichen."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {overdueLeases.map((ol) => (
              <div
                key={ol.leaseId}
                className="flex flex-col justify-between rounded-xl border border-rose-200 bg-rose-50/40 p-4 shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                        <Link
                          to={`/vertraege/${ol.leaseId}`}
                          className="font-semibold text-slate-900 hover:underline"
                        >
                          {ol.unitCode} ({ol.unitName})
                        </Link>
                      </div>
                      <p className="text-xs text-slate-600">{ol.tenantNames.join(', ')}</p>
                    </div>
                    <span className="text-lg font-bold tabular-nums text-rose-700">
                      {formatCents(ol.totalOverdueCents)}
                    </span>
                  </div>

                  <div className="space-y-1 rounded-lg bg-white/80 p-2.5 text-xs text-slate-700">
                    {ol.overdueCharges.map((ch) => (
                      <div key={ch.chargeId} className="flex justify-between">
                        <span>
                          {formatBillingMonthDe(ch.billingMonth)} (fällig {formatDateDe(ch.dueDate)},{' '}
                          {ch.daysOverdue} Tage)
                        </span>
                        <span className="font-medium tabular-nums">
                          {formatCents(ch.openCents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-500">
                    {ol.lastDunningLevel
                      ? `Letzte: ${DUNNING_LEVEL_LABELS[ol.lastDunningLevel]} (${formatDateDe(ol.lastDunningDate)})`
                      : 'Noch keine Mahnung'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreateModal(ol)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {DUNNING_LEVEL_LABELS[ol.recommendedLevel]} erstellen
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Created Dunning Notices */}
      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Erstellte Mahnungen</h2>
          <p className="text-xs text-slate-500">
            DIN-5008-konforme Mahnschreiben als PDF herunterladen und Versandstatus pflegen.
          </p>
        </div>

        {loadingNotices ? (
          <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
        ) : notices.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Noch keine Mahnungen erstellt.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Datum</th>
                    <th className="px-4 py-3">Einheit / Mieter</th>
                    <th className="px-4 py-3">Stufe</th>
                    <th className="px-4 py-3">Frist bis</th>
                    <th className="px-4 py-3 text-right">Gesamtforderung</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {notices.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-700">{formatDateDe(n.noticeDate)}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">
                          {n.unitCode} ({n.unitName})
                        </p>
                        <p className="text-xs text-slate-500">{n.tenantNames.join(', ')}</p>
                      </td>
                      <td className="px-4 py-3">
                        <DunningLevelBadge level={n.level} />
                      </td>
                      <td className="px-4 py-3 text-slate-700">{formatDateDe(n.dueDate)}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {formatCents(n.totalCents)}
                        {n.feeCents > 0 && (
                          <span className="block text-[11px] font-normal text-slate-500">
                            inkl. {formatCents(n.feeCents)} Gebühr
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <DunningStatusBadge status={n.status} />
                          <select
                            value={n.status}
                            onChange={(e) =>
                              statusMutation.mutate({
                                id: n.id,
                                status: e.target.value as DunningStatus,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs text-slate-700"
                            aria-label="Mahnstatus ändern"
                          >
                            {Object.entries(DUNNING_STATUS_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={api.getDunningPdfUrl(n.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            PDF öffnen
                          </a>
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(n.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                            title="Mahnung löschen"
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
          </div>
        )}
      </div>

      {/* Create Dunning Modal */}
      <Modal
        open={Boolean(dunningTarget)}
        onClose={() => setDunningTarget(null)}
        title={`Mahnung erstellen · ${dunningTarget?.unitCode ?? ''}`}
      >
        {dunningTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Mahnstufe</label>
                <select
                  value={level}
                  onChange={(e) => {
                    const nextLevel = Number(e.target.value) as DunningLevel;
                    setLevel(nextLevel);
                    setFeeCents(nextLevel === 1 ? 0 : 500);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value={1}>{DUNNING_LEVEL_LABELS[1]}</option>
                  <option value={2}>{DUNNING_LEVEL_LABELS[2]}</option>
                  <option value={3}>{DUNNING_LEVEL_LABELS[3]}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Mahngebühr (€)
                </label>
                <EuroInput
                  valueCents={feeCents}
                  onChangeCents={setFeeCents}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Mahndatum</label>
                <input
                  type="date"
                  required
                  value={noticeDate}
                  onChange={(e) => setNoticeDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Zahlungsfrist bis
                </label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-medium text-slate-700">
                Einbezogene offene Posten
              </p>
              <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5">
                {dunningTarget.overdueCharges.map((ch) => (
                  <label
                    key={ch.chargeId}
                    className="flex cursor-pointer items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedChargeIds.includes(ch.chargeId)}
                        onChange={() => toggleChargeId(ch.chargeId)}
                        className="rounded border-slate-300"
                      />
                      <span>
                        {formatBillingMonthDe(ch.billingMonth)} (fällig {formatDateDe(ch.dueDate)})
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{formatCents(ch.openCents)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notiz</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDunningTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending || selectedChargeIds.length === 0}
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
              >
                Mahnung anlegen
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
