import type {
  CalendarTimelineItem,
  Contact,
  CostCategory,
  CreateCalendarEventInput,
  CreateExpenseInput,
  CreateMaintenanceTicketInput,
  CreateMeterReadingInput,
  DashboardSummary,
  ExpenseListResponse,
  MaintenanceTicketDetail,
  MeterDetail,
  Property,
  TenantWithLeases,
  UnitWithCurrentLease,
  UpdateContactInput,
  UpdateMaintenanceTicketInput,
  UpdateTenantInput,
} from '@hausverwaltung/shared';

const DB_NAME = 'hv-mobil-db';
const DB_VERSION = 1;
const STORE_CACHE = 'cache';
const STORE_QUEUE = 'queue';

export interface QueuedAttachment {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  title: string;
  documentDate?: string | null;
}

export type CacheMap = {
  dashboard: DashboardSummary;
  property: Property;
  units: UnitWithCurrentLease[];
  tenants: TenantWithLeases[];
  contacts: Contact[];
  meters: MeterDetail[];
  costCategories: CostCategory[];
  expenses: ExpenseListResponse;
  maintenanceTickets: MaintenanceTicketDetail[];
  calendarTimeline: CalendarTimelineItem[];
};

export type CacheKey = keyof CacheMap;

export interface CacheEntry<T> {
  key: CacheKey;
  value: T;
  updatedAt: string;
}

export type OfflineQueuePayload =
  | {
      type: 'meter_reading';
      meterId: number;
      meterLabel: string;
      reading: CreateMeterReadingInput;
      photo?: QueuedAttachment;
    }
  | {
      type: 'expense_with_document';
      expense: CreateExpenseInput;
      attachment?: QueuedAttachment;
    }
  | {
      type: 'maintenance_ticket_create';
      ticket: CreateMaintenanceTicketInput;
      photos: QueuedAttachment[];
    }
  | {
      type: 'maintenance_ticket_update';
      ticketId: number;
      ticketTitle: string;
      patch: UpdateMaintenanceTicketInput;
      photos: QueuedAttachment[];
    }
  | {
      type: 'calendar_complete';
      eventId: number;
      eventTitle: string;
    }
  | {
      type: 'calendar_create';
      event: CreateCalendarEventInput;
    }
  | {
      type: 'contact_update';
      contactId: number;
      contactLabel: string;
      patch: UpdateContactInput;
    }
  | {
      type: 'tenant_update';
      tenantId: number;
      tenantLabel: string;
      patch: UpdateTenantInput;
    };

export interface OfflineQueuePartialState {
  createdEntityId?: number;
  uploadedAttachmentIndexes?: number[];
}

export interface OfflineQueueItem {
  id: string;
  createdAt: string;
  type: OfflineQueuePayload['type'];
  label: string;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  lastError: string | null;
  payload: OfflineQueuePayload;
  partialState?: OfflineQueuePartialState;
}

export const QUEUE_CHANGED_EVENT = 'hv-mobile:queue-changed';
export const CACHE_CHANGED_EVENT = 'hv-mobile:cache-changed';

function dispatchChange(eventName: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(eventName));
  }
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `q_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const store = db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('IndexedDB konnte nicht geöffnet werden.'));
    };
  });

  return dbPromise;
}

export function resetOfflineDbConnection(): void {
  if (dbPromise) {
    dbPromise.then((db) => db.close()).catch(() => undefined);
    dbPromise = null;
  }
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openOfflineDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler.'));
      })
  );
}

export async function getCache<K extends CacheKey>(key: K): Promise<CacheEntry<CacheMap[K]> | null> {
  const result = await runTx<CacheEntry<CacheMap[K]> | undefined>(
    STORE_CACHE,
    'readonly',
    (store) => store.get(key)
  );
  return result ?? null;
}

export async function setCache<K extends CacheKey>(key: K, value: CacheMap[K]): Promise<void> {
  const entry: CacheEntry<CacheMap[K]> = {
    key,
    value,
    updatedAt: new Date().toISOString(),
  };
  await runTx(STORE_CACHE, 'readwrite', (store) => store.put(entry));
  dispatchChange(CACHE_CHANGED_EVENT);
}

export async function getLastSyncTimestamp(): Promise<string | null> {
  const all = await runTx<CacheEntry<unknown>[]>(STORE_CACHE, 'readonly', (store) => store.getAll());
  if (!all || all.length === 0) return null;
  return all.reduce<string | null>((latest, entry) => {
    if (!latest || entry.updatedAt > latest) return entry.updatedAt;
    return latest;
  }, null);
}

export async function clearCache(): Promise<void> {
  await runTx(STORE_CACHE, 'readwrite', (store) => store.clear());
  dispatchChange(CACHE_CHANGED_EVENT);
}

export async function enqueueItem(
  label: string,
  payload: OfflineQueuePayload
): Promise<OfflineQueueItem> {
  const item: OfflineQueueItem = {
    id: generateId(),
    createdAt: new Date().toISOString(),
    type: payload.type,
    label,
    status: 'pending',
    attempts: 0,
    lastError: null,
    payload,
  };
  await runTx(STORE_QUEUE, 'readwrite', (store) => store.put(item));
  dispatchChange(QUEUE_CHANGED_EVENT);
  return item;
}

export async function listQueueItems(): Promise<OfflineQueueItem[]> {
  const items = await runTx<OfflineQueueItem[]>(STORE_QUEUE, 'readonly', (store) => store.getAll());
  return (items ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateQueueItem(item: OfflineQueueItem): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (store) => store.put(item));
  dispatchChange(QUEUE_CHANGED_EVENT);
}

export async function removeQueueItem(id: string): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (store) => store.delete(id));
  dispatchChange(QUEUE_CHANGED_EVENT);
}

export async function retryQueueItem(id: string): Promise<void> {
  const items = await listQueueItems();
  const target = items.find((i) => i.id === id);
  if (!target) return;
  await updateQueueItem({
    ...target,
    status: 'pending',
    lastError: null,
  });
}

export async function clearQueue(): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (store) => store.clear());
  dispatchChange(QUEUE_CHANGED_EVENT);
}
