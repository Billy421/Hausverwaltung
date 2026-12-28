import { describe, expect, it } from 'vitest';
import {
  extractImageCaptureDate,
  isPreviewableMimeType,
  MAX_DOCUMENT_BYTES,
  readFileAsBase64,
} from '../src/lib/fileUpload';

function buildExifJpegBytes(dateTimeOriginal: string): Uint8Array {
  const strLen = dateTimeOriginal.length + 1;
  const tiffLen = 8 + 18 + 18 + strLen;
  const segLen = 2 + 6 + tiffLen;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  const view = new DataView(out.buffer);
  out[0] = 0xff;
  out[1] = 0xd8;
  out[2] = 0xff;
  out[3] = 0xe1;
  view.setUint16(4, segLen, false);
  // "Exif\0\0"
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6);
  const tiff = 12;
  out[tiff] = 0x49;
  out[tiff + 1] = 0x49;
  view.setUint16(tiff + 2, 42, true);
  view.setUint32(tiff + 4, 8, true);
  // IFD0: 1 entry (ExifIFDPointer)
  view.setUint16(tiff + 8, 1, true);
  view.setUint16(tiff + 10, 0x8769, true);
  view.setUint16(tiff + 12, 4, true);
  view.setUint32(tiff + 14, 1, true);
  view.setUint32(tiff + 18, 26, true);
  // ExifIFD: 1 entry (DateTimeOriginal)
  view.setUint16(tiff + 26, 1, true);
  view.setUint16(tiff + 28, 0x9003, true);
  view.setUint16(tiff + 30, 2, true);
  view.setUint32(tiff + 32, strLen, true);
  view.setUint32(tiff + 36, 44, true);
  for (let i = 0; i < dateTimeOriginal.length; i += 1) {
    out[tiff + 44 + i] = dateTimeOriginal.charCodeAt(i);
  }
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

describe('fileUpload helpers', () => {
  it('rejects empty files and files exceeding 15 MB', async () => {
    const empty = new File([], 'leer.pdf', { type: 'application/pdf' });
    await expect(readFileAsBase64(empty)).rejects.toThrow(/leer/i);

    const tooLarge = new File(['x'], 'riesig.pdf', { type: 'application/pdf' });
    Object.defineProperty(tooLarge, 'size', { value: MAX_DOCUMENT_BYTES + 1 });
    await expect(readFileAsBase64(tooLarge)).rejects.toThrow(/15 MB/i);
  });

  it('reads a valid file as raw base64 without data URL prefix', async () => {
    const content = 'Hallo Hausverwaltung';
    const file = new File([content], 'test.txt', { type: 'text/plain' });
    const base64 = await readFileAsBase64(file);
    expect(base64).toBe(btoa(content));
  });

  it('identifies previewable MIME types safely', () => {
    expect(isPreviewableMimeType('application/pdf')).toBe(true);
    expect(isPreviewableMimeType('APPLICATION/PDF')).toBe(true);
    expect(isPreviewableMimeType('image/jpeg')).toBe(true);
    expect(isPreviewableMimeType('image/png')).toBe(true);
    expect(isPreviewableMimeType('image/webp')).toBe(true);
    expect(isPreviewableMimeType('image/gif')).toBe(true);

    expect(isPreviewableMimeType('text/html')).toBe(false);
    expect(isPreviewableMimeType('image/svg+xml')).toBe(false);
    expect(isPreviewableMimeType('application/zip')).toBe(false);
  });

  it('extracts EXIF capture date from image files and falls back to lastModified', async () => {
    const exifBytes = buildExifJpegBytes('2024:07:19 14:32:10');
    const exifFile = new File([exifBytes], 'foto.jpg', {
      type: 'image/jpeg',
      lastModified: new Date(2026, 11, 28, 10, 0, 0).getTime(),
    });
    expect(await extractImageCaptureDate(exifFile)).toBe('2024-07-19');

    const fallbackFile = new File(['plain-png'], 'wand.png', {
      type: 'image/png',
      lastModified: new Date(2025, 3, 12, 15, 30, 0).getTime(),
    });
    expect(await extractImageCaptureDate(fallbackFile)).toBe('2025-04-12');

    const pdfFile = new File(['%PDF-1.4'], 'rechnung.pdf', { type: 'application/pdf' });
    expect(await extractImageCaptureDate(pdfFile)).toBeNull();
  });
});
