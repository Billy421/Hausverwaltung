import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  FileText,
  Flame,
  Info,
  Lock,
  Tags,
  Unlock,
  Users,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { formatDateDe } from '@hausverwaltung/shared';
import { api } from '../lib/api';
import { UtilitySettlementStatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { CostItemsStep } from '../components/utility/CostItemsStep';
import { ExternalCostsStep } from '../components/utility/ExternalCostsStep';
import { OccupancyCalculationStep } from '../components/utility/OccupancyCalculationStep';
import { StatementsStep } from '../components/utility/StatementsStep';

type StepNumber = 1 | 2 | 3 | 4;

const STEPS: Array<{ num: StepNumber; label: string; icon: typeof Tags }> = [
  { num: 1, label: '1. Betriebskosten', icon: Tags },
  { num: 2, label: '2. Heizung & Warmwasser', icon: Flame },
  { num: 3, label: '3. Belegung & Berechnung', icon: Users },
  { num: 4, label: '4. Einzelabrechnungen & PDF', icon: FileText },
];

export function UtilitySettlementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const settlementId = Number(id);
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [step, setStep] = useState<StepNumber>(1);

  const { data: settlement, isLoading, error } = useQuery({
    queryKey: ['utility-settlement', settlementId],
    queryFn: () => api.getUtilitySettlement(settlementId),
    enabled: Number.isInteger(settlementId) && settlementId > 0,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['utility-settlement', settlementId] });
    queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
  };

  const calcMut = useMutation({
    mutationFn: () => api.calculateUtilitySettlement(settlementId),
    onSuccess: () => {
      invalidate();
      setStep(4);
      showSuccess('Abrechnung neu berechnet.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const finalizeMut = useMutation({
    mutationFn: () => api.finalizeUtilitySettlement(settlementId),
    onSuccess: () => {
      invalidate();
      showSuccess('Nebenkostenabrechnung abgeschlossen.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const reopenMut = useMutation({
    mutationFn: () => api.reopenUtilitySettlement(settlementId),
    onSuccess: () => {
      invalidate();
      showSuccess('Nebenkostenabrechnung wieder zur Bearbeitung geöffnet.');
    },
    onError: (err: Error) => showError(err.message),
  });

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Lade Nebenkostenabrechnung...
      </div>
    );
  }

  if (error || !settlement) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        Nebenkostenabrechnung konnte nicht geladen werden.{' '}
        <Link to="/nebenkosten" className="font-semibold underline">
          Zurück zur Übersicht
        </Link>
      </div>
    );
  }

  const isFinalized = settlement.status === 'finalized';

  return (
    <div className="space-y-6">
      {/* Kopfzeile */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/nebenkosten"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Alle Nebenkostenabrechnungen
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {settlement.title}
            </h1>
            <UtilitySettlementStatusBadge status={settlement.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Zeitraum: {formatDateDe(settlement.periodStart)} – {formatDateDe(settlement.periodEnd)}{' '}
            ({settlement.totalPeriodDays} Tage) · Abrechnungsdatum:{' '}
            {formatDateDe(settlement.settlementDate)} · Zahlungsziel:{' '}
            {formatDateDe(settlement.paymentDueDate)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isFinalized ? (
            <>
              <button
                type="button"
                onClick={() => calcMut.mutate()}
                disabled={calcMut.isPending}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Calculator className="h-4 w-4" />
                Neu berechnen
              </button>
              <button
                type="button"
                onClick={() => finalizeMut.mutate()}
                disabled={finalizeMut.isPending || settlement.statements.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                Abrechnung abschließen
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => reopenMut.mutate()}
              disabled={reopenMut.isPending}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
            >
              <Unlock className="h-4 w-4" />
              Wieder öffnen
            </button>
          )}
        </div>
      </div>

      {/* Hinweise / Warnungen */}
      {settlement.warnings.length > 0 && (
        <div className="space-y-2">
          {settlement.warnings.map((w) => (
            <div
              key={w.code}
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
                w.severity === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
            >
              {w.severity === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              )}
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* 4-Schritte-Stepper */}
      <div className="grid gap-2 sm:grid-cols-4">
        {STEPS.map((s) => {
          const Icon = s.icon;
          const isActive = step === s.num;
          const isDone =
            (s.num === 1 && settlement.costItems.length > 0) ||
            (s.num === 2 && settlement.externalCosts.length > 0) ||
            (s.num === 3 && settlement.statements.length > 0) ||
            (s.num === 4 && settlement.status === 'finalized');
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num)}
              className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                isActive
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-emerald-700' : 'text-slate-400'}`} />
                <span className="truncate">{s.label}</span>
              </span>
              {isDone && !isActive && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              )}
            </button>
          );
        })}
      </div>

      {/* Aktiver Schritt */}
      {step === 1 && <CostItemsStep settlement={settlement} onNext={() => setStep(2)} />}
      {step === 2 && (
        <ExternalCostsStep
          settlement={settlement}
          onPrev={() => setStep(1)}
          onNext={() => setStep(3)}
        />
      )}
      {step === 3 && (
        <OccupancyCalculationStep
          settlement={settlement}
          onPrev={() => setStep(2)}
          onCalculated={() => setStep(4)}
        />
      )}
      {step === 4 && <StatementsStep settlement={settlement} onPrev={() => setStep(3)} />}
    </div>
  );
}
