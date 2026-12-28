import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentDetail,
  MaintenanceTicketDetail,
} from '@hausverwaltung/shared';
import { DocumentsTab } from '../src/components/expenses/DocumentsTab';
import { ToastProvider } from '../src/components/ui/ToastProvider';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listDocuments: vi.fn(),
      uploadDocument: vi.fn(),
      updateDocument: vi.fn(),
      deleteDocument: vi.fn(),
      listUnits: vi.fn(),
      listExpenses: vi.fn(),
      listLeases: vi.fn(),
      listTenants: vi.fn(),
      listMaintenanceTickets: vi.fn(),
      getDocumentFileUrl: vi.fn((id: number, download = false) =>
        `/api/documents/${id}/file${download ? '?download=1' : ''}`
      ),
    },
  };
});

const SAMPLE_TICKET: MaintenanceTicketDetail = {
  id: 7,
  propertyId: 1,
  unitId: 10,
  unitCode: 'EG-L',
  unitName: 'Erdgeschoss links',
  tenantId: null,
  tenantName: null,
  contactId: null,
  contactName: null,
  contactPhone: null,
  contactEmail: null,
  expenseId: null,
  expenseTitle: null,
  expenseAmountCents: null,
  title: 'Heizung gluckert',
  description: null,
  category: 'repair',
  priority: 'high',
  status: 'open',
  reportedDate: '2026-12-28',
  dueDate: null,
  scheduledDate: null,
  completedDate: null,
  estimatedCostCents: null,
  actualCostCents: null,
  notes: null,
  createdAt: '2026-12-28T09:00:00.000Z',
  updatedAt: '2026-12-28T09:00:00.000Z',
};

const SAMPLE_DOC: DocumentDetail = {
  id: 42,
  title: 'Heizungsfoto',
  category: 'maintenance',
  originalFilename: 'heizung.png',
  mimeType: 'image/png',
  fileSizeBytes: 1024,
  sha256: 'deadbeef',
  documentDate: '2026-12-28',
  expenseId: null,
  expenseTitle: null,
  unitId: null,
  unitCode: null,
  unitName: null,
  leaseId: null,
  leaseLabel: null,
  tenantId: null,
  tenantName: null,
  meterReadingId: null,
  maintenanceTicketId: 7,
  maintenanceTicketTitle: 'Heizung gluckert',
  notes: null,
  createdAt: '2026-12-28T09:30:00.000Z',
  updatedAt: '2026-12-28T09:30:00.000Z',
};

function renderDocumentsTab() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <DocumentsTab />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

function buildExifJpegBytes(dateTimeOriginal: string): Uint8Array {
  const strLen = dateTimeOriginal.length + 1;
  const tiffLen = 8 + 18 + 18 + strLen;
  const segLen = 2 + 6 + tiffLen;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  const view = new DataView(out.buffer);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  view.setUint16(4, segLen, false);
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);
  const tiff = 12;
  out[tiff] = 0x49;
  out[tiff + 1] = 0x49;
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true);
  view.setUint16(tiff + 8, 1, true);
  view.setUint16(tiff + 10, 0x8769, true);
  view.setUint16(tiff + 12, 4, true);
  view.setUint32(tiff + 14, 1, true);
  view.setUint32(tiff + 18, 26, true);
  view.setUint16(tiff + 26, 1, true);
  view.setUint16(tiff + 28, 0x9003, true);
  view.setUint16(tiff + 30, 2, true);
  view.setUint32(tiff + 32, strLen, true);
  view.setUint32(tiff + 36, 44, true);
  for (let i = 0; i < dateTimeOriginal.length; i += 1) {
    out[tiff + 44 + i] = dateTimeOriginal.charCodeAt(i);
  }
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

describe('DocumentsTab maintenance ticket assignment & filter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listUnits).mockResolvedValue([]);
    vi.mocked(api.listExpenses).mockResolvedValue({
      summary: {
        totalCents: 0,
        allocatableCents: 0,
        nonAllocatableCents: 0,
        count: 0,
        withDocumentCount: 0,
      },
      expenses: [],
    });
    vi.mocked(api.listLeases).mockResolvedValue([]);
    vi.mocked(api.listTenants).mockResolvedValue([]);
    vi.mocked(api.listMaintenanceTickets).mockResolvedValue([SAMPLE_TICKET]);
    vi.mocked(api.listDocuments).mockResolvedValue([SAMPLE_DOC]);
  });

  it('shows ticket badge in the table and filters documents by ticket', async () => {
    const user = userEvent.setup();
    renderDocumentsTab();

    expect(await screen.findByText('Ticket: Heizung gluckert')).toBeInTheDocument();

    const ticketFilterSelect = screen.getByLabelText('Nach Reparatur-Ticket filtern');
    await user.selectOptions(ticketFilterSelect, '7');

    await waitFor(() => {
      expect(api.listDocuments).toHaveBeenCalledWith(
        expect.objectContaining({ maintenanceTicketId: 7 })
      );
    });
  });

  it('passes maintenanceTicketId when uploading a new document', async () => {
    const user = userEvent.setup();
    vi.mocked(api.uploadDocument).mockResolvedValue(SAMPLE_DOC);

    renderDocumentsTab();

    await user.click(await screen.findByRole('button', { name: /Dokument hochladen/i }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const exifFile = new File([buildExifJpegBytes('2024:07:19 14:32:10')], 'ventil.jpg', {
      type: 'image/jpeg',
    });
    await user.upload(fileInput, exifFile);

    expect(
      await screen.findByText('Aufnahmedatum automatisch aus dem Bild übernommen.')
    ).toBeInTheDocument();

    const ticketSelect = screen.getByLabelText('Reparatur-Ticket (optional)');
    await user.selectOptions(ticketSelect, '7');

    // Submit the form directly (jsdom does not always clear required validity for <input type="file">)
    const form = ticketSelect.closest('form') as HTMLFormElement;
    expect(form).not.toBeNull();
    expect(screen.getByDisplayValue('ventil')).toBeInTheDocument();
    fireEvent.submit(form);

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          fileName: 'ventil.jpg',
          documentDate: '2024-07-19',
          maintenanceTicketId: 7,
        })
      );
    });
  });

  it('passes updated maintenanceTicketId when editing an existing document', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listDocuments).mockResolvedValue([
      {
        ...SAMPLE_DOC,
        maintenanceTicketId: null,
        maintenanceTicketTitle: null,
      },
    ]);
    vi.mocked(api.updateDocument).mockResolvedValue(SAMPLE_DOC);

    renderDocumentsTab();

    await user.click(await screen.findByTitle('Metadaten bearbeiten'));

    const ticketSelect = screen.getByLabelText('Reparatur-Ticket (optional)');
    await user.selectOptions(ticketSelect, '7');

    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(api.updateDocument).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          maintenanceTicketId: 7,
        })
      );
    });
  });
});
