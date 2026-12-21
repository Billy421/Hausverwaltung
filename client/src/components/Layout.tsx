import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  BookUser,
  Building2,
  Calculator,
  DoorOpen,
  FileSpreadsheet,
  FileText,
  Gauge,
  HelpCircle,
  Home,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Moon,
  Receipt,
  Shield,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../lib/api';
import { useTheme } from '../lib/theme';
import { HelpDrawer } from './help/HelpDrawer';

const PRIMARY_NAV = [
  { to: '/', label: 'Übersicht', icon: LayoutDashboard, end: true },
  { to: '/einheiten', label: 'Einheiten', icon: DoorOpen, end: false },
  { to: '/mieter', label: 'Mieter', icon: Users, end: false },
  { to: '/kontakte', label: 'Kontakte', icon: BookUser, end: false },
  { to: '/vertraege', label: 'Mietverträge', icon: FileText, end: false },
  { to: '/zahlungen', label: 'Zahlungen & Mahnwesen', icon: Receipt, end: false },
  { to: '/ausgaben', label: 'Ausgaben & Belege', icon: FileSpreadsheet, end: false },
  { to: '/zaehler', label: 'Zähler & Ablesungen', icon: Gauge, end: false },
  { to: '/nebenkosten', label: 'Nebenkostenabrechnung', icon: Calculator, end: false },
  { to: '/instandhaltung', label: 'Instandhaltung & Termine', icon: Wrench, end: false },
  { to: '/schreiben', label: 'Schreiben & Protokolle', icon: Mail, end: false },
  { to: '/steuer', label: 'Steuer & Reporting', icon: Landmark, end: false },
  { to: '/einstellungen', label: 'Backup & Sicherheit', icon: Shield, end: false },
  { to: '/objekt', label: 'Objektdaten', icon: Building2, end: false },
];

export function Layout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpDrawerOpen, setHelpDrawerOpen] = useState(false);
  const queryClient = useQueryClient();
  const { preference, systemTheme, resolvedTheme, toggleQuickTheme } = useTheme();

  const quickThemeAriaLabel =
    resolvedTheme === 'dark' ? 'Zum hellen Design wechseln' : 'Zum dunklen Design wechseln';
  const quickThemeStatusText =
    preference === 'system'
      ? `System – ${systemTheme === 'dark' ? 'dunkel' : 'hell'}`
      : preference === 'dark'
        ? 'Dunkel'
        : 'Hell';
  const quickThemeTitle = `Farbschema wechseln (aktuell: ${quickThemeStatusText})`;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        setHelpDrawerOpen((prev) => !prev);
        return;
      }

      if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(target?.isContentEditable);
        if (!isEditable) {
          event.preventDefault();
          setHelpDrawerOpen((prev) => !prev);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const { data: property } = useQuery({
    queryKey: ['property'],
    queryFn: api.getProperty,
  });

  const { data: authStatus } = useQuery({
    queryKey: ['auth-status'],
    queryFn: api.getAuthStatus,
  });

  const logoutMutation = useMutation({
    mutationFn: api.logout,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-white">
          <Home className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {property?.name ?? 'Hausverwaltung'}
          </p>
          <p className="truncate text-xs text-slate-500">
            {property?.city ? `${property.street ?? ''} · ${property.city}` : 'Mietshaus-Verwaltung'}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <div>
          <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Verwaltung
          </p>
          <ul className="mt-2 space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
        <div>
          <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Hilfe
          </p>
          <ul className="mt-2 space-y-1">
            <li>
              <NavLink
                to="/hilfe"
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <BookOpen className="h-4 w-4 shrink-0" />
                <span>Online-Hilfe</span>
              </NavLink>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHelpDrawerOpen(true);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <span className="flex items-center gap-3">
                  <HelpCircle className="h-4 w-4 shrink-0" />
                  <span>Hilfe zu dieser Seite</span>
                </span>
                <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                  F1
                </kbd>
              </button>
            </li>
          </ul>
        </div>
      </nav>

      <div className="border-t border-slate-200 px-5 py-3">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
          <span className="truncate">Phase 6 · Steuer, Reporting & Backup</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label={quickThemeAriaLabel}
              title={quickThemeTitle}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <span className="inline-flex items-center gap-1 dark:hidden">
                <Moon className="h-3.5 w-3.5" />
                <span>Dunkel</span>
              </span>
              <span className="hidden items-center gap-1 dark:inline-flex">
                <Sun className="h-3.5 w-3.5" />
                <span>Hell</span>
              </span>
            </button>
            {authStatus?.enabled && authStatus?.authenticated && (
              <button
                type="button"
                onClick={() => logoutMutation.mutate()}
                title="Abmelden"
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Abmelden</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-stone-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/45 dark:bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              aria-label="Menü schließen"
            >
              <X className="h-5 w-5" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-white">
              <Home className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold text-slate-900">
              {property?.name ?? 'Hausverwaltung'}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleQuickTheme}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label={quickThemeAriaLabel}
              title={quickThemeTitle}
            >
              <Moon className="h-5 w-5 dark:hidden" />
              <Sun className="hidden h-5 w-5 dark:block" />
            </button>
            <button
              type="button"
              onClick={() => setHelpDrawerOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Kontexthilfe öffnen"
              title="Hilfe zu dieser Seite (F1)"
            >
              <HelpCircle className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Menü öffnen"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      <HelpDrawer open={helpDrawerOpen} onClose={() => setHelpDrawerOpen(false)} />
    </div>
  );
}
