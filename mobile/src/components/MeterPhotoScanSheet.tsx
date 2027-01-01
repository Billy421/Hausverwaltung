import { useEffect, useMemo, useState } from 'react';
import {
  AI_VISION_PROVIDER_LABELS,
  METER_PHOTO_CONFIDENCE_LABELS,
  METER_PHOTO_MATCH_METHOD_LABELS,
  METER_READING_TYPE_LABELS,
  METER_TYPE_LABELS,
  formatDateDe,
  formatMeterValue,
  todayIsoDate,
  type AiVisionConfigStatus,
  type ExtractMeterReadingsResult,
  type MeterDetail,
  type MeterPhotoConfidence,
  type MeterPhotoMatchMethod,
  type MeterReadingType,
} from '@hausverwaltung/shared';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { mobileApi } from '../lib/api';
import { capturePhoto, pickMultiplePhotos, type PickedMediaFile } from '../lib/media';
import { storage } from '../lib/storage';

interface MeterPhotoScanSheetProps {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  meters: MeterDetail[];
  defaultReaderName: string;
  onShowToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onSaved: () => Promise<void>;
}

interface MobileCandidateRow {
  rowId: string;
  selected: boolean;
  photoIndex: number | null;
  detectedMeterNumber: string | null;
  obisCode: string | null;
  confidence: MeterPhotoConfidence;
  matchMethod: MeterPhotoMatchMethod;
  aiNote: string | null;
  serverWarnings: string[];
  meterId: number | null;
  readingValueStr: string;
  readingDate: string;
  readingType: MeterReadingType;
  notes: string;
}

const MAX_PHOTOS = 10;

function parseReadingNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1000) / 1000;
}

function formatMeterOption(m: MeterDetail): string {
  const unit = m.unitCode ? m.unitCode : 'Haus';
  return `#${m.meterNumber} · ${METER_TYPE_LABELS[m.meterType]} (${unit})`;
}

export function MeterPhotoScanSheet({
  open,
  onClose,
  isOnline,
  meters,
  defaultReaderName,
  onShowToast,
  onSaved,
}: MeterPhotoScanSheetProps) {
  const [step, setStep] = useState<'select' | 'review'>('select');
  const [photos, setPhotos] = useState<PickedMediaFile[]>([]);
  const [aiConfig, setAiConfig] = useState<AiVisionConfigStatus | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [result, setResult] = useState<ExtractMeterReadingsResult | null>(null);
  const [rows, setRows] = useState<MobileCandidateRow[]>([]);
  const [readerName, setReaderName] = useState(defaultReaderName);
  const [attachPhotos, setAttachPhotos] = useState(true);
  const [previewPhoto, setPreviewPhoto] = useState<PickedMediaFile | null>(null);

  const meterById = useMemo(() => new Map(meters.map((m) => [m.id, m])), [meters]);

  useEffect(() => {
    setReaderName(defaultReaderName);
  }, [defaultReaderName]);

  useEffect(() => {
    if (!open || !isOnline) return;
    let active = true;
    setLoadingConfig(true);
    mobileApi
      .getAiVisionConfig()
      .then((cfg) => {
        if (active) setAiConfig(cfg);
      })
      .catch(() => {
        if (active) setAiConfig(null);
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, [open, isOnline]);

  if (!open) return null;

  const resetAndClose = () => {
    if (analyzing || saving) return;
    setStep('select');
    setPhotos([]);
    setResult(null);
    setRows([]);
    setErrorMsg(null);
    setAttachPhotos(true);
    setPreviewPhoto(null);
    onClose();
  };

  const handleCaptureCamera = async () => {
    if (photos.length >= MAX_PHOTOS) {
      onShowToast(`Maximal ${MAX_PHOTOS} Fotos gleichzeitig.`, 'error');
      return;
    }
    try {
      const picked = await capturePhoto('camera');
      if (picked) {
        setPhotos((prev) => [...prev, picked]);
        setErrorMsg(null);
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Foto konnte nicht aufgenommen werden.', 'error');
    }
  };

  const handlePickGallery = async () => {
    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      onShowToast(`Maximal ${MAX_PHOTOS} Fotos gleichzeitig.`, 'error');
      return;
    }
    try {
      const picked = await pickMultiplePhotos(remaining);
      if (picked.length > 0) {
        setPhotos((prev) => [...prev, ...picked]);
        setErrorMsg(null);
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Fotos konnten nicht geladen werden.', 'error');
    }
  };

  const handleAnalyze = async () => {
    if (!isOnline) {
      setErrorMsg('Für die KI-Erkennung ist eine aktive Verbindung zum Server erforderlich.');
      return;
    }
    if (photos.length === 0) return;
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const res = await mobileApi.extractMeterReadingsFromPhotos({
        photos: photos.map((p) => ({
          fileName: p.fileName,
          mimeType: p.mimeType,
          contentBase64: p.contentBase64,
          capturedDate: p.capturedDate ?? null,
        })),
      });
      setResult(res);
      const seenIds = new Set<number>();
      setRows(
        res.candidates.map((c) => {
          const isDup = c.matchedMeterId !== null && seenIds.has(c.matchedMeterId);
          if (c.matchedMeterId !== null) seenIds.add(c.matchedMeterId);
          const matched = c.matchedMeterId ? meterById.get(c.matchedMeterId) : undefined;
          return {
            rowId: c.candidateId,
            selected: c.matchedMeterId !== null && c.detectedReadingValue !== null && !isDup,
            photoIndex: c.photoIndex,
            detectedMeterNumber: c.detectedMeterNumber,
            obisCode: c.obisCode,
            confidence: c.confidence,
            matchMethod: c.matchMethod,
            aiNote: c.aiNote,
            serverWarnings: c.warnings,
            meterId: c.matchedMeterId,
            readingValueStr:
              c.detectedReadingValue !== null
                ? String(c.detectedReadingValue).replace('.', ',')
                : '',
            readingDate: c.capturedDate || todayIsoDate(),
            readingType: matched && matched.readingCount === 0 ? 'initial' : 'regular',
            notes: c.obisCode ? `OBIS ${c.obisCode}` : '',
          };
        })
      );
      setStep('review');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'KI-Analyse fehlgeschlagen.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateRow = (rowId: string, patch: Partial<MobileCandidateRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const addManualRow = () => {
    const firstPhoto = photos[0];
    setRows((prev) => [
      ...prev,
      {
        rowId: `manual-${Date.now()}-${prev.length}`,
        selected: true,
        photoIndex: firstPhoto ? 0 : null,
        detectedMeterNumber: null,
        obisCode: null,
        confidence: 'medium',
        matchMethod: 'unmatched',
        aiNote: 'Manuell hinzugefügt',
        serverWarnings: [],
        meterId: null,
        readingValueStr: '',
        readingDate: firstPhoto?.capturedDate ?? todayIsoDate(),
        readingType: 'regular',
        notes: '',
      },
    ]);
  };

  const handleSaveBatch = async () => {
    const selectedRows = rows.filter((r) => r.selected);
    if (selectedRows.length === 0) {
      setErrorMsg('Bitte mindestens einen Zähler zur Übernahme auswählen.');
      return;
    }

    const entries = [];
    for (const row of selectedRows) {
      if (!row.meterId) {
        setErrorMsg('Bitte jedem ausgewählten Eintrag einen Zähler zuordnen.');
        return;
      }
      const val = parseReadingNumber(row.readingValueStr);
      if (val === null) {
        const m = meterById.get(row.meterId);
        setErrorMsg(`Ungültiger Zählerstand für #${m?.meterNumber ?? row.meterId}.`);
        return;
      }
      entries.push({
        meterId: row.meterId,
        readingDate: row.readingDate,
        readingValue: val,
        readingType: row.readingType,
        readerName: readerName.trim() || null,
        notes: row.notes.trim() || null,
        photoIndex: row.photoIndex,
      });
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await storage.setDefaultReaderName(readerName);
      const res = await mobileApi.createMeterReadingsBatch({
        entries,
        attachPhotos,
        photos: attachPhotos
          ? photos.map((p) => ({
              fileName: p.fileName,
              mimeType: p.mimeType,
              contentBase64: p.contentBase64,
              capturedDate: p.capturedDate ?? null,
            }))
          : [],
      });
      await onSaved();
      const photoText =
        res.attachedPhotoCount > 0 ? ` + ${res.attachedPhotoCount} Foto(s)` : '';
      onShowToast(
        `${res.createdCount} Ablesung${res.createdCount === 1 ? '' : 'en'} gespeichert${photoText}.`,
        'success'
      );
      resetAndClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = rows.filter((r) => r.selected).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="safe-bottom flex max-h-[94vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Zähler per Foto erkennen (KI)
              </h2>
              <p className="text-xs text-slate-500">
                {step === 'select'
                  ? '1 oder mehrere Zähler fotografieren'
                  : 'Erkannte Werte prüfen & speichern'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Schließen"
            disabled={analyzing || saving}
            onClick={resetAndClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollbarer Inhalt */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!isOnline && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Sie sind aktuell offline. Für die KI-Fotoerkennung muss die App mit dem
                Hausverwaltung-Server verbunden sein.
              </span>
            </div>
          )}

          {isOnline && !loadingConfig && aiConfig && !aiConfig.configured && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Die KI-Zählererkennung ist auf dem Server noch nicht aktiviert. Bitte richten Sie
                in der Web-App unter <strong>Einstellungen → KI-Zählererkennung</strong> einen
                Anbieter ein.
              </span>
            </div>
          )}

          {step === 'select' && (
            <div className="space-y-4">
              {aiConfig?.configured && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  Aktiv: <strong>{AI_VISION_PROVIDER_LABELS[aiConfig.provider]}</strong> (
                  <code>{aiConfig.model}</code>)
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleCaptureCamera()}
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-emerald-700 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 active:scale-[0.98] disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Foto aufnehmen
                </button>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handlePickGallery()}
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-700 active:scale-[0.98] disabled:opacity-50"
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  Aus Galerie
                </button>
              </div>

              <p className="text-xs text-slate-500">
                Tipp: Sie können mehrere Zähler auf einem Foto (z. B. Zählerschrank) oder mehrere
                Fotos nacheinander (bis zu {MAX_PHOTOS}) aufnehmen.
              </p>

              {photos.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  {photos.map((photo, idx) => (
                    <div
                      key={`${photo.fileName}-${idx}`}
                      className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewPhoto(photo)}
                        className="block w-full"
                        aria-label={`Vorschau vergrößern: ${photo.fileName}`}
                      >
                        <img
                          src={photo.previewUrl}
                          alt={`Zählerfoto ${idx + 1}`}
                          className="h-28 w-full object-cover"
                        />
                      </button>
                      <div className="px-2 py-1.5 text-[11px] text-slate-600">
                        <p className="truncate font-medium text-slate-800">Foto {idx + 1}</p>
                        <p>
                          {photo.capturedDate
                            ? formatDateDe(photo.capturedDate)
                            : 'Heute'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Foto ${idx + 1} entfernen`}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {analyzing && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                  <p className="font-medium">
                    Analysiere {photos.length} Foto{photos.length === 1 ? '' : 's'}…
                  </p>
                  <progress
                    aria-label="KI-Analyse läuft"
                    className="mt-2 h-2 w-full overflow-hidden rounded-full"
                  />
                </div>
              )}
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                <span>
                  <strong>{rows.length}</strong> Zähler erkannt
                  {result ? ` (${result.model})` : ''}
                </span>
                <button
                  type="button"
                  onClick={addManualRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Zeile
                </button>
              </div>

              {result &&
                (result.warnings.length > 0 || result.photoErrors.length > 0) && (
                  <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    {result.warnings.map((w, i) => (
                      <p key={`w-${i}`}>{w}</p>
                    ))}
                    {result.photoErrors.map((pe) => (
                      <p key={`pe-${pe.photoIndex}`}>
                        <strong>{pe.photoFileName}:</strong> {pe.error}
                      </p>
                    ))}
                  </div>
                )}

              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
                <div>
                  <label
                    htmlFor="mobile-scan-reader"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Ableser (optional)
                  </label>
                  <input
                    id="mobile-scan-reader"
                    type="text"
                    value={readerName}
                    onChange={(e) => setReaderName(e.target.value)}
                    placeholder="z. B. Michael"
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <label className="flex min-h-[36px] items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={attachPhotos}
                    onChange={(e) => setAttachPhotos(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  <span>Fotos als Beleg an Ablesungen anhängen</span>
                </label>
              </div>

              {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                  Keine lesbaren Zählerstände erkannt.
                </div>
              ) : (
                <div className="space-y-3">
                  {rows.map((row) => {
                    const matched = row.meterId ? meterById.get(row.meterId) : undefined;
                    const parsedVal = parseReadingNumber(row.readingValueStr);
                    const prevVal = matched?.latestReading?.readingValue ?? null;
                    const allowsReset =
                      row.readingType === 'initial' || row.readingType === 'meter_change';
                    const isLower =
                      parsedVal !== null &&
                      prevVal !== null &&
                      !allowsReset &&
                      parsedVal < prevVal;
                    const delta =
                      parsedVal !== null && prevVal !== null && !allowsReset
                        ? Math.round((parsedVal - prevVal) * 1000) / 1000
                        : null;
                    const photo =
                      row.photoIndex !== null ? photos[row.photoIndex] ?? null : null;

                    return (
                      <div
                        key={row.rowId}
                        className={`space-y-2.5 rounded-2xl border p-3.5 ${
                          row.selected
                            ? isLower || !row.meterId || parsedVal === null
                              ? 'border-amber-300 bg-amber-50/40'
                              : 'border-emerald-200 bg-white'
                            : 'border-slate-200 bg-slate-50 opacity-70'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                updateRow(row.rowId, { selected: e.target.checked })
                              }
                              className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                            />
                            <span>
                              Nr.:{' '}
                              <code className="rounded bg-slate-100 px-1 py-0.5">
                                {row.detectedMeterNumber ?? '—'}
                              </code>
                            </span>
                          </label>
                          <div className="flex items-center gap-1.5">
                            {photo && (
                              <button
                                type="button"
                                onClick={() => setPreviewPhoto(photo)}
                                className="h-9 w-9 overflow-hidden rounded-lg border border-slate-200"
                                aria-label="Foto vergrößern"
                              >
                                <img
                                  src={photo.previewUrl}
                                  alt="Zählerfoto"
                                  className="h-full w-full object-cover"
                                />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setRows((prev) => prev.filter((r) => r.rowId !== row.rowId))
                              }
                              aria-label="Zeile entfernen"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1 text-[10px] font-medium">
                          <span
                            className={`rounded-full px-2 py-0.5 ${
                              row.matchMethod === 'exact' || row.matchMethod === 'normalized'
                                ? 'bg-emerald-100 text-emerald-800'
                                : row.matchMethod === 'fuzzy'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {METER_PHOTO_MATCH_METHOD_LABELS[row.matchMethod]}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                            {METER_PHOTO_CONFIDENCE_LABELS[row.confidence]}
                          </span>
                          {row.obisCode && (
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 font-mono text-sky-800">
                              OBIS {row.obisCode}
                            </span>
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Zähler
                          </label>
                          <select
                            value={row.meterId ? String(row.meterId) : ''}
                            onChange={(e) => {
                              const nextId = e.target.value ? Number(e.target.value) : null;
                              updateRow(row.rowId, {
                                meterId: nextId,
                                selected: nextId !== null && parsedVal !== null,
                              });
                            }}
                            className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          >
                            <option value="">— Zähler wählen —</option>
                            {meters.map((m) => (
                              <option key={m.id} value={String(m.id)}>
                                {formatMeterOption(m)}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Stand {matched ? `(${matched.measurementUnit})` : ''}
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.readingValueStr}
                              onChange={(e) =>
                                updateRow(row.rowId, { readingValueStr: e.target.value })
                              }
                              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold tabular-nums text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-slate-600">
                              Datum
                            </label>
                            <input
                              type="date"
                              value={row.readingDate}
                              onChange={(e) =>
                                updateRow(row.rowId, { readingDate: e.target.value })
                              }
                              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600">
                            Ablesungsart
                          </label>
                          <select
                            value={row.readingType}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                readingType: e.target.value as MeterReadingType,
                              })
                            }
                            className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                          >
                            {Object.entries(METER_READING_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {matched?.latestReading && (
                          <p className="text-[11px] text-slate-600">
                            Vorwert:{' '}
                            <strong>
                              {formatMeterValue(
                                matched.latestReading.readingValue,
                                matched.measurementUnit
                              )}
                            </strong>
                            {delta !== null && (
                              <span
                                className={`ml-2 font-semibold ${
                                  delta < 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                ({delta >= 0 ? '+' : ''}
                                {formatMeterValue(delta, matched.measurementUnit)})
                              </span>
                            )}
                          </p>
                        )}

                        {row.aiNote && (
                          <p className="text-[11px] text-slate-500">KI-Hinweis: {row.aiNote}</p>
                        )}

                        {(isLower || row.serverWarnings.length > 0) && (
                          <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                            {isLower && (
                              <p className="font-medium text-rose-800">
                                Stand ist niedriger als der Vorwert – bitte prüfen oder Art
                                „Zählerwechsel“ wählen.
                              </p>
                            )}
                            {row.serverWarnings
                              .filter(
                                (w) => !(isLower && w.includes('unter dem letzten Stand'))
                              )
                              .map((w, i) => (
                                <p key={i}>{w}</p>
                              ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 border-t border-slate-200 px-5 py-3.5">
          {step === 'review' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => setStep('select')}
              className="min-h-[46px] rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
            >
              Zurück
            </button>
          )}
          {step === 'select' ? (
            <button
              type="button"
              disabled={
                !isOnline ||
                photos.length === 0 ||
                analyzing ||
                (aiConfig !== null && !aiConfig.configured)
              }
              onClick={() => void handleAnalyze()}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-semibold text-white disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {analyzing
                ? 'Analysiere…'
                : `Fotos analysieren (${photos.length})`}
            </button>
          ) : (
            <button
              type="button"
              disabled={selectedCount === 0 || saving}
              onClick={() => void handleSaveBatch()}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-semibold text-white disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {saving
                ? 'Speichere…'
                : `${selectedCount} Ablesung${selectedCount === 1 ? '' : 'en'} speichern`}
            </button>
          )}
        </div>
      </div>

      {/* Foto-Großansicht */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div className="relative max-h-[90vh] max-w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              aria-label="Vorschau schließen"
              className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <img
              src={previewPhoto.previewUrl}
              alt="Zählerfoto Großansicht"
              className="max-h-[85vh] max-w-[92vw] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
