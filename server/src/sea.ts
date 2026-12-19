import sea from 'node:sea';

/**
 * Returns whether the application is currently running inside a Node.js Single Executable Application (SEA).
 */
export function isSeaRuntime(): boolean {
  try {
    return sea.isSea();
  } catch {
    return false;
  }
}

/**
 * Returns all embedded SEA asset keys, or an empty array outside SEA mode.
 */
export function getSeaAssetKeys(): string[] {
  if (!isSeaRuntime()) {
    return [];
  }
  return sea.getAssetKeys();
}

/**
 * Reads an embedded SEA asset as a UTF-8 string.
 */
export function getSeaAssetText(key: string): string {
  return sea.getAsset(key, 'utf8');
}

/**
 * Reads an embedded SEA asset as a Node.js Buffer.
 */
export function getSeaAssetBuffer(key: string): Buffer {
  return Buffer.from(sea.getRawAsset(key));
}
