import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  DEPOSIT_STATUS_LABELS,
  DEPOSIT_TX_TYPE_LABELS,
  LEASE_STATUS_LABELS,
  TENANT_ROLE_LABELS,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type CreateRentScheduleInput,
  type DepositStatus,
  type DepositTransactionType,
  type LeaseStatus,
  type RentSchedule,
  type UpdateLeaseInput,
} from '@hausverwaltung/shared';
import { MoveInChecklistCard } from '../components/leases/MoveInChecklistCard';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EuroInput } from '../components/ui/EuroInput';
import { Modal } from '../components/ui/Modal';
import {
  DepositStatusBadge,
  DepositTxTypeBadge,
  LeaseStatusBadge,
} from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

export function LeaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const leaseId = Number(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const { data: lease, isLoading, error } = useQuery({
    queryKey: ['lease', leaseId],
    queryFn: () => api.getLease(leaseId),
    enabled: Number.isInteger(leaseId) && leaseId > 0,
  });

  const { data: depositSummary } = useQuery({
    queryKey: ['lease-deposits', leaseId],
    queryFn: () => api.getLeaseDeposits(leaseId),
    enabled: Number.isInteger(leaseId) && leaseId > 0,
  });

  // Edit Lease Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editStatus, setEditStatus] = useState<LeaseStatus>('active');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editNoticeDate, setEditNoticeDate] = useState('');
  const [editPaymentDay, setEditPaymentDay] = useState('3');
  const [editPersonCount, setEditPersonCount] = useState('1');
  const [editDepositCents, setEditDepositCents] = useState(0);
  const [editDepositPaidCents, setEditDepositPaidCents] = useState(0);
  const [editDepositStatus, setEditDepositStatus] = useState<DepositStatus>('open');
  const [editDepositAccountInfo, setEditDepositAccountInfo] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Rent Schedule Modal State
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<RentSchedule | null>(null);
  const [rsValidFrom, setRsValidFrom] = useState(todayIsoDate());
  const [rsCold, setRsCold] = useState(0);
  const [rsOp, setRsOp] = useState(0);
  const [rsHeat, setRsHeat] = useState(0);
  const [rsOther, setRsOther] = useState(0);
  const [rsReason, setRsReason] = useState('');

  const [deleteLeaseConfirm, setDeleteLeaseConfirm] = useState(false);
  const [deleteScheduleTarget, setDeleteScheduleTarget] = useState<RentSchedule | null>(null);

  // Deposit Transaction Modal State
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depType, setDepType] = useState<DepositTransactionType>('payment_in');
  const [depDate, setDepDate] = useState(todayIsoDate());
  const [depAmountCents, setDepAmountCents] = useState(0);
  const [depNotes, setDepNotes] = useState('');

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['lease', leaseId] });
    queryClient.invalidateQueries({ queryKey: ['lease-deposits', leaseId] });
    queryClient.invalidateQueries({ queryKey: ['deposits'] });
    queryClient.invalidateQueries({ queryKey: ['leases'] });
    queryClient.invalidateQueries({ queryKey: ['units'] });
    queryClient.invalidateQueries({ queryKey: ['tenants'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createDepositTxMutation = useMutation({
    mutationFn: () =>
      api.createDepositTransaction(leaseId, {
        transactionType: depType,
        transactionDate: depDate,
        amountCents: depAmountCents,
        notes: depNotes.trim() || null,
      }),
    onSuccess: () => {
      invalidateAll();
      setDepositModalOpen(false);
      showSuccess('Kautionsbuchung gespeichert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const deleteDepositTxMutation = useMutation({
    mutationFn: (txId: number) => api.deleteDepositTransaction(txId),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Kautionsbuchung gelöscht.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const updateLeaseMutation = useMutation({
    mutationFn: (payload: UpdateLeaseInput) => api.updateLease(leaseId, payload),
    onSuccess: () => {
      invalidateAll();
      setEditModalOpen(false);
      showSuccess('Mietvertrag wurde aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    },
  });

  const deleteLeaseMutation = useMutation({
    mutationFn: () => api.deleteLease(leaseId),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Mietvertrag wurde gelöscht.');
      navigate('/vertraege');
    },
    onError: (err) => {
      setDeleteLeaseConfirm(false);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const saveScheduleMutation = useMutation({
    mutationFn: (payload: CreateRentScheduleInput) =>
      editingSchedule
        ? api.updateRentSchedule(leaseId, editingSchedule.id, payload)
        : api.addRentSchedule(leaseId, payload),
    onSuccess: () => {
      invalidateAll();
      setScheduleModalOpen(false);
      showSuccess(editingSchedule ? 'Mietkondition aktualisiert.' : 'Mietanpassung hinzugefügt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (scheduleId: number) => api.deleteRentSchedule(leaseId, scheduleId),
    onSuccess: () => {
      invalidateAll();
      setDeleteScheduleTarget(null);
      showSuccess('Mietkondition entfernt.');
    },
    onError: (err) => {
      setDeleteScheduleTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl bg-slate-200" />;
  }

  if (error || !lease) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Mietvertrag konnte nicht geladen werden.
      </div>
    );
  }

  const openEditLease = () => {
    setEditStatus(lease.status);
    setEditStartDate(lease.startDate);
    setEditEndDate(lease.endDate ?? '');
    setEditNoticeDate(lease.noticeDate ?? '');
    setEditPaymentDay(String(lease.paymentDay));
    setEditPersonCount(String(lease.personCount));
    setEditDepositCents(lease.depositCents);
    setEditDepositPaidCents(lease.depositPaidCents);
    setEditDepositStatus(lease.depositStatus);
    setEditDepositAccountInfo(lease.depositAccountInfo ?? '');
    setEditNotes(lease.notes ?? '');
    setEditModalOpen(true);
  };

  const openAddSchedule = () => {
    setEditingSchedule(null);
    setRsValidFrom(todayIsoDate());
    setRsCold(lease.currentRent?.coldRentCents ?? 0);
    setRsOp(lease.currentRent?.operatingCostAdvanceCents ?? 0);
    setRsHeat(lease.currentRent?.heatingAdvanceCents ?? 0);
    setRsOther(lease.currentRent?.otherCostsCents ?? 0);
    setRsReason('');
    setScheduleModalOpen(true);
  };

  const openEditSchedule = (s: RentSchedule) => {
    setEditingSchedule(s);
    setRsValidFrom(s.validFrom);
    setRsCold(s.coldRentCents);
    setRsOp(s.operatingCostAdvanceCents);
    setRsHeat(s.heatingAdvanceCents);
    setRsOther(s.otherCostsCents);
    setRsReason(s.reason ?? '');
    setScheduleModalOpen(true);
  };

  const handleEditLeaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateLeaseMutation.mutate({
      status: editStatus,
      startDate: editStartDate,
      endDate: editEndDate || null,
      noticeDate: editNoticeDate || null,
      paymentDay: Number(editPaymentDay) || 3,
      personCount: Number(editPersonCount) || 1,
      depositCents: editDepositCents,
      depositPaidCents: editDepositPaidCents,
      depositStatus: editDepositStatus,
      depositAccountInfo: editDepositAccountInfo.trim() || null,
      notes: editNotes.trim() || null,
    });
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveScheduleMutation.mutate({
      validFrom: rsValidFrom,
      coldRentCents: rsCold,
      operatingCostAdvanceCents: rsOp,
      heatingAdvanceCents: rsHeat,
      otherCostsCents: rsOther,
      reason: rsReason.trim() || null,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/vertraege"
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Zurück zu Mietverträgen
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Mietvertrag · {lease.unitCode} ({lease.unitName})
            </h1>
            <LeaseStatusBadge status={lease.status} />
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={openEditLease}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-4 w-4" />
            Vertrag bearbeiten
          </button>
          <button
            type="button"
            onClick={() => setDeleteLeaseConfirm(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
          >
            <Trash2 className="h-4 w-4" />
            Löschen
          </button>
        </div>
      </div>

      {/* Top Info Cards */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Vertragsdaten */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Vertragsdaten</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Einheit</dt>
              <dd className="font-medium">
                <Link to={`/einheiten/${lease.unitId}`} className="text-emerald-700 hover:underline">
                  {lease.unitCode} · {lease.unitName}
                </Link>
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Mietbeginn</dt>
              <dd className="font-medium text-slate-900">{formatDateDe(lease.startDate)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Mietende</dt>
              <dd className="font-medium text-slate-900">
                {lease.endDate ? formatDateDe(lease.endDate) : 'unbefristet'}
              </dd>
            </div>
            {lease.noticeDate && (
              <div className="flex justify-between">
                <dt className="text-slate-500">Kündigung am</dt>
                <dd className="font-medium text-amber-700">{formatDateDe(lease.noticeDate)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-slate-500">Fälligkeit monatlich</dt>
              <dd className="font-medium text-slate-900">{lease.paymentDay}. Werktag/Tag</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Personenzahl</dt>
              <dd className="font-medium text-slate-900">{lease.personCount}</dd>
            </div>
            {lease.notes && (
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs font-medium text-slate-500">Notizen</dt>
                <dd className="mt-1 text-slate-800">{lease.notes}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* Mieter */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Vertragspartner ({lease.tenants.length})
          </h2>
          <div className="mt-4 space-y-3">
            {lease.tenants.map((t) => (
              <Link
                key={t.tenantId}
                to={`/mieter/${t.tenantId}`}
                className="block rounded-lg border border-slate-200 p-3 hover:border-emerald-300 hover:bg-emerald-50/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">{t.fullName}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {TENANT_ROLE_LABELS[t.role]}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {[t.email, t.phone ?? t.mobile].filter(Boolean).join(' · ') || 'Keine Kontaktdaten'}
                </p>
              </Link>
            ))}
          </div>
        </div>

        {/* Kaution & Aktuelle Miete */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Kaution & aktuelle Miete</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Kautionsstatus</dt>
              <dd>
                <DepositStatusBadge status={lease.depositStatus} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Kaution Soll / Gezahlt</dt>
              <dd className="font-medium tabular-nums text-slate-900">
                {formatCents(lease.depositCents)} / {formatCents(lease.depositPaidCents)}
              </dd>
            </div>
            {lease.depositAccountInfo && (
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Verwahrung</dt>
                <dd className="text-right text-slate-800">{lease.depositAccountInfo}</dd>
              </div>
            )}
            <div className="border-t border-slate-100 pt-2.5">
              <div className="flex justify-between">
                <dt className="text-slate-500">Aktuelle Kaltmiete</dt>
                <dd className="tabular-nums text-slate-900">
                  {lease.currentRent ? formatCents(lease.currentRent.coldRentCents) : '—'}
                </dd>
              </div>
              <div className="mt-1 flex justify-between">
                <dt className="text-slate-500">BK- + HK-Vorauszahlung</dt>
                <dd className="tabular-nums text-slate-900">
                  {lease.currentRent
                    ? formatCents(
                        lease.currentRent.operatingCostAdvanceCents +
                          lease.currentRent.heatingAdvanceCents
                      )
                    : '—'}
                </dd>
              </div>
              <div className="mt-2 flex justify-between font-semibold text-emerald-800">
                <dt>Aktuelle Warmmiete</dt>
                <dd className="tabular-nums">
                  {lease.currentRent ? formatCents(lease.currentRent.totalWarmRentCents) : '—'}
                </dd>
              </div>
            </div>
          </dl>
        </div>
      </div>

      {/* Rent Schedules History */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Mietkonditionen & Anpassungshistorie
            </h2>
            <p className="text-xs text-slate-500">
              Änderungen der Kaltmiete oder Vorauszahlungen mit Stichtag – historische Monate bleiben unverändert.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddSchedule}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Mietanpassung hinzufügen
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Gültig ab</th>
                <th className="px-4 py-3 text-right">Kaltmiete</th>
                <th className="px-4 py-3 text-right">BK-VZ</th>
                <th className="px-4 py-3 text-right">HK-VZ</th>
                <th className="px-4 py-3 text-right">Sonstiges</th>
                <th className="px-4 py-3 text-right">Warmmiete</th>
                <th className="px-4 py-3">Grund / Hinweis</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lease.rentSchedules.map((s) => {
                const isCurrent = lease.currentRent?.validFrom === s.validFrom;
                return (
                  <tr key={s.id} className={isCurrent ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {formatDateDe(s.validFrom)}
                      {isCurrent && (
                        <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Aktuell
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatCents(s.coldRentCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatCents(s.operatingCostAdvanceCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatCents(s.heatingAdvanceCents)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatCents(s.otherCostsCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatCents(s.totalWarmRentCents)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{s.reason ?? '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditSchedule(s)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Bearbeiten"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        {lease.rentSchedules.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setDeleteScheduleTarget(s)}
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            title="Löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Kautionsbuchungen */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Kautionsbuchungen</h2>
            <p className="text-xs text-slate-500">
              Einzahlungen, Zinsen, Auszahlungen und Einbehalte – aktualisiert automatisch den Kautionsstatus.
              {depositSummary && (
                <>
                  {' '}
                  Aktuelles Guthaben: <strong>{formatCents(depositSummary.heldCents)}</strong>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const open = depositSummary?.openCents ?? 0;
              setDepType(open > 0 ? 'payment_in' : 'interest');
              setDepDate(todayIsoDate());
              setDepAmountCents(open > 0 ? open : 0);
              setDepNotes('');
              setDepositModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" />
            Kautionsbuchung erfassen
          </button>
        </div>
        {!depositSummary || depositSummary.transactions.length === 0 ? (
          <p className="px-6 py-5 text-sm text-slate-500">
            Noch keine einzelnen Kautionsbuchungen erfasst.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Datum</th>
                  <th className="px-4 py-3">Art</th>
                  <th className="px-4 py-3 text-right">Betrag</th>
                  <th className="px-4 py-3">Notiz</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {depositSummary.transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-700">{formatDateDe(tx.transactionDate)}</td>
                    <td className="px-4 py-3">
                      <DepositTxTypeBadge type={tx.transactionType} />
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                      {formatCents(tx.amountCents)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{tx.notes || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => deleteDepositTxMutation.mutate(tx.id)}
                        className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        title="Buchung löschen"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Einzugs-Checkliste & Dokumentenpaket */}
      <MoveInChecklistCard leaseId={lease.id} unitId={lease.unitId} />

      {/* Deposit Transaction Modal */}
      <Modal
        open={depositModalOpen}
        onClose={() => setDepositModalOpen(false)}
        title="Kautionsbuchung erfassen"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createDepositTxMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Buchungsart</label>
              <select
                value={depType}
                onChange={(e) => setDepType(e.target.value as DepositTransactionType)}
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
              <label className="mb-1 block text-xs font-medium text-slate-700">Datum</label>
              <input
                type="date"
                required
                value={depDate}
                onChange={(e) => setDepDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Betrag (€) *</label>
            <EuroInput
              valueCents={depAmountCents}
              onChangeCents={setDepAmountCents}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Notiz</label>
            <input
              type="text"
              value={depNotes}
              onChange={(e) => setDepNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDepositModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={createDepositTxMutation.isPending || depAmountCents <= 0}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Speichern
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Lease Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Mietvertrag bearbeiten"
      >
        <form onSubmit={handleEditLeaseSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Vertragsstatus</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as LeaseStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(LEASE_STATUS_LABELS) as LeaseStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {LEASE_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Personenzahl</label>
              <input
                type="number"
                min={1}
                value={editPersonCount}
                onChange={(e) => setEditPersonCount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mietbeginn</label>
              <input
                type="date"
                required
                value={editStartDate}
                onChange={(e) => setEditStartDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mietende</label>
              <input
                type="date"
                value={editEndDate}
                onChange={(e) => setEditEndDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kündigungsdatum</label>
              <input
                type="date"
                value={editNoticeDate}
                onChange={(e) => setEditNoticeDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Zahlungstag</label>
              <input
                type="number"
                min={1}
                max={28}
                value={editPaymentDay}
                onChange={(e) => setEditPaymentDay(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kaution (Soll)</label>
              <div className="mt-1">
                <EuroInput valueCents={editDepositCents} onChangeCents={setEditDepositCents} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kaution (gezahlt)</label>
              <div className="mt-1">
                <EuroInput
                  valueCents={editDepositPaidCents}
                  onChangeCents={setEditDepositPaidCents}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kautionsstatus</label>
              <select
                value={editDepositStatus}
                onChange={(e) => setEditDepositStatus(e.target.value as DepositStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(DEPOSIT_STATUS_LABELS) as DepositStatus[]).map((ds) => (
                  <option key={ds} value={ds}>
                    {DEPOSIT_STATUS_LABELS[ds]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kautionskonto</label>
              <input
                type="text"
                value={editDepositAccountInfo}
                onChange={(e) => setEditDepositAccountInfo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Notizen</label>
              <textarea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setEditModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={updateLeaseMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {updateLeaseMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Rent Schedule Modal */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={editingSchedule ? 'Mietkondition bearbeiten' : 'Neue Mietanpassung hinzufügen'}
      >
        <form onSubmit={handleScheduleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Gültig ab *</label>
              <input
                type="date"
                required
                value={rsValidFrom}
                onChange={(e) => setRsValidFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Grund / Hinweis</label>
              <input
                type="text"
                placeholder="z. B. Mieterhöhung oder NK-Anpassung"
                value={rsReason}
                onChange={(e) => setRsReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kaltmiete *</label>
              <div className="mt-1">
                <EuroInput valueCents={rsCold} onChangeCents={setRsCold} required />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">BK-Vorauszahlung</label>
              <div className="mt-1">
                <EuroInput valueCents={rsOp} onChangeCents={setRsOp} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">HK-Vorauszahlung</label>
              <div className="mt-1">
                <EuroInput valueCents={rsHeat} onChangeCents={setRsHeat} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Sonstiges</label>
              <div className="mt-1">
                <EuroInput valueCents={rsOther} onChangeCents={setRsOther} />
              </div>
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900">
            Neue Warmmiete: {formatCents(rsCold + rsOp + rsHeat + rsOther)}
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setScheduleModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveScheduleMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveScheduleMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteLeaseConfirm}
        onClose={() => setDeleteLeaseConfirm(false)}
        onConfirm={() => deleteLeaseMutation.mutate()}
        title="Mietvertrag löschen"
        message={`Möchten Sie diesen Mietvertrag (${lease.unitCode}) wirklich unwiderruflich löschen?`}
        isLoading={deleteLeaseMutation.isPending}
      />

      <ConfirmDialog
        open={Boolean(deleteScheduleTarget)}
        onClose={() => setDeleteScheduleTarget(null)}
        onConfirm={() =>
          deleteScheduleTarget && deleteScheduleMutation.mutate(deleteScheduleTarget.id)
        }
        title="Mietkondition löschen"
        message={`Möchten Sie den Eintrag gültig ab ${formatDateDe(
          deleteScheduleTarget?.validFrom
        )} wirklich löschen?`}
        isLoading={deleteScheduleMutation.isPending}
      />
    </div>
  );
}
