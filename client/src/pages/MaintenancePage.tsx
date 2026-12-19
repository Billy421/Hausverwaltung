import { CalendarClock, Wrench } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { CalendarTab } from '../components/maintenance/CalendarTab';
import { TicketsTab } from '../components/maintenance/TicketsTab';

type TabKey = 'tickets' | 'kalender';

export function MaintenancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: TabKey = rawTab === 'kalender' ? 'kalender' : 'tickets';

  const switchTab = (tab: TabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Instandhaltung & Termine
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Reparatur-Tickets mit Handwerkerzuweisung sowie zentraler Fristen- und Wartungskalender.
        </p>
      </div>

      <div className="border-b border-slate-200">
        <nav className="-mb-px flex gap-6">
          <button
            type="button"
            onClick={() => switchTab('tickets')}
            className={`inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeTab === 'tickets'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <Wrench className="h-4 w-4" />
            <span>Reparatur-Tickets</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('kalender')}
            className={`inline-flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeTab === 'kalender'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <CalendarClock className="h-4 w-4" />
            <span>Fristenkalender</span>
          </button>
        </nav>
      </div>

      {activeTab === 'tickets' ? <TicketsTab /> : <CalendarTab />}
    </div>
  );
}
