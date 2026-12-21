import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'color-scheme';

export interface ThemeSnapshot {
  preference: ThemePreference;
  systemTheme: ResolvedTheme;
  resolvedTheme: ResolvedTheme;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let initialized = false;
let currentMediaQuery: MediaQueryList | null = null;
let storageListenerAttached = false;

function readStoredPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // localStorage may be blocked or unavailable
  }
  return 'system';
}

function readSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function computeResolved(preference: ThemePreference, systemTheme: ResolvedTheme): ResolvedTheme {
  return preference === 'system' ? systemTheme : preference;
}

function syncColorSchemeMeta(preference: ThemePreference): void {
  if (typeof document === 'undefined') return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  meta.content = preference === 'system' ? 'light dark' : preference;
}

let preference: ThemePreference = 'system';
let systemTheme: ResolvedTheme = 'light';
let snapshot: ThemeSnapshot = {
  preference,
  systemTheme,
  resolvedTheme: computeResolved(preference, systemTheme),
};

function updateSnapshot(nextPreference: ThemePreference, nextSystemTheme: ResolvedTheme): void {
  const nextResolved = computeResolved(nextPreference, nextSystemTheme);
  if (
    snapshot.preference === nextPreference &&
    snapshot.systemTheme === nextSystemTheme &&
    snapshot.resolvedTheme === nextResolved
  ) {
    return;
  }
  preference = nextPreference;
  systemTheme = nextSystemTheme;
  snapshot = {
    preference: nextPreference,
    systemTheme: nextSystemTheme,
    resolvedTheme: nextResolved,
  };
  for (const listener of listeners) {
    listener();
  }
}

function handleMediaChange(event: MediaQueryListEvent): void {
  const nextSystem: ResolvedTheme = event.matches ? 'dark' : 'light';
  // Never clear or overwrite a stored user preference when the OS scheme changes
  updateSnapshot(preference, nextSystem);
}

function handleStorageChange(event: StorageEvent): void {
  if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
  const nextPreference = readStoredPreference();
  syncColorSchemeMeta(nextPreference);
  updateSnapshot(nextPreference, systemTheme);
}

function detachMediaListener(): void {
  if (!currentMediaQuery) return;
  if (typeof currentMediaQuery.removeEventListener === 'function') {
    currentMediaQuery.removeEventListener('change', handleMediaChange);
  } else if (typeof currentMediaQuery.removeListener === 'function') {
    currentMediaQuery.removeListener(handleMediaChange);
  }
  currentMediaQuery = null;
}

function attachMediaListener(): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  if (mql === currentMediaQuery) return;
  detachMediaListener();
  currentMediaQuery = mql;
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handleMediaChange);
  } else if (typeof mql.addListener === 'function') {
    mql.addListener(handleMediaChange);
  }
}

function ensureInitialized(): void {
  if (typeof window === 'undefined') return;
  if (!initialized) {
    initialized = true;
    preference = readStoredPreference();
    systemTheme = readSystemTheme();
    snapshot = {
      preference,
      systemTheme,
      resolvedTheme: computeResolved(preference, systemTheme),
    };
    syncColorSchemeMeta(preference);
  }
  attachMediaListener();
  if (!storageListenerAttached) {
    window.addEventListener('storage', handleStorageChange);
    storageListenerAttached = true;
  }
}

export function syncThemeFromEnvironment(): void {
  if (typeof window === 'undefined') return;
  initialized = true;
  const nextPreference = readStoredPreference();
  const nextSystem = readSystemTheme();
  attachMediaListener();
  if (!storageListenerAttached) {
    window.addEventListener('storage', handleStorageChange);
    storageListenerAttached = true;
  }
  syncColorSchemeMeta(nextPreference);
  updateSnapshot(nextPreference, nextSystem);
}

export function setThemePreference(nextPreference: ThemePreference): void {
  ensureInitialized();
  syncColorSchemeMeta(nextPreference);
  updateSnapshot(nextPreference, systemTheme);
  if (typeof window === 'undefined') return;
  try {
    if (nextPreference === 'system') {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextPreference);
    }
  } catch {
    // Theme still applies in memory and on <meta> even when storage is blocked
  }
}

export function toggleQuickTheme(): void {
  ensureInitialized();
  const target: ResolvedTheme = snapshot.resolvedTheme === 'dark' ? 'light' : 'dark';
  setThemePreference(target === snapshot.systemTheme ? 'system' : target);
}

function subscribe(listener: Listener): () => void {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ThemeSnapshot {
  ensureInitialized();
  return snapshot;
}

const SERVER_SNAPSHOT: ThemeSnapshot = {
  preference: 'system',
  systemTheme: 'light',
  resolvedTheme: 'light',
};

export function useTheme() {
  const current = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
  return {
    ...current,
    setPreference: setThemePreference,
    toggleQuickTheme,
  };
}
