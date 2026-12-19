import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText, Gauge, Plus } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  UNIT_TYPE_LABELS,
  formatAreaSqm,
  formatCents,
  formatDateDe,
  formatFileSize,
  formatMeterValue,
} from '@hausverwaltung/shared';
import {
  DocumentCategoryBadge,
  LeaseStatusBadge,
  MeterTypeBadge,
  UnitStatusBadge,
} from '../components/ui/StatusBadge';
import { api } from '../lib/api';

export function UnitDetailPage() {
  const { id } = useParams<{ id: string }>();
  const unitId = Number(id);

  const { data: unit, isLoading, error } = useQuery({
    queryKey: ['unit', unitId],
    queryFn: () => api.getUnit(unitId),
    enabled: Number.isInteger(unitId) && unitId > 0,
  });

  const { data: unitMeters = [] } = useQuery({
    queryKey: ['meters', { unitId }],
    queryFn: () => api.listMeters({ unitId }),
    enabled: Number.isInteger(unitId) && unitId > 0,
  });

  const { data: unitDocuments = [] } = useQuery({
    queryKey: ['documents', { unitId }],
    queryFn: () => api.listDocuments({ unitId }),
    enabled: Number.isInteger(unitId) && unitId > 0,
  });

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl bg-slate-200" />;
  }

  if (error || !unit) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Einheit konnte nicht geladen werden.
      </div>
    );
  }

  const activeLease = unit.leases.find(
    (l) => l.status === 'active' || l.status === 'terminated'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/einheiten"
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Zurück zu Einheiten
          </Link>
          <div className="mt-2 flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {unit.code} · {unit.name}
            </h1>
            <UnitStatusBadge status={unit.status} />
          </div>
        </div>
        {!activeLease && (
          <Link
            to={`/vertraege?neu=1&unitId=${unit.id}`}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Mietvertrag anlegen
          </Link>
        )}
      </div>

      {/* Unit Details Card */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-1">
          <h2 className="text-base font-semibold text-slate-900">Einheitsdaten</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Typ</dt>
              <dd className="font-medium text-slate-900">{UNIT_TYPE_LABELS[unit.unitType]}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Etage / Lage</dt>
              <dd className="font-medium text-slate-900">{unit.floor ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Fläche</dt>
              <dd className="font-medium tabular-nums text-slate-900">
                {formatAreaSqm(unit.areaSqm)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Zimmer</dt>
              <dd className="font-medium tabular-nums text-slate-900">{unit.rooms ?? '—'}</dd>
            </div>
            {unit.features && (
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs font-medium text-slate-500">Ausstattung</dt>
                <dd className="mt-1 text-slate-800">{unit.features}</dd>
              </div>
            )}
            {unit.notes && (
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs font-medium text-slate-500">Notizen</dt>
                <dd className="mt-1 text-slate-800">{unit.notes}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* Leases History */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Mietverträge ({unit.leases.length})
            </h2>
          </div>

          {unit.leases.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              Für diese Einheit wurden noch keine Mietverträge erfasst.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {unit.leases.map((lease) => (
                <Link
                  key={lease.id}
                  to={`/vertraege/${lease.id}`}
                  className="block rounded-lg border border-slate-200 p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-slate-900">
                        {lease.tenants.map((t) => t.fullName).join(', ')}
                      </span>
                      <LeaseStatusBadge status={lease.status} />
                    </div>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {lease.currentRent
                        ? `${formatCents(lease.currentRent.totalWarmRentCents)} / Monat`
                        : '—'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-4 text-xs text-slate-500">
                    <span>
                      Zeitraum: {formatDateDe(lease.startDate)} –{' '}
                      {lease.endDate ? formatDateDe(lease.endDate) : 'unbefristet'}
                    </span>
                    <span>Personen: {lease.personCount}</span>
                    {lease.currentRent && (
                      <span>Kaltmiete: {formatCents(lease.currentRent.coldRentCents)}</span>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Unit Meters & Documents */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Gauge className="h-4 w-4 text-emerald-700" />
              Zähler dieser Einheit ({unitMeters.length})
            </h2>
            <Link to="/zaehler" className="text-xs font-medium text-emerald-700 hover:underline">
              Alle Zähler →
            </Link>
          </div>
          {unitMeters.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              Für diese Einheit sind noch keine Zähler erfasst.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {unitMeters.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{m.meterNumber}</span>
                      <MeterTypeBadge type={m.meterType} />
                    </div>
                    {m.location && <p className="mt-0.5 text-xs text-slate-500">{m.location}</p>}
                  </div>
                  <div className="text-right">
                    {m.latestReading ? (
                      <>
                        <p className="font-semibold tabular-nums text-slate-900">
                          {formatMeterValue(m.latestReading.readingValue, m.measurementUnit)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatDateDe(m.latestReading.readingDate)}
                        </p>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">Keine Ablesung</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-emerald-700" />
              Dokumente dieser Einheit ({unitDocuments.length})
            </h2>
            <Link
              to="/ausgaben?tab=belege"
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Belegablage →
            </Link>
          </div>
          {unitDocuments.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              Für diese Einheit wurden noch keine Dokumente hinterlegt.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {unitDocuments.map((doc) => (
                <a
                  key={doc.id}
                  href={api.getDocumentFileUrl(doc.id, false)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-slate-900">{doc.title}</span>
                      <DocumentCategoryBadge category={doc.category} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {doc.originalFilename} · {formatFileSize(doc.fileSizeBytes)}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">
                    {formatDateDe(doc.documentDate)}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
