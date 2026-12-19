import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Euro,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  CHARGE_STATUS_LABELS,
  formatBillingMonthDe,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type ChargeStatus,
  type RentChargeDetail,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { ChargeStatusBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

function shiftBillingMonth(billingMonth: string, delta: number): string {
  const [y, m] = billingMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function RentChargesTab({
  billingMonth,
  onChangeMonth,
}: {
  billingMonth: string;
  onChangeMonth: (nextMonth: string) => void;
}) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [statusFilter, setStatusFilter] = useState<ChargeStatus | ''>('');
  const [search, setSearch] = useState('');

  // Manual payment modal
  const [paymentTarget, setPaymentTarget] = useState<RentChargeDetail | null>(null);
  const [payDate, setPayDate] = useState(todayIsoDate());
  const [payAmountCents, setPayAmountCents] = useState(0);
  const [payCounterparty, setPayCounterparty] = useState('');
  const [payPurpose, setPayPurpose] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Edit charge modal
  const [editTarget, setEditTarget] = useState<RentChargeDetail | null>(null);
  const [editDueDate, setEditDueDate] = useState('');
  const [editColdCents, setEditColdCents] = useState(0);
  const [editOpCents, setEditOpCents] = useState(0);
  const [editHeatCents, setEditHeatCents] = useState(0);
  const [editOtherCents, setEditOtherCents] = useState(0);
  const [editNotes, setEditNotes] = useState('');

  // Details / Allocations modal
  const [detailTarget, setDetailTarget] = useState<RentChargeDetail | null>(null);
  const [deleteChargeTarget, setDeleteChargeTarget] = useState<RentChargeDetail | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['rent-charges', billingMonth, statusFilter, search],
    queryFn: () =>
      api.getRentCharges({
        month: billingMonth,
        status: statusFilter || undefined,
        search: search || undefined,
      }),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['rent-charges'] });
    queryClient.invalidateQueries({ queryKey: ['bank-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dunning'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const generateMutation = useMutation({
    mutationFn: () => api.generateRentCharges(billingMonth),
    onSuccess: (res) => {
      invalidateAll();
      if (res.createdCount === 0) {
        showSuccess(
          `Für ${formatBillingMonthDe(billingMonth)} sind bereits alle Sollstellungen vorhanden (${res.skippedCount} übersprungen).`
        );
      } else {
        showSuccess(
          `${res.createdCount} Sollstellung(en) für ${formatBillingMonthDe(billingMonth)} erstellt.`
        );
      }
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Sollstellungen konnten nicht erstellt werden.');
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (payload: {
      chargeId: number;
      paymentDate: string;
      amountCents: number;
      counterpartyName: string | null;
      purpose: string | null;
      notes: string | null;
    }) =>
      api.recordManualPayment(payload.chargeId, {
        paymentDate: payload.paymentDate,
        amountCents: payload.amountCents,
        counterpartyName: payload.counterpartyName,
        purpose: payload.purpose,
        notes: payload.notes,
      }),
    onSuccess: () => {
      invalidateAll();
      setPaymentTarget(null);
      showSuccess('Zahlung wurde verbucht.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Zahlung konnte nicht verbucht werden.');
    },
  });

  const editMutation = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('Keine Sollstellung ausgewählt.');
      return api.updateRentCharge(editTarget.id, {
        dueDate: editDueDate,
        coldRentCents: editColdCents,
        operatingCostAdvanceCents: editOpCents,
        heatingAdvanceCents: editHeatCents,
        otherCostsCents: editOtherCents,
        notes: editNotes.trim() || null,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setEditTarget(null);
      showSuccess('Sollstellung aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    },
  });

  const deleteAllocMutation = useMutation({
    mutationFn: (allocationId: number) => api.deletePaymentAllocation(allocationId),
    onSuccess: () => {
      invalidateAll();
      setDetailTarget(null);
      showSuccess('Zahlungszuordnung entfernt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Stornierung fehlgeschlagen.');
    },
  });

  const deleteChargeMutation = useMutation({
    mutationFn: (id: number) => api.deleteRentCharge(id),
    onSuccess: () => {
      invalidateAll();
      setDeleteChargeTarget(null);
      showSuccess('Sollstellung gelöscht.');
    },
    onError: (err) => {
      setDeleteChargeTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openPaymentModal = (c: RentChargeDetail) => {
    setPaymentTarget(c);
    setPayDate(todayIsoDate());
    setPayAmountCents(c.openCents > 0 ? c.openCents : c.totalDueCents);
    setPayCounterparty(c.tenantNames[0] ?? '');
    setPayPurpose(`Miete ${c.unitCode} ${c.billingMonth}`);
    setPayNotes('');
  };

  const openEditModal = (c: RentChargeDetail) => {
    setEditTarget(c);
    setEditDueDate(c.dueDate);
    setEditColdCents(c.coldRentCents);
    setEditOpCents(c.operatingCostAdvanceCents);
    setEditHeatCents(c.heatingAdvanceCents);
    setEditOtherCents(c.otherCostsCents);
    setEditNotes(c.notes ?? '');
  };

  const summary = data?.summary;
  const charges = data?.charges ?? [];

  return (
    <div className="space-y-5">
      {/* Month selector & Generate button */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeMonth(shiftBillingMonth(billingMonth, -1))}
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
            title="Vorheriger Monat"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-[170px] text-center">
            <p className="text-base font-semibold text-slate-900">
              {formatBillingMonthDe(billingMonth)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftBillingMonth(billingMonth, 1))}
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
            title="Nächster Monat"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <input
            type="month"
            value={billingMonth}
            onChange={(e) => {
              if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                onChangeMonth(e.target.value);
              }
            }}
            className="ml-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-700"
          />
        </div>

        <button
          type="button"
          onClick={() => generateMutation.mutate()}
          disabled={generateMutation.isPending}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${generateMutation.isPending ? 'animate-spin' : ''}`} />
          Sollstellungen generieren
        </button>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Soll gesamt
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
              {formatCents(summary.totalDueCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{summary.totalCharges} Sollstellungen</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Eingegangen
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700">
              {formatCents(summary.totalPaidCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{summary.paidCount} vollständig bezahlt</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Offen gesamt
            </p>
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
              {formatCents(summary.totalOpenCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.partialCount} teilweise · {summary.openCount} offen
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Überfällig
            </p>
            <p
              className={`mt-1.5 text-2xl font-bold tabular-nums ${
                summary.overdueCount > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {summary.overdueCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.overdueCount > 0 ? (
                <Link to="/zahlungen?tab=mahnwesen" className="text-rose-700 hover:underline">
                  Zum Mahnwesen →
                </Link>
              ) : (
                'Keine überfälligen Posten'
              )}
            </p>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['', 'Alle'],
              ['paid', CHARGE_STATUS_LABELS.paid],
              ['partial', CHARGE_STATUS_LABELS.partial],
              ['open', CHARGE_STATUS_LABELS.open],
              ['overdue', CHARGE_STATUS_LABELS.overdue],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val || 'all'}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === val
                  ? 'bg-emerald-700 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Einheit oder Mieter suchen…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : charges.length === 0 ? (
        <EmptyState
          icon={<Euro className="h-6 w-6" />}
          title={`Keine Sollstellungen für ${formatBillingMonthDe(billingMonth)}`}
          description="Klicken Sie auf „Sollstellungen generieren“, um für alle aktiven Mietverträge die monatlichen Mietforderungen anzulegen."
          action={
            <button
              type="button"
              onClick={() => generateMutation.mutate()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <RefreshCw className="h-4 w-4" />
              Sollstellungen generieren
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Einheit</th>
                  <th className="px-4 py-3">Mieter</th>
                  <th className="px-4 py-3">Fällig am</th>
                  <th className="px-4 py-3 text-right">Soll</th>
                  <th className="px-4 py-3 text-right">Gezahlt</th>
                  <th className="px-4 py-3 text-right">Offen</th>
                  <th className="px-4 py-3">Ampel</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {charges.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <Link
                        to={`/vertraege/${c.leaseId}`}
                        className="text-emerald-700 hover:underline"
                      >
                        {c.unitCode}
                      </Link>
                      <span className="ml-1.5 font-normal text-slate-500">{c.unitName}</span>
                      {c.notes && (
                        <p className="text-xs font-normal text-slate-500">{c.notes}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {c.tenantNames.join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatDateDe(c.dueDate)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                      {formatCents(c.totalDueCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                      <button
                        type="button"
                        onClick={() => setDetailTarget(c)}
                        className="hover:underline"
                        title="Zahlungszuordnungen anzeigen"
                      >
                        {formatCents(c.paidCents)}
                      </button>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-medium tabular-nums ${
                        c.openCents > 0 ? 'text-rose-700' : 'text-slate-400'
                      }`}
                    >
                      {formatCents(c.openCents)}
                    </td>
                    <td className="px-4 py-3">
                      <ChargeStatusBadge status={c.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {c.openCents > 0 && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(c)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Zahlung
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Sollstellung bearbeiten"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteChargeTarget(c)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                          title="Sollstellung löschen"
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

      {/* Manual Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title={`Zahlung erfassen · ${paymentTarget?.unitCode ?? ''}`}
      >
        {paymentTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              paymentMutation.mutate({
                chargeId: paymentTarget.id,
                paymentDate: payDate,
                amountCents: payAmountCents,
                counterpartyName: payCounterparty.trim() || null,
                purpose: payPurpose.trim() || null,
                notes: payNotes.trim() || null,
              });
            }}
            className="space-y-4"
          >
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Soll: <strong>{formatCents(paymentTarget.totalDueCents)}</strong> · Bereits gezahlt:{' '}
              <strong>{formatCents(paymentTarget.paidCents)}</strong> · Noch offen:{' '}
              <strong className="text-rose-700">{formatCents(paymentTarget.openCents)}</strong>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Zahlungsdatum *
                </label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Betrag (€) *
                </label>
                <EuroInput
                  valueCents={payAmountCents}
                  onChangeCents={setPayAmountCents}
                  required
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Zahler / Auftraggeber
              </label>
              <input
                type="text"
                value={payCounterparty}
                onChange={(e) => setPayCounterparty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Verwendungszweck
              </label>
              <input
                type="text"
                value={payPurpose}
                onChange={(e) => setPayPurpose(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notiz</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={paymentMutation.isPending || payAmountCents <= 0}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Zahlung verbuchen
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Charge Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Sollstellung bearbeiten · ${editTarget?.unitCode ?? ''}`}
      >
        {editTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              editMutation.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Fälligkeitsdatum</label>
              <input
                type="date"
                required
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kaltmiete</label>
                <EuroInput valueCents={editColdCents} onChangeCents={setEditColdCents} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">BK-Vorauszahlung</label>
                <EuroInput valueCents={editOpCents} onChangeCents={setEditOpCents} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">HK-Vorauszahlung</label>
                <EuroInput valueCents={editHeatCents} onChangeCents={setEditHeatCents} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Sonstiges</label>
                <EuroInput valueCents={editOtherCents} onChangeCents={setEditOtherCents} />
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm font-medium text-slate-900">
              Neue Gesamtforderung:{' '}
              {formatCents(editColdCents + editOpCents + editHeatCents + editOtherCents)}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Hinweis</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={editMutation.isPending}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Speichern
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Payment Allocations Detail Modal */}
      <Modal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={`Zahlungszuordnungen · ${detailTarget?.unitCode ?? ''}`}
      >
        {detailTarget && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {formatBillingMonthDe(detailTarget.billingMonth)} · Soll{' '}
              <strong>{formatCents(detailTarget.totalDueCents)}</strong> · Gezahlt{' '}
              <strong>{formatCents(detailTarget.paidCents)}</strong>
            </div>
            {detailTarget.allocations.length === 0 ? (
              <p className="text-sm text-slate-500">Noch keine Zahlungen zugeordnet.</p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {detailTarget.allocations.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {formatCents(a.amountCents)} am {formatDateDe(a.bookingDate)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {[a.counterpartyName, a.purpose].filter(Boolean).join(' · ') ||
                          (a.source === 'manual' ? 'Manuelle Buchung' : 'CSV-Import')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteAllocMutation.mutate(a.id)}
                      disabled={deleteAllocMutation.isPending}
                      className="rounded-md p-1.5 text-rose-600 hover:bg-rose-50"
                      title="Zuordnung stornieren"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteChargeTarget)}
        title="Sollstellung löschen"
        message={`Möchten Sie die Sollstellung für ${deleteChargeTarget?.unitCode ?? ''} (${formatBillingMonthDe(deleteChargeTarget?.billingMonth)}) wirklich löschen?`}
        confirmLabel="Löschen"
        onClose={() => setDeleteChargeTarget(null)}
        onConfirm={() => {
          if (deleteChargeTarget) deleteChargeMutation.mutate(deleteChargeTarget.id);
        }}
      />
    </div>
  );
}
