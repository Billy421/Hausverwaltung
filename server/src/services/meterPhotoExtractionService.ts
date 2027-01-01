import type { DatabaseSync } from 'node:sqlite';
import {
  extractImageCaptureDateFromBytes,
  formatMeterValue,
  meterTypeSchema,
  todayIsoDate,
  type AiVisionProvider,
  type ExtractedMeterReadingCandidate,
  type ExtractMeterReadingsInput,
  type ExtractMeterReadingsPhotoError,
  type ExtractMeterReadingsResult,
  type MeterDetail,
  type MeterPhotoConfidence,
  type MeterPhotoMatchMethod,
  type MeterType,
} from '@hausverwaltung/shared';
import { AppError } from '../errors.js';
import { callAiVisionJson, getAiVisionRuntimeConfig } from './aiVisionService.js';
import { MAX_DOCUMENT_BYTES } from './documentService.js';
import { listMeters } from './meterService.js';

interface RawAiMeterEntry {
  meterNumber?: unknown;
  meter_number?: unknown;
  readingValue?: unknown;
  reading_value?: unknown;
  value?: unknown;
  unit?: unknown;
  measurementUnit?: unknown;
  meterType?: unknown;
  meter_type?: unknown;
  type?: unknown;
  obisCode?: unknown;
  obis_code?: unknown;
  confidence?: unknown;
  note?: unknown;
  notes?: unknown;
}

const OCR_CONFUSABLE_MAP: Record<string, string> = {
  O: '0',
  Q: '0',
  D: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  G: '6',
  B: '8',
};

const SYSTEM_PROMPT = `Du bist ein präziser Assistent zum Ablesen deutscher Strom-, Wasser-, Gas- und Wärmemengenzähler auf Fotos.
Analysiere das gezeigte Foto sorgfältig und erkenne ALLE sichtbar ablesbaren Zähler auf dem Bild.

Wichtige Regeln für deutsche Zähler:
1. Zählernummer: Suche nach Seriennummer / Eigentumsnummer / Zählernummer (oft neben Barcode, "Nr.", "Zähler-Nr.", "S/N", oder ober-/unterhalb des Zählwerks). Übernimm sie exakt wie abgedruckt. Wenn eine bekannte Zählernummer aus der Referenzliste eindeutig zum gezeigten Zähler passt, gib sie genau so an.
2. Zählerstand (readingValue):
   - Mechanische Rollenzählwerke (Wasser, Gas, ältere Stromzähler): Schwarze Ziffern sind Vorkommastellen, rote Ziffern (oder rot umrandete/abgetrennte Stellen rechts) sind Nachkommastellen! Gib den Wert als Dezimalzahl mit Punkt an (z. B. 1234.56). Führende Nullen weglassen.
   - Digitale Stromzähler (mME / Zweirichtungszähler): Lies primär den Hauptstand unter OBIS-Code 1.8.0 (Gesamtbezug) ab. Falls 1.8.1, 1.8.2 oder 2.8.0 angezeigt wird, trage den OBIS-Code in "obisCode" ein.
   - Wärmemengenzähler / Heizkostenverteiler: Achte auf die angezeigte Einheit (kWh oder MWh).
3. Mehrere Zähler: Wenn auf dem Foto mehrere Zähler zu sehen sind (z. B. Zählerschrank oder Wasseruhr-Batterie), gib für JEDEN erkennbaren Zähler einen eigenen Eintrag im Array "meters" zurück (von links nach rechts, oben nach unten).
4. Ehrlichkeit: Erfinde niemals Ziffern. Wenn Zählernummer oder Zählerstand wegen Spiegelung, Unschärfe oder Abschneiden nicht lesbar sind, setze das Feld auf null, confidence auf "low" und beschreibe das Problem kurz auf Deutsch in "note".
5. Antwortformat: Antworte AUSSCHLIESSLICH mit einem JSON-Objekt genau nach diesem Schema:
{
  "meters": [
    {
      "meterNumber": "string oder null",
      "readingValue": 1234.56,
      "unit": "kWh | m³ | MWh | null",
      "meterType": "electricity | cold_water | hot_water | heating | gas | other | null",
      "obisCode": "z. B. 1.8.0 oder null",
      "confidence": "high | medium | low",
      "note": "kurzer Hinweis auf Deutsch oder null"
    }
  ]
}`;

function decodeAndValidateImageBase64(rawContent: string, fileName: string): {
  cleanBase64: string;
  buffer: Buffer;
} {
  const cleanBase64 = rawContent.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (
    !cleanBase64 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64) ||
    cleanBase64.length % 4 !== 0
  ) {
    throw new AppError(400, `Ungültige Base64-Bilddaten für "${fileName}".`);
  }
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, `Die Bilddatei "${fileName}" ist leer.`);
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new AppError(
      400,
      `Die Bilddatei "${fileName}" überschreitet die maximale Größe von 15 MB.`
    );
  }
  return { cleanBase64, buffer };
}

export function normalizeMeterNumber(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function stripLeadingZeros(normalized: string): string {
  return normalized.replace(/^0+(?=[A-Z0-9])/, '');
}

function foldOcrConfusables(normalized: string): string {
  let out = '';
  for (const ch of normalized) {
    out += OCR_CONFUSABLE_MAP[ch] ?? ch;
  }
  return out;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

export function matchMeterAgainstInventory(
  detectedMeterNumber: string | null,
  meters: MeterDetail[]
): { meter: MeterDetail | null; method: MeterPhotoMatchMethod } {
  if (!detectedMeterNumber || !detectedMeterNumber.trim() || meters.length === 0) {
    return { meter: null, method: 'unmatched' };
  }

  const trimmed = detectedMeterNumber.trim();
  const trimmedLower = trimmed.toLowerCase();

  // 1. Exakter Match (case-insensitive)
  const exactMatches = meters.filter((m) => m.meterNumber.trim().toLowerCase() === trimmedLower);
  if (exactMatches.length === 1) {
    return { meter: exactMatches[0], method: 'exact' };
  }

  // 2. Normalisierter Match (ohne Leerzeichen/Trennzeichen, optional ohne führende Nullen)
  const norm = normalizeMeterNumber(trimmed);
  if (!norm) {
    return { meter: null, method: 'unmatched' };
  }
  const normNoZero = stripLeadingZeros(norm);

  const normalizedMatches = meters.filter((m) => {
    const mNorm = normalizeMeterNumber(m.meterNumber);
    if (!mNorm) return false;
    if (mNorm === norm) return true;
    if (normNoZero.length >= 4 && stripLeadingZeros(mNorm) === normNoZero) return true;
    return false;
  });
  if (normalizedMatches.length === 1) {
    return { meter: normalizedMatches[0], method: 'normalized' };
  }

  // 3. Fuzzy-Match: eindeutiger Teilstring (>= 5 Zeichen) oder OCR-Toleranz / Levenshtein <= 2
  if (norm.length >= 5) {
    const substringMatches = meters.filter((m) => {
      const mNorm = normalizeMeterNumber(m.meterNumber);
      if (mNorm.length < 5) return false;
      return mNorm.includes(norm) || norm.includes(mNorm);
    });
    if (substringMatches.length === 1) {
      return { meter: substringMatches[0], method: 'fuzzy' };
    }

    const folded = foldOcrConfusables(norm);
    const scored: Array<{ meter: MeterDetail; dist: number }> = [];
    for (const m of meters) {
      const mNorm = normalizeMeterNumber(m.meterNumber);
      if (mNorm.length < 5) continue;
      const rawDist = levenshteinDistance(norm, mNorm);
      const foldedDist = levenshteinDistance(folded, foldOcrConfusables(mNorm));
      const bestDist = Math.min(rawDist, foldedDist);
      const maxAllowed = Math.min(mNorm.length, norm.length) >= 8 ? 2 : 1;
      if (bestDist <= maxAllowed) {
        scored.push({ meter: m, dist: bestDist });
      }
    }
    scored.sort((a, b) => a.dist - b.dist);
    if (scored.length === 1 || (scored.length > 1 && scored[0].dist < scored[1].dist)) {
      return { meter: scored[0].meter, method: 'fuzzy' };
    }
  }

  return { meter: null, method: 'unmatched' };
}

function parseAiReadingNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 1000) / 1000 : null;
  }
  if (typeof raw !== 'string') return null;

  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/(kWh|MWh|m³|m3|Wh|l)$/i, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d+$/.test(cleaned)) {
    normalized = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(cleaned)) {
    normalized = cleaned.replace(/,/g, '');
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1000) / 1000;
}

function parseAiString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^null$/i.test(trimmed)) return null;
  return trimmed;
}

function parseAiMeterType(raw: unknown): MeterType | null {
  const str = parseAiString(raw);
  if (!str) return null;
  const parsed = meterTypeSchema.safeParse(str.toLowerCase());
  return parsed.success ? parsed.data : null;
}

function parseAiConfidence(raw: unknown): MeterPhotoConfidence {
  const str = parseAiString(raw)?.toLowerCase();
  if (str === 'high' || str === 'medium' || str === 'low') {
    return str;
  }
  return 'medium';
}

function extractRawEntries(data: unknown): RawAiMeterEntry[] {
  if (Array.isArray(data)) {
    return data.filter((item): item is RawAiMeterEntry => Boolean(item && typeof item === 'object'));
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const list = obj.meters ?? obj.readings ?? obj.zaehler ?? obj.items;
    if (Array.isArray(list)) {
      return list.filter((item): item is RawAiMeterEntry => Boolean(item && typeof item === 'object'));
    }
    if ('meterNumber' in obj || 'readingValue' in obj || 'meter_number' in obj) {
      return [obj as RawAiMeterEntry];
    }
  }
  return [];
}

function buildAnonymizedInventoryPrompt(meters: MeterDetail[]): string {
  if (meters.length === 0) {
    return 'Es sind noch keine Zähler in der Datenbank hinterlegt. Lies alle sichtbaren Zählernummern und Zählerstände direkt vom Foto ab.';
  }

  const compact = meters.map((m) => ({
    meterNumber: m.meterNumber,
    meterType: m.meterType,
    unit: m.measurementUnit,
    location: m.location ?? null,
    lastReadingValue: m.latestReading?.readingValue ?? null,
  }));

  return [
    'Referenzliste der bekannten Zähler im Gebäude (nur zur besseren Zuordnung der Zählernummer und Größenordnung der Nachkommastellen):',
    JSON.stringify(compact),
    '',
    'Lies alle auf diesem Foto sichtbaren Zähler ab und gib sie als JSON-Objekt {"meters": [...]} zurück.',
  ].join('\n');
}

function buildUnitLabel(meter: MeterDetail): string {
  if (meter.unitId && (meter.unitCode || meter.unitName)) {
    return [meter.unitCode, meter.unitName].filter(Boolean).join(' · ');
  }
  return 'Haus (Allgemein)';
}

function buildCandidateWarnings(
  detectedReadingValue: number | null,
  matchedMeter: MeterDetail | null,
  matchMethod: MeterPhotoMatchMethod,
  confidence: MeterPhotoConfidence,
  obisCode: string | null,
  computedConsumption: number | null
): string[] {
  const warnings: string[] = [];

  if (!matchedMeter) {
    warnings.push(
      'Keine passende Zählernummer im Bestand gefunden – bitte Zähler manuell zuordnen.'
    );
  } else if (matchMethod === 'fuzzy') {
    warnings.push(
      `Zählernummer nur ähnlich erkannt (zugeordnet zu ${matchedMeter.meterNumber}) – bitte abgleichen.`
    );
  }

  if (detectedReadingValue === null) {
    warnings.push('Zählerstand konnte nicht eindeutig abgelesen werden – bitte manuell eintragen.');
  }

  if (matchedMeter?.latestReading && detectedReadingValue !== null) {
    const prev = matchedMeter.latestReading.readingValue;
    if (detectedReadingValue < prev) {
      warnings.push(
        `Erkannter Stand liegt unter dem letzten Stand (${formatMeterValue(
          prev,
          matchedMeter.measurementUnit
        )}) – bitte prüfen oder Ablesungsart „Zählerwechsel“ wählen.`
      );
    } else if (
      computedConsumption !== null &&
      prev > 0 &&
      detectedReadingValue >= prev * 8 &&
      computedConsumption > 100
    ) {
      warnings.push(
        'Ungewöhnlich hoher Sprung gegenüber dem letzten Stand – bitte Kommastelle prüfen.'
      );
    }
  }

  if (obisCode && obisCode !== '1.8.0') {
    warnings.push(
      `OBIS-Code ${obisCode} erkannt – bitte prüfen, ob dies der gewünschte Zählwerkstand ist.`
    );
  }

  if (confidence === 'low') {
    warnings.push('Geringe Erkennungssicherheit – bitte direkt mit dem Foto abgleichen.');
  }

  return warnings;
}

export async function extractMeterReadingsFromPhotos(
  db: DatabaseSync,
  input: ExtractMeterReadingsInput,
  options?: { fetchImpl?: typeof fetch }
): Promise<ExtractMeterReadingsResult> {
  const runtimeCfg = getAiVisionRuntimeConfig(db);
  if (runtimeCfg.provider === 'disabled') {
    throw new AppError(
      400,
      'Die KI-Zählererkennung ist deaktiviert. Bitte konfigurieren Sie zuerst einen KI-Anbieter unter Einstellungen.'
    );
  }

  const activeMeters = listMeters(db, { includeInactive: false });
  const userPrompt = buildAnonymizedInventoryPrompt(activeMeters);
  const fallbackToday = todayIsoDate();

  const candidates: ExtractedMeterReadingCandidate[] = [];
  const photoErrors: ExtractMeterReadingsPhotoError[] = [];
  const topWarnings: string[] = [];

  let usedProvider: AiVisionProvider = runtimeCfg.provider;
  let usedModel = runtimeCfg.model;

  for (let photoIndex = 0; photoIndex < input.photos.length; photoIndex += 1) {
    const photo = input.photos[photoIndex];
    let decoded: { cleanBase64: string; buffer: Buffer };
    try {
      decoded = decodeAndValidateImageBase64(photo.contentBase64, photo.fileName);
    } catch (err) {
      photoErrors.push({
        photoIndex,
        photoFileName: photo.fileName,
        error: err instanceof Error ? err.message : 'Ungültiges Foto.',
      });
      continue;
    }

    const capturedDate =
      photo.capturedDate ??
      extractImageCaptureDateFromBytes(decoded.buffer, { fileName: photo.fileName }) ??
      fallbackToday;

    try {
      const aiRes = await callAiVisionJson<unknown>(db, {
        systemPrompt: SYSTEM_PROMPT,
        userPrompt,
        images: [{ mimeType: photo.mimeType, base64: decoded.cleanBase64 }],
        fetchImpl: options?.fetchImpl,
      });
      usedProvider = aiRes.provider;
      usedModel = aiRes.model;

      const rawEntries = extractRawEntries(aiRes.data);
      if (rawEntries.length === 0) {
        topWarnings.push(
          `Auf dem Foto „${photo.fileName}“ wurde kein lesbarer Zähler erkannt.`
        );
        continue;
      }

      rawEntries.forEach((raw, entryIdx) => {
        const detectedMeterNumber = parseAiString(raw.meterNumber ?? raw.meter_number);
        const detectedReadingValue = parseAiReadingNumber(
          raw.readingValue ?? raw.reading_value ?? raw.value
        );
        const detectedUnit = parseAiString(raw.unit ?? raw.measurementUnit);
        const detectedMeterType = parseAiMeterType(
          raw.meterType ?? raw.meter_type ?? raw.type
        );
        const obisCode = parseAiString(raw.obisCode ?? raw.obis_code);
        const confidence = parseAiConfidence(raw.confidence);
        const aiNote = parseAiString(raw.note ?? raw.notes);

        const { meter: matchedMeter, method: matchMethod } = matchMeterAgainstInventory(
          detectedMeterNumber,
          activeMeters
        );

        const previousReadingValue = matchedMeter?.latestReading?.readingValue ?? null;
        const previousReadingDate = matchedMeter?.latestReading?.readingDate ?? null;
        const computedConsumption =
          previousReadingValue !== null && detectedReadingValue !== null
            ? Math.round((detectedReadingValue - previousReadingValue) * 1000) / 1000
            : null;

        const warnings = buildCandidateWarnings(
          detectedReadingValue,
          matchedMeter,
          matchMethod,
          confidence,
          obisCode,
          computedConsumption
        );

        candidates.push({
          candidateId: `p${photoIndex}-m${entryIdx}`,
          photoIndex,
          photoFileName: photo.fileName,
          capturedDate,
          detectedMeterNumber,
          detectedReadingValue,
          detectedUnit,
          detectedMeterType,
          obisCode,
          confidence,
          aiNote,
          matchedMeterId: matchedMeter?.id ?? null,
          matchedMeterNumber: matchedMeter?.meterNumber ?? null,
          matchedMeterType: matchedMeter?.meterType ?? null,
          matchedMeasurementUnit: matchedMeter?.measurementUnit ?? null,
          matchedUnitLabel: matchedMeter ? buildUnitLabel(matchedMeter) : null,
          matchedLocation: matchedMeter?.location ?? null,
          matchMethod,
          previousReadingValue,
          previousReadingDate,
          computedConsumption,
          warnings,
        });
      });
    } catch (err) {
      // Bei Konfigurations-/Auth-Fehlern sofort abbrechen statt alle weiteren Fotos scheitern zu lassen
      if (err instanceof AppError && (err.statusCode === 400 || err.statusCode === 429)) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Foto konnte nicht analysiert werden.';
      if (input.photos.length === 1) {
        throw err instanceof AppError ? err : new AppError(502, message);
      }
      photoErrors.push({
        photoIndex,
        photoFileName: photo.fileName,
        error: message,
      });
    }
  }

  // Duplikate innerhalb desselben Uploads markieren
  const countByMeterId = new Map<number, number>();
  for (const c of candidates) {
    if (c.matchedMeterId !== null) {
      countByMeterId.set(c.matchedMeterId, (countByMeterId.get(c.matchedMeterId) ?? 0) + 1);
    }
  }
  for (const c of candidates) {
    if (c.matchedMeterId !== null && (countByMeterId.get(c.matchedMeterId) ?? 0) > 1) {
      c.warnings.push(
        'Dieser Zähler wurde mehrfach erkannt – bitte prüfen, um doppelte Einträge zu vermeiden.'
      );
    }
  }

  if (candidates.length === 0 && photoErrors.length === input.photos.length && photoErrors.length > 0) {
    throw new AppError(502, photoErrors[0].error);
  }

  return {
    provider: usedProvider,
    model: usedModel,
    photoCount: input.photos.length,
    candidates,
    photoErrors,
    warnings: topWarnings,
  };
}
