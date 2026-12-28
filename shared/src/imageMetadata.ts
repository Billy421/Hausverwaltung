function toValidatedIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseExifDateString(raw: string): string | null {
  const cleaned = raw.replace(/\0+$/, '').trim();
  const match = /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:\s+\d{2}:\d{2}(?::\d{2})?)?/.exec(cleaned);
  if (!match) return null;
  return toValidatedIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function readU16(bytes: Uint8Array, offset: number, littleEndian: boolean): number | null {
  if (offset < 0 || offset + 2 > bytes.length) return null;
  return littleEndian
    ? bytes[offset] | (bytes[offset + 1] << 8)
    : (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32(bytes: Uint8Array, offset: number, littleEndian: boolean): number | null {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  if (littleEndian) {
    return (
      (bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)) >>>
      0
    );
  }
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readAscii(bytes: Uint8Array, start: number, maxEnd: number): string {
  const end = Math.min(bytes.length, maxEnd);
  let out = '';
  for (let i = start; i < end; i += 1) {
    const code = bytes[i];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function hasExifPrefix(bytes: Uint8Array, offset: number, maxEnd: number): boolean {
  return (
    offset + 6 <= maxEnd &&
    bytes[offset] === 0x45 && // E
    bytes[offset + 1] === 0x78 && // x
    bytes[offset + 2] === 0x69 && // i
    bytes[offset + 3] === 0x66 && // f
    bytes[offset + 4] === 0x00 &&
    bytes[offset + 5] === 0x00
  );
}

function readIfdAsciiTag(
  bytes: Uint8Array,
  tiffStart: number,
  tiffEnd: number,
  entryOffset: number,
  littleEndian: boolean
): string | null {
  const type = readU16(bytes, entryOffset + 2, littleEndian);
  const count = readU32(bytes, entryOffset + 4, littleEndian);
  if (type !== 2 || count === null || count === 0 || count > 128) return null;

  let valueOffset: number;
  if (count <= 4) {
    valueOffset = entryOffset + 8;
  } else {
    const rel = readU32(bytes, entryOffset + 8, littleEndian);
    if (rel === null) return null;
    valueOffset = tiffStart + rel;
  }

  if (valueOffset < tiffStart || valueOffset >= tiffEnd) return null;
  const end = Math.min(tiffEnd, valueOffset + count);
  return parseExifDateString(readAscii(bytes, valueOffset, end));
}

function extractExifDateFromTiff(
  bytes: Uint8Array,
  tiffStart: number,
  tiffLength: number
): string | null {
  const tiffEnd = Math.min(bytes.length, tiffStart + tiffLength);
  if (tiffStart < 0 || tiffEnd - tiffStart < 8) return null;

  let littleEndian: boolean;
  if (bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49) {
    littleEndian = true; // II
  } else if (bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d) {
    littleEndian = false; // MM
  } else {
    return null;
  }

  const magic = readU16(bytes, tiffStart + 2, littleEndian);
  if (magic !== 42) return null;

  const ifd0Rel = readU32(bytes, tiffStart + 4, littleEndian);
  if (ifd0Rel === null) return null;
  const ifd0Offset = tiffStart + ifd0Rel;
  if (ifd0Offset + 2 > tiffEnd) return null;

  const ifd0Count = readU16(bytes, ifd0Offset, littleEndian);
  if (ifd0Count === null) return null;

  let exifIfdRel: number | null = null;
  let ifd0DateTime: string | null = null;

  for (let i = 0; i < ifd0Count; i += 1) {
    const entryOffset = ifd0Offset + 2 + i * 12;
    if (entryOffset + 12 > tiffEnd) break;
    const tag = readU16(bytes, entryOffset, littleEndian);
    if (tag === 0x8769) {
      exifIfdRel = readU32(bytes, entryOffset + 8, littleEndian);
    } else if (tag === 0x0132) {
      ifd0DateTime = readIfdAsciiTag(bytes, tiffStart, tiffEnd, entryOffset, littleEndian);
    }
  }

  let dateTimeOriginal: string | null = null;
  let dateTimeDigitized: string | null = null;

  if (exifIfdRel !== null) {
    const exifIfdOffset = tiffStart + exifIfdRel;
    if (exifIfdOffset + 2 <= tiffEnd) {
      const exifCount = readU16(bytes, exifIfdOffset, littleEndian);
      if (exifCount !== null) {
        for (let i = 0; i < exifCount; i += 1) {
          const entryOffset = exifIfdOffset + 2 + i * 12;
          if (entryOffset + 12 > tiffEnd) break;
          const tag = readU16(bytes, entryOffset, littleEndian);
          if (tag === 0x9003) {
            dateTimeOriginal = readIfdAsciiTag(bytes, tiffStart, tiffEnd, entryOffset, littleEndian);
          } else if (tag === 0x9004) {
            dateTimeDigitized = readIfdAsciiTag(
              bytes,
              tiffStart,
              tiffEnd,
              entryOffset,
              littleEndian
            );
          }
        }
      }
    }
  }

  return dateTimeOriginal ?? dateTimeDigitized ?? ifd0DateTime ?? null;
}

function extractExifFromJpeg(bytes: Uint8Array): string | null {
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset];
    offset += 1;

    if (marker === 0xd9 || marker === 0xda) {
      // EOI or SOS (image data begins)
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }

    const segmentLength = readU16(bytes, offset, false);
    if (segmentLength === null || segmentLength < 2) break;
    const dataStart = offset + 2;
    const dataEnd = Math.min(bytes.length, offset + segmentLength);

    if (marker === 0xe1 && hasExifPrefix(bytes, dataStart, dataEnd)) {
      const tiffStart = dataStart + 6;
      const found = extractExifDateFromTiff(bytes, tiffStart, dataEnd - tiffStart);
      if (found) return found;
    }

    offset += segmentLength;
  }
  return null;
}

function extractExifFromWebp(bytes: Uint8Array): string | null {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkSize = readU32(bytes, offset + 4, true);
    if (chunkSize === null) break;
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + chunkSize);

    if (matchesAscii(bytes, offset, 'EXIF')) {
      const tiffStart = hasExifPrefix(bytes, dataStart, dataEnd) ? dataStart + 6 : dataStart;
      const found = extractExifDateFromTiff(bytes, tiffStart, dataEnd - tiffStart);
      if (found) return found;
    }

    const paddedSize = chunkSize + (chunkSize & 1);
    offset = dataStart + paddedSize;
  }
  return null;
}

function extractExifFromPng(bytes: Uint8Array): string | null {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const chunkLength = readU32(bytes, offset, false);
    if (chunkLength === null) break;
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + chunkLength);

    if (matchesAscii(bytes, typeStart, 'IEND')) break;
    if (matchesAscii(bytes, typeStart, 'eXIf')) {
      const tiffStart = hasExifPrefix(bytes, dataStart, dataEnd) ? dataStart + 6 : dataStart;
      const found = extractExifDateFromTiff(bytes, tiffStart, dataEnd - tiffStart);
      if (found) return found;
    }

    offset = dataStart + chunkLength + 4; // skip CRC
  }
  return null;
}

export function extractExifDateFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;

  // JPEG: FF D8
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return extractExifFromJpeg(bytes);
  }

  // WebP: RIFF....WEBP
  if (bytes.length >= 12 && matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) {
    return extractExifFromWebp(bytes);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return extractExifFromPng(bytes);
  }

  return null;
}

export function extractDateFromFileName(fileName: string): string | null {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;

  const isoMatch = /(?:^|[^\d])((?:19|20)\d{2})[-_.](\d{2})[-_.](\d{2})(?:[^\d]|$)/.exec(base);
  if (isoMatch) {
    const valid = toValidatedIsoDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
    if (valid) return valid;
  }

  const compactMatch =
    /(?:^|[^\d])((?:19|20)\d{2})(\d{2})(\d{2})(?:[_-]\d{6}|[_-]WA\d+|[^\d]|$)/i.exec(base);
  if (compactMatch) {
    const valid = toValidatedIsoDate(
      Number(compactMatch[1]),
      Number(compactMatch[2]),
      Number(compactMatch[3])
    );
    if (valid) return valid;
  }

  return null;
}

export function formatLocalIsoDateFromTimestamp(timestampMs: number): string | null {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return null;
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return null;
  return toValidatedIsoDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function extractImageCaptureDateFromBytes(
  bytes: Uint8Array,
  options?: { fileName?: string; lastModified?: number }
): string | null {
  const fromExif = extractExifDateFromBytes(bytes);
  if (fromExif) return fromExif;

  if (options?.fileName) {
    const fromName = extractDateFromFileName(options.fileName);
    if (fromName) return fromName;
  }

  if (options?.lastModified !== undefined) {
    const fromModified = formatLocalIsoDateFromTimestamp(options.lastModified);
    if (fromModified) return fromModified;
  }

  return null;
}
