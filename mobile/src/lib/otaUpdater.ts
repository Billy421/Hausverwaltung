import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import type { MobileOtaManifest } from '@hausverwaltung/shared';
import { buildApiUrl, mobileApi } from './api';

export const CURRENT_BUNDLE_VERSION =
  typeof __HV_MOBILE_BUNDLE_VERSION__ !== 'undefined' ? __HV_MOBILE_BUNDLE_VERSION__ : 'dev';

export type OtaStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'downloading'
  | 'unavailable'
  | 'error';

export interface OtaBundleInfo {
  nativeVersion: string;
  activeBundleId: string;
  isOtaBundle: boolean;
}

export interface OtaState {
  status: OtaStatus;
  currentVersion: string;
  nativeVersion: string;
  activeBundleId: string;
  isOtaBundle: boolean;
  availableUpdate: MobileOtaManifest | null;
  lastCheckedAt: string | null;
  error: string | null;
  bannerDismissed: boolean;
}

export function createInitialOtaState(): OtaState {
  return {
    status: 'idle',
    currentVersion: CURRENT_BUNDLE_VERSION,
    nativeVersion: '',
    activeBundleId: 'builtin',
    isOtaBundle: false,
    availableUpdate: null,
    lastCheckedAt: null,
    error: null,
    bannerDismissed: false,
  };
}

export async function notifyOtaAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Never block app startup if updater plugin fails to acknowledge
  }
}

export async function getOtaBundleInfo(): Promise<OtaBundleInfo> {
  if (!Capacitor.isNativePlatform()) {
    return {
      nativeVersion: '',
      activeBundleId: 'builtin',
      isOtaBundle: false,
    };
  }
  try {
    const info = await CapacitorUpdater.current();
    const activeId = info.bundle?.id || 'builtin';
    return {
      nativeVersion: info.native || '',
      activeBundleId: activeId,
      isOtaBundle: activeId !== 'builtin',
    };
  } catch {
    return {
      nativeVersion: '',
      activeBundleId: 'builtin',
      isOtaBundle: false,
    };
  }
}

export interface OtaCheckResult {
  updateAvailable: boolean;
  manifest: MobileOtaManifest;
}

export async function checkForOtaUpdate(serverUrl?: string): Promise<OtaCheckResult> {
  const manifest = await mobileApi.getMobileOtaManifest(serverUrl || undefined);
  const updateAvailable =
    Boolean(manifest.available) &&
    Boolean(manifest.version) &&
    manifest.version !== CURRENT_BUNDLE_VERSION;

  return { updateAvailable, manifest };
}

export async function downloadAndApplyOtaUpdate(
  serverUrl: string,
  manifest: MobileOtaManifest
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Live-Updates können nur in der installierten Android-App angewendet werden.');
  }
  const downloadPath = manifest.downloadPath || '/api/mobile/ota/bundle.zip';
  const url = buildApiUrl(serverUrl, downloadPath);
  const checksum = manifest.sha256.trim().toLowerCase();

  const bundle = await CapacitorUpdater.download({
    url,
    version: manifest.version,
    checksum,
  });

  if (!bundle?.id) {
    throw new Error('Das heruntergeladene Update-Paket konnte nicht verarbeitet werden.');
  }

  // Best-effort cleanup of older cached bundles before switching
  try {
    const listResult = await CapacitorUpdater.list();
    for (const item of listResult.bundles) {
      if (item.id && item.id !== 'builtin' && item.id !== bundle.id) {
        try {
          await CapacitorUpdater.delete({ id: item.id });
        } catch {
          // Ignore cleanup errors for individual bundles
        }
      }
    }
  } catch {
    // Ignore cleanup errors
  }

  await CapacitorUpdater.set({ id: bundle.id });
}

export async function resetOtaToBuiltin(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await CapacitorUpdater.reset({ toLastSuccessful: false });
}
