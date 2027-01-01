import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  formatDateDe,
  METER_READING_TYPE_LABELS,
  METER_TYPE_LABELS,
  type MeterDetail,
  type MeterReadingType,
  type MeterType,
} from '@hausverwaltung/shared';
import {
  AlertTriangle,
  Camera,
  ChevronRight,
  Clock,
  ImagePlus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { MeterPhotoScanSheet } from '../components/MeterPhotoScanSheet';
import { useApp } from '../context/AppContext';
import { isNetworkOrServerError, mobileApi } from '../lib/api';
import { capturePhoto, type PickedMediaFile } from '../lib/media';
import {
  CACHE_CHANGED_EVENT,
  enqueueItem,
  getCache,
  setCache,
} from '../lib/offlineDb';
import { storage } from '../lib/storage';

const METER_FILTERS: Array<{ value: MeterType | 'all'; label: string }> = [
  { value: 'all', label: 'Alle' },
  { value: 'electricity', label: 'Strom' },
  { value: 'cold_water', label: 'Kaltwasser' },
  { value: 'hot_water', label: 'Warmwasser' },
  { value: 'heating', label: 'Heizung' },
  { value: 'gas', label: 'Gas' },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseReadingNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function MetersPage() {
  const { isOnline, queueItems, showToast, refreshQueue } = useApp();
  const [meters, setMeters] = useState<MeterDetail[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<MeterType | 'all'>('all');

  const [selectedMeter, setSelectedMeter] = useState<MeterDetail | null>(null);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [readingValueStr, setReadingValueStr] = useState('');
  const [readingDate, setReadingDate] = useState(todayIso());
  const [readingType, setReadingType] = useState<MeterReadingType>('regular');
  const [readerName, setReaderName] = useState('');
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<PickedMediaFile | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadMeters = async () => {
    const cached = await getCache('meters');
    if (cached?.value) {
      setMeters(cached.value);
    }
  };

  useEffect(() => {
    void loadMeters();
    void storage.getDefaultReaderName().then((name) => {
      if (name) setReaderName(name);
    });
    window.addEventListener(CACHE_CHANGED_EVENT, loadMeters);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadMeters);
  }, []);

  const queuedByMeterId = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of queueItems) {
      if (item.payload.type === 'meter_reading') {
        map.set(item.payload.meterId, (map.get(item.payload.meterId) ?? 0) + 1);
      }
    }
    return map;
  }, [queueItems]);

  const filteredMeters = useMemo(() => {
    const term = search.trim().toLowerCase();
    return meters.filter((m) => {
      if (typeFilter !== 'all' && m.meterType !== typeFilter) return false;
      if (!term) return true;
      return (
        m.meterNumber.toLowerCase().includes(term) ||
        (m.location ?? '').toLowerCase().includes(term) ||
        (m.unitCode ?? '').toLowerCase().includes(term) ||
        (m.unitName ?? '').toLowerCase().includes(term)
      );
    });
  }, [meters, search, typeFilter]);

  const groupedMeters = useMemo(() => {
    const groups = new Map<string, MeterDetail[]>();
    for (const m of filteredMeters) {
      const key = m.unitId ? `${m.unitCode ?? 'Einheit'} · ${m.unitName ?? ''}`.trim() : 'Allgemein / Haus';
      const list = groups.get(key) ?? [];
      list.push(m);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [filteredMeters]);

  const openMeterSheet = (meter: MeterDetail) => {
    setSelectedMeter(meter);
    setReadingValueStr('');
    setReadingDate(todayIso());
    setReadingType('regular');
    setNotes('');
    setPhoto(null);
    setFormError(null);
  };

  const parsedValue = parseReadingNumber(readingValueStr);
  const previousValue = selectedMeter?.latestReading?.readingValue ?? null;
  const allowsReset = readingType === 'initial' || readingType === 'meter_change';
  const isLowerThanPrevious =
    parsedValue !== null &&
    previousValue !== null &&
    !allowsReset &&
    parsedValue < previousValue;
  const deltaConsumption =
    parsedValue !== null && previousValue !== null && !allowsReset && parsedValue >= previousValue
      ? Math.round((parsedValue - previousValue) * 1000) / 1000
      : null;

  const handlePhoto = async (source: 'camera' | 'gallery') => {
    try {
      const picked = await capturePhoto(source);
      if (picked) setPhoto(picked);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Foto konnte nicht geladen werden.', 'error');
    }
  };

  const handleSaveReading = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMeter) return;
    setFormError(null);

    if (parsedValue === null) {
      setFormError('Bitte geben Sie einen gültigen Zählerstand ein (z. B. 1234,5).');
      return;
    }

    const readingInput = {
      readingDate,
      readingValue: parsedValue,
      readingType,
      readerName: readerName.trim() || null,
      notes: notes.trim() || null,
    };

    const meterLabel = `${METER_TYPE_LABELS[selectedMeter.meterType]} #${selectedMeter.meterNumber}`;
    const photoAttachment = photo
      ? {
          fileName: photo.fileName,
          mimeType: photo.mimeType,
          contentBase64: photo.contentBase64,
          title: `Zählerfoto ${meterLabel} (${formatDateDe(readingDate)})`,
          documentDate: readingDate,
        }
      : undefined;

    setSaving(true);
    try {
      await storage.setDefaultReaderName(readerName);

      if (isOnline) {
        try {
          const updated = await mobileApi.createMeterReading(selectedMeter.id, readingInput);
          const createdReading =
            updated.readings.find(
              (r) =>
                r.readingDate === readingInput.readingDate &&
                r.readingValue === readingInput.readingValue
            ) ?? updated.readings[0];

          if (photoAttachment && createdReading) {
            await mobileApi.uploadDocument({
              title: photoAttachment.title,
              category: 'meter_reading',
              fileName: photoAttachment.fileName,
              mimeType: photoAttachment.mimeType,
              contentBase64: photoAttachment.contentBase64,
              documentDate: photoAttachment.documentDate,
              meterReadingId: createdReading.id,
              unitId: selectedMeter.unitId ?? undefined,
            });
          }

          // Cache lokal aktualisieren
          const updatedList = meters.map((m) =>
            m.id === selectedMeter.id
              ? {
                  ...m,
                  latestReading: createdReading ?? m.latestReading,
                  readingCount: m.readingCount + 1,
                }
              : m
          );
          setMeters(updatedList);
          await setCache('meters', updatedList);

          showToast(`Zählerstand ${parsedValue} gespeichert.`, 'success');
          setSelectedMeter(null);
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            setFormError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
            return;
          }
        }
      }

      await enqueueItem(`Zählerstand ${meterLabel}: ${parsedValue}`, {
        type: 'meter_reading',
        meterId: selectedMeter.id,
        meterLabel,
        reading: readingInput,
        photo: photoAttachment,
      });
      await refreshQueue();
      showToast('Offline gespeichert – wird automatisch synchronisiert.', 'info');
      setSelectedMeter(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setScanSheetOpen(true)}
        className="flex min-h-[50px] w-full items-center justify-between gap-3 rounded-2xl border border-emerald-700/30 bg-emerald-50 px-4 py-3 text-left shadow-xs transition active:scale-[0.99]"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-emerald-950">
              Zähler per Foto erkennen (KI)
            </p>
            <p className="text-xs text-emerald-800/90">
              Ein oder mehrere Zähler fotografieren &amp; automatisch eintragen
            </p>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
      </button>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Zählernummer, Einheit oder Standort…"
          className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {METER_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setTypeFilter(f.value)}
            className={`min-h-[36px] shrink-0 rounded-full border px-3.5 text-xs font-medium transition ${
              typeFilter === f.value
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {groupedMeters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Keine Zähler gefunden. Bitte synchronisieren Sie die Daten, falls noch keine Zähler geladen wurden.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedMeters.map(([groupLabel, groupItems]) => (
            <section key={groupLabel} className="space-y-2">
              <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {groupLabel}
              </h2>
              <div className="space-y-2">
                {groupItems.map((meter) => {
                  const queuedCount = queuedByMeterId.get(meter.id) ?? 0;
                  return (
                    <button
                      key={meter.id}
                      type="button"
                      onClick={() => openMeterSheet(meter)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition active:scale-[0.99]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {METER_TYPE_LABELS[meter.meterType]}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-600">
                            {meter.meterNumber}
                          </span>
                          {queuedCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              <Clock className="h-3 w-3" />
                              Wartet auf Sync
                            </span>
                          )}
                        </div>
                        {meter.location && (
                          <p className="truncate text-xs text-slate-500">
                            {meter.location}
                          </p>
                        )}
                        <p className="text-xs text-slate-600">
                          {meter.latestReading ? (
                            <>
                              Vorwert:{' '}
                              <strong>
                                {meter.latestReading.readingValue.toLocaleString('de-DE')}{' '}
                                {meter.measurementUnit}
                              </strong>{' '}
                              ({formatDateDe(meter.latestReading.readingDate)})
                            </>
                          ) : (
                            'Noch keine Ablesung vorhanden'
                          )}
                        </p>
                      </div>
                      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {selectedMeter && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="safe-bottom max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {METER_TYPE_LABELS[selectedMeter.meterType]} #{selectedMeter.meterNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedMeter.unitCode ? `${selectedMeter.unitCode} · ` : 'Allgemein / Haus · '}
                  {selectedMeter.location ?? 'Ohne Standort'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Schließen"
                onClick={() => setSelectedMeter(null)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedMeter.latestReading && (
              <div className="mb-4 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                Letzter Stand:{' '}
                <strong>
                  {selectedMeter.latestReading.readingValue.toLocaleString('de-DE')}{' '}
                  {selectedMeter.measurementUnit}
                </strong>{' '}
                am {formatDateDe(selectedMeter.latestReading.readingDate)}
              </div>
            )}

            <form onSubmit={handleSaveReading} className="space-y-4">
              <div>
                <label
                  htmlFor="meter-reading-value"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Neuer Zählerstand ({selectedMeter.measurementUnit})
                </label>
                <input
                  id="meter-reading-value"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  placeholder={previousValue !== null ? String(previousValue).replace('.', ',') : '0,0'}
                  value={readingValueStr}
                  onChange={(e) => setReadingValueStr(e.target.value)}
                  className="min-h-[52px] w-full rounded-xl border border-slate-300 bg-white px-4 text-xl font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
                {deltaConsumption !== null && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    Verbrauch seit Vorwert: +{deltaConsumption.toLocaleString('de-DE')}{' '}
                    {selectedMeter.measurementUnit}
                  </p>
                )}
                {isLowerThanPrevious && (
                  <div
                    role="alert"
                    className="mt-2 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Warnung: Der Wert ist niedriger als der Vorwert (
                      {previousValue?.toLocaleString('de-DE')} {selectedMeter.measurementUnit}). Bei
                      einem Zählerwechsel bitte die Ableseart anpassen.
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="meter-reading-date"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Ablesedatum
                  </label>
                  <input
                    id="meter-reading-date"
                    type="date"
                    required
                    value={readingDate}
                    onChange={(e) => setReadingDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="meter-reading-type"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Art
                  </label>
                  <select
                    id="meter-reading-type"
                    value={readingType}
                    onChange={(e) => setReadingType(e.target.value as MeterReadingType)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
                  >
                    {Object.entries(METER_READING_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="meter-reader-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Ableser (optional)
                </label>
                <input
                  id="meter-reader-name"
                  type="text"
                  value={readerName}
                  onChange={(e) => setReaderName(e.target.value)}
                  placeholder="z. B. Michael"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-700">
                  Zählerfoto (optional)
                </p>
                {photo ? (
                  <div className="relative overflow-hidden rounded-xl border border-slate-200">
                    {photo.previewUrl && (
                      <img
                        src={photo.previewUrl}
                        alt="Zählerfoto Vorschau"
                        className="max-h-44 w-full object-cover"
                      />
                    )}
                    <div className="flex items-center justify-between bg-slate-50 px-3 py-2 text-xs">
                      <span className="truncate">{photo.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setPhoto(null)}
                        className="inline-flex items-center gap-1 font-medium text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Entfernen
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handlePhoto('camera')}
                      className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      <Camera className="h-4 w-4" />
                      Kamera
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePhoto('gallery')}
                      className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      <ImagePlus className="h-4 w-4" />
                      Galerie
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="meter-reading-notes"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Notiz (optional)
                </label>
                <input
                  id="meter-reading-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>

              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="min-h-[48px] w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60"
              >
                {saving
                  ? 'Wird gespeichert…'
                  : isOnline
                    ? 'Zählerstand speichern'
                    : 'Offline in Warteschlange speichern'}
              </button>
            </form>
          </div>
        </div>
      )}
      <MeterPhotoScanSheet
        open={scanSheetOpen}
        onClose={() => setScanSheetOpen(false)}
        isOnline={isOnline}
        meters={meters}
        defaultReaderName={readerName}
        onShowToast={showToast}
        onSaved={async () => {
          try {
            const fresh = await mobileApi.listMeters();
            setMeters(fresh);
            await setCache('meters', fresh);
          } catch {
            // Bei Fehler bleibt bestehender Cache erhalten
          }
        }}
      />
    </div>
  );
}
