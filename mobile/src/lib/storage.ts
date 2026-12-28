import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export type ThemePreference = 'system' | 'light' | 'dark';

const KEYS = {
  serverUrl: 'hv_mobile_server_url',
  authToken: 'hv_mobile_auth_token',
  theme: 'hv_mobile_theme',
  readerName: 'hv_mobile_reader_name',
} as const;

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

async function readItem(key: string): Promise<string | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { value } = await Preferences.get({ key });
      return value ?? null;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

async function writeItem(key: string, value: string | null): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      if (value === null || value === '') {
        await Preferences.remove({ key });
      } else {
        await Preferences.set({ key, value });
      }
      return;
    }
  } catch {
    // Fallback to localStorage
  }
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null || value === '') {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage errors
  }
}

export const storage = {
  getServerUrl: async (): Promise<string> => {
    const raw = await readItem(KEYS.serverUrl);
    return raw ? normalizeServerUrl(raw) : '';
  },
  setServerUrl: async (url: string): Promise<string> => {
    const normalized = normalizeServerUrl(url);
    await writeItem(KEYS.serverUrl, normalized || null);
    return normalized;
  },
  getAuthToken: async (): Promise<string | null> => {
    const raw = await readItem(KEYS.authToken);
    return raw && raw.trim() ? raw.trim() : null;
  },
  setAuthToken: async (token: string | null): Promise<void> => {
    await writeItem(KEYS.authToken, token && token.trim() ? token.trim() : null);
  },
  getThemePreference: async (): Promise<ThemePreference> => {
    const raw = await readItem(KEYS.theme);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
    return 'system';
  },
  setThemePreference: async (pref: ThemePreference): Promise<void> => {
    await writeItem(KEYS.theme, pref);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(KEYS.theme, pref);
      }
    } catch {
      // ignore
    }
  },
  getDefaultReaderName: async (): Promise<string> => {
    return (await readItem(KEYS.readerName)) ?? '';
  },
  setDefaultReaderName: async (name: string): Promise<void> => {
    await writeItem(KEYS.readerName, name.trim() || null);
  },
};
