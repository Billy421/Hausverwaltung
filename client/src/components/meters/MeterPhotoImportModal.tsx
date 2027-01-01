import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  AI_VISION_PROVIDER_LABELS,
  METER_PHOTO_CONFIDENCE_LABELS,
  METER_PHOTO_MATCH_METHOD_LABELS,
  METER_READING_TYPE_LABELS,
  METER_TYPE_LABELS,
  formatDateDe,
  formatMeterValue,
  todayIsoDate,
  type ExtractMeterReadingsResult,
  type MeterDetail,
  type MeterPhotoConfidence,
  type MeterPhotoMatchMethod,
  type MeterReadingType,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { prepareImageForAiUpload, type PreparedAiPhoto } from '../../lib/fileUpload';
import { useToast } from '../ui/ToastProvider';

interface MeterPhotoImportModalProps {
  open: boolean;
  onClose: () => void;
  meters: MeterDetail[];
  onSaved: () => void;
}

interface EditableCandidateRow {
  rowId: string;
  selected: boolean;
  photoIndex: number | null;
  photoFileName: string | null;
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

function parseReadingInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1000) / 1000;
}

function formatMeterOptionLabel(m: MeterDetail): string {
  const unitPart = m.unitCode ? `${m.unitCode} · ${m.unitName ?? ''}`.trim() : 'Haus (Allgemein)';
  const locPart = m.location ? ` · ${m.location}` : '';
  return `#${m.meterNumber} · ${METER_TYPE_LABELS[m.meterType]} (${unitPart}${locPart})`;
}

export function MeterPhotoImportModal({
  open,
  onClose,
  meters,
  onSaved,
}: MeterPhotoImportModalProps) {
  const { showSuccess, showError } = useToast();
  const idPrefix = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lightboxRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'select' | 'review'>('select');
  const [photos, setPhotos] = useState<PreparedAiPhoto[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [preparingPhotos, setPreparingPhotos] = useState(false);

  const [extractionResult, setExtractionResult] = useState<ExtractMeterReadingsResult | null>(null);
  const [rows, setRows] = useState<EditableCandidateRow[]>([]);
  const [defaultReadingType, setDefaultReadingType] = useState<MeterReadingType>('regular');
  const [readerName, setReaderName] = useState('');
  const [attachPhotos, setAttachPhotos] = useState(true);
  const [lightboxPhoto, setLightboxPhoto] = useState<PreparedAiPhoto | null>(null);

  const { data: aiConfig, isLoading: loadingConfig } = useQuery({
    queryKey: ['ai-vision-config'],
    queryFn: api.getAiVisionConfig,
    enabled: open,
  });

  const { data: allActiveMeters } = useQuery({
    queryKey: ['meters', 'all-active-for-import'],
    queryFn: () => api.listMeters({ includeInactive: false }),
    enabled: open,
  });

  const activeMeters = useMemo(
    () => allActiveMeters ?? meters.filter((m) => m.isActive),
    [allActiveMeters, meters]
  );
  const meterById = useMemo(
    () => new Map([...meters, ...activeMeters].map((m) => [m.id, m])),
    [meters, activeMeters]
  );

  // Nativen <dialog> mit open-Prop synchronisieren
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Lightbox-<dialog> synchronisieren
  useEffect(() => {
    const lb = lightboxRef.current;
    if (!lb) return;
    if (lightboxPhoto) {
      if (!lb.open) {
        if (typeof lb.showModal === 'function') {
          lb.showModal();
        } else {
          lb.setAttribute('open', '');
        }
      }
    } else if (lb.open) {
      lb.close();
    }
  }, [lightboxPhoto]);

  const resetAll = () => {
    setStep('select');
    setPhotos([]);
    setExtractionResult(null);
    setRows([]);
    setDefaultReadingType('regular');
    setAttachPhotos(true);
    setLightboxPhoto(null);
  };

  const handleClose = () => {
    if (extractMutation.isPending || saveBatchMutation.isPending) return;
    resetAll();
    onClose();
  };

  const handleFilesAdded = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      showError(`Es können maximal ${MAX_PHOTOS} Fotos gleichzeitig analysiert werden.`);
      return;
    }

    const toProcess = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      showError(`Es wurden nur die ersten ${remaining} weiteren Fotos übernommen (Limit: ${MAX_PHOTOS}).`);
    }

    setPreparingPhotos(true);
    try {
      const prepared: PreparedAiPhoto[] = [];
      for (const file of toProcess) {
        try {
          prepared.push(await prepareImageForAiUpload(file));
        } catch (err) {
          showError(err instanceof Error ? err.message : `Foto „${file.name}“ konnte nicht geladen werden.`);
        }
      }
      if (prepared.length > 0) {
        setPhotos((prev) => [...prev, ...prepared]);
      }
    } finally {
      setPreparingPhotos(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFilesAdded(e.dataTransfer.files);
    }
  };

  const extractMutation = useMutation({
    mutationFn: () =>
      api.extractMeterReadingsFromPhotos({
        photos: photos.map((p) => ({
          fileName: p.fileName,
          mimeType: p.mimeType,
          contentBase64: p.contentBase64,
          capturedDate: p.capturedDate,
        })),
      }),
    onSuccess: (res) => {
      setExtractionResult(res);
      const seenMeterIds = new Set<number>();
      const mapped: EditableCandidateRow[] = res.candidates.map((c) => {
        const isDuplicate = c.matchedMeterId !== null && seenMeterIds.has(c.matchedMeterId);
        if (c.matchedMeterId !== null) seenMeterIds.add(c.matchedMeterId);
        const matchedMeter = c.matchedMeterId ? meterById.get(c.matchedMeterId) : undefined;
        const autoType: MeterReadingType =
          matchedMeter && matchedMeter.readingCount === 0 ? 'initial' : defaultReadingType;

        return {
          rowId: c.candidateId,
          selected:
            c.matchedMeterId !== null && c.detectedReadingValue !== null && !isDuplicate,
          photoIndex: c.photoIndex,
          photoFileName: c.photoFileName,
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
          readingType: autoType,
          notes: c.obisCode ? `OBIS ${c.obisCode}` : '',
        };
      });
      setRows(mapped);
      setStep('review');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'KI-Analyse fehlgeschlagen.');
    },
  });

  const saveBatchMutation = useMutation({
    mutationFn: async () => {
      const selectedRows = rows.filter((r) => r.selected);
      if (selectedRows.length === 0) {
        throw new Error('Bitte mindestens eine Zeile zur Übernahme auswählen.');
      }

      const entries = selectedRows.map((row) => {
        if (!row.meterId) {
          throw new Error('Für jede ausgewählte Zeile muss ein Zähler zugeordnet sein.');
        }
        const value = parseReadingInput(row.readingValueStr);
        if (value === null) {
          const m = meterById.get(row.meterId);
          throw new Error(
            `Bitte einen gültigen Zählerstand für Zähler ${m?.meterNumber ?? row.meterId} eingeben.`
          );
        }
        return {
          meterId: row.meterId,
          readingDate: row.readingDate,
          readingValue: value,
          readingType: row.readingType,
          readerName: readerName.trim() || null,
          notes: row.notes.trim() || null,
          photoIndex: row.photoIndex,
        };
      });

      return api.createMeterReadingsBatch({
        entries,
        attachPhotos,
        photos: attachPhotos
          ? photos.map((p) => ({
              fileName: p.fileName,
              mimeType: p.mimeType,
              contentBase64: p.contentBase64,
              capturedDate: p.capturedDate,
            }))
          : [],
      });
    },
    onSuccess: (res) => {
      const photoPart =
        res.attachedPhotoCount > 0
          ? ` und ${res.attachedPhotoCount} Belegfoto${res.attachedPhotoCount === 1 ? '' : 's'} verknüpft`
          : '';
      showSuccess(
        `${res.createdCount} Ablesung${res.createdCount === 1 ? '' : 'en'} gespeichert${photoPart}.`
      );
      onSaved();
      resetAll();
      onClose();
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const updateRow = (rowId: string, patch: Partial<EditableCandidateRow>) => {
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
        photoFileName: firstPhoto?.fileName ?? null,
        detectedMeterNumber: null,
        obisCode: null,
        confidence: 'medium',
        matchMethod: 'unmatched',
        aiNote: 'Manuell hinzugefügt',
        serverWarnings: [],
        meterId: null,
        readingValueStr: '',
        readingDate: firstPhoto?.capturedDate ?? todayIsoDate(),
        readingType: defaultReadingType,
        notes: '',
      },
    ]);
  };

  const applyDefaultReadingType = (nextType: MeterReadingType) => {
    setDefaultReadingType(nextType);
    setRows((prev) => prev.map((r) => ({ ...r, readingType: nextType })));
  };

  const selectedCount = rows.filter((r) => r.selected).length;
  const titleId = `${idPrefix}-title`;

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(e) => {
          if (extractMutation.isPending || saveBatchMutation.isPending) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          handleClose();
        }}
        className="m-auto w-full max-w-5xl rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/50 dark:backdrop:bg-black/70"
      >
        <div className="flex max-h-[90vh] flex-col">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800">
                <Camera className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 id={titleId} className="text-lg font-semibold text-slate-900">
                  Zählerstände aus Fotos erkennen (KI)
                </h1>
                <p className="text-xs text-slate-500">
                  Ein oder mehrere Zählerfotos hochladen – auch Fotos mit mehreren Zählern gleichzeitig werden erkannt.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              disabled={extractMutation.isPending || saveBatchMutation.isPending}
              aria-label="Dialog schließen"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Body */}
          <div className="overflow-y-auto px-6 py-5">
            {step === 'select' && (
              <div className="space-y-4">
                {!loadingConfig && aiConfig && !aiConfig.configured && (
                  <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">KI-Zählererkennung noch nicht eingerichtet</p>
                        <p className="mt-0.5 text-xs text-amber-800">
                          Wählen Sie unter Einstellungen zuerst einen KI-Anbieter (z. B. Google
                          Gemini, OpenAI oder ein lokales Ollama-Modell).
                        </p>
                      </div>
                    </div>
                    <Link
                      to="/einstellungen"
                      onClick={handleClose}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                    >
                      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                      Zu den Einstellungen
                    </Link>
                  </div>
                )}

                {aiConfig?.configured && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    <span className="inline-flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                      Aktiver Anbieter:{' '}
                      <strong>{AI_VISION_PROVIDER_LABELS[aiConfig.provider]}</strong> · Modell{' '}
                      <code>{aiConfig.model}</code>
                    </span>
                    <Link
                      to="/einstellungen"
                      onClick={handleClose}
                      className="font-medium text-emerald-800 underline hover:text-emerald-950"
                    >
                      Ändern
                    </Link>
                  </div>
                )}

                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`rounded-xl border-2 border-dashed p-6 text-center transition ${
                    isDragging
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-slate-300 bg-slate-50/60'
                  }`}
                >
                  <ImagePlus className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-slate-800">
                    Zählerfotos hier ablegen oder auswählen
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    JPEG, PNG oder WebP · bis zu {MAX_PHOTOS} Fotos gleichzeitig · Aufnahmedatum
                    wird automatisch aus den EXIF-Daten übernommen.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      if (e.target.files) {
                        void handleFilesAdded(e.target.files);
                        e.target.value = '';
                      }
                    }}
                    className="sr-only"
                    aria-label="Zählerfotos auswählen"
                  />
                  <button
                    type="button"
                    disabled={preparingPhotos || extractMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    {preparingPhotos ? 'Verarbeite Fotos…' : 'Fotos auswählen'}
                  </button>
                </div>

                {/* Ausgewählte Fotos */}
                {photos.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-medium">
                        {photos.length} Foto{photos.length === 1 ? '' : 's'} ausgewählt
                      </span>
                      <button
                        type="button"
                        onClick={() => setPhotos([])}
                        className="text-rose-700 hover:underline"
                      >
                        Alle entfernen
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                      {photos.map((photo, idx) => (
                        <div
                          key={`${photo.fileName}-${idx}`}
                          className="group relative overflow-hidden rounded-lg border border-slate-200 bg-white"
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxPhoto(photo)}
                            aria-label={`Vorschau vergrößern: ${photo.fileName}`}
                            className="block w-full"
                          >
                            <img
                              src={photo.previewUrl}
                              alt={`Zählerfoto ${photo.fileName}`}
                              className="h-28 w-full object-cover"
                            />
                          </button>
                          <div className="p-2 text-[11px]">
                            <p className="truncate font-medium text-slate-800">{photo.fileName}</p>
                            <p className="text-slate-500">
                              {photo.capturedDate
                                ? `EXIF: ${formatDateDe(photo.capturedDate)}`
                                : 'Datum: Heute'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPhotos((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Foto entfernen: ${photo.fileName}`}
                            className="absolute right-1.5 top-1.5 rounded-full bg-black/65 p-1 text-white hover:bg-black"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {extractMutation.isPending && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                    <div className="flex items-center justify-between text-xs font-medium text-emerald-900">
                      <span>
                        Analysiere {photos.length} Foto{photos.length === 1 ? '' : 's'} mit{' '}
                        {aiConfig?.model ?? 'KI'}…
                      </span>
                      <span>Bitte warten</span>
                    </div>
                    <progress
                      aria-label="KI-Fotoanalyse läuft"
                      className="mt-2 h-2 w-full overflow-hidden rounded-full"
                    />
                  </div>
                )}
              </div>
            )}

            {step === 'review' && (
              <div className="space-y-4">
                {/* Zusammenfassung */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <span>
                      <strong>{rows.length}</strong>{' '}
                      {rows.length === 1 ? 'Zähler-Eintrag' : 'Zähler-Einträge'} aus{' '}
                      <strong>{extractionResult?.photoCount ?? photos.length}</strong> Foto
                      {(extractionResult?.photoCount ?? photos.length) === 1 ? '' : 's'} erkannt
                      {extractionResult ? ` (${extractionResult.model})` : ''}. Bitte Werte vor dem
                      Speichern kurz prüfen.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={addManualRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Zeile hinzufügen
                  </button>
                </div>

                {/* Foto-Fehler oder allgemeine Warnungen */}
                {extractionResult &&
                  (extractionResult.photoErrors.length > 0 ||
                    extractionResult.warnings.length > 0) && (
                    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      {extractionResult.warnings.map((w, i) => (
                        <p key={`w-${i}`} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{w}</span>
                        </p>
                      ))}
                      {extractionResult.photoErrors.map((pe) => (
                        <p key={`pe-${pe.photoIndex}`} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            <strong>{pe.photoFileName}:</strong> {pe.error}
                          </span>
                        </p>
                      ))}
                    </div>
                  )}

                {/* Globale Übernahme-Optionen */}
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor={`${idPrefix}-default-type`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Standard-Ablesungsart
                    </label>
                    <select
                      id={`${idPrefix}-default-type`}
                      value={defaultReadingType}
                      onChange={(e) =>
                        applyDefaultReadingType(e.target.value as MeterReadingType)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                    >
                      {Object.entries(METER_READING_TYPE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`${idPrefix}-reader`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Ableser (optional)
                    </label>
                    <input
                      id={`${idPrefix}-reader`}
                      type="text"
                      value={readerName}
                      onChange={(e) => setReaderName(e.target.value)}
                      placeholder="z. B. Vermieter"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                    />
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-800">
                      <input
                        type="checkbox"
                        checked={attachPhotos}
                        onChange={(e) => setAttachPhotos(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                      />
                      <span>Fotos als Beleg anhängen</span>
                    </label>
                  </div>
                </div>

                {/* Kandidaten-Liste */}
                {rows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                    Es wurden keine lesbaren Zählerstände erkannt. Sie können andere Fotos wählen
                    oder oben manuell eine Zeile hinzufügen.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {rows.map((row) => {
                      const matchedMeter = row.meterId ? meterById.get(row.meterId) : undefined;
                      const parsedVal = parseReadingInput(row.readingValueStr);
                      const prevVal = matchedMeter?.latestReading?.readingValue ?? null;
                      const allowsReset =
                        row.readingType === 'initial' || row.readingType === 'meter_change';
                      const delta =
                        parsedVal !== null && prevVal !== null && !allowsReset
                          ? Math.round((parsedVal - prevVal) * 1000) / 1000
                          : null;
                      const isLowerThanPrev =
                        parsedVal !== null &&
                        prevVal !== null &&
                        !allowsReset &&
                        parsedVal < prevVal;
                      const photo =
                        row.photoIndex !== null ? photos[row.photoIndex] ?? null : null;

                      return (
                        <div
                          key={row.rowId}
                          className={`rounded-xl border p-4 transition ${
                            row.selected
                              ? isLowerThanPrev || !row.meterId || parsedVal === null
                                ? 'border-amber-300 bg-amber-50/30'
                                : 'border-emerald-200 bg-white'
                              : 'border-slate-200 bg-slate-50/60 opacity-70'
                          }`}
                        >
                          <div className="flex flex-wrap items-start gap-3">
                            {/* Checkbox + Thumbnail */}
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  updateRow(row.rowId, { selected: e.target.checked })
                                }
                                aria-label={`Eintrag übernehmen (${row.detectedMeterNumber ?? 'Zähler'})`}
                                className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-700"
                              />
                              {photo && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxPhoto(photo)}
                                  aria-label={`Zählerfoto vergrößern: ${photo.fileName}`}
                                  className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200"
                                >
                                  <img
                                    src={photo.previewUrl}
                                    alt={`Zählerfoto ${photo.fileName}`}
                                    className="h-full w-full object-cover"
                                  />
                                  <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                                    <ZoomIn className="h-4 w-4" aria-hidden="true" />
                                  </span>
                                </button>
                              )}
                            </div>

                            {/* Felder */}
                            <div className="min-w-0 flex-1 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className="font-medium text-slate-700">
                                    Erkannte Nr.:{' '}
                                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-900">
                                      {row.detectedMeterNumber ?? '—'}
                                    </code>
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                      row.matchMethod === 'exact' ||
                                      row.matchMethod === 'normalized'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : row.matchMethod === 'fuzzy'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {METER_PHOTO_MATCH_METHOD_LABELS[row.matchMethod]}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                      row.confidence === 'high'
                                        ? 'bg-sky-100 text-sky-800'
                                        : row.confidence === 'medium'
                                          ? 'bg-slate-100 text-slate-700'
                                          : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {METER_PHOTO_CONFIDENCE_LABELS[row.confidence]}
                                  </span>
                                  {row.obisCode && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                                      OBIS {row.obisCode}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setRows((prev) => prev.filter((r) => r.rowId !== row.rowId))
                                  }
                                  aria-label="Zeile entfernen"
                                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>

                              <div className="grid gap-3 md:grid-cols-12">
                                <div className="md:col-span-5">
                                  <label
                                    htmlFor={`${idPrefix}-meter-${row.rowId}`}
                                    className="block text-[11px] font-medium text-slate-600"
                                  >
                                    Zugeordneter Zähler
                                  </label>
                                  <select
                                    id={`${idPrefix}-meter-${row.rowId}`}
                                    value={row.meterId ? String(row.meterId) : ''}
                                    onChange={(e) => {
                                      const nextId = e.target.value ? Number(e.target.value) : null;
                                      updateRow(row.rowId, {
                                        meterId: nextId,
                                        selected: nextId !== null && parsedVal !== null,
                                      });
                                    }}
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                                  >
                                    <option value="">— Bitte Zähler auswählen —</option>
                                    {activeMeters.map((m) => (
                                      <option key={m.id} value={String(m.id)}>
                                        {formatMeterOptionLabel(m)}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="md:col-span-3">
                                  <label
                                    htmlFor={`${idPrefix}-val-${row.rowId}`}
                                    className="block text-[11px] font-medium text-slate-600"
                                  >
                                    Zählerstand{' '}
                                    {matchedMeter ? `(${matchedMeter.measurementUnit})` : ''}
                                  </label>
                                  <input
                                    id={`${idPrefix}-val-${row.rowId}`}
                                    type="text"
                                    inputMode="decimal"
                                    value={row.readingValueStr}
                                    onChange={(e) =>
                                      updateRow(row.rowId, { readingValueStr: e.target.value })
                                    }
                                    placeholder="z. B. 1234,5"
                                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-right text-sm font-semibold tabular-nums text-slate-900"
                                  />
                                </div>

                                <div className="md:col-span-2">
                                  <label
                                    htmlFor={`${idPrefix}-date-${row.rowId}`}
                                    className="block text-[11px] font-medium text-slate-600"
                                  >
                                    Datum
                                  </label>
                                  <input
                                    id={`${idPrefix}-date-${row.rowId}`}
                                    type="date"
                                    value={row.readingDate}
                                    onChange={(e) =>
                                      updateRow(row.rowId, { readingDate: e.target.value })
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900"
                                  />
                                </div>

                                <div className="md:col-span-2">
                                  <label
                                    htmlFor={`${idPrefix}-type-${row.rowId}`}
                                    className="block text-[11px] font-medium text-slate-600"
                                  >
                                    Art
                                  </label>
                                  <select
                                    id={`${idPrefix}-type-${row.rowId}`}
                                    value={row.readingType}
                                    onChange={(e) =>
                                      updateRow(row.rowId, {
                                        readingType: e.target.value as MeterReadingType,
                                      })
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                                  >
                                    {Object.entries(METER_READING_TYPE_LABELS).map(([k, label]) => (
                                      <option key={k} value={k}>
                                        {label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              {/* Vorstand, Delta, Notiz & Warnungen */}
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                                <div className="flex flex-wrap items-center gap-3">
                                  {matchedMeter?.latestReading ? (
                                    <span>
                                      Letzter Stand:{' '}
                                      <strong className="tabular-nums text-slate-900">
                                        {formatMeterValue(
                                          matchedMeter.latestReading.readingValue,
                                          matchedMeter.measurementUnit
                                        )}
                                      </strong>{' '}
                                      ({formatDateDe(matchedMeter.latestReading.readingDate)})
                                    </span>
                                  ) : matchedMeter ? (
                                    <span>Noch keine vorherige Ablesung</span>
                                  ) : null}

                                  {delta !== null && (
                                    <span
                                      className={`font-semibold tabular-nums ${
                                        delta < 0 ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      {delta >= 0 ? '+' : ''}
                                      {formatMeterValue(
                                        delta,
                                        matchedMeter?.measurementUnit ?? ''
                                      )}
                                    </span>
                                  )}
                                </div>

                                <input
                                  type="text"
                                  value={row.notes}
                                  onChange={(e) =>
                                    updateRow(row.rowId, { notes: e.target.value })
                                  }
                                  placeholder="Optionale Notiz…"
                                  aria-label="Optionale Notiz zur Ablesung"
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 sm:w-56"
                                />
                              </div>

                              {row.aiNote && (
                                <p className="text-xs text-slate-500">KI-Hinweis: {row.aiNote}</p>
                              )}

                              {(isLowerThanPrev || row.serverWarnings.length > 0) && (
                                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  {isLowerThanPrev && (
                                    <p className="flex items-start gap-1.5 font-medium text-rose-800">
                                      <AlertTriangle
                                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        Zählerstand ist kleiner als der letzte Stand – bitte
                                        korrigieren oder Ablesungsart „Zählerwechsel“ /
                                        „Anfangsstand“ wählen.
                                      </span>
                                    </p>
                                  )}
                                  {row.serverWarnings
                                    .filter(
                                      (w) =>
                                        !(isLowerThanPrev && w.includes('unter dem letzten Stand'))
                                    )
                                    .map((w, i) => (
                                      <p key={i} className="flex items-start gap-1.5">
                                        <AlertTriangle
                                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                          aria-hidden="true"
                                        />
                                        <span>{w}</span>
                                      </p>
                                    ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-6 py-4">
            <div>
              {step === 'review' && (
                <button
                  type="button"
                  disabled={saveBatchMutation.isPending}
                  onClick={() => setStep('select')}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Zurück zur Fotoauswahl
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={extractMutation.isPending || saveBatchMutation.isPending}
                onClick={handleClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Abbrechen
              </button>

              {step === 'select' ? (
                <button
                  type="button"
                  disabled={
                    photos.length === 0 ||
                    preparingPhotos ||
                    extractMutation.isPending ||
                    !aiConfig?.configured
                  }
                  onClick={() => extractMutation.mutate()}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {extractMutation.isPending
                    ? 'Analysiere…'
                    : `Fotos analysieren (${photos.length})`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={selectedCount === 0 || saveBatchMutation.isPending}
                  onClick={() => saveBatchMutation.mutate()}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {saveBatchMutation.isPending
                    ? 'Speichere…'
                    : `${selectedCount} Ablesung${selectedCount === 1 ? '' : 'en'} speichern`}
                </button>
              )}
            </div>
          </div>
        </div>
      </dialog>

      {/* Lightbox für Foto-Großansicht */}
      <dialog
        ref={lightboxRef}
        aria-label={lightboxPhoto ? `Foto-Vorschau: ${lightboxPhoto.fileName}` : 'Foto-Vorschau'}
        onCancel={(e) => {
          e.preventDefault();
          setLightboxPhoto(null);
        }}
        onClick={(e) => {
          if (e.target === lightboxRef.current) {
            setLightboxPhoto(null);
          }
        }}
        className="m-auto max-h-[92vh] max-w-[92vw] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl backdrop:bg-black/75"
      >
        {lightboxPhoto && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-4">
              <p className="truncate text-sm font-medium text-slate-900">
                {lightboxPhoto.fileName}
              </p>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Vorschau schließen"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <img
              src={lightboxPhoto.previewUrl}
              alt={`Großansicht ${lightboxPhoto.fileName}`}
              className="max-h-[80vh] max-w-[85vw] rounded-lg object-contain"
            />
          </div>
        )}
      </dialog>
    </>
  );
}
