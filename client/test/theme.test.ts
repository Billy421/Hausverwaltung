import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  setThemePreference,
  syncThemeFromEnvironment,
  THEME_STORAGE_KEY,
  toggleQuickTheme,
  useTheme,
} from '../src/lib/theme';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function createMatchMediaMock(initialDark: boolean) {
  let matches = initialDark;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql = {
    media: '(prefers-color-scheme: dark)',
    get matches() {
      return matches;
    },
    onchange: null,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.add(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.delete(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    addListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeListener: vi.fn((listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;

  const setDark = (nextDark: boolean) => {
    matches = nextDark;
    const event = { matches: nextDark, media: mql.media } as MediaQueryListEvent;
    for (const listener of listeners) {
      listener(event);
    }
  };

  return { mql, setDark };
}

function getColorSchemeMeta(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
}

describe('theme management', () => {
  let mediaMock: ReturnType<typeof createMatchMediaMock>;
  let storageMock: Storage;

  beforeEach(() => {
    storageMock = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: storageMock,
    });

    document.head.querySelectorAll('meta[name="color-scheme"]').forEach((el) => el.remove());
    const meta = document.createElement('meta');
    meta.name = 'color-scheme';
    meta.content = 'light dark';
    document.head.appendChild(meta);

    mediaMock = createMatchMediaMock(false);
    vi.stubGlobal('matchMedia', vi.fn(() => mediaMock.mql));
    syncThemeFromEnvironment();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    storageMock.clear();
  });

  it('defaults to system preference with light dark meta and no stored value', () => {
    const { result } = renderHook(() => useTheme());

    expect(result.current.preference).toBe('system');
    expect(result.current.systemTheme).toBe('light');
    expect(result.current.resolvedTheme).toBe('light');
    expect(getColorSchemeMeta()?.content).toBe('light dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('follows OS scheme when preference is system', () => {
    const { result } = renderHook(() => useTheme());

    act(() => {
      mediaMock.setDark(true);
    });

    expect(result.current.preference).toBe('system');
    expect(result.current.systemTheme).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('light dark');
  });

  it('persists explicit dark/light preferences and clears storage on system', () => {
    const { result } = renderHook(() => useTheme());

    act(() => {
      setThemePreference('dark');
    });
    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    act(() => {
      setThemePreference('light');
    });
    expect(result.current.preference).toBe('light');
    expect(result.current.resolvedTheme).toBe('light');
    expect(getColorSchemeMeta()?.content).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    act(() => {
      setThemePreference('system');
    });
    expect(result.current.preference).toBe('system');
    expect(getColorSchemeMeta()?.content).toBe('light dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('handles quick toggle divergence and preserves stored override across OS changes', () => {
    const { result } = renderHook(() => useTheme());

    // 1. OS is light -> toggle switches to dark and stores it
    act(() => {
      toggleQuickTheme();
    });
    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');

    // 2. OS switches to dark -> stored override MUST be preserved
    act(() => {
      mediaMock.setDark(true);
    });
    expect(result.current.preference).toBe('dark');
    expect(result.current.systemTheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');

    // 3. OS switches back to light -> stored dark override stays active
    act(() => {
      mediaMock.setDark(false);
    });
    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');

    // 4. Toggle again -> target (light) matches OS (light) -> revert to system & remove storage key
    act(() => {
      toggleQuickTheme();
    });
    expect(result.current.preference).toBe('system');
    expect(result.current.resolvedTheme).toBe('light');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(getColorSchemeMeta()?.content).toBe('light dark');
  });

  it('syncs theme across tabs via storage event', () => {
    const { result } = renderHook(() => useTheme());

    act(() => {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: THEME_STORAGE_KEY,
          newValue: 'dark',
        })
      );
    });

    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');

    act(() => {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: THEME_STORAGE_KEY,
          newValue: null,
        })
      );
    });

    expect(result.current.preference).toBe('system');
    expect(getColorSchemeMeta()?.content).toBe('light dark');
  });

  it('still updates meta and state when localStorage throws', () => {
    const { result } = renderHook(() => useTheme());
    storageMock.setItem = vi.fn(() => {
      throw new Error('SecurityError');
    });
    storageMock.removeItem = vi.fn(() => {
      throw new Error('SecurityError');
    });

    act(() => {
      setThemePreference('dark');
    });

    expect(result.current.preference).toBe('dark');
    expect(result.current.resolvedTheme).toBe('dark');
    expect(getColorSchemeMeta()?.content).toBe('dark');

    act(() => {
      setThemePreference('system');
    });

    expect(result.current.preference).toBe('system');
    expect(getColorSchemeMeta()?.content).toBe('light dark');
  });
});
