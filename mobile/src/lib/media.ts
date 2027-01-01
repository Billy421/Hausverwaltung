import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { extractImageCaptureDateFromBytes, todayIsoDate } from '@hausverwaltung/shared';

export interface PickedMediaFile {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  previewUrl: string;
  sizeBytes: number;
  capturedDate?: string | null;
}

function base64ToUint8Array(base64: string): Uint8Array {
  try {
    const clean = base64.replace(/^data:[^;]+;base64,/i, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return new Uint8Array();
  }
}

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 2000;
const JPEG_QUALITY = 0.82;

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/^data:[^;]+;base64,/i, '');
  return Math.floor((clean.length * 3) / 4);
}

function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function compressImageDataUrl(dataUrl: string): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
        if (width >= height) {
          height = Math.round((height * MAX_IMAGE_DIMENSION) / width);
          width = MAX_IMAGE_DIMENSION;
        } else {
          width = Math.round((width * MAX_IMAGE_DIMENSION) / height);
          height = MAX_IMAGE_DIMENSION;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({
          base64: stripDataUrlPrefix(dataUrl),
          mimeType: 'image/jpeg',
          dataUrl,
        });
        return;
      }

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      resolve({
        base64: stripDataUrlPrefix(outUrl),
        mimeType: 'image/jpeg',
        dataUrl: outUrl,
      });
    };
    img.onerror = () => {
      resolve({
        base64: stripDataUrlPrefix(dataUrl),
        mimeType: 'image/jpeg',
        dataUrl,
      });
    };
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

export async function fileToPickedMedia(file: File): Promise<PickedMediaFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Die Datei überschreitet die maximale Größe von 15 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const isImage = file.type.startsWith('image/');

  if (isImage) {
    const originalBytes = base64ToUint8Array(stripDataUrlPrefix(rawDataUrl));
    const capturedDate = extractImageCaptureDateFromBytes(originalBytes, {
      fileName: file.name,
      lastModified: file.lastModified,
    });
    const compressed = await compressImageDataUrl(rawDataUrl);
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto';
    return {
      fileName: `${baseName}.jpg`,
      mimeType: compressed.mimeType,
      contentBase64: compressed.base64,
      previewUrl: compressed.dataUrl,
      sizeBytes: estimateBase64Bytes(compressed.base64),
      capturedDate,
    };
  }

  const base64 = stripDataUrlPrefix(rawDataUrl);
  const mimeType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : file.name.toLowerCase().endsWith('.xml')
        ? 'application/xml'
        : 'application/octet-stream');

  return {
    fileName: file.name,
    mimeType,
    contentBase64: base64,
    previewUrl: '',
    sizeBytes: file.size || estimateBase64Bytes(base64),
  };
}

function pickViaFileInput(accept: string, capture?: 'environment'): Promise<PickedMediaFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) {
      input.setAttribute('capture', capture);
    }

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        resolve(await fileToPickedMedia(file));
      } catch (err) {
        reject(err);
      }
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function capturePhoto(source: 'camera' | 'gallery'): Promise<PickedMediaFile | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        resultType: CameraResultType.Base64,
        quality: 82,
        width: MAX_IMAGE_DIMENSION,
        height: MAX_IMAGE_DIMENSION,
        correctOrientation: true,
      });
      if (!photo.base64String) return null;
      const mimeType = photo.format === 'png' ? 'image/png' : 'image/jpeg';
      const rawDataUrl = `data:${mimeType};base64,${photo.base64String}`;
      const originalBytes = base64ToUint8Array(photo.base64String);
      const capturedDate =
        extractImageCaptureDateFromBytes(originalBytes) ??
        (source === 'camera' ? todayIsoDate() : null);
      const compressed = await compressImageDataUrl(rawDataUrl);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      return {
        fileName: `hv_foto_${stamp}.jpg`,
        mimeType: compressed.mimeType,
        contentBase64: compressed.base64,
        previewUrl: compressed.dataUrl,
        sizeBytes: estimateBase64Bytes(compressed.base64),
        capturedDate,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel')) return null;
      throw err;
    }
  }

  return pickViaFileInput('image/*', source === 'camera' ? 'environment' : undefined);
}

export async function pickDocumentFile(): Promise<PickedMediaFile | null> {
  return pickViaFileInput('application/pdf,application/xml,text/xml,image/*');
}

export function pickMultiplePhotos(maxCount = 10): Promise<PickedMediaFile[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;

    input.onchange = async () => {
      const files = Array.from(input.files ?? []).slice(0, maxCount);
      if (files.length === 0) {
        resolve([]);
        return;
      }
      try {
        const picked: PickedMediaFile[] = [];
        for (const file of files) {
          picked.push(await fileToPickedMedia(file));
        }
        resolve(picked);
      } catch (err) {
        reject(err);
      }
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}
