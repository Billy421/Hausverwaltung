import { ClipboardCheck, Mail } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { HandoverProtocolsTab } from '../components/letters/HandoverProtocolsTab';
import { LettersTab } from '../components/letters/LettersTab';

type TabKey = 'schreiben' | 'protokolle';

export function LettersProtocolsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: TabKey = rawTab === 'protokolle' ? 'protokolle' : 'schreiben';

  const switchTab = (tab: TabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Schreiben &amp; Übergabeprotokolle
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          DIN-5008-Schreiben (Mieterhöhungen, Wohnungsgeberbestätigungen, Kündigungen) sowie Wohnungsübergabeprotokolle als PDF.
        </p>
      </div>

      <div className="border-b border-slate-200">
        <nav className="-mb-px flex gap-6">
          <button
            type="button"
            onClick={() => switchTab('schreiben')}
            className={`inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeTab === 'schreiben'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <Mail className="h-4 w-4" />
            <span>Schreiben &amp; Mieterhöhungen</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('protokolle')}
            className={`inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeTab === 'protokolle'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>Übergabeprotokolle</span>
          </button>
        </nav>
      </div>

      {activeTab === 'schreiben' ? <LettersTab /> : <HandoverProtocolsTab />}
    </div>
  );
}
