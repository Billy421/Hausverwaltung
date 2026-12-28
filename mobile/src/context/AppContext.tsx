import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { mobileApi, UNAUTHORIZED_EVENT } from '../lib/api';
import {
  CACHE_CHANGED_EVENT,
  getLastSyncTimestamp,
  listQueueItems,
  QUEUE_CHANGED_EVENT,
  type OfflineQueueItem,
} from '../lib/offlineDb';
import {
  clearPendingSharedFile,
  getPendingSharedFile,
  subscribeSharedFiles,
  type SharedFilePayload,
} from '../lib/shareIntent';
import { storage, type ThemePreference } from '../lib/storage';
import { processSyncQueue, syncReadCache } from '../lib/syncEngine';
import { applyTheme, subscribeSystemThemeChange } from '../lib/theme';

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'success' | 'info' | 'warning' | 'error';
}

interface AppContextValue {
  initialized: boolean;
  serverUrl: string;
  isConfigured: boolean;
  isOnline: boolean;
  authEnabled: boolean;
  isAuthenticated: boolean;
  authRequiredForSync: boolean;
  isSyncing: boolean;
  queueItems: OfflineQueueItem[];
  pendingCount: number;
  failedCount: number;
  lastSyncAt: string | null;
  themePreference: ThemePreference;
  pendingSharedFile: SharedFilePayload | null;
  toasts: ToastMessage[];
  showToast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;
  configureServer: (url: string) => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
  completeLogin: (password: string) => Promise<void>;
  logoutDevice: () => Promise<void>;
  syncNow: (options?: { silent?: boolean }) => Promise<void>;
  refreshQueue: () => Promise<void>;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  consumePendingSharedFile: () => SharedFilePayload | null;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [initialized, setInitialized] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authEnabled, setAuthEnabled] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [authRequiredForSync, setAuthRequiredForSync] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [queueItems, setQueueItems] = useState<OfflineQueueItem[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [themePreference, setThemePrefState] = useState<ThemePreference>('system');
  const [pendingSharedFile, setPendingSharedFile] = useState<SharedFilePayload | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isDevRelativeMode = !Capacitor.isNativePlatform() && import.meta.env.DEV;
  const isConfigured = Boolean(serverUrl) || isDevRelativeMode;

  const isSyncingRef = useRef(false);
  const pendingSharedRef = useRef<SharedFilePayload | null>(null);

  const showToast = useCallback((text: string, kind: ToastMessage['kind'] = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      const items = await listQueueItems();
      setQueueItems(items);
    } catch {
      // ignore IndexedDB read failure on uninitialized test env
    }
  }, []);

  const refreshLastSync = useCallback(async () => {
    try {
      setLastSyncAt(await getLastSyncTimestamp());
    } catch {
      // ignore
    }
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    if (!isConfigured) return;
    try {
      const status = await mobileApi.getAuthStatus();
      setAuthEnabled(status.enabled);
      setIsAuthenticated(status.authenticated);
      if (status.authenticated) {
        setAuthRequiredForSync(false);
      }
    } catch {
      // Offline: letzten bekannten Zustand nicht blockierend überschreiben
    }
  }, [isConfigured]);

  const syncNow = useCallback(
    async (options?: { silent?: boolean }) => {
      if (isSyncingRef.current || !isConfigured) return;
      isSyncingRef.current = true;
      setIsSyncing(true);

      try {
        const queueRes = await processSyncQueue();
        if (queueRes.authRequired) {
          setAuthRequiredForSync(true);
          setIsAuthenticated(false);
          if (!options?.silent) {
            showToast('Anmeldung erforderlich – Warteschlange bleibt gespeichert.', 'warning');
          }
          return;
        }

        const cacheRes = await syncReadCache();
        if (cacheRes.authRequired) {
          setAuthRequiredForSync(true);
          setIsAuthenticated(false);
          if (!options?.silent) {
            showToast('Bitte melden Sie sich erneut an.', 'warning');
          }
          return;
        }

        await refreshQueue();
        await refreshLastSync();

        if (!options?.silent) {
          if (queueRes.failed > 0) {
            showToast(
              `${queueRes.succeeded} übertragen, ${queueRes.failed} fehlerhaft (siehe Einstellungen).`,
              'warning'
            );
          } else if (queueRes.succeeded > 0) {
            showToast(`${queueRes.succeeded} Einträge synchronisiert.`, 'success');
          } else if (cacheRes.succeeded > 0) {
            showToast('Daten aktualisiert.', 'success');
          } else {
            showToast('Server aktuell nicht erreichbar.', 'warning');
          }
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [isConfigured, refreshLastSync, refreshQueue, showToast]
  );

  // Initialisierung
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const [savedUrl, savedTheme] = await Promise.all([
        storage.getServerUrl(),
        storage.getThemePreference(),
      ]);
      if (!active) return;

      setServerUrl(savedUrl);
      setThemePrefState(savedTheme);
      applyTheme(savedTheme);

      await Promise.all([refreshQueue(), refreshLastSync()]);

      if (savedUrl || isDevRelativeMode) {
        try {
          const status = await mobileApi.getAuthStatus(savedUrl || undefined);
          if (active) {
            setAuthEnabled(status.enabled);
            setIsAuthenticated(status.authenticated);
          }
        } catch {
          // Offline-Start erlauben, falls bereits Cache existiert
        }
      }

      const shared = await getPendingSharedFile();
      if (shared && active) {
        pendingSharedRef.current = shared;
        setPendingSharedFile(shared);
      }

      if (active) {
        setInitialized(true);
      }
    }

    void bootstrap();

    return () => {
      active = false;
    };
  }, [isDevRelativeMode, refreshLastSync, refreshQueue]);

  // Automatische Synchronisation nach Initialisierung wenn online + authentifiziert
  useEffect(() => {
    if (!initialized || !isConfigured || !isOnline || !isAuthenticated) return;
    void syncNow({ silent: true });
  }, [initialized, isConfigured, isOnline, isAuthenticated, syncNow]);

  // Netzwerk-, App-Foreground- und Event-Listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onUnauthorized = () => {
      setIsAuthenticated(false);
      setAuthRequiredForSync(true);
    };
    const onQueueChanged = () => {
      void refreshQueue();
    };
    const onCacheChanged = () => {
      void refreshLastSync();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    window.addEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
    window.addEventListener(CACHE_CHANGED_EVENT, onCacheChanged);

    let cleanupNetwork: (() => void) | null = null;
    let cleanupApp: (() => void) | null = null;
    let cleanupShare: (() => void) | null = null;

    if (Capacitor.isNativePlatform()) {
      void Network.getStatus()
        .then((status) => setIsOnline(status.connected))
        .catch(() => undefined);

      void Network.addListener('networkStatusChange', (status) => {
        setIsOnline(status.connected);
      }).then((handle) => {
        cleanupNetwork = () => {
          void handle.remove();
        };
      });

      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && isConfigured && isAuthenticated) {
          void syncNow({ silent: true });
        }
      }).then((handle) => {
        cleanupApp = () => {
          void handle.remove();
        };
      });

      void subscribeSharedFiles((file) => {
        pendingSharedRef.current = file;
        setPendingSharedFile(file);
      }).then((unsub) => {
        cleanupShare = unsub;
      });
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
      window.removeEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
      window.removeEventListener(CACHE_CHANGED_EVENT, onCacheChanged);
      cleanupNetwork?.();
      cleanupApp?.();
      cleanupShare?.();
    };
  }, [isAuthenticated, isConfigured, refreshLastSync, refreshQueue, syncNow]);

  const configureServer = useCallback(
    async (url: string) => {
      const normalized = await storage.setServerUrl(url);
      setServerUrl(normalized);
      const status = await mobileApi.getAuthStatus(normalized);
      setAuthEnabled(status.enabled);
      setIsAuthenticated(status.authenticated);
      setAuthRequiredForSync(false);
    },
    []
  );

  const completeLogin = useCallback(
    async (password: string) => {
      await mobileApi.login(password);
      setAuthEnabled(true);
      setIsAuthenticated(true);
      setAuthRequiredForSync(false);
      void syncNow({ silent: true });
    },
    [syncNow]
  );

  const logoutDevice = useCallback(async () => {
    await mobileApi.logoutDevice();
    await refreshAuthStatus();
    if (authEnabled) {
      setIsAuthenticated(false);
    }
    showToast('Auf diesem Gerät abgemeldet.', 'info');
  }, [authEnabled, refreshAuthStatus, showToast]);

  const setThemePreference = useCallback(async (pref: ThemePreference) => {
    setThemePrefState(pref);
    applyTheme(pref);
    await storage.setThemePreference(pref);
  }, []);

  useEffect(() => {
    if (themePreference !== 'system') return;
    return subscribeSystemThemeChange(() => {
      applyTheme('system');
    });
  }, [themePreference]);

  const consumePendingSharedFile = useCallback((): SharedFilePayload | null => {
    const file = pendingSharedRef.current;
    pendingSharedRef.current = null;
    setPendingSharedFile(null);
    void clearPendingSharedFile();
    return file;
  }, []);

  const pendingCount = useMemo(
    () => queueItems.filter((i) => i.status === 'pending' || i.status === 'syncing').length,
    [queueItems]
  );
  const failedCount = useMemo(
    () => queueItems.filter((i) => i.status === 'failed').length,
    [queueItems]
  );

  const value = useMemo<AppContextValue>(
    () => ({
      initialized,
      serverUrl,
      isConfigured,
      isOnline,
      authEnabled,
      isAuthenticated,
      authRequiredForSync,
      isSyncing,
      queueItems,
      pendingCount,
      failedCount,
      lastSyncAt,
      themePreference,
      pendingSharedFile,
      toasts,
      showToast,
      dismissToast,
      configureServer,
      refreshAuthStatus,
      completeLogin,
      logoutDevice,
      syncNow,
      refreshQueue,
      setThemePreference,
      consumePendingSharedFile,
    }),
    [
      initialized,
      serverUrl,
      isConfigured,
      isOnline,
      authEnabled,
      isAuthenticated,
      authRequiredForSync,
      isSyncing,
      queueItems,
      pendingCount,
      failedCount,
      lastSyncAt,
      themePreference,
      pendingSharedFile,
      toasts,
      showToast,
      dismissToast,
      configureServer,
      refreshAuthStatus,
      completeLogin,
      logoutDevice,
      syncNow,
      refreshQueue,
      setThemePreference,
      consumePendingSharedFile,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp muss innerhalb von AppProvider verwendet werden.');
  }
  return ctx;
}
