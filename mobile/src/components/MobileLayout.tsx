import { useEffect, useState } from 'react';
import {
  Building2,
  CloudOff,
  Download,
  Gauge,
  LayoutDashboard,
  Receipt,
  RefreshCw,
  Settings,
  Wrench,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { CACHE_CHANGED_EVENT, getCache } from '../lib/offlineDb';
import { ToastHost } from './ToastHost';

const TABS = [
  { to: '/', label: 'Übersicht', icon: LayoutDashboard, end: true },
  { to: '/zaehler', label: 'Zähler', icon: Gauge, end: false },
  { to: '/belege', label: 'Belege', icon: Receipt, end: false },
  { to: '/tickets', label: 'Tickets', icon: Wrench, end: false },
  { to: '/objekt', label: 'Objekt', icon: Building2, end: false },
];

export function MobileLayout() {
  const {
    isOnline,
    isSyncing,
    pendingCount,
    failedCount,
    pendingSharedFile,
    otaState,
    syncNow,
    installOtaUpdate,
    dismissOtaBanner,
  } = useApp();
  const [propertyName, setPropertyName] = useState('HV Mobil');
  const navigate = useNavigate();

  useEffect(() => {
    const loadProp = async () => {
      try {
        const cached = await getCache('property');
        if (cached?.value?.name) {
          setPropertyName(cached.value.name);
        }
      } catch {
        // ignore
      }
    };
    void loadProp();
    window.addEventListener(CACHE_CHANGED_EVENT, loadProp);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadProp);
  }, []);

  // Eingehende geteilte Dateien aus Android automatisch in Belege öffnen
  useEffect(() => {
    if (pendingSharedFile) {
      navigate('/belege?shared=1');
    }
  }, [pendingSharedFile, navigate]);

  const queueTotal = pendingCount + failedCount;

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900">
      <header className="safe-top sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">
              {propertyName}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                <CloudOff className="h-3 w-3" />
                Offline
              </span>
            )}

            {queueTotal > 0 && (
              <button
                type="button"
                onClick={() => navigate('/einstellungen')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-xs font-semibold ${
                  failedCount > 0
                    ? 'border-rose-300 bg-rose-50 text-rose-800'
                    : 'border-amber-300 bg-amber-50 text-amber-800'
                }`}
                aria-label="Synchronisations-Warteschlange öffnen"
              >
                {queueTotal} offen
              </button>
            )}

            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={isSyncing}
              aria-label="Jetzt synchronisieren"
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 active:bg-slate-200 disabled:opacity-60"
            >
              <RefreshCw className={`h-4.5 w-4.5 ${isSyncing ? 'animate-spin text-emerald-700' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => navigate('/einstellungen')}
              aria-label="Einstellungen"
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 active:bg-slate-200"
            >
              <Settings className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>
      </header>

      {otaState.availableUpdate &&
        (!otaState.bannerDismissed || otaState.status === 'downloading') && (
          <div className="mx-auto w-full max-w-lg px-4 pt-3">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-950">
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  App-Update verfügbar ({otaState.availableUpdate.version})
                </p>
                <p className="text-[11px] text-emerald-800">
                  {otaState.status === 'downloading'
                    ? 'Lade Update herunter und starte neu…'
                    : `${(otaState.availableUpdate.sizeBytes / 1024).toFixed(0)} KB · Direkte Installation ohne APK`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={otaState.status === 'downloading'}
                  onClick={() => void installOtaUpdate()}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {otaState.status === 'downloading' ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Aktualisieren
                </button>
                {otaState.status !== 'downloading' && (
                  <button
                    type="button"
                    onClick={dismissOtaBanner}
                    aria-label="Update-Hinweis ausblenden"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

      <main className="pb-nav mx-auto w-full max-w-lg px-4 pt-4">
        <Outlet />
      </main>

      <ToastHost />

      <nav
        aria-label="Hauptnavigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'text-emerald-700'
                      : 'text-slate-500 hover:text-slate-800'
                  }`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="truncate">{tab.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
