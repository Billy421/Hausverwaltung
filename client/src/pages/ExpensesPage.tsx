import { FileSpreadsheet, FolderOpen, Tags } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { CostCategoriesTab } from '../components/expenses/CostCategoriesTab';
import { DocumentsTab } from '../components/expenses/DocumentsTab';
import { ExpensesTab } from '../components/expenses/ExpensesTab';

type ExpensesTabKey = 'ausgaben' | 'belege' | 'kostenarten';

const TABS: Array<{ key: ExpensesTabKey; label: string; icon: typeof FileSpreadsheet }> = [
  { key: 'ausgaben', label: 'Ausgaben', icon: FileSpreadsheet },
  { key: 'belege', label: 'Belege & Dokumente', icon: FolderOpen },
  { key: 'kostenarten', label: 'Kostenarten (§ 2 BetrKV)', icon: Tags },
];

export function ExpensesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') as ExpensesTabKey | null;
  const activeTab: ExpensesTabKey =
    rawTab && TABS.some((t) => t.key === rawTab) ? rawTab : 'ausgaben';

  const setTab = (tab: ExpensesTabKey) => {
    setSearchParams({ tab });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Ausgaben & Belege
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Betriebskosten nach § 2 BetrKV, nicht umlagefähige Ausgaben mit Leistungszeitraum und lokale Dokumentenablage.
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

      {activeTab === 'ausgaben' && <ExpensesTab />}
      {activeTab === 'belege' && <DocumentsTab />}
      {activeTab === 'kostenarten' && <CostCategoriesTab />}
    </div>
  );
}
