import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../src/context/AppContext';
import { clearCache, clearQueue, listQueueItems, setCache } from '../src/lib/offlineDb';
import { MetersPage } from '../src/pages/MetersPage';

describe('MetersPage (mobile)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearCache();
    await clearQueue();
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    await setCache('meters', [
      {
        id: 1,
        propertyId: 1,
        unitId: 10,
        unitCode: 'WE 01',
        unitName: 'EG links',
        meterType: 'electricity',
        meterNumber: 'EL-100',
        location: 'Keller',
        measurementUnit: 'kWh',
        installedAt: null,
        deinstalledAt: null,
        calibrationValidUntil: null,
        isActive: true,
        notes: null,
        readingCount: 1,
        latestReading: {
          id: 5,
          meterId: 1,
          readingDate: '2026-11-30',
          readingValue: 1000,
          readingType: 'regular',
          readerName: null,
          notes: null,
          consumptionSincePrevious: null,
          createdAt: '',
          updatedAt: '',
        },
        previousReading: null,
        lastConsumption: null,
        createdAt: '',
        updatedAt: '',
      },
    ]);
  });

  it('shows plausibility warning for lower reading and queues entry offline', async () => {
    const user = userEvent.setup();
    render(
      <AppProvider>
        <MetersPage />
      </AppProvider>
    );

    const meterCard = await screen.findByText('EL-100');
    await user.click(meterCard);

    const input = await screen.findByLabelText(/Neuer Zählerstand/i);
    await user.type(input, '950');

    expect(await screen.findByRole('alert')).toHaveTextContent(/niedriger als der Vorwert/i);

    await user.clear(input);
    await user.type(input, '1250,5');

    const submitBtn = screen.getByRole('button', { name: /Offline in Warteschlange speichern/i });
    await user.click(submitBtn);

    await waitFor(async () => {
      const q = await listQueueItems();
      expect(q).toHaveLength(1);
      expect(q[0].payload.type).toBe('meter_reading');
      if (q[0].payload.type === 'meter_reading') {
        expect(q[0].payload.reading.readingValue).toBe(1250.5);
      }
    });
  });
});
