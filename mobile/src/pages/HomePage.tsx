import { useEffect, useState } from 'react';
import {
  formatDateDe,
  type CalendarTimelineItem,
  type DashboardSummary,
} from '@hausverwaltung/shared';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Gauge,
  Receipt,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { isNetworkOrServerError, mobileApi } from '../lib/api';
import { CACHE_CHANGED_EVENT, enqueueItem, getCache, setCache } from '../lib/offlineDb';

function formatTimestampDe(iso: string | null): string {
  if (!iso) return 'Noch nicht synchronisiert';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unbekannt';
  const datePart = formatDateDe(d.toISOString().slice(0, 10));
  const timePart = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `${datePart}, ${timePart} Uhr`;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function HomePage() {
  const navigate = useNavigate();
  const { isOnline, lastSyncAt, pendingCount, failedCount, showToast, syncNow, isSyncing } = useApp();
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarTimelineItem[]>([]);

  const loadFromCache = async () => {
    const [dashCache, calCache] = await Promise.all([
      getCache('dashboard'),
      getCache('calendarTimeline'),
    ]);
    if (dashCache?.value) {
      setDashboard(dashCache.value);
    }
    if (calCache?.value) {
      const limit = addDaysIso(14);
      setUpcomingEvents(
        calCache.value
          .filter((item) => item.status === 'open' && item.eventDate <= limit)
          .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
          .slice(0, 5)
      );
    }
  };

  useEffect(() => {
    void loadFromCache();
    window.addEventListener(CACHE_CHANGED_EVENT, loadFromCache);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadFromCache);
  }, []);

  const handleCompleteEvent = async (item: CalendarTimelineItem) => {
    const manualEventId = item.manualEvent?.id;
    if (item.source !== 'manual' || !manualEventId) {
      navigate('/tickets?tab=termine');
      return;
    }

    if (isOnline) {
      try {
        await mobileApi.completeCalendarEvent(manualEventId);
        const calCache = await getCache('calendarTimeline');
        if (calCache?.value) {
          await setCache(
            'calendarTimeline',
            calCache.value.map((e) =>
              e.manualEvent?.id === manualEventId ? { ...e, status: 'done' as const } : e
            )
          );
        }
        showToast(`Termin „${item.title}“ erledigt.`, 'success');
        return;
      } catch (err) {
        if (!isNetworkOrServerError(err)) {
          showToast(err instanceof Error ? err.message : 'Fehler beim Abschließen.', 'error');
          return;
        }
      }
    }

    await enqueueItem(`Termin erledigen: ${item.title}`, {
      type: 'calendar_complete',
      eventId: manualEventId,
      eventTitle: item.title,
    });
    setUpcomingEvents((prev) => prev.filter((e) => e.id !== item.id));
    showToast('Offline vorgemerkt – wird bei Verbindung synchronisiert.', 'info');
  };

  const openTicketCount = dashboard?.maintenance.openTicketsCount ?? 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => navigate('/zaehler')}
          className="flex min-h-[86px] flex-col items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-center text-emerald-900 transition active:scale-[0.98]"
        >
          <Gauge className="h-6 w-6 text-emerald-700" />
          <span className="text-xs font-semibold leading-tight">Zähler ablesen</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/belege')}
          className="flex min-h-[86px] flex-col items-center justify-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-center text-sky-900 transition active:scale-[0.98]"
        >
          <Receipt className="h-6 w-6 text-sky-700" />
          <span className="text-xs font-semibold leading-tight">Beleg erfassen</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/tickets?new=1')}
          className="flex min-h-[86px] flex-col items-center justify-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-center text-amber-900 transition active:scale-[0.98]"
        >
          <Wrench className="h-6 w-6 text-amber-700" />
          <span className="text-xs font-semibold leading-tight">Neues Ticket</span>
        </button>
      </div>

      {(pendingCount > 0 || failedCount > 0) && (
        <button
          type="button"
          onClick={() => navigate('/einstellungen')}
          className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left ${
            failedCount > 0
              ? 'border-rose-300 bg-rose-50 text-rose-900'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">
                {failedCount > 0
                  ? `${failedCount} fehlerhafte Übertragung(en)`
                  : `${pendingCount} Eintrag/Einträge warten auf Sync`}
              </p>
              <p className="text-xs opacity-80">Tippen, um die Warteschlange zu prüfen</p>
            </div>
          </div>
          <RefreshCw className={`h-4 w-4 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
        </button>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Einheiten</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {dashboard ? `${dashboard.counts.rentedApartments}/${dashboard.counts.apartmentCount}` : '–'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">vermietet</p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/tickets')}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition active:scale-[0.99]"
        >
          <p className="text-xs font-medium text-slate-500">Offene Tickets</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {dashboard ? openTicketCount : '–'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Instandhaltung</p>
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CalendarClock className="h-4 w-4 text-emerald-700" />
            <span>Nächste Termine (14 Tage)</span>
          </h2>
          <button
            type="button"
            onClick={() => navigate('/tickets?tab=termine')}
            className="text-xs font-medium text-emerald-700"
          >
            Alle
          </button>
        </div>

        {upcomingEvents.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-500">
            Keine anstehenden Termine in den nächsten 14 Tagen.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {upcomingEvents.map((ev) => (
              <li key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {ev.title}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateDe(ev.eventDate)}
                    {ev.subtitle ? ` · ${ev.subtitle}` : ''}
                  </p>
                </div>
                {ev.source === 'manual' && ev.manualEvent?.id ? (
                  <button
                    type="button"
                    onClick={() => void handleCompleteEvent(ev)}
                    className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Erledigt</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
        <span>Stand: {formatTimestampDe(lastSyncAt)}</span>
        <button
          type="button"
          onClick={() => void syncNow()}
          disabled={isSyncing}
          className="font-medium text-emerald-700"
        >
          {isSyncing ? 'Aktualisiere…' : 'Aktualisieren'}
        </button>
      </div>
    </div>
  );
}
