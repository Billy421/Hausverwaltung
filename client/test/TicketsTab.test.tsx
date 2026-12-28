import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DocumentDetail,
  MaintenanceTicketDetail,
  Unit,
} from '@hausverwaltung/shared';
import { TicketsTab } from '../src/components/maintenance/TicketsTab';
import { ToastProvider } from '../src/components/ui/ToastProvider';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      listMaintenanceTickets: vi.fn(),
      createMaintenanceTicket: vi.fn(),
      updateMaintenanceTicket: vi.fn(),
      deleteMaintenanceTicket: vi.fn(),
      listUnits: vi.fn(),
      listTenants: vi.fn(),
      listContacts: vi.fn(),
      listExpenses: vi.fn(),
      listDocuments: vi.fn(),
      uploadDocument: vi.fn(),
      deleteDocument: vi.fn(),
      getDocumentFileUrl: vi.fn((id: number, download = false) =>
        `/api/documents/${id}/file${download ? '?download=1' : ''}`
      ),
    },
  };
});

const SAMPLE_UNIT: Unit = {
  id: 10,
  propertyId: 1,
  code: 'EG-L',
  name: 'Erdgeschoss links',
  unitType: 'apartment',
  floor: 'EG',
  areaSqm: 72,
  rooms: 3,
  targetColdRentCents: 75000,
  defaultOperatingCostAdvanceCents: 18000,
  defaultHeatingAdvanceCents: 9000,
  notes: null,
  status: 'occupied',
  currentLeaseId: null,
  currentTenantNames: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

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
  title: 'Wasserhahn tropft',
  description: 'Im Bad tropft der Wasserhahn',
  category: 'repair',
  priority: 'normal',
  status: 'open',
  reportedDate: '2026-12-28',
  dueDate: null,
  scheduledDate: null,
  completedDate: null,
  estimatedCostCents: null,
  actualCostCents: null,
  notes: null,
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const SAMPLE_IMAGE_DOC: DocumentDetail = {
  id: 55,
  title: 'Tropfender Hahn',
  category: 'maintenance',
  originalFilename: 'hahn.png',
  mimeType: 'image/png',
  fileSizeBytes: 2048,
  sha256: 'abc123',
  documentDate: '2026-12-28',
  expenseId: null,
  expenseTitle: null,
  unitId: 10,
  unitCode: 'EG-L',
  unitName: 'Erdgeschoss links',
  leaseId: null,
  leaseLabel: null,
  tenantId: null,
  tenantName: null,
  meterReadingId: null,
  maintenanceTicketId: 7,
  maintenanceTicketTitle: 'Wasserhahn tropft',
  notes: null,
  createdAt: '2026-12-28T10:05:00.000Z',
  updatedAt: '2026-12-28T10:05:00.000Z',
};

function renderTicketsTab() {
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
          <TicketsTab />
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

describe('TicketsTab image & document uploads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listUnits).mockResolvedValue([SAMPLE_UNIT]);
    vi.mocked(api.listTenants).mockResolvedValue([]);
    vi.mocked(api.listContacts).mockResolvedValue([]);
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
    vi.mocked(api.listMaintenanceTickets).mockResolvedValue([]);
    vi.mocked(api.listDocuments).mockResolvedValue([]);
  });

  it('queues an image when creating a new ticket and uploads it after ticket creation', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createMaintenanceTicket).mockResolvedValue(SAMPLE_TICKET);
    vi.mocked(api.uploadDocument).mockResolvedValue(SAMPLE_IMAGE_DOC);

    renderTicketsTab();

    const newBtn = await screen.findByRole('button', { name: /Neues Ticket/i });
    await user.click(newBtn);

    const titleInput = screen.getByPlaceholderText(/Tropfender Wasserhahn/i);
    await user.type(titleInput, 'Wasserhahn tropft');

    const unitSelect = titleInput
      .closest('form')!
      .querySelectorAll('select')[3];
    await user.selectOptions(unitSelect, '10');

    const fileInput = screen.getByLabelText(/Schadensfotos & Dokumente/i);
    const exifBytes = buildExifJpegBytes('2024:07:19 14:32:10');
    const exifFile = new File([exifBytes], 'schaden-bad.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [exifFile] } });

    expect(await screen.findByText('schaden-bad.jpg')).toBeInTheDocument();
    expect(await screen.findByText(/Aufgenommen am 19\.07\.2024/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(api.createMaintenanceTicket).toHaveBeenCalledTimes(1);
      expect(api.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'schaden-bad',
          category: 'maintenance',
          fileName: 'schaden-bad.jpg',
          mimeType: 'image/jpeg',
          documentDate: '2024-07-19',
          maintenanceTicketId: SAMPLE_TICKET.id,
          unitId: 10,
        })
      );
    });
  });

  it('shows thumbnails, uploads immediately, previews and deletes documents when editing a ticket', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listMaintenanceTickets).mockResolvedValue([SAMPLE_TICKET]);
    vi.mocked(api.listDocuments).mockResolvedValue([SAMPLE_IMAGE_DOC]);
    vi.mocked(api.uploadDocument).mockResolvedValue({
      ...SAMPLE_IMAGE_DOC,
      id: 56,
      title: 'zweites-foto',
      originalFilename: 'zweites-foto.jpg',
      mimeType: 'image/jpeg',
    });
    vi.mocked(api.deleteDocument).mockResolvedValue(undefined);

    renderTicketsTab();

    const editBtn = await screen.findByTitle('Bearbeiten');
    await user.click(editBtn);

    expect(await screen.findByText('Tropfender Hahn')).toBeInTheDocument();
    expect(screen.getByText(/Aufgenommen am 28\.12\.2026/)).toBeInTheDocument();
    const thumbImg = screen.getByAltText('Tropfender Hahn');
    expect(thumbImg).toHaveAttribute('src', '/api/documents/55/file');

    // Immediate upload on existing ticket preserves EXIF capture date
    const fileInput = screen.getByLabelText(/Schadensfotos & Dokumente/i);
    const exifBytes = buildExifJpegBytes('2024:07:19 14:32:10');
    const jpgFile = new File([exifBytes], 'zweites-foto.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [jpgFile] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'zweites-foto',
          category: 'maintenance',
          fileName: 'zweites-foto.jpg',
          mimeType: 'image/jpeg',
          documentDate: '2024-07-19',
          maintenanceTicketId: 7,
          unitId: 10,
        })
      );
    });

    // Open preview modal (shows capture date subtitle)
    await user.click(screen.getByRole('button', { name: 'Vorschau: Tropfender Hahn' }));
    expect(await screen.findByText('Tropfender Hahn (hahn.png)')).toBeInTheDocument();
    expect(screen.getAllByText(/Aufgenommen am 28\.12\.2026/).length).toBeGreaterThanOrEqual(2);
    // Escape should close only the preview modal, keeping the ticket edit modal open
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByText('Tropfender Hahn (hahn.png)')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Reparatur-Ticket bearbeiten')).toBeInTheDocument();

    // Delete document via confirmation dialog
    await user.click(screen.getByRole('button', { name: 'Dokument löschen: Tropfender Hahn' }));
    const confirmHeading = await screen.findByText('Dokument löschen');
    const confirmContainer = confirmHeading.closest('.fixed') as HTMLElement;
    await user.click(within(confirmContainer).getByRole('button', { name: 'Löschen' }));

    await waitFor(() => {
      expect(api.deleteDocument).toHaveBeenCalledWith(55);
    });
  });
});
