import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => true),
  notifyAppReady: vi.fn(async () => ({ bundle: { id: 'builtin', version: '0.1.0' } })),
  current: vi.fn(async () => ({
    bundle: { id: 'ota-1', version: '0.1.0-ota1', downloaded: '', checksum: '', status: 'success' },
    native: '0.1.5',
  })),
  download: vi.fn(async () => ({
    id: 'new-bundle-id',
    version: '0.1.0-new123456789',
    downloaded: '',
    checksum: '',
    status: 'pending',
  })),
  list: vi.fn(async () => ({
    bundles: [
      { id: 'builtin', version: 'builtin', downloaded: '', checksum: '', status: 'success' },
      { id: 'old-bundle-id', version: '0.1.0-old', downloaded: '', checksum: '', status: 'success' },
      { id: 'new-bundle-id', version: '0.1.0-new123456789', downloaded: '', checksum: '', status: 'pending' },
    ],
  })),
  deleteBundle: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  reset: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: mocks.isNativePlatform,
  },
}));

vi.mock('@capgo/capacitor-updater', () => ({
  CapacitorUpdater: {
    notifyAppReady: mocks.notifyAppReady,
    current: mocks.current,
    download: mocks.download,
    list: mocks.list,
    delete: mocks.deleteBundle,
    set: mocks.set,
    reset: mocks.reset,
  },
}));

import { mobileApi } from '../src/lib/api';
import {
  checkForOtaUpdate,
  CURRENT_BUNDLE_VERSION,
  downloadAndApplyOtaUpdate,
  getOtaBundleInfo,
  notifyOtaAppReady,
  resetOtaToBuiltin,
} from '../src/lib/otaUpdater';

describe('otaUpdater', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.notifyAppReady.mockClear();
    mocks.current.mockClear();
    mocks.download.mockClear();
    mocks.list.mockClear();
    mocks.deleteBundle.mockClear();
    mocks.set.mockClear();
    mocks.reset.mockClear();
  });

  it('calls notifyAppReady on native platforms', async () => {
    await notifyOtaAppReady();
    expect(mocks.notifyAppReady).toHaveBeenCalledTimes(1);

    mocks.notifyAppReady.mockClear();
    mocks.isNativePlatform.mockReturnValue(false);
    await notifyOtaAppReady();
    expect(mocks.notifyAppReady).not.toHaveBeenCalled();
  });

  it('reports bundle info from CapacitorUpdater.current()', async () => {
    const info = await getOtaBundleInfo();
    expect(info).toEqual({
      nativeVersion: '0.1.5',
      activeBundleId: 'ota-1',
      isOtaBundle: true,
    });
  });

  it('detects whether an update is available based on manifest version', async () => {
    vi.spyOn(mobileApi, 'getMobileOtaManifest').mockResolvedValueOnce({
      available: false,
      version: '',
      sha256: '',
      sizeBytes: 0,
      builtAt: '',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });
    expect((await checkForOtaUpdate('http://192.168.1.10:3000')).updateAvailable).toBe(false);

    vi.spyOn(mobileApi, 'getMobileOtaManifest').mockResolvedValueOnce({
      available: true,
      version: CURRENT_BUNDLE_VERSION,
      sha256: 'a'.repeat(64),
      sizeBytes: 1024,
      builtAt: '2026-12-28T18:00:00.000Z',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });
    expect((await checkForOtaUpdate('http://192.168.1.10:3000')).updateAvailable).toBe(false);

    vi.spyOn(mobileApi, 'getMobileOtaManifest').mockResolvedValueOnce({
      available: true,
      version: '0.1.0-new123456789',
      sha256: 'b'.repeat(64),
      sizeBytes: 2048,
      builtAt: '2026-12-28T18:00:00.000Z',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });
    const result = await checkForOtaUpdate('http://192.168.1.10:3000');
    expect(result.updateAvailable).toBe(true);
    expect(result.manifest.version).toBe('0.1.0-new123456789');
  });

  it('downloads with lowercase sha256 checksum, cleans old bundles, and calls set()', async () => {
    const upperSha = 'AB'.repeat(32);
    await downloadAndApplyOtaUpdate('http://192.168.1.10:3000/', {
      available: true,
      version: '0.1.0-new123456789',
      sha256: upperSha,
      sizeBytes: 2048,
      builtAt: '2026-12-28T18:00:00.000Z',
      downloadPath: '/api/mobile/ota/bundle.zip',
    });

    expect(mocks.download).toHaveBeenCalledWith({
      url: 'http://192.168.1.10:3000/api/mobile/ota/bundle.zip',
      version: '0.1.0-new123456789',
      checksum: upperSha.toLowerCase(),
    });
    expect(mocks.deleteBundle).toHaveBeenCalledTimes(1);
    expect(mocks.deleteBundle).toHaveBeenCalledWith({ id: 'old-bundle-id' });
    expect(mocks.set).toHaveBeenCalledWith({ id: 'new-bundle-id' });
  });

  it('resets to builtin bundle on native platforms', async () => {
    await resetOtaToBuiltin();
    expect(mocks.reset).toHaveBeenCalledWith({ toLastSuccessful: false });
  });
});
