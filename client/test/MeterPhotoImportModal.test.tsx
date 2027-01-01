import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AiVisionConfigStatus,
  ExtractMeterReadingsResult,
  MeterDetail,
} from '@hausverwaltung/shared';
import { MeterPhotoImportModal } from '../src/components/meters/MeterPhotoImportModal';
import { AiVisionSettingsCard } from '../src/components/settings/AiVisionSettingsCard';
import { ToastProvider } from '../src/components/ui/ToastProvider';
import { api } from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getAiVisionConfig: vi.fn(),
      updateAiVisionConfig: vi.fn(),
      testAiVisionConnection: vi.fn(),
      listAiVisionModels: vi.fn(),
      listMeters: vi.fn(),
      extractMeterReadingsFromPhotos: vi.fn(),
      createMeterReadingsBatch: vi.fn(),
    },
  };
});

const SAMPLE_METERS: MeterDetail[] = [
  {
    id: 1,
    propertyId: 1,
    unitId: null,
    unitCode: null,
    unitName: null,
    meterType: 'electricity',
    meterNumber: '1EMH0012345678',
    location: 'Keller',
    measurementUnit: 'kWh',
    installedAt: null,
    deinstalledAt: null,
    calibrationValidUntil: null,
    isActive: true,
    notes: null,
    readingCount: 1,
    latestReading: {
      id: 10,
      meterId: 1,
      readingDate: '2026-01-01',
      readingValue: 14000,
      readingType: 'initial',
      readerName: null,
      notes: null,
      consumptionSincePrevious: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    previousReading: null,
    lastConsumption: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    propertyId: 1,
    unitId: 3,
    unitCode: 'WE-01',
    unitName: 'EG links',
    meterType: 'cold_water',
    meterNumber: 'W-987654',
    location: 'Bad',
    measurementUnit: 'm³',
    installedAt: null,
    deinstalledAt: null,
    calibrationValidUntil: null,
    isActive: true,
    notes: null,
    readingCount: 1,
    latestReading: {
      id: 11,
      meterId: 2,
      readingDate: '2026-01-01',
      readingValue: 120.5,
      readingType: 'initial',
      readerName: null,
      notes: null,
      consumptionSincePrevious: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    previousReading: null,
    lastConsumption: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

describe('KI-Zählererkennung UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('konfiguriert KI-Anbieter und testet die Verbindung in AiVisionSettingsCard', async () => {
    const user = userEvent.setup();
    const initialCfg: AiVisionConfigStatus = {
      provider: 'disabled',
      model: '',
      baseUrl: null,
      hasApiKey: false,
      apiKeyPreview: null,
      configured: false,
      updatedAt: null,
    };
    const savedCfg: AiVisionConfigStatus = {
      provider: 'gemini',
      model: 'gemini-3-flash-preview',
      baseUrl: null,
      hasApiKey: true,
      apiKeyPreview: 'AIza…9999',
      configured: true,
      updatedAt: '2027-01-01T09:00:00Z',
    };

    vi.mocked(api.getAiVisionConfig)
      .mockResolvedValueOnce(initialCfg)
      .mockResolvedValue(savedCfg);
    vi.mocked(api.listAiVisionModels).mockResolvedValue({
      provider: 'gemini',
      models: [
        { id: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash' },
        { id: 'gemini-3-flash-preview', displayName: 'Gemini 3 Flash Preview' },
      ],
    });
    vi.mocked(api.updateAiVisionConfig).mockResolvedValue(savedCfg);
    vi.mocked(api.testAiVisionConnection).mockResolvedValue({
      ok: true,
      provider: 'gemini',
      model: 'gemini-3-flash-preview',
      message: 'Verbindung erfolgreich (gemini-3-flash-preview, 210 ms).',
      latencyMs: 210,
    });

    renderWithProviders(<AiVisionSettingsCard />);

    const providerSelect = await screen.findByLabelText('KI-Anbieter');
    await user.selectOptions(providerSelect, 'gemini');

    const keyInput = screen.getByLabelText(/^API-Schlüssel \(/i);
    await user.type(keyInput, 'AIzaTestKey9999');

    // Live-Modelle vom Anbieter laden und auswählen
    await user.click(screen.getByRole('button', { name: /Verfügbare Modelle laden/i }));
    const liveSelect = await screen.findByLabelText('Geladene Modelle vom Anbieter');
    await user.selectOptions(liveSelect, 'gemini-3-flash-preview');

    await user.click(screen.getByRole('button', { name: 'Einstellungen speichern' }));

    await waitFor(() => {
      expect(api.updateAiVisionConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'gemini',
          model: 'gemini-3-flash-preview',
          apiKey: 'AIzaTestKey9999',
        })
      );
    });

    const testBtn = await screen.findByRole('button', { name: /Verbindung testen/i });
    await waitFor(() => expect(testBtn).toBeEnabled());
    await user.click(testBtn);

    const statusBanner = await screen.findByRole('status');
    expect(statusBanner).toHaveTextContent(
      /Verbindung erfolgreich \(gemini-3-flash-preview, 210 ms\)\./
    );
  });

  it('analysiert ein Foto mit mehreren Zählern und speichert mit standardmäßig aktivem Fotobeleg', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    vi.mocked(api.getAiVisionConfig).mockResolvedValue({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      baseUrl: null,
      hasApiKey: true,
      apiKeyPreview: 'AIza…9999',
      configured: true,
      updatedAt: '2027-01-01T09:00:00Z',
    });
    vi.mocked(api.listMeters).mockResolvedValue(SAMPLE_METERS);

    const mockResult: ExtractMeterReadingsResult = {
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      photoCount: 1,
      photoErrors: [],
      warnings: [],
      candidates: [
        {
          candidateId: 'p0-m0',
          photoIndex: 0,
          photoFileName: 'schrank.jpg',
          capturedDate: '2026-12-31',
          detectedMeterNumber: '1EMH0012345678',
          detectedReadingValue: 14500.2,
          detectedUnit: 'kWh',
          detectedMeterType: 'electricity',
          obisCode: '1.8.0',
          confidence: 'high',
          aiNote: null,
          matchedMeterId: 1,
          matchedMeterNumber: '1EMH0012345678',
          matchedMeterType: 'electricity',
          matchedMeasurementUnit: 'kWh',
          matchedUnitLabel: 'Haus (Allgemein)',
          matchedLocation: 'Keller',
          matchMethod: 'exact',
          previousReadingValue: 14000,
          previousReadingDate: '2026-01-01',
          computedConsumption: 500.2,
          warnings: [],
        },
        {
          candidateId: 'p0-m1',
          photoIndex: 0,
          photoFileName: 'schrank.jpg',
          capturedDate: '2026-12-31',
          detectedMeterNumber: 'W-987654',
          detectedReadingValue: 132.8,
          detectedUnit: 'm³',
          detectedMeterType: 'cold_water',
          obisCode: null,
          confidence: 'high',
          aiNote: null,
          matchedMeterId: 2,
          matchedMeterNumber: 'W-987654',
          matchedMeterType: 'cold_water',
          matchedMeasurementUnit: 'm³',
          matchedUnitLabel: 'WE-01 · EG links',
          matchedLocation: 'Bad',
          matchMethod: 'exact',
          previousReadingValue: 120.5,
          previousReadingDate: '2026-01-01',
          computedConsumption: 12.3,
          warnings: [],
        },
      ],
    };

    vi.mocked(api.extractMeterReadingsFromPhotos).mockResolvedValue(mockResult);
    vi.mocked(api.createMeterReadingsBatch).mockResolvedValue({
      createdCount: 2,
      attachedPhotoCount: 1,
      createdReadingIds: [101, 102],
      attachedDocumentIds: [55],
    });

    renderWithProviders(
      <MeterPhotoImportModal
        open={true}
        onClose={onClose}
        meters={SAMPLE_METERS}
        onSaved={onSaved}
      />
    );

    const fileInput = screen.getByLabelText('Zählerfotos auswählen');
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'schrank.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const analyzeBtn = await screen.findByRole('button', { name: /Fotos analysieren \(1\)/i });
    await waitFor(() => expect(analyzeBtn).toBeEnabled());
    await user.click(analyzeBtn);

    expect((await screen.findAllByText(/1EMH0012345678/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/W-987654/).length).toBeGreaterThan(0);

    // Standardmäßig "Fotos als Beleg anhängen" aktiv
    const attachCheckbox = screen.getByLabelText('Fotos als Beleg anhängen') as HTMLInputElement;
    expect(attachCheckbox.checked).toBe(true);

    const saveBtn = screen.getByRole('button', { name: /2 Ablesungen speichern/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(api.createMeterReadingsBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          attachPhotos: true,
          entries: expect.arrayContaining([
            expect.objectContaining({
              meterId: 1,
              readingValue: 14500.2,
              photoIndex: 0,
            }),
            expect.objectContaining({
              meterId: 2,
              readingValue: 132.8,
              photoIndex: 0,
            }),
          ]),
        })
      );
    });
    expect(onSaved).toHaveBeenCalled();
  });
});
