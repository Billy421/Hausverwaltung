import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearCache, setCache } from '../src/lib/offlineDb';
import { MasterDataPage } from '../src/pages/MasterDataPage';

describe('MasterDataPage (alle Telefonnummern)', () => {
  beforeEach(async () => {
    await clearCache();

    await setCache('contacts', [
      {
        id: 1,
        category: 'craftsman',
        contactType: 'company',
        companyName: 'Sanitär Meier',
        salutation: null,
        firstName: 'Hans',
        lastName: 'Meier',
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
    ]);

    await setCache('tenants', [
      {
        id: 10,
        firstName: 'Anna',
        lastName: 'Schmidt',
        email: 'anna@example.de',
        phone: '0251 111222',
        mobile: '0151 3334445',
        iban: null,
        bic: null,
        notes: null,
        createdAt: '',
        updatedAt: '',
        leases: [],
      },
      {
        id: 11,
        firstName: 'Ben',
        lastName: 'Mobil',
        email: null,
        phone: null,
        mobile: '0160 7778889',
        iban: null,
        bic: null,
        notes: null,
        createdAt: '',
        updatedAt: '',
        leases: [],
      },
    ]);
  });

  it('shows both landline and mobile links for contacts and deduplicates identical numbers', async () => {
    render(<MasterDataPage />);

    const mobileLink = await screen.findByRole('link', { name: /Mobil: 0170 9876543/i });
    const phoneLink = screen.getByRole('link', { name: /Tel\.: 0251 123456/i });
    expect(mobileLink).toHaveAttribute('href', 'tel:0170 9876543');
    expect(phoneLink).toHaveAttribute('href', 'tel:0251 123456');

    const dupLinks = screen.getAllByRole('link', { name: /0171 5555555/i });
    expect(dupLinks).toHaveLength(1);
  });

  it('shows both landline and mobile links for tenants and mobile-only tenants', async () => {
    const user = userEvent.setup();
    render(<MasterDataPage />);

    await user.click(screen.getByRole('button', { name: 'Mieter' }));

    const tenantMobile = await screen.findByRole('link', { name: /Mobil: 0151 3334445/i });
    const tenantPhone = screen.getByRole('link', { name: /Tel\.: 0251 111222/i });
    expect(tenantMobile).toHaveAttribute('href', 'tel:0151 3334445');
    expect(tenantPhone).toHaveAttribute('href', 'tel:0251 111222');

    const onlyMobile = screen.getByRole('link', { name: /0160 7778889/i });
    expect(onlyMobile).toHaveAttribute('href', 'tel:0160 7778889');
  });
});
