import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Calculator, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UTILITY_ADVANCE_BASIS_LABELS,
  addDaysIso,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type UtilityAdvanceBasis,
} from '@hausverwaltung/shared';
import { api } from '../lib/api';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { UtilitySettlementStatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';

export function UtilitySettlementsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const defaultYear = new Date().getFullYear() - 1;
  const today = todayIsoDate();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);

  const [billingYear, setBillingYear] = useState(defaultYear);
  const [title, setTitle] = useState(`Nebenkostenabrechnung ${defaultYear}`);
  const [periodStart, setPeriodStart] = useState(`${defaultYear}-01-01`);
  const [periodEnd, setPeriodEnd] = useState(`${defaultYear}-12-31`);
  const [settlementDate, setSettlementDate] = useState(today);
  const [paymentDueDate, setPaymentDueDate] = useState(addDaysIso(today, 30));
  const [advanceBasis, setAdvanceBasis] = useState<UtilityAdvanceBasis>('scheduled');
  const [notes, setNotes] = useState('');

  const { data: settlements = [], isLoading } = useQuery({
    queryKey: ['utility-settlements'],
    queryFn: api.listUtilitySettlements,
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.createUtilitySettlement({
        title: title.trim(),
        billingYear,
        periodStart,
        periodEnd,
        settlementDate,
        paymentDueDate,
        advanceBasis,
        notes: notes.trim() || null,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
      setCreateOpen(false);
      showSuccess('Nebenkostenabrechnung angelegt.');
      navigate(`/nebenkosten/${created.id}`);
    },
    onError: (err: Error) => showError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => api.deleteUtilitySettlement(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
      setDeleteTargetId(null);
      showSuccess('Nebenkostenabrechnung gelöscht.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const handleYearChange = (newYear: number) => {
    setBillingYear(newYear);
    setTitle(`Nebenkostenabrechnung ${newYear}`);
    setPeriodStart(`${newYear}-01-01`);
    setPeriodEnd(`${newYear}-12-31`);
  };

  const latest = settlements[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Nebenkostenabrechnung
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Jahresabrechnung nach § 556 BGB & § 2 BetrKV inkl. Messdienstleister, Mieterwechsel,
            Leerstandsanteil und DIN-5008-PDF.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neue Abrechnung starten
        </button>
      </div>

      {/* KPI-Leiste */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Abrechnungen gesamt
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{settlements.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Aktuellste Gesamtkosten
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {latest ? formatCents(latest.totalCostCents) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Letzter Leerstandsanteil
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {latest ? formatCents(latest.vacancyShareCents) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Letzter Mieter-Saldo
          </p>
          <p
            className={`mt-1 text-2xl font-bold ${
              latest && latest.totalBalanceCents > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {latest
              ? `${latest.totalBalanceCents > 0 ? '+' : ''}${formatCents(latest.totalBalanceCents)}`
              : '—'}
          </p>
        </div>
      </div>

      {/* Liste */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Lade Abrechnungen...</div>
        ) : settlements.length === 0 ? (
          <EmptyState
            icon={<Calculator className="h-6 w-6" />}
            title="Noch keine Nebenkostenabrechnung"
            description="Starten Sie Ihre erste Jahresabrechnung über den 4-Schritte-Assistenten."
            action={
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <Plus className="h-4 w-4" />
                Neue Abrechnung starten
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Abrechnung</th>
                  <th className="px-4 py-3">Zeitraum</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Gesamtkosten</th>
                  <th className="px-4 py-3 text-right">Mieteranteil</th>
                  <th className="px-4 py-3 text-right">Leerstand</th>
                  <th className="px-4 py-3 text-right">Saldo Mieter</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link
                        to={`/nebenkosten/${s.id}`}
                        className="font-semibold text-emerald-800 hover:underline"
                      >
                        {s.title}
                      </Link>
                      <p className="text-xs text-slate-500">
                        Jahr {s.billingYear} · {s.tenantStatementCount} Mieter-Abrechnung(en)
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDateDe(s.periodStart)} – {formatDateDe(s.periodEnd)}
                      <p className="text-xs text-slate-400">{s.totalPeriodDays} Tage</p>
                    </td>
                    <td className="px-4 py-3">
                      <UtilitySettlementStatusBadge status={s.status} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">
                      {formatCents(s.totalCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatCents(s.tenantShareCents)}
                    </td>
                    <td className="px-4 py-3 text-right text-amber-700">
                      {formatCents(s.vacancyShareCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {s.statementCount === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span
                          className={
                            s.totalBalanceCents > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }
                        >
                          {s.totalBalanceCents > 0 ? '+' : ''}
                          {formatCents(s.totalBalanceCents)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/nebenkosten/${s.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Öffnen
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        {s.status !== 'finalized' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTargetId(s.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Löschen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Neue Abrechnung */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Neue Nebenkostenabrechnung starten"
        subtitle="Umlagefähige Ausgaben aus dem Zeitraum werden automatisch tagesgenau eingelesen."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-sm font-medium text-slate-700">Abrechnungsjahr</label>
              <input
                type="number"
                min={2000}
                max={2100}
                value={billingYear}
                onChange={(e) => handleYearChange(Number(e.target.value))}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700">Bezeichnung</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Zeitraum von</label>
              <input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Zeitraum bis</label>
              <input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Abrechnungsdatum</label>
              <input
                type="date"
                value={settlementDate}
                onChange={(e) => setSettlementDate(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Zahlungsziel</label>
              <input
                type="date"
                value={paymentDueDate}
                onChange={(e) => setPaymentDueDate(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Basis für Vorauszahlungen
            </label>
            <select
              value={advanceBasis}
              onChange={(e) => setAdvanceBasis(e.target.value as UtilityAdvanceBasis)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {(['scheduled', 'paid'] as const).map((b) => (
                <option key={b} value={b}>
                  {UTILITY_ADVANCE_BASIS_LABELS[b]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">Notizen (optional)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {createMut.isPending ? 'Erstelle...' : 'Abrechnung anlegen'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTargetId !== null}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId !== null) deleteMut.mutate(deleteTargetId);
        }}
        title="Nebenkostenabrechnung löschen?"
        message="Alle zugehörigen Kostenpositionen, Messdienstleister-Werte und Einzelabrechnungen werden unwiderruflich entfernt."
        confirmLabel="Löschen"
        isLoading={deleteMut.isPending}
      />
    </div>
  );
}
