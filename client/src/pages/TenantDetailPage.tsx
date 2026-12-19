import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { TENANT_ROLE_LABELS, formatCents, formatDateDe } from '@hausverwaltung/shared';
import { LeaseStatusBadge } from '../components/ui/StatusBadge';
import { api } from '../lib/api';

export function TenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const tenantId = Number(id);

  const { data: tenant, isLoading, error } = useQuery({
    queryKey: ['tenant', tenantId],
    queryFn: () => api.getTenant(tenantId),
    enabled: Number.isInteger(tenantId) && tenantId > 0,
  });

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl bg-slate-200" />;
  }

  if (error || !tenant) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Mieter konnte nicht geladen werden.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/mieter"
          className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Zurück zu Mietern
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          {tenant.salutation ? `${tenant.salutation} ` : ''}
          {tenant.fullName}
        </h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Kontaktdaten & Bank</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">E-Mail</dt>
              <dd className="font-medium text-slate-900">{tenant.email ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Telefon</dt>
              <dd className="font-medium text-slate-900">{tenant.phone ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Mobil</dt>
              <dd className="font-medium text-slate-900">{tenant.mobile ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Geburtsdatum</dt>
              <dd className="font-medium text-slate-900">{formatDateDe(tenant.birthDate)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">IBAN</dt>
              <dd className="font-mono text-xs font-medium text-slate-900">
                {tenant.iban ?? '—'}
              </dd>
            </div>
            {tenant.previousAddress && (
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs font-medium text-slate-500">Vorherige Anschrift</dt>
                <dd className="mt-1 text-slate-800">{tenant.previousAddress}</dd>
              </div>
            )}
            {tenant.notes && (
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs font-medium text-slate-500">Notizen</dt>
                <dd className="mt-1 text-slate-800">{tenant.notes}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">
            Zugeordnete Mietverträge ({tenant.leases.length})
          </h2>
          {tenant.leases.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              Diesem Mieter ist aktuell kein Mietvertrag zugeordnet.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {tenant.leases.map((l) => (
                <Link
                  key={l.leaseId}
                  to={`/vertraege/${l.leaseId}`}
                  className="block rounded-lg border border-slate-200 p-4 transition-colors hover:border-emerald-300 hover:bg-emerald-50/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-slate-900">
                        {l.unitCode} · {l.unitName}
                      </span>
                      <LeaseStatusBadge status={l.status} />
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {TENANT_ROLE_LABELS[l.role]}
                      </span>
                    </div>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {l.currentWarmRentCents !== null
                        ? `${formatCents(l.currentWarmRentCents)} / Monat`
                        : '—'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Laufzeit: {formatDateDe(l.startDate)} –{' '}
                    {l.endDate ? formatDateDe(l.endDate) : 'unbefristet'}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
