import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearCache,
  clearQueue,
  enqueueItem,
  getCache,
  getLastSyncTimestamp,
  listQueueItems,
  removeQueueItem,
  retryQueueItem,
  setCache,
  updateQueueItem,
} from '../src/lib/offlineDb';

describe('offlineDb (IndexedDB Cache & Sync Queue)', () => {
  beforeEach(async () => {
    await clearCache();
    await clearQueue();
  });

  it('stores and reads cached snapshots with timestamp', async () => {
    expect(await getLastSyncTimestamp()).toBeNull();

    await setCache('meters', [
      {
        id: 1,
        propertyId: 1,
        unitId: null,
        unitCode: null,
        unitName: null,
        meterType: 'electricity',
        meterNumber: 'EL-001',
        location: 'Keller',
        measurementUnit: 'kWh',
        installedAt: null,
        deinstalledAt: null,
        calibrationValidUntil: null,
        isActive: true,
        notes: null,
        readingCount: 1,
        latestReading: null,
        previousReading: null,
        lastConsumption: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);

    const cached = await getCache('meters');
    expect(cached?.value).toHaveLength(1);
    expect(cached?.value[0].meterNumber).toBe('EL-001');
    expect(await getLastSyncTimestamp()).toBeTruthy();
  });

  it('enqueues, updates, retries, and removes queue items with attachments', async () => {
    const item = await enqueueItem('Zählerstand Strom #EL-001', {
      type: 'meter_reading',
      meterId: 1,
      meterLabel: 'Strom #EL-001',
      reading: {
        readingDate: '2026-12-28',
        readingValue: 1500.5,
        readingType: 'regular',
      },
      photo: {
        fileName: 'zaehler.jpg',
        mimeType: 'image/jpeg',
        contentBase64: 'YWJjZA==',
        title: 'Zählerfoto',
        documentDate: '2026-12-28',
      },
    });

    let items = await listQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe('pending');
    expect(items[0].payload.type).toBe('meter_reading');

    await updateQueueItem({
      ...item,
      status: 'failed',
      lastError: 'Validierungsfehler',
      attempts: 1,
    });
    items = await listQueueItems();
    expect(items[0].status).toBe('failed');
    expect(items[0].lastError).toBe('Validierungsfehler');

    await retryQueueItem(item.id);
    items = await listQueueItems();
    expect(items[0].status).toBe('pending');
    expect(items[0].lastError).toBeNull();

    await removeQueueItem(item.id);
    expect(await listQueueItems()).toHaveLength(0);
  });
});
