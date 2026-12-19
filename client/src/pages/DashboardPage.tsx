import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Database,
  DoorOpen,
  Euro,
  FileSpreadsheet,
  Info,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UNIT_TYPE_LABELS,
  formatAreaSqm,
  formatBillingMonthDe,
  formatCents,
} from '@hausverwaltung/shared';
import { EmptyState } from '../components/ui/EmptyState';
import { UnitStatusBadge } from '../components/ui/StatusBadge';
import { useToast } from '../components/ui/ToastProvider';
import { api } from '../lib/api';

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: api.getDashboard,
  });

  const seedMutation = useMutation({
    mutationFn: api.seedDemoData,
    onSuccess: (res) => {
      queryClient.invalidateQueries();
      showSuccess(
        `Beispieldaten geladen: ${res.createdUnits} Einheiten, ${res.createdTenants} Mieter, ${res.createdLeases} Verträge.`
      );
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Laden der Beispieldaten.');
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Dashboard konnte nicht geladen werden:{' '}
        {error instanceof Error ? error.message : 'Unbekannter Fehler'}
      </div>
    );
  }

  const isEmpty = data.counts.totalUnits === 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Übersicht</h1>
          <p className="mt-1 text-sm text-slate-500">
            {data.property.name}
            {data.property.street ? ` · ${data.property.street}` : ''}
            {data.property.postalCode || data.property.city
              ? `, ${data.property.postalCode ?? ''} ${data.property.city ?? ''}`.trim()
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/objekt"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Building2 className="h-4 w-4" />
            Objektdaten
          </Link>
          <Link
            to="/vertraege?neu=1"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Neuer Mietvertrag
          </Link>
        </div>
      </div>

      {isEmpty ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Willkommen in Ihrer Hausverwaltung"
          description="Es sind noch keine Wohneinheiten angelegt. Sie können direkt Ihre erste Einheit anlegen oder zum Testen realistische Beispieldaten für ein 15-Parteien-Mietshaus laden."
          action={
            <>
              <button
                type="button"
                onClick={() => navigate('/einheiten?neu=1')}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <Plus className="h-4 w-4" />
                Erste Einheit anlegen
              </button>
              <button
                type="button"
                onClick={() => seedMutation.mutate()}
                disabled={seedMutation.isPending}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Database className="h-4 w-4" />
                {seedMutation.isPending
                  ? 'Lade Beispieldaten…'
                  : 'Beispieldaten (15 Wohnungen) laden'}
              </button>
            </>
          }
        />
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium uppercase tracking-wide">Vermietungsstand</span>
                <DoorOpen className="h-4 w-4 text-emerald-700" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {data.counts.rentedApartments} / {data.counts.apartmentCount} Wohnungen
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Quote {data.counts.occupancyRatePercent} % · {data.counts.vacantApartments} Leerstand
                {data.counts.otherUnitCount > 0
                  ? ` · +${data.counts.otherUnitCount} Stellpl./Sonst.`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium uppercase tracking-wide">
                  Soll-Warmmiete / Monat
                </span>
                <Euro className="h-4 w-4 text-emerald-700" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatCents(data.monthlyTarget.totalWarmRentCents)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-slate-500">
                davon Kaltmiete: {formatCents(data.monthlyTarget.coldRentCents)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium uppercase tracking-wide">
                  NK- & HK-Vorauszahlungen
                </span>
                <Euro className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatCents(
                  data.monthlyTarget.operatingAdvanceCents + data.monthlyTarget.heatingAdvanceCents
                )}
              </p>
              <p className="mt-1 text-xs tabular-nums text-slate-500">
                BK {formatCents(data.monthlyTarget.operatingAdvanceCents)} · HK{' '}
                {formatCents(data.monthlyTarget.heatingAdvanceCents)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium uppercase tracking-wide">
                  Mieteingang {formatBillingMonthDe(data.currentMonthPayments.billingMonth)}
                </span>
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatCents(data.currentMonthPayments.totalPaidCents)}
              </p>
              <p className="mt-1 text-xs tabular-nums text-slate-500">
                {data.currentMonthPayments.totalDueCents > 0 ? (
                  <>
                    von {formatCents(data.currentMonthPayments.totalDueCents)} Soll ·{' '}
                    <Link to="/zahlungen" className="font-medium text-emerald-700 hover:underline">
                      {data.currentMonthPayments.overdueCount > 0
                        ? `${data.currentMonthPayments.overdueCount} überfällig`
                        : `${formatCents(data.currentMonthPayments.totalOpenCents)} offen`}
                    </Link>
                  </>
                ) : (
                  <Link to="/zahlungen" className="font-medium text-emerald-700 hover:underline">
                    Sollstellungen erzeugen →
                  </Link>
                )}
              </p>
            </div>
          </div>

          {/* Expenses Summary Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Ausgaben {data.currentYearExpenses.year}
                  </p>
                  <p className="text-xl font-bold tabular-nums text-slate-900">
                    {formatCents(data.currentYearExpenses.totalCents)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
                <div>
                  <span className="text-slate-400">Umlagefähig:</span>{' '}
                  <span className="font-semibold tabular-nums text-emerald-700">
                    {formatCents(data.currentYearExpenses.allocatableCents)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Nicht umlagefähig:</span>{' '}
                  <span className="font-semibold tabular-nums text-slate-700">
                    {formatCents(data.currentYearExpenses.nonAllocatableCents)}
                  </span>
                </div>
                <Link
                  to="/ausgaben"
                  className="font-medium text-emerald-700 hover:underline"
                >
                  Ausgaben & Belege verwalten →
                </Link>
              </div>
            </div>
          </div>

          {/* Instandhaltung & Termine Kompaktleiste */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
              <div>
                <span className="font-semibold text-slate-800">Instandhaltung &amp; Termine:</span>
              </div>
              <div>
                <span className="font-semibold text-slate-900">
                  {data.maintenance.openTicketsCount}
                </span>{' '}
                offene Tickets
                {data.maintenance.urgentTicketsCount > 0 && (
                  <span className="ml-1 font-semibold text-rose-700">
                    ({data.maintenance.urgentTicketsCount} dringend/überfällig)
                  </span>
                )}
              </div>
              <div>
                <span className="font-semibold text-slate-900">
                  {data.maintenance.upcomingEventsCount}
                </span>{' '}
                Termine in 14 Tagen
                {data.maintenance.overdueEventsCount > 0 && (
                  <span className="ml-1 font-semibold text-rose-700">
                    ({data.maintenance.overdueEventsCount} überfällig)
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <Link to="/instandhaltung" className="text-emerald-700 hover:underline">
                Tickets &amp; Kalender →
              </Link>
              <Link to="/schreiben" className="text-emerald-700 hover:underline">
                Schreiben &amp; Protokolle →
              </Link>
            </div>
          </div>

          {/* Alerts */}
          {data.alerts.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                Aktuelle Hinweise ({data.alerts.length})
              </h2>
              <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                {data.alerts.map((alert, idx) => (
                  <Link
                    key={`${alert.type}-${idx}`}
                    to={alert.linkTo}
                    className={`flex items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-slate-50 ${
                      alert.severity === 'warning'
                        ? 'border-amber-200 bg-amber-50/50'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    {alert.severity === 'warning' ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    ) : (
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{alert.title}</p>
                      <p className="text-xs text-slate-600">{alert.description}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Units Overview Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Einheiten-Statusübersicht</h2>
                <p className="text-xs text-slate-500">
                  Gesamtwohnfläche: {formatAreaSqm(data.areas.totalLivingAreaSqm)} (vermietet:{' '}
                  {formatAreaSqm(data.areas.rentedLivingAreaSqm)})
                </p>
              </div>
              <Link
                to="/einheiten"
                className="text-sm font-medium text-emerald-700 hover:text-emerald-800"
              >
                Alle Einheiten →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Einheit</th>
                    <th className="px-4 py-3">Typ</th>
                    <th className="px-4 py-3 text-right">Fläche</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Aktueller Mieter</th>
                    <th className="px-4 py-3 text-right">Kaltmiete</th>
                    <th className="px-4 py-3 text-right">Warmmiete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.units.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <Link
                          to={`/einheiten/${u.id}`}
                          className="text-emerald-700 hover:underline"
                        >
                          {u.code}
                        </Link>{' '}
                        <span className="font-normal text-slate-600">{u.name}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{UNIT_TYPE_LABELS[u.unitType]}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatAreaSqm(u.areaSqm)}
                      </td>
                      <td className="px-4 py-3">
                        <UnitStatusBadge status={u.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {u.currentLease ? (
                          <Link
                            to={`/vertraege/${u.currentLease.id}`}
                            className="hover:text-emerald-700 hover:underline"
                          >
                            {u.currentLease.tenantNames.join(', ')}
                          </Link>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {u.currentLease?.currentRent
                          ? formatCents(u.currentLease.currentRent.coldRentCents)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                        {u.currentLease?.currentRent
                          ? formatCents(u.currentLease.currentRent.totalWarmRentCents)
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
