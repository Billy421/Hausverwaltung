import { describe, expect, it } from 'vitest';
import {
  extractDateFromFileName,
  extractExifDateFromBytes,
  extractImageCaptureDateFromBytes,
  parseExifDateString,
} from '../src/imageMetadata.js';

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i);
  }
}

function buildTiffWithDates(
  opts: {
    littleEndian?: boolean;
    dateTime?: string;
    dateTimeOriginal?: string;
    dateTimeDigitized?: string;
  }
): Uint8Array {
  const le = opts.littleEndian ?? true;
  const ifd0Entries: Array<{ tag: number; type: number; count: number; value?: number; str?: string }> = [];
  const exifEntries: Array<{ tag: number; type: number; count: number; str: string }> = [];

  if (opts.dateTime) {
    ifd0Entries.push({ tag: 0x0132, type: 2, count: opts.dateTime.length + 1, str: opts.dateTime });
  }
  if (opts.dateTimeOriginal) {
    exifEntries.push({
      tag: 0x9003,
      type: 2,
      count: opts.dateTimeOriginal.length + 1,
      str: opts.dateTimeOriginal,
    });
  }
  if (opts.dateTimeDigitized) {
    exifEntries.push({
      tag: 0x9004,
      type: 2,
      count: opts.dateTimeDigitized.length + 1,
      str: opts.dateTimeDigitized,
    });
  }
  if (exifEntries.length > 0) {
    ifd0Entries.push({ tag: 0x8769, type: 4, count: 1 });
  }

  const ifd0Offset = 8;
  const ifd0Size = 2 + ifd0Entries.length * 12 + 4;
  let cursor = ifd0Offset + ifd0Size;

  const exifIfdOffset = exifEntries.length > 0 ? cursor : 0;
  if (exifEntries.length > 0) {
    cursor += 2 + exifEntries.length * 12 + 4;
  }

  const dataOffsets = new Map<string, number>();
  for (const e of ifd0Entries) {
    if (e.str) {
      dataOffsets.set(`ifd0:${e.tag}`, cursor);
      cursor += e.str.length + 1;
    }
  }
  for (const e of exifEntries) {
    dataOffsets.set(`exif:${e.tag}`, cursor);
    cursor += e.str.length + 1;
  }

  const buf = new Uint8Array(cursor);
  const view = new DataView(buf.buffer);
  buf[0] = le ? 0x49 : 0x4d;
  buf[1] = le ? 0x49 : 0x4d;
  view.setUint16(2, 42, le);
  view.setUint32(4, ifd0Offset, le);

  view.setUint16(ifd0Offset, ifd0Entries.length, le);
  ifd0Entries.forEach((e, idx) => {
    const off = ifd0Offset + 2 + idx * 12;
    view.setUint16(off, e.tag, le);
    view.setUint16(off + 2, e.type, le);
    view.setUint32(off + 4, e.count, le);
    if (e.tag === 0x8769) {
      view.setUint32(off + 8, exifIfdOffset, le);
    } else if (e.str) {
      const valOff = dataOffsets.get(`ifd0:${e.tag}`)!;
      view.setUint32(off + 8, valOff, le);
      writeAscii(buf, valOff, e.str);
      buf[valOff + e.str.length] = 0;
    }
  });

  if (exifEntries.length > 0) {
    view.setUint16(exifIfdOffset, exifEntries.length, le);
    exifEntries.forEach((e, idx) => {
      const off = exifIfdOffset + 2 + idx * 12;
      view.setUint16(off, e.tag, le);
      view.setUint16(off + 2, e.type, le);
      view.setUint32(off + 4, e.count, le);
      const valOff = dataOffsets.get(`exif:${e.tag}`)!;
      view.setUint32(off + 8, valOff, le);
      writeAscii(buf, valOff, e.str);
      buf[valOff + e.str.length] = 0;
    });
  }

  return buf;
}

function wrapInJpeg(tiff: Uint8Array): Uint8Array {
  const payloadLen = 6 + tiff.length;
  const segLen = 2 + payloadLen;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  out[4] = (segLen >> 8) & 0xff;
  out[5] = segLen & 0xff;
  writeAscii(out, 6, 'Exif');
  out[10] = 0;
  out[11] = 0;
  out.set(tiff, 12);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

function wrapInWebp(tiff: Uint8Array): Uint8Array {
  const padded = tiff.length + (tiff.length & 1);
  const riffSize = 4 + 8 + padded;
  const out = new Uint8Array(8 + riffSize);
  const view = new DataView(out.buffer);
  writeAscii(out, 0, 'RIFF');
  view.setUint32(4, riffSize, true);
  writeAscii(out, 8, 'WEBP');
  writeAscii(out, 12, 'EXIF');
  view.setUint32(16, tiff.length, true);
  out.set(tiff, 20);
  return out;
}

function wrapInPng(tiff: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + 8 + tiff.length + 4 + 12);
  const view = new DataView(out.buffer);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  view.setUint32(8, tiff.length, false);
  writeAscii(out, 12, 'eXIf');
  out.set(tiff, 16);
  const iendOff = 16 + tiff.length + 4;
  view.setUint32(iendOff, 0, false);
  writeAscii(out, iendOff + 4, 'IEND');
  return out;
}

describe('imageMetadata capture date extraction', () => {
  it('parses valid EXIF date strings and rejects invalid ones', () => {
    expect(parseExifDateString('2024:07:19 14:32:10\0')).toBe('2024-07-19');
    expect(parseExifDateString('2025-02-28 08:00:00')).toBe('2025-02-28');
    expect(parseExifDateString('2025:02:30 10:00:00')).toBeNull();
    expect(parseExifDateString('0000:00:00 00:00:00')).toBeNull();
  });

  it('extracts DateTimeOriginal from JPEG (little-endian II) over IFD0 DateTime', () => {
    const tiff = buildTiffWithDates({
      littleEndian: true,
      dateTime: '2026:01:01 00:00:00',
      dateTimeDigitized: '2024:07:20 09:00:00',
      dateTimeOriginal: '2024:07:19 14:32:10',
    });
    expect(extractExifDateFromBytes(wrapInJpeg(tiff))).toBe('2024-07-19');
  });

  it('extracts DateTimeDigitized from JPEG (big-endian MM) and falls back to IFD0 DateTime', () => {
    const digitizedTiff = buildTiffWithDates({
      littleEndian: false,
      dateTime: '2026:01:01 00:00:00',
      dateTimeDigitized: '2023:11:05 18:15:00',
    });
    expect(extractExifDateFromBytes(wrapInJpeg(digitizedTiff))).toBe('2023-11-05');

    const ifd0Tiff = buildTiffWithDates({
      littleEndian: true,
      dateTime: '2022:03:14 12:00:00',
    });
    expect(extractExifDateFromBytes(wrapInJpeg(ifd0Tiff))).toBe('2022-03-14');
  });

  it('extracts EXIF dates from WebP and PNG chunks', () => {
    const tiff = buildTiffWithDates({
      littleEndian: true,
      dateTimeOriginal: '2025:05:10 11:22:33',
    });
    expect(extractExifDateFromBytes(wrapInWebp(tiff))).toBe('2025-05-10');
    expect(extractExifDateFromBytes(wrapInPng(tiff))).toBe('2025-05-10');
  });

  it('handles corrupt or truncated buffers safely', () => {
    expect(extractExifDateFromBytes(new Uint8Array([]))).toBeNull();
    expect(extractExifDateFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]))).toBeNull();
    expect(
      extractExifDateFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78]))
    ).toBeNull();
  });

  it('extracts dates from common camera and app filenames', () => {
    expect(extractDateFromFileName('hv_foto_2026-12-28T17-13-12.jpg')).toBe('2026-12-28');
    expect(extractDateFromFileName('IMG_20250415_143022.jpg')).toBe('2025-04-15');
    expect(extractDateFromFileName('IMG-20250415-WA0001.jpg')).toBe('2025-04-15');
    expect(extractDateFromFileName('PXL_20240903_081500.jpg')).toBe('2024-09-03');
    expect(extractDateFromFileName('schaden.jpg')).toBeNull();
  });

  it('respects priority: EXIF > filename > lastModified', () => {
    const exifJpeg = wrapInJpeg(
      buildTiffWithDates({
        littleEndian: true,
        dateTimeOriginal: '2024:07:19 14:32:10',
      })
    );
    const localTs = new Date(2026, 0, 15, 12, 0, 0).getTime();

    expect(
      extractImageCaptureDateFromBytes(exifJpeg, {
        fileName: 'IMG_20250415_143022.jpg',
        lastModified: localTs,
      })
    ).toBe('2024-07-19');

    expect(
      extractImageCaptureDateFromBytes(new Uint8Array([]), {
        fileName: 'IMG_20250415_143022.jpg',
        lastModified: localTs,
      })
    ).toBe('2025-04-15');

    expect(
      extractImageCaptureDateFromBytes(new Uint8Array([]), {
        fileName: 'schaden.jpg',
        lastModified: localTs,
      })
    ).toBe('2026-01-15');
  });
});
