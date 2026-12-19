import { describe, expect, it } from 'vitest';
import {
  isPreviewableMimeType,
  MAX_DOCUMENT_BYTES,
  readFileAsBase64,
} from '../src/lib/fileUpload';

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
});
