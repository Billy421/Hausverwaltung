import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../src/context/AppContext';
import { mobileApi } from '../src/lib/api';
import * as media from '../src/lib/media';
import { clearCache, clearQueue, listQueueItems, setCache } from '../src/lib/offlineDb';
import { ExpensesPage } from '../src/pages/ExpensesPage';

describe('ExpensesPage (mobile)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearCache();
    await clearQueue();
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    await setCache('costCategories', [
      {
        id: 3,
        code: 'heizkosten',
        name: 'Heizkosten',
        betrkvSection: '§ 2 Nr. 4a',
        isAllocatable: true,
        defaultAllocationKey: 'heating_mixed',
        anlageVCategory: 'heating',
        sortOrder: 1,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 7,
        code: 'versicherungen',
        name: 'Versicherungen',
        betrkvSection: '§ 2 Nr. 13',
        isAllocatable: true,
        defaultAllocationKey: 'area',
        anlageVCategory: 'insurance',
        sortOrder: 2,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    await setCache('units', []);
  });

  it('parses German Euro input into exact cents and queues expense offline', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <ExpensesPage />
      </AppProvider>
    );

    const titleInput = await screen.findByLabelText(/Titel \/ Zweck/i);
    await user.type(titleInput, 'Wartung Heizungsanlage');

    const amountInput = screen.getByLabelText(/Betrag/i);
    await user.type(amountInput, '123,45');

    const submitBtn = screen.getByRole('button', { name: /Offline in Warteschlange speichern/i });
    await user.click(submitBtn);

    await waitFor(async () => {
      const q = await listQueueItems();
      expect(q).toHaveLength(1);
      expect(q[0].payload.type).toBe('expense_with_document');
      if (q[0].payload.type === 'expense_with_document') {
        expect(q[0].payload.expense.amountCents).toBe(12345);
        expect(q[0].payload.expense.title).toBe('Wartung Heizungsanlage');
      }
    });
  });

  it('calls document extraction for PDF uploads when online and prefills suggestions', async () => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    vi.spyOn(media, 'pickDocumentFile').mockResolvedValue({
      fileName: 'versicherung_2026.pdf',
      mimeType: 'application/pdf',
      contentBase64: 'JVBERg==',
      previewUrl: '',
      sizeBytes: 42,
    });
    const extractSpy = vi.spyOn(mobileApi, 'extractExpenseFromDocument').mockResolvedValue({
      source: 'pdf_text',
      sourceLabel: 'PDF-Text',
      extractedFields: ['title', 'amountCents', 'vendorName', 'costCategoryId'],
      warnings: [],
      allocatabilityFlags: [],
      suggestions: {
        title: 'Wohngebäudeversicherung 2026',
        vendorName: 'Allianz Versicherung',
        contactId: null,
        contactDisplayName: null,
        costCategoryId: 7,
        costCategoryName: 'Versicherungen',
        invoiceNumber: 'RE-2026-01',
        invoiceDate: '2026-12-01',
        paymentDate: '2026-12-10',
        servicePeriodStart: '2026-01-01',
        servicePeriodEnd: '2026-12-31',
        amountCents: 84590,
        bankTransactionId: null,
        bankTransactionLabel: null,
        iban: null,
      },
    });

    const user = userEvent.setup();
    render(
      <AppProvider>
        <ExpensesPage />
      </AppProvider>
    );

    const pickBtn = await screen.findByRole('button', { name: /PDF \/ XML wählen/i });
    await user.click(pickBtn);

    await waitFor(() => {
      expect(extractSpy).toHaveBeenCalledWith({
        fileName: 'versicherung_2026.pdf',
        mimeType: 'application/pdf',
        contentBase64: 'JVBERg==',
      });
    });

    expect(await screen.findByDisplayValue('Wohngebäudeversicherung 2026')).toBeInTheDocument();
    expect(screen.getByDisplayValue('845,90')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Allianz Versicherung')).toBeInTheDocument();
    expect(screen.getByLabelText(/Kostenart/i)).toHaveValue('7');
    expect(screen.getByText(/4 Felder erkannt und vorausgefüllt/i)).toBeInTheDocument();
  });
});
