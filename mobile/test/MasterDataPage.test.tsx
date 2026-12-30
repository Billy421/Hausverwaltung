import { StrictMode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contact, TenantWithLeases } from '@hausverwaltung/shared';
import { AppProvider } from '../src/context/AppContext';
import { mobileApi } from '../src/lib/api';
import { clearCache, clearQueue, getCache, listQueueItems, setCache } from '../src/lib/offlineDb';
import { MasterDataPage } from '../src/pages/MasterDataPage';

const INITIAL_CONTACTS: Contact[] = [
  {
    id: 1,
    category: 'craftsman',
    contactType: 'company',
    companyName: 'Sanitär Meier',
    salutation: null,
    firstName: 'Hans',
    lastName: 'Meier',
    displayName: 'Sanitär Meier',
    trade: 'SHK',
    email: 'info@meier.de',
    phone: '0251 123456',
    mobile: '0170 9876543',
    website: null,
    street: null,
    postalCode: null,
    city: null,
    iban: null,
    bic: null,
    customerNumber: null,
    creditorNumber: null,
    notes: null,
    isFavorite: false,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 2,
    category: 'service_provider',
    contactType: 'person',
    companyName: null,
    salutation: null,
    firstName: 'Eva',
    lastName: 'Gleich',
    displayName: 'Eva Gleich',
    trade: null,
    email: null,
    phone: '0171 5555555',
    mobile: '0171 5555555',
    website: null,
    street: null,
    postalCode: null,
    city: null,
    iban: null,
    bic: null,
    customerNumber: null,
    creditorNumber: null,
    notes: null,
    isFavorite: false,
    createdAt: '',
    updatedAt: '',
  },
];

const INITIAL_TENANTS: TenantWithLeases[] = [
  {
    id: 10,
    salutation: null,
    firstName: 'Anna',
    lastName: 'Schmidt',
    fullName: 'Anna Schmidt',
    activeUnitLabels: [],
    email: 'anna@example.de',
    phone: '0251 111222',
    mobile: '0151 3334445',
    iban: null,
    bic: null,
    birthDate: null,
    previousAddress: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
    leases: [],
  },
  {
    id: 11,
    salutation: null,
    firstName: 'Ben',
    lastName: 'Mobil',
    fullName: 'Ben Mobil',
    activeUnitLabels: [],
    email: null,
    phone: null,
    mobile: '0160 7778889',
    iban: null,
    bic: null,
    birthDate: null,
    previousAddress: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
    leases: [],
  },
];

function renderMasterDataPage() {
  return render(
    <AppProvider>
      <MasterDataPage />
    </AppProvider>
  );
}

describe('MasterDataPage', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearCache();
    await clearQueue();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    await setCache('contacts', INITIAL_CONTACTS);
    await setCache('tenants', INITIAL_TENANTS);
  });

  it('shows both landline and mobile links for contacts and deduplicates identical numbers', async () => {
    renderMasterDataPage();

    const mobileLink = await screen.findByRole('link', { name: /Mobil: 0170 9876543/i });
    const phoneLink = screen.getByRole('link', { name: /Tel\.: 0251 123456/i });
    expect(mobileLink).toHaveAttribute('href', 'tel:0170 9876543');
    expect(phoneLink).toHaveAttribute('href', 'tel:0251 123456');

    const emailLink = screen.getByRole('link', { name: 'info@meier.de' });
    expect(emailLink).toHaveAttribute('href', 'mailto:info@meier.de');

    const dupLinks = screen.getAllByRole('link', { name: /0171 5555555/i });
    expect(dupLinks).toHaveLength(1);
  });

  it('shows both landline and mobile links for tenants and mobile-only tenants', async () => {
    const user = userEvent.setup();
    renderMasterDataPage();

    await user.click(screen.getByRole('button', { name: 'Mieter' }));

    const tenantMobile = await screen.findByRole('link', { name: /Mobil: 0151 3334445/i });
    const tenantPhone = screen.getByRole('link', { name: /Tel\.: 0251 111222/i });
    expect(tenantMobile).toHaveAttribute('href', 'tel:0151 3334445');
    expect(tenantPhone).toHaveAttribute('href', 'tel:0251 111222');

    const emailLink = screen.getByRole('link', { name: 'anna@example.de' });
    expect(emailLink).toHaveAttribute('href', 'mailto:anna@example.de');

    const onlyMobile = screen.getByRole('link', { name: /0160 7778889/i });
    expect(onlyMobile).toHaveAttribute('href', 'tel:0160 7778889');
  });

  it('updates contact phone, mobile, and email online and allows clearing email', async () => {
    const user = userEvent.setup();
    const updateContactSpy = vi.spyOn(mobileApi, 'updateContact').mockResolvedValue({
      ...INITIAL_CONTACTS[0],
      phone: '0251 999000',
      mobile: '0170 0001112',
      email: null,
    });

    renderMasterDataPage();

    await user.click(
      await screen.findByRole('button', { name: 'Kontaktdaten bearbeiten: Sanitär Meier (Hans Meier)' })
    );

    const dialog = await screen.findByRole('dialog');
    const mobileInput = within(dialog).getByLabelText('Mobil');
    const phoneInput = within(dialog).getByLabelText('Telefon (Festnetz)');
    const emailInput = within(dialog).getByLabelText('E-Mail-Adresse');

    await user.clear(mobileInput);
    await user.type(mobileInput, '0170 0001112');
    await user.clear(phoneInput);
    await user.type(phoneInput, '0251 999000');
    await user.clear(emailInput);

    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(updateContactSpy).toHaveBeenCalledWith(1, {
        mobile: '0170 0001112',
        phone: '0251 999000',
        email: null,
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: /Mobil: 0170 0001112/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tel\.: 0251 999000/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'info@meier.de' })).not.toBeInTheDocument();

    const cached = await getCache('contacts');
    const updatedContact = cached?.value.find((c) => c.id === 1);
    expect(updatedContact?.email).toBeNull();
    expect(updatedContact?.phone).toBe('0251 999000');
  });

  it('updates tenant phone, mobile, and email online', async () => {
    const user = userEvent.setup();
    const updateTenantSpy = vi.spyOn(mobileApi, 'updateTenant').mockResolvedValue({
      ...INITIAL_TENANTS[0],
      phone: '0251 444555',
      mobile: '0151 6667778',
      email: 'anna.neu@example.de',
    });

    renderMasterDataPage();

    await user.click(screen.getByRole('button', { name: 'Mieter' }));
    await user.click(
      await screen.findByRole('button', { name: 'Kontaktdaten bearbeiten: Anna Schmidt' })
    );

    const dialog = await screen.findByRole('dialog');
    const mobileInput = within(dialog).getByLabelText('Mobil');
    const phoneInput = within(dialog).getByLabelText('Telefon (Festnetz)');
    const emailInput = within(dialog).getByLabelText('E-Mail-Adresse');

    await user.clear(mobileInput);
    await user.type(mobileInput, '0151 6667778');
    await user.clear(phoneInput);
    await user.type(phoneInput, '0251 444555');
    await user.clear(emailInput);
    await user.type(emailInput, 'anna.neu@example.de');

    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(updateTenantSpy).toHaveBeenCalledWith(10, {
        mobile: '0151 6667778',
        phone: '0251 444555',
        email: 'anna.neu@example.de',
      });
    });

    expect(await screen.findByRole('link', { name: 'anna.neu@example.de' })).toHaveAttribute(
      'href',
      'mailto:anna.neu@example.de'
    );

    const cached = await getCache('tenants');
    const updatedTenant = cached?.value.find((t) => t.id === 10);
    expect(updatedTenant?.email).toBe('anna.neu@example.de');
  });

  it('validates email format on blur/submit and clears error once corrected', async () => {
    const user = userEvent.setup();
    const updateContactSpy = vi.spyOn(mobileApi, 'updateContact');

    renderMasterDataPage();

    await user.click(
      await screen.findByRole('button', { name: 'Kontaktdaten bearbeiten: Sanitär Meier (Hans Meier)' })
    );

    const dialog = await screen.findByRole('dialog');
    const emailInput = within(dialog).getByLabelText('E-Mail-Adresse');

    await user.clear(emailInput);
    await user.type(emailInput, 'keine-email');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    expect(
      await within(dialog).findByText(
        'Bitte geben Sie eine gültige E-Mail-Adresse ein (z. B. name@beispiel.de).'
      )
    ).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(updateContactSpy).not.toHaveBeenCalled();

    await user.clear(emailInput);
    await user.type(emailInput, 'gueltig@meier.de');
    expect(emailInput).toHaveAttribute('aria-invalid', 'false');
    expect(
      within(dialog).queryByText(
        'Bitte geben Sie eine gültige E-Mail-Adresse ein (z. B. name@beispiel.de).'
      )
    ).not.toBeInTheDocument();
  });

  it('queues contact updates offline and shows pending sync badge', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const updateContactSpy = vi.spyOn(mobileApi, 'updateContact');

    renderMasterDataPage();

    await user.click(
      await screen.findByRole('button', { name: 'Kontaktdaten bearbeiten: Sanitär Meier (Hans Meier)' })
    );

    const dialog = await screen.findByRole('dialog');
    const emailInput = within(dialog).getByLabelText('E-Mail-Adresse');
    await user.clear(emailInput);
    await user.type(emailInput, 'offline@meier.de');

    await user.click(within(dialog).getByRole('button', { name: 'Offline speichern' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(updateContactSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'offline@meier.de' })).toBeInTheDocument();
    expect(screen.getByText('Wartet auf Sync')).toBeInTheDocument();

    const queue = await listQueueItems();
    expect(queue).toHaveLength(1);
    expect(queue[0].payload).toEqual({
      type: 'contact_update',
      contactId: 1,
      contactLabel: 'Sanitär Meier (Hans Meier)',
      patch: {
        mobile: '0170 9876543',
        phone: '0251 123456',
        email: 'offline@meier.de',
      },
    });
  });

  it('stays open in StrictMode even when dialog close fires asynchronously', async () => {
    const user = userEvent.setup();
    const originalClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function asyncClose(returnValue?: string) {
      if (returnValue !== undefined) {
        this.returnValue = returnValue;
      }
      this.removeAttribute('open');
      queueMicrotask(() => {
        this.dispatchEvent(new Event('close'));
      });
    };

    try {
      render(
        <StrictMode>
          <AppProvider>
            <MasterDataPage />
          </AppProvider>
        </StrictMode>
      );

      await user.click(
        await screen.findByRole('button', {
          name: 'Kontaktdaten bearbeiten: Sanitär Meier (Hans Meier)',
        })
      );

      const dialog = await screen.findByRole('dialog');
      await Promise.resolve();
      await waitFor(() => {
        expect(dialog).toBeInTheDocument();
        expect(within(dialog).getByLabelText('Mobil')).toBeInTheDocument();
      });
    } finally {
      HTMLDialogElement.prototype.close = originalClose;
    }
  });
});
