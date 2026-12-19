import { useState } from 'react';
import { AlertTriangle, Euro, Landmark, ShieldCheck } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { currentBillingMonth } from '@hausverwaltung/shared';
import { BankTransactionsTab } from '../components/payments/BankTransactionsTab';
import { DepositsTab } from '../components/payments/DepositsTab';
import { DunningTab } from '../components/payments/DunningTab';
import { RentChargesTab } from '../components/payments/RentChargesTab';

type PaymentsTabKey = 'sollstellungen' | 'kontoauszug' | 'kautionen' | 'mahnwesen';

const TABS: Array<{ key: PaymentsTabKey; label: string; icon: typeof Euro }> = [
  { key: 'sollstellungen', label: 'Sollstellungen & Ampel', icon: Euro },
  { key: 'kontoauszug', label: 'Kontoauszug & CSV-Import', icon: Landmark },
  { key: 'kautionen', label: 'Kautionen', icon: ShieldCheck },
  { key: 'mahnwesen', label: 'Mahnwesen', icon: AlertTriangle },
];

export function PaymentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') as PaymentsTabKey | null;
  const activeTab: PaymentsTabKey =
    rawTab && TABS.some((t) => t.key === rawTab) ? rawTab : 'sollstellungen';

  const [billingMonth, setBillingMonth] = useState(currentBillingMonth());

  const setTab = (tab: PaymentsTabKey) => {
    setSearchParams({ tab });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Zahlungen & Mahnwesen
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Monatliche Sollstellungen, CSV-Kontoauszugsabgleich, Kautionsbuchungen und DIN-5008-Mahnungen.
        </p>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200">
        <nav className="-mb-px flex flex-wrap gap-2 sm:gap-6">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
                  isActive
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'sollstellungen' && (
        <RentChargesTab billingMonth={billingMonth} onChangeMonth={setBillingMonth} />
      )}
      {activeTab === 'kontoauszug' && <BankTransactionsTab />}
      {activeTab === 'kautionen' && <DepositsTab />}
      {activeTab === 'mahnwesen' && <DunningTab />}
    </div>
  );
}
