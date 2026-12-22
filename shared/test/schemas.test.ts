import { describe, expect, it } from 'vitest';
import {
  authSetupSchema,
  backupDownloadSchema,
  createExpenseSchema,
  createLeaseSchema,
  createMeterSchema,
  letterTypeSchema,
  updateCalendarEventSchema,
  updateDocumentSchema,
  updateExpenseSchema,
  updateLeaseSchema,
  updateMaintenanceTicketSchema,
  updateMeterSchema,
  updateTenantSchema,
  uploadDocumentSchema,
} from '../src/schemas.js';

describe('partial update schemas preserve omitted optional date/time fields', () => {
  it('keeps omitted optional dates as undefined and maps empty string/null to null', () => {
    expect(updateExpenseSchema.parse({ title: 'Neu' }).invoiceDate).toBeUndefined();
    expect(updateExpenseSchema.parse({ invoiceDate: '' }).invoiceDate).toBeNull();
    expect(updateExpenseSchema.parse({ invoiceDate: null }).invoiceDate).toBeNull();
    expect(updateExpenseSchema.parse({ invoiceDate: '2026-05-01' }).invoiceDate).toBe('2026-05-01');

    const leaseRes = updateLeaseSchema.parse({ notes: 'Notiz' });
    expect(leaseRes.endDate).toBeUndefined();
    expect(leaseRes.noticeDate).toBeUndefined();
    expect(updateLeaseSchema.parse({ endDate: '', noticeDate: null })).toMatchObject({
      endDate: null,
      noticeDate: null,
    });

    expect(updateDocumentSchema.parse({ title: 'Titel' }).documentDate).toBeUndefined();
    expect(updateDocumentSchema.parse({ documentDate: '' }).documentDate).toBeNull();

    const meterRes = updateMeterSchema.parse({ location: 'Keller' });
    expect(meterRes.installedAt).toBeUndefined();
    expect(meterRes.deinstalledAt).toBeUndefined();
    expect(meterRes.calibrationValidUntil).toBeUndefined();

    expect(updateTenantSchema.parse({ email: 'a@b.de' }).birthDate).toBeUndefined();
    expect(updateTenantSchema.parse({ birthDate: '' }).birthDate).toBeNull();

    const ticketRes = updateMaintenanceTicketSchema.parse({ title: 'Heizung' });
    expect(ticketRes.dueDate).toBeUndefined();
    expect(ticketRes.scheduledDate).toBeUndefined();
    expect(ticketRes.completedDate).toBeUndefined();

    expect(updateCalendarEventSchema.parse({ title: 'Termin' }).eventTime).toBeUndefined();
    expect(updateCalendarEventSchema.parse({ eventTime: '' }).eventTime).toBeNull();
    expect(updateCalendarEventSchema.parse({ eventTime: null }).eventTime).toBeNull();
    expect(updateCalendarEventSchema.parse({ eventTime: '09:30' }).eventTime).toBe('09:30');
  });
});

describe('schema validation refinements', () => {
  it('validates lease dates and primary tenant requirement', () => {
    expect(
      createLeaseSchema.safeParse({
        unitId: 1,
        startDate: '2026-06-01',
        endDate: '2026-05-01',
        tenants: [{ tenantId: 1, role: 'primary' }],
        initialRentSchedule: { coldRentCents: 60000 },
      }).success
    ).toBe(false);

    expect(
      createLeaseSchema.safeParse({
        unitId: 1,
        startDate: '2026-06-01',
        tenants: [{ tenantId: 1, role: 'co_tenant' }],
        initialRentSchedule: { coldRentCents: 60000 },
      }).success
    ).toBe(false);
  });

  it('validates expense service period, positive amount, meter dates, MIME type, and auth password length', () => {
    expect(
      createExpenseSchema.safeParse({
        costCategoryId: 1,
        title: 'Test',
        paymentDate: '2026-01-10',
        servicePeriodStart: '2026-12-31',
        servicePeriodEnd: '2026-01-01',
        amountCents: 1000,
      }).success
    ).toBe(false);

    expect(
      createExpenseSchema.safeParse({
        costCategoryId: 1,
        title: 'Test',
        paymentDate: '2026-01-10',
        servicePeriodStart: '2026-01-01',
        servicePeriodEnd: '2026-01-31',
        amountCents: 0,
      }).success
    ).toBe(false);

    expect(
      uploadDocumentSchema.safeParse({
        title: 'OK',
        fileName: 'a.pdf',
        mimeType: 'application/pdf',
        contentBase64: 'AAAA',
      }).success
    ).toBe(true);

    expect(
      uploadDocumentSchema.safeParse({
        title: 'Bad',
        fileName: 'a.pdf',
        mimeType: 'application/pdf\r\nX-Test: 1',
        contentBase64: 'AAAA',
      }).success
    ).toBe(false);

    expect(
      createMeterSchema.safeParse({
        meterType: 'electricity',
        meterNumber: 'Z-1',
        measurementUnit: 'kWh',
        installedAt: '2026-05-01',
        deinstalledAt: '2026-04-01',
      }).success
    ).toBe(false);

    expect(authSetupSchema.safeParse({ password: '12345' }).success).toBe(false);
    expect(authSetupSchema.safeParse({ password: '123456' }).success).toBe(true);

    expect(letterTypeSchema.safeParse('privacy_notice').success).toBe(true);

    expect(backupDownloadSchema.safeParse({}).success).toBe(true);
    expect(backupDownloadSchema.safeParse({ password: undefined }).success).toBe(true);
    expect(backupDownloadSchema.safeParse({ password: '' }).success).toBe(false);
    expect(backupDownloadSchema.safeParse({ password: 'kurz' }).success).toBe(false);
    expect(backupDownloadSchema.safeParse({ password: 'SicheresPassword1' }).success).toBe(true);
  });
});
