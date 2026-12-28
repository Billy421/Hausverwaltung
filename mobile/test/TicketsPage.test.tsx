import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentDetail, MaintenanceTicketDetail } from '@hausverwaltung/shared';
import { AppProvider } from '../src/context/AppContext';
import { mobileApi } from '../src/lib/api';
import * as media from '../src/lib/media';
import { clearCache, clearQueue, setCache } from '../src/lib/offlineDb';
import { TicketsPage } from '../src/pages/TicketsPage';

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
  title: 'Wasserschaden im Schlafzimmer',
  description: 'Fleck an der Decke',
  category: 'repair',
  priority: 'urgent',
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

const SAMPLE_DOC: DocumentDetail = {
  id: 55,
  title: 'Wasserschaden Foto 1',
  category: 'maintenance',
  originalFilename: 'hv_foto_2026-12-28.jpg',
  mimeType: 'image/jpeg',
  fileSizeBytes: 12345,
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
  maintenanceTicketTitle: 'Wasserschaden im Schlafzimmer',
  notes: null,
  createdAt: '2026-12-28T10:05:00.000Z',
  updatedAt: '2026-12-28T10:05:00.000Z',
};

function renderTicketsPage() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <TicketsPage />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('TicketsPage (mobile) image preview and delete', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearCache();
    await clearQueue();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    await setCache('maintenanceTickets', [SAMPLE_TICKET]);
    await setCache('calendarTimeline', []);
    await setCache('units', []);
    await setCache('contacts', []);

    vi.spyOn(mobileApi, 'listDocuments').mockResolvedValue([SAMPLE_DOC]);
    vi.spyOn(mobileApi, 'fetchDocumentBlobUrl').mockResolvedValue('data:image/jpeg;base64,AAAA');
    vi.spyOn(mobileApi, 'deleteDocument').mockResolvedValue(undefined);
  });

  it('opens saved ticket image in fullscreen lightbox and keeps ticket sheet open when closed', async () => {
    const user = userEvent.setup();
    renderTicketsPage();

    await user.click(await screen.findByText('Wasserschaden im Schlafzimmer'));
    const openBtn = await screen.findByRole('button', { name: 'Bild öffnen: Wasserschaden Foto 1' });
    await user.click(openBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Wasserschaden Foto 1' });
    expect(within(dialog).getByText('Aufgenommen am 28.12.2026')).toBeInTheDocument();
    expect(within(dialog).getByAltText('Wasserschaden Foto 1')).toHaveAttribute(
      'src',
      'data:image/jpeg;base64,AAAA'
    );

    await user.click(within(dialog).getByRole('button', { name: 'Vorschau schließen' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Fleck an der Decke')).toBeInTheDocument();
  });

  it('confirms and deletes a saved ticket image', async () => {
    const user = userEvent.setup();
    renderTicketsPage();

    await user.click(await screen.findByText('Wasserschaden im Schlafzimmer'));
    const removeBtn = await screen.findByRole('button', {
      name: 'Bild entfernen: Wasserschaden Foto 1',
    });
    await user.click(removeBtn);

    const alertDialog = await screen.findByRole('alertdialog');
    expect(within(alertDialog).getByText('Bild löschen?')).toBeInTheDocument();
    await user.click(within(alertDialog).getByRole('button', { name: 'Löschen' }));

    await waitFor(() => {
      expect(mobileApi.deleteDocument).toHaveBeenCalledWith(55);
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Bild öffnen: Wasserschaden Foto 1' })
      ).not.toBeInTheDocument();
    });
  });

  it('previews and removes a pending photo before uploading in ticket detail sheet', async () => {
    const user = userEvent.setup();
    vi.spyOn(media, 'capturePhoto').mockResolvedValue({
      fileName: 'neu_foto.jpg',
      mimeType: 'image/jpeg',
      contentBase64: 'BBBB',
      previewUrl: 'data:image/jpeg;base64,BBBB',
      sizeBytes: 512,
      capturedDate: '2026-12-27',
    });

    renderTicketsPage();

    await user.click(await screen.findByText('Wasserschaden im Schlafzimmer'));
    await screen.findByRole('button', { name: 'Bild öffnen: Wasserschaden Foto 1' });

    await user.click(screen.getByRole('button', { name: 'Galerie' }));
    const openPendingBtn = await screen.findByRole('button', { name: 'Bild öffnen: neu_foto.jpg' });
    await user.click(openPendingBtn);

    const dialog = await screen.findByRole('dialog', { name: 'neu_foto.jpg' });
    expect(within(dialog).getByText('Aufgenommen am 27.12.2026')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Entfernen' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Bild öffnen: neu_foto.jpg' })
      ).not.toBeInTheDocument();
    });
  });
});
