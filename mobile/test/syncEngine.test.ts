import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, mobileApi } from '../src/lib/api';
import { clearQueue, enqueueItem, listQueueItems } from '../src/lib/offlineDb';
import { processSyncQueue } from '../src/lib/syncEngine';

describe('syncEngine', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearQueue();
  });

  it('uploads meter_reading followed by linked meter_reading photo', async () => {
    const createReadingSpy = vi.spyOn(mobileApi, 'createMeterReading').mockResolvedValue({
      id: 7,
      propertyId: 1,
      unitId: null,
      unitCode: null,
      unitName: null,
      meterType: 'electricity',
      meterNumber: 'EL-7',
      location: null,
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
      createdAt: '',
      updatedAt: '',
      readings: [
        {
          id: 99,
          meterId: 7,
          readingDate: '2026-12-28',
          readingValue: 2025,
          readingType: 'regular',
          readerName: null,
          notes: null,
          consumptionSincePrevious: null,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });
    const uploadDocSpy = vi.spyOn(mobileApi, 'uploadDocument').mockResolvedValue({} as never);

    await enqueueItem('Zählerstand EL-7', {
      type: 'meter_reading',
      meterId: 7,
      meterLabel: 'Strom #EL-7',
      reading: { readingDate: '2026-12-28', readingValue: 2025, readingType: 'regular' },
      photo: {
        fileName: 'z.jpg',
        mimeType: 'image/jpeg',
        contentBase64: 'YWJjZA==',
        title: 'Zählerfoto',
        documentDate: '2026-12-28',
      },
    });

    const res = await processSyncQueue();
    expect(res.succeeded).toBe(1);
    expect(res.failed).toBe(0);
    expect(createReadingSpy).toHaveBeenCalledTimes(1);
    expect(uploadDocSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'meter_reading',
        meterReadingId: 99,
      })
    );
    expect(await listQueueItems()).toHaveLength(0);
  });

  it('uploads expense_with_document sequentially with expenseId link', async () => {
    const createExpenseSpy = vi
      .spyOn(mobileApi, 'createExpense')
      .mockResolvedValue({ id: 42 } as never);
    const uploadDocSpy = vi.spyOn(mobileApi, 'uploadDocument').mockResolvedValue({} as never);

    await enqueueItem('Ausgabe Wartung', {
      type: 'expense_with_document',
      expense: {
        costCategoryId: 1,
        title: 'Wartung',
        amountCents: 15000,
        paymentDate: '2026-12-28',
        servicePeriodStart: '2026-12-28',
        servicePeriodEnd: '2026-12-28',
        isAllocatable: true,
      },
      attachment: {
        fileName: 'rechnung.pdf',
        mimeType: 'application/pdf',
        contentBase64: 'JVBERg==',
        title: 'Wartung',
        documentDate: '2026-12-28',
      },
    });

    const res = await processSyncQueue();
    expect(res.succeeded).toBe(1);
    expect(createExpenseSpy).toHaveBeenCalledTimes(1);
    expect(uploadDocSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'invoice',
        expenseId: 42,
      })
    );
  });

  it('does not duplicate maintenance ticket on retry when photo upload fails transiently', async () => {
    const createTicketSpy = vi
      .spyOn(mobileApi, 'createMaintenanceTicket')
      .mockResolvedValue({ id: 55 } as never);

    const uploadDocSpy = vi
      .spyOn(mobileApi, 'uploadDocument')
      .mockResolvedValueOnce({} as never) // Foto 1 klappt
      .mockRejectedValueOnce(new TypeError('Failed to fetch')) // Foto 2 bricht ab
      .mockResolvedValueOnce({} as never); // Retry: Foto 2 klappt

    await enqueueItem('Ticket Rohrbruch', {
      type: 'maintenance_ticket_create',
      ticket: {
        title: 'Rohrbruch',
        category: 'repair',
        priority: 'urgent',
        status: 'open',
        reportedDate: '2026-12-28',
      },
      photos: [
        { fileName: '1.jpg', mimeType: 'image/jpeg', contentBase64: 'YQ==', title: 'Foto 1' },
        { fileName: '2.jpg', mimeType: 'image/jpeg', contentBase64: 'Yg==', title: 'Foto 2' },
      ],
    });

    const firstRun = await processSyncQueue();
    expect(firstRun.succeeded).toBe(0);
    expect(firstRun.pending).toBe(1);
    expect(createTicketSpy).toHaveBeenCalledTimes(1);
    expect(uploadDocSpy).toHaveBeenCalledTimes(2);

    const afterFirst = await listQueueItems();
    expect(afterFirst[0].partialState?.createdEntityId).toBe(55);
    expect(afterFirst[0].partialState?.uploadedAttachmentIndexes).toEqual([0]);

    const secondRun = await processSyncQueue();
    expect(secondRun.succeeded).toBe(1);
    expect(createTicketSpy).toHaveBeenCalledTimes(1); // KEIN Duplikat!
    expect(uploadDocSpy).toHaveBeenCalledTimes(3); // Nur Foto 2 nachgeladen
    expect(await listQueueItems()).toHaveLength(0);
  });

  it('pauses on 401 and keeps queue intact', async () => {
    vi.spyOn(mobileApi, 'completeCalendarEvent').mockRejectedValue(
      new ApiError(401, 'Anmeldung erforderlich.')
    );

    await enqueueItem('Termin erledigen', {
      type: 'calendar_complete',
      eventId: 12,
      eventTitle: 'Wartung',
    });

    const res = await processSyncQueue();
    expect(res.authRequired).toBe(true);
    expect(res.pending).toBe(1);
    expect(await listQueueItems()).toHaveLength(1);
  });

  it('marks 400 validation errors as failed', async () => {
    vi.spyOn(mobileApi, 'completeCalendarEvent').mockRejectedValue(
      new ApiError(400, 'Ungültige Anfrage.')
    );

    await enqueueItem('Fehlerhafter Termin', {
      type: 'calendar_complete',
      eventId: 13,
      eventTitle: 'Ungültig',
    });

    const res = await processSyncQueue();
    expect(res.failed).toBe(1);
    const items = await listQueueItems();
    expect(items[0].status).toBe('failed');
    expect(items[0].lastError).toBe('Ungültige Anfrage.');
  });
});
