import { ApiError, isNetworkOrServerError, mobileApi } from './api';
import {
  listQueueItems,
  removeQueueItem,
  setCache,
  updateQueueItem,
  type OfflineQueueItem,
  type QueuedAttachment,
} from './offlineDb';

export interface SyncQueueResult {
  processed: number;
  succeeded: number;
  failed: number;
  pending: number;
  authRequired: boolean;
}

export interface ReadCacheSyncResult {
  succeeded: number;
  failed: number;
  authRequired: boolean;
}

let activeSyncPromise: Promise<SyncQueueResult> | null = null;

export async function syncReadCache(): Promise<ReadCacheSyncResult> {
  const tasks: Array<() => Promise<void>> = [
    async () => setCache('dashboard', await mobileApi.getDashboard()),
    async () => setCache('property', await mobileApi.getProperty()),
    async () => setCache('units', await mobileApi.listUnits()),
    async () => setCache('tenants', await mobileApi.listTenants()),
    async () => setCache('contacts', await mobileApi.listContacts()),
    async () => setCache('meters', await mobileApi.listMeters({ includeInactive: false })),
    async () => setCache('costCategories', await mobileApi.listCostCategories()),
    async () => setCache('expenses', await mobileApi.listExpenses({ year: 'all' })),
    async () => setCache('maintenanceTickets', await mobileApi.listMaintenanceTickets()),
    async () => setCache('calendarTimeline', await mobileApi.getCalendarTimeline()),
  ];

  const results = await Promise.allSettled(tasks.map((fn) => fn()));
  let succeeded = 0;
  let failed = 0;
  let authRequired = false;

  for (const res of results) {
    if (res.status === 'fulfilled') {
      succeeded += 1;
    } else {
      failed += 1;
      if (res.reason instanceof ApiError && res.reason.status === 401) {
        authRequired = true;
      }
    }
  }

  return { succeeded, failed, authRequired };
}

async function uploadAttachmentsSequentially(
  item: OfflineQueueItem,
  attachments: QueuedAttachment[],
  buildExtraFields: (att: QueuedAttachment) => {
    category: 'meter_reading' | 'invoice' | 'maintenance';
    expenseId?: number;
    meterReadingId?: number;
    maintenanceTicketId?: number;
    unitId?: number | null;
  }
): Promise<void> {
  const uploaded = new Set<number>(item.partialState?.uploadedAttachmentIndexes ?? []);

  for (let i = 0; i < attachments.length; i += 1) {
    if (uploaded.has(i)) continue;
    const att = attachments[i];
    const extra = buildExtraFields(att);
    await mobileApi.uploadDocument({
      title: att.title,
      category: extra.category,
      fileName: att.fileName,
      mimeType: att.mimeType,
      contentBase64: att.contentBase64,
      documentDate: att.documentDate ?? undefined,
      expenseId: extra.expenseId,
      meterReadingId: extra.meterReadingId,
      maintenanceTicketId: extra.maintenanceTicketId,
      unitId: extra.unitId ?? undefined,
    });
    uploaded.add(i);
    item.partialState = {
      ...item.partialState,
      uploadedAttachmentIndexes: Array.from(uploaded),
    };
    await updateQueueItem(item);
  }
}

async function executeQueueItem(item: OfflineQueueItem): Promise<void> {
  const { payload } = item;

  switch (payload.type) {
    case 'meter_reading': {
      let readingId = item.partialState?.createdEntityId;
      if (!readingId) {
        const updatedMeter = await mobileApi.createMeterReading(payload.meterId, payload.reading);
        const matched =
          updatedMeter.readings.find(
            (r) =>
              r.readingDate === payload.reading.readingDate &&
              r.readingValue === payload.reading.readingValue
          ) ?? updatedMeter.readings[0];
        readingId = matched?.id;
        if (readingId) {
          item.partialState = {
            ...item.partialState,
            createdEntityId: readingId,
          };
          await updateQueueItem(item);
        }
      }

      if (payload.photo && readingId) {
        await uploadAttachmentsSequentially(item, [payload.photo], () => ({
          category: 'meter_reading',
          meterReadingId: readingId,
        }));
      }
      return;
    }

    case 'expense_with_document': {
      let expenseId = item.partialState?.createdEntityId;
      if (!expenseId) {
        const created = await mobileApi.createExpense(payload.expense);
        expenseId = created.id;
        item.partialState = {
          ...item.partialState,
          createdEntityId: expenseId,
        };
        await updateQueueItem(item);
      }

      if (payload.attachment) {
        await uploadAttachmentsSequentially(item, [payload.attachment], () => ({
          category: 'invoice',
          expenseId,
          unitId: payload.expense.unitId ?? null,
        }));
      }
      return;
    }

    case 'maintenance_ticket_create': {
      let ticketId = item.partialState?.createdEntityId;
      if (!ticketId) {
        const created = await mobileApi.createMaintenanceTicket(payload.ticket);
        ticketId = created.id;
        item.partialState = {
          ...item.partialState,
          createdEntityId: ticketId,
        };
        await updateQueueItem(item);
      }

      if (payload.photos.length > 0) {
        await uploadAttachmentsSequentially(item, payload.photos, () => ({
          category: 'maintenance',
          maintenanceTicketId: ticketId,
          unitId: payload.ticket.unitId ?? null,
        }));
      }
      return;
    }

    case 'maintenance_ticket_update': {
      const hasPatchFields = Object.keys(payload.patch).length > 0;
      if (!item.partialState?.createdEntityId && hasPatchFields) {
        await mobileApi.updateMaintenanceTicket(payload.ticketId, payload.patch);
        item.partialState = {
          ...item.partialState,
          createdEntityId: payload.ticketId,
        };
        await updateQueueItem(item);
      }

      if (payload.photos.length > 0) {
        await uploadAttachmentsSequentially(item, payload.photos, () => ({
          category: 'maintenance',
          maintenanceTicketId: payload.ticketId,
        }));
      }
      return;
    }

    case 'calendar_complete': {
      await mobileApi.completeCalendarEvent(payload.eventId);
      return;
    }

    case 'calendar_create': {
      await mobileApi.createCalendarEvent(payload.event);
      return;
    }

    case 'contact_update': {
      await mobileApi.updateContact(payload.contactId, payload.patch);
      return;
    }

    case 'tenant_update': {
      await mobileApi.updateTenant(payload.tenantId, payload.patch);
      return;
    }
  }
}

export function processSyncQueue(): Promise<SyncQueueResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async (): Promise<SyncQueueResult> => {
    const items = await listQueueItems();
    const pendingItems = items.filter((item) => item.status === 'pending' || item.status === 'syncing');

    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    let pending = 0;
    let authRequired = false;

    for (let i = 0; i < pendingItems.length; i += 1) {
      const current = {
        ...pendingItems[i],
        status: 'syncing' as const,
        attempts: pendingItems[i].attempts + 1,
        lastError: null,
      };
      await updateQueueItem(current);
      processed += 1;

      try {
        await executeQueueItem(current);
        await removeQueueItem(current.id);
        succeeded += 1;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await updateQueueItem({
            ...current,
            status: 'pending',
            lastError: 'Anmeldung erforderlich – Synchronisation pausiert.',
          });
          authRequired = true;
          pending += pendingItems.length - i;
          break;
        }

        if (isNetworkOrServerError(err)) {
          await updateQueueItem({
            ...current,
            status: 'pending',
            lastError: err instanceof Error ? err.message : 'Verbindungsfehler.',
          });
          pending += pendingItems.length - i;
          break;
        }

        await updateQueueItem({
          ...current,
          status: 'failed',
          lastError: err instanceof Error ? err.message : 'Übertragung fehlgeschlagen.',
        });
        failed += 1;
      }
    }

    return { processed, succeeded, failed, pending, authRequired };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}
