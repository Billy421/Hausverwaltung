import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DEPOSIT_TX_TYPE_LABELS,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type DepositOverviewItem,
  type DepositTransactionType,
} from '@hausverwaltung/shared';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { DepositStatusBadge, DepositTxTypeBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

function DepositHistoryRow({ leaseId }: { leaseId: number }) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['lease-deposits', leaseId],
    queryFn: () => api.getLeaseDeposits(leaseId),
  });

  const deleteMutation = useMutation({
    mutationFn: (txId: number) => api.deleteDepositTransaction(txId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lease-deposits', leaseId] });
      queryClient.invalidateQueries({ queryKey: ['deposits'] });
      queryClient.invalidateQueries({ queryKey: ['leases'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showSuccess('Kautionsbuchung gelöscht.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  if (isLoading) {
    return (
      <tr>
        <td colSpan={8} className="bg-slate-50 px-6 py-3 text-xs text-slate-500">
          Lade Buchungshistorie…
        </td>
      </tr>
    );
  }

  const txs = data?.transactions ?? [];
  return (
    <tr>
      <td colSpan={8} className="bg-slate-50/80 px-6 py-3">
        {txs.length === 0 ? (
          <p className="text-xs text-slate-500">Noch keine einzelnen Kautionsbuchungen erfasst.</p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-700">Buchungshistorie</p>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {txs.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-slate-500">{formatDateDe(tx.transactionDate)}</span>
                    <DepositTxTypeBadge type={tx.transactionType} />
                    <span className="text-slate-700">{tx.notes || '—'}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatCents(tx.amountCents)}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(tx.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      title="Buchung löschen"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </td>
    </tr>
  );
}

export function DepositsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [expandedLeaseId, setExpandedLeaseId] = useState<number | null>(null);
  const [modalTarget, setModalTarget] = useState<DepositOverviewItem | null>(null);
  const [txType, setTxType] = useState<DepositTransactionType>('payment_in');
  const [txDate, setTxDate] = useState(todayIsoDate());
  const [txAmountCents, setTxAmountCents] = useState(0);
  const [txNotes, setTxNotes] = useState('');

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['deposits'],
    queryFn: api.listDepositOverview,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!modalTarget) throw new Error('Kein Vertrag ausgewählt.');
      return api.createDepositTransaction(modalTarget.leaseId, {
        transactionType: txType,
        transactionDate: txDate,
        amountCents: txAmountCents,
        notes: txNotes.trim() || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deposits'] });
      if (modalTarget) {
        queryClient.invalidateQueries({ queryKey: ['lease-deposits', modalTarget.leaseId] });
        queryClient.invalidateQueries({ queryKey: ['lease', modalTarget.leaseId] });
      }
      queryClient.invalidateQueries({ queryKey: ['leases'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setModalTarget(null);
      showSuccess('Kautionsbuchung gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Buchung fehlgeschlagen.');
    },
  });

  const openModal = (item: DepositOverviewItem) => {
    setModalTarget(item);
    setTxType(item.openCents > 0 ? 'payment_in' : 'interest');
    setTxDate(todayIsoDate());
    setTxAmountCents(item.openCents > 0 ? item.openCents : 0);
    setTxNotes('');
  };

  if (isLoading) {
    return <div className="h-48 animate-pulse rounded-xl bg-slate-200" />;
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<ShieldCheck className="h-6 w-6" />}
        title="Keine Kautionskonten vorhanden"
        description="Sobald aktive Mietverträge angelegt sind, werden hier die Kautionssollbeträge und Buchungen verwaltet."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Einheit</th>
                <th className="px-4 py-3">Mieter</th>
                <th className="px-4 py-3 text-right">Soll</th>
                <th className="px-4 py-3 text-right">Eingezahlt</th>
                <th className="px-4 py-3 text-right">Zinsen</th>
                <th className="px-4 py-3 text-right">Guthaben aktuell</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const isExpanded = expandedLeaseId === item.leaseId;
                return (
                  <React.Fragment key={item.leaseId}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLeaseId(isExpanded ? null : item.leaseId)
                          }
                          className="mr-1.5 inline-flex items-center text-slate-400 hover:text-slate-700"
                          title="Buchungshistorie anzeigen"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                        <Link
                          to={`/vertraege/${item.leaseId}`}
                          className="text-emerald-700 hover:underline"
                        >
                          {item.unitCode}
                        </Link>{' '}
                        <span className="font-normal text-slate-500">{item.unitName}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {item.tenantNames.join(', ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatCents(item.expectedCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                        {formatCents(item.paidInCents)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600">
                        {formatCents(item.interestCents)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                        {formatCents(item.heldCents)}
                      </td>
                      <td className="px-4 py-3">
                        <DepositStatusBadge status={item.depositStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openModal(item)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Buchung
                        </button>
                      </td>
                    </tr>
                    {isExpanded && <DepositHistoryRow leaseId={item.leaseId} />}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(modalTarget)}
        onClose={() => setModalTarget(null)}
        title={`Kautionsbuchung erfassen · ${modalTarget?.unitCode ?? ''}`}
      >
        {modalTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Vereinbarte Kaution: <strong>{formatCents(modalTarget.expectedCents)}</strong> ·
              Aktuelles Guthaben: <strong>{formatCents(modalTarget.heldCents)}</strong>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Buchungsart *
                </label>
                <select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value as DepositTransactionType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {Object.entries(DEPOSIT_TX_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Datum *</label>
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Betrag (€) *
              </label>
              <EuroInput
                valueCents={txAmountCents}
                onChangeCents={setTxAmountCents}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notiz</label>
              <input
                type="text"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="z. B. Kautionsrate 1/3, Zinsgutschrift 2026…"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending || txAmountCents <= 0}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Buchung speichern
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
