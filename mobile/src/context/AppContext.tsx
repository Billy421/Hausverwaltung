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
  checkForOtaUpdate,
  createInitialOtaState,
  downloadAndApplyOtaUpdate,
  getOtaBundleInfo,
  notifyOtaAppReady,
  resetOtaToBuiltin,
  type OtaState,
} from '../lib/otaUpdater';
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
  otaState: OtaState;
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
  checkOtaUpdate: (options?: { silent?: boolean }) => Promise<void>;
  installOtaUpdate: () => Promise<void>;
  resetOtaBundle: () => Promise<void>;
  dismissOtaBanner: () => void;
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
  const [otaState, setOtaState] = useState<OtaState>(() => createInitialOtaState());

  const isDevRelativeMode = !Capacitor.isNativePlatform() && import.meta.env.DEV;
  const isConfigured = Boolean(serverUrl) || isDevRelativeMode;

  const isSyncingRef = useRef(false);
  const isCheckingOtaRef = useRef(false);
  const lastOtaCheckMsRef = useRef(0);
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
      void notifyOtaAppReady();

      const [savedUrl, savedTheme, bundleInfo] = await Promise.all([
        storage.getServerUrl(),
        storage.getThemePreference(),
        getOtaBundleInfo(),
      ]);
      if (!active) return;

      setServerUrl(savedUrl);
      setThemePrefState(savedTheme);
      applyTheme(savedTheme);
      setOtaState((prev) => ({
        ...prev,
        nativeVersion: bundleInfo.nativeVersion,
        activeBundleId: bundleInfo.activeBundleId,
        isOtaBundle: bundleInfo.isOtaBundle,
      }));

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

  const checkOtaUpdate = useCallback(
    async (options?: { silent?: boolean }) => {
      if (isCheckingOtaRef.current || !isConfigured) return;
      if (options?.silent && Date.now() - lastOtaCheckMsRef.current < 5 * 60 * 1000) {
        return;
      }

      isCheckingOtaRef.current = true;
      lastOtaCheckMsRef.current = Date.now();
      setOtaState((prev) => ({
        ...prev,
        status: prev.status === 'downloading' ? prev.status : 'checking',
        error: null,
      }));

      try {
        const result = await checkForOtaUpdate(serverUrl || undefined);
        const checkedAt = new Date().toISOString();

        if (!result.manifest.available) {
          setOtaState((prev) => ({
            ...prev,
            status: 'unavailable',
            availableUpdate: null,
            lastCheckedAt: checkedAt,
            error: null,
          }));
          if (!options?.silent) {
            showToast('Auf dem Server ist noch kein Live-Update-Paket hinterlegt.', 'info');
          }
          return;
        }

        if (result.updateAvailable) {
          setOtaState((prev) => ({
            ...prev,
            status: 'update-available',
            availableUpdate: result.manifest,
            lastCheckedAt: checkedAt,
            error: null,
            bannerDismissed:
              prev.availableUpdate?.version === result.manifest.version && options?.silent
                ? prev.bannerDismissed
                : false,
          }));
          if (!options?.silent) {
            showToast(`App-Update ${result.manifest.version} verfügbar.`, 'info');
          }
        } else {
          setOtaState((prev) => ({
            ...prev,
            status: 'up-to-date',
            availableUpdate: null,
            lastCheckedAt: checkedAt,
            error: null,
          }));
          if (!options?.silent) {
            showToast('Die App ist auf dem neuesten Stand.', 'success');
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Update-Prüfung fehlgeschlagen.';
        setOtaState((prev) => ({
          ...prev,
          status: 'error',
          lastCheckedAt: new Date().toISOString(),
          error: options?.silent ? prev.error : message,
        }));
        if (!options?.silent) {
          showToast(message, 'warning');
        }
      } finally {
        isCheckingOtaRef.current = false;
      }
    },
    [isConfigured, serverUrl, showToast]
  );

  const installOtaUpdate = useCallback(async () => {
    const manifest = otaState.availableUpdate;
    if (!manifest || otaState.status === 'downloading') return;
    if (!Capacitor.isNativePlatform()) {
      showToast('Live-Updates können nur in der Android-App installiert werden.', 'info');
      return;
    }

    setOtaState((prev) => ({ ...prev, status: 'downloading', error: null }));
    try {
      await downloadAndApplyOtaUpdate(serverUrl, manifest);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Update konnte nicht installiert werden.';
      setOtaState((prev) => ({
        ...prev,
        status: 'update-available',
        error: message,
      }));
      showToast(message, 'error');
    }
  }, [otaState.availableUpdate, otaState.status, serverUrl, showToast]);

  const resetOtaBundle = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await resetOtaToBuiltin();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.',
        'error'
      );
    }
  }, [showToast]);

  const dismissOtaBanner = useCallback(() => {
    setOtaState((prev) => ({ ...prev, bannerDismissed: true }));
  }, []);

  // Automatische Synchronisation nach Initialisierung wenn online + authentifiziert
  useEffect(() => {
    if (!initialized || !isConfigured || !isOnline || !isAuthenticated) return;
    void syncNow({ silent: true });
  }, [initialized, isConfigured, isOnline, isAuthenticated, syncNow]);

  // Automatische stille OTA-Prüfung auf nativen Geräten
  useEffect(() => {
    if (!initialized || !isConfigured || !isOnline || !Capacitor.isNativePlatform()) return;
    void checkOtaUpdate({ silent: true });
  }, [initialized, isConfigured, isOnline, checkOtaUpdate]);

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
        if (isActive && isConfigured) {
          if (isAuthenticated) {
            void syncNow({ silent: true });
          }
          void checkOtaUpdate({ silent: true });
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
  }, [checkOtaUpdate, isAuthenticated, isConfigured, refreshLastSync, refreshQueue, syncNow]);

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
      otaState,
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
      checkOtaUpdate,
      installOtaUpdate,
      resetOtaBundle,
      dismissOtaBanner,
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
      otaState,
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
      checkOtaUpdate,
      installOtaUpdate,
      resetOtaBundle,
      dismissOtaBanner,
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
