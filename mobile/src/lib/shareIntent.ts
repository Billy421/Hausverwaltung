import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface SharedFilePayload {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

interface HvShareIntentPlugin {
  getPendingShare(): Promise<{ file: SharedFilePayload | null }>;
  clearPendingShare(): Promise<void>;
  addListener(
    eventName: 'shareReceived',
    listenerFunc: (file: SharedFilePayload) => void
  ): Promise<PluginListenerHandle>;
}

const HvShareIntent = registerPlugin<HvShareIntentPlugin>('HvShareIntent');

export async function getPendingSharedFile(): Promise<SharedFilePayload | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await HvShareIntent.getPendingShare();
    return res?.file ?? null;
  } catch {
    return null;
  }
}

export async function clearPendingSharedFile(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await HvShareIntent.clearPendingShare();
  } catch {
    // ignore
  }
}

export async function subscribeSharedFiles(
  callback: (file: SharedFilePayload) => void
): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => undefined;
  }
  try {
    const handle = await HvShareIntent.addListener('shareReceived', callback);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => undefined;
  }
}
