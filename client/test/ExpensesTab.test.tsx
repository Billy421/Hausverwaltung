import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BankTransactionDetail,
  CostCategory,
  ExpenseDetail,
  ExpenseDocumentExtractionResult,
} from '@hausverwaltung/shared';
import { ExpensesTab } from '../src/components/expenses/ExpensesTab';
import { ToastProvider } from '../src/components/ui/ToastProvider';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listCostCategories: vi.fn(),
      listUnits: vi.fn(),
      listContacts: vi.fn(),
      listBankTransactions: vi.fn(),
      listExpenses: vi.fn(),
      createExpense: vi.fn(),
      updateExpense: vi.fn(),
      deleteExpense: vi.fn(),
      uploadDocument: vi.fn(),
      extractExpenseFromDocument: vi.fn(),
      getDocumentFileUrl: vi.fn((id: number) => `/api/documents/${id}/file`),
    },
  };
});

const SAMPLE_CATEGORY: CostCategory = {
  id: 1,
  code: 'grundsteuer',
  name: 'Grundsteuer',
  betrkvParagraph: '§ 2 Nr. 1 BetrKV',
  isAllocatable: true,
  defaultAllocationKey: 'area_sqm',
  anlageVCategory: 'grundsteuer_abgaben',
  isActive: true,
  isSystem: true,
  sortOrder: 10,
  expenseCount: 0,
};

const SAMPLE_BANK_TX: BankTransactionDetail = {
  id: 42,
  bookingDate: '2026-03-10',
  valueDate: '2026-03-10',
  amountCents: -25000,
  allocatedCents: 25000,
  remainingCents: 0,
  counterpartyName: 'Stadtkasse Musterstadt',
  counterpartyIban: 'DE11370400440532013000',
  purpose: 'Grundsteuer Q1',
  source: 'csv_import',
  importBatchId: 'csv-1',
  status: 'assigned',
  notes: null,
  allocations: [
    {
      id: 100,
      kind: 'expense',
      rentChargeId: null,
      leaseId: null,
      expenseId: 100,
      expenseTitle: 'Grundsteuer Q1',
      unitCode: null,
      billingMonth: null,
      depositTransactionType: null,
      amountCents: 25000,
      notes: null,
    },
  ],
  suggestions: [],
  createdAt: '2026-03-10T10:00:00.000Z',
  updatedAt: '2026-03-10T10:00:00.000Z',
};

const SAMPLE_EXPENSE: ExpenseDetail = {
  id: 100,
  propertyId: 1,
  costCategoryId: 1,
  costCategoryName: 'Grundsteuer',
  costCategoryCode: 'grundsteuer',
  betrkvParagraph: '§ 2 Nr. 1 BetrKV',
  unitId: null,
  unitCode: null,
  unitName: null,
  contactId: null,
  contactDisplayName: null,
  bankTransactionId: 42,
  title: 'Grundsteuer Q1',
  vendorName: 'Stadtkasse',
  invoiceNumber: 'GS-1',
  invoiceDate: '2026-03-01',
  paymentDate: '2026-03-10',
  servicePeriodStart: '2026-01-01',
  servicePeriodEnd: '2026-03-31',
  amountCents: 25000,
  isAllocatable: true,
  allocationKey: 'area_sqm',
  notes: null,
  documents: [],
  createdAt: '2026-03-10T10:00:00.000Z',
  updatedAt: '2026-03-10T10:00:00.000Z',
};

function renderExpensesTab() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ExpensesTab />
      </ToastProvider>
    </QueryClientProvider>
  );
}

describe('ExpensesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listCostCategories).mockResolvedValue([SAMPLE_CATEGORY]);
    vi.mocked(api.listUnits).mockResolvedValue([]);
    vi.mocked(api.listContacts).mockResolvedValue([]);
    vi.mocked(api.listBankTransactions).mockResolvedValue([SAMPLE_BANK_TX]);
    vi.mocked(api.listExpenses).mockResolvedValue({
      summary: {
        totalCents: 25000,
        allocatableCents: 25000,
        nonAllocatableCents: 0,
        count: 1,
        withDocumentCount: 0,
      },
      expenses: [SAMPLE_EXPENSE],
    });
  });

  it('keeps an already assigned bank transaction selectable when editing an expense', async () => {
    const user = userEvent.setup();
    renderExpensesTab();

    const editBtn = await screen.findByTitle('Bearbeiten');
    await user.click(editBtn);

    const txSelect = (await screen.findByLabelText(
      'Kontoauszugsumsatz verknüpfen (optional)'
    )) as HTMLSelectElement;
    expect(txSelect.value).toBe('42');
    expect(txSelect.selectedOptions[0]?.textContent).toContain('(aktuell verknüpft)');
  });

  it('rolls back newly created expense when attached document upload fails', async () => {
    const user = userEvent.setup();
    vi.mocked(api.extractExpenseFromDocument).mockResolvedValue({
      source: 'none',
      sourceLabel: 'Keine automatische Erkennung',
      extractedFields: [],
      warnings: [],
      allocatabilityFlags: [],
      suggestions: {
        title: null,
        vendorName: null,
        contactId: null,
        contactDisplayName: null,
        costCategoryId: null,
        costCategoryName: null,
        invoiceNumber: null,
        invoiceDate: null,
        paymentDate: null,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        amountCents: null,
        bankTransactionId: null,
        bankTransactionLabel: null,
        iban: null,
      },
    });
    vi.mocked(api.createExpense).mockResolvedValue({ ...SAMPLE_EXPENSE, id: 777, title: 'Testbeleg' });
    vi.mocked(api.uploadDocument).mockRejectedValue(new Error('Upload fehlgeschlagen'));
    vi.mocked(api.deleteExpense).mockResolvedValue(undefined);

    renderExpensesTab();

    await user.click(await screen.findByRole('button', { name: 'Neue Ausgabe' }));

    const fileInput = await screen.findByLabelText(
      /Beleg anhängen & Felder automatisch vorausfüllen/i
    );
    const pdfFile = new File(['%PDF-1.4\nhello'], 'test.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, pdfFile);

    const titleInput = screen.getByPlaceholderText('z. B. Grundsteuerbescheid 2026');
    await user.type(titleInput, 'Testbeleg');

    const amountInput = screen.getByPlaceholderText('0,00');
    await user.clear(amountInput);
    await user.type(amountInput, '125,00');
    fireEvent.blur(amountInput);

    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(api.createExpense).toHaveBeenCalledTimes(1);
      expect(api.uploadDocument).toHaveBeenCalledTimes(1);
      expect(api.deleteExpense).toHaveBeenCalledWith(777);
    });
    expect(await screen.findByText('Upload fehlgeschlagen')).toBeInTheDocument();
  });

  it('prevents duplicate expense creation when rollback fails and user retries save', async () => {
    const user = userEvent.setup();
    vi.mocked(api.extractExpenseFromDocument).mockResolvedValue({
      source: 'none',
      sourceLabel: 'Keine automatische Erkennung',
      extractedFields: [],
      warnings: [],
      allocatabilityFlags: [],
      suggestions: {
        title: null,
        vendorName: null,
        contactId: null,
        contactDisplayName: null,
        costCategoryId: null,
        costCategoryName: null,
        invoiceNumber: null,
        invoiceDate: null,
        paymentDate: null,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        amountCents: null,
        bankTransactionId: null,
        bankTransactionLabel: null,
        iban: null,
      },
    });
    vi.mocked(api.createExpense).mockResolvedValue({ ...SAMPLE_EXPENSE, id: 888, title: 'Retry' });
    vi.mocked(api.uploadDocument)
      .mockRejectedValueOnce(new Error('Temporärer Fehler'))
      .mockResolvedValueOnce({
        id: 1,
        title: 'Retry (Beleg)',
        category: 'invoice',
        originalFilename: 'retry.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 12,
        sha256: 'abc',
        documentDate: '2026-03-10',
        expenseId: 888,
        expenseTitle: 'Retry',
        unitId: null,
        unitCode: null,
        unitName: null,
        leaseId: null,
        leaseLabel: null,
        tenantId: null,
        tenantName: null,
        notes: null,
        createdAt: '2026-03-10T10:00:00.000Z',
        updatedAt: '2026-03-10T10:00:00.000Z',
      });
    vi.mocked(api.deleteExpense).mockRejectedValue(new Error('Delete failed'));
    vi.mocked(api.updateExpense).mockResolvedValue({ ...SAMPLE_EXPENSE, id: 888, title: 'Retry' });

    renderExpensesTab();

    await user.click(await screen.findByRole('button', { name: 'Neue Ausgabe' }));

    const fileInput = await screen.findByLabelText(
      /Beleg anhängen & Felder automatisch vorausfüllen/i
    );
    await user.upload(fileInput, new File(['%PDF-1.4\nretry'], 'retry.pdf', { type: 'application/pdf' }));
    await user.type(screen.getByPlaceholderText('z. B. Grundsteuerbescheid 2026'), 'Retry');
    const amountInput = screen.getByPlaceholderText('0,00');
    await user.clear(amountInput);
    await user.type(amountInput, '50,00');
    fireEvent.blur(amountInput);

    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText(/ohne Duplikat/i)
    ).toBeInTheDocument();

    // Retry save -> must call updateExpense(888, ...), NOT createExpense again
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(api.createExpense).toHaveBeenCalledTimes(1);
      expect(api.updateExpense).toHaveBeenCalledTimes(1);
      expect(api.updateExpense).toHaveBeenCalledWith(888, expect.anything());
      expect(api.uploadDocument).toHaveBeenCalledTimes(2);
    });
  });

  it('does not overwrite fields edited by the user while document extraction is in flight', async () => {
    const user = userEvent.setup();
    let resolveExtraction!: (value: ExpenseDocumentExtractionResult) => void;
    const extractionPromise = new Promise<ExpenseDocumentExtractionResult>((resolve) => {
      resolveExtraction = resolve;
    });
    vi.mocked(api.extractExpenseFromDocument).mockReturnValue(extractionPromise);

    renderExpensesTab();

    await user.click(await screen.findByRole('button', { name: 'Neue Ausgabe' }));

    const fileInput = await screen.findByLabelText(
      /Beleg anhängen & Felder automatisch vorausfüllen/i
    );
    await user.upload(fileInput, new File(['%PDF-1.4\nrace'], 'race.pdf', { type: 'application/pdf' }));

    // Edit title while extraction is still pending
    const titleInput = screen.getByPlaceholderText('z. B. Grundsteuerbescheid 2026') as HTMLInputElement;
    await user.type(titleInput, 'Mein eigener Titel');

    // Now resolve extraction with both title and invoiceNumber
    resolveExtraction({
      source: 'pdf_text',
      sourceLabel: 'Digitales PDF',
      extractedFields: ['Bezeichnung', 'Rechnungsnummer'],
      warnings: [],
      allocatabilityFlags: [],
      suggestions: {
        title: 'Automatischer Titel',
        vendorName: null,
        contactId: null,
        contactDisplayName: null,
        costCategoryId: null,
        costCategoryName: null,
        invoiceNumber: 'RE-2026-42',
        invoiceDate: null,
        paymentDate: null,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        amountCents: null,
        bankTransactionId: null,
        bankTransactionLabel: null,
        iban: null,
      },
    });

    await waitFor(() => {
      expect(screen.getByDisplayValue('RE-2026-42')).toBeInTheDocument();
    });
    expect(titleInput.value).toBe('Mein eigener Titel');
  });
});
