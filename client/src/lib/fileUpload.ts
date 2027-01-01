import { extractImageCaptureDateFromBytes } from '@hausverwaltung/shared';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

export function isImageFile(file: File): boolean {
  return file.type.toLowerCase().startsWith('image/') || IMAGE_EXTENSION_RE.test(file.name);
}

function readFileAsUint8Array(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().then((buf) => new Uint8Array(buf));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        resolve(new Uint8Array());
      }
    };
    reader.onerror = () => {
      reject(new Error('Datei konnte nicht gelesen werden.'));
    };
    reader.readAsArrayBuffer(file);
  });
}

export async function extractImageCaptureDate(file: File): Promise<string | null> {
  if (!isImageFile(file)) {
    return null;
  }
  let bytes: Uint8Array;
  try {
    bytes = await readFileAsUint8Array(file);
  } catch {
    bytes = new Uint8Array();
  }
  return extractImageCaptureDateFromBytes(bytes, {
    fileName: file.name,
    lastModified: file.lastModified,
  });
}

export function readFileAsBase64(file: File): Promise<string> {
  if (file.size === 0) {
    return Promise.reject(new Error('Die ausgewählte Datei ist leer.'));
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return Promise.reject(
      new Error('Die Datei überschreitet die maximale Größe von 15 MB.')
    );
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => {
      reject(new Error('Datei konnte nicht gelesen werden.'));
    };
    reader.readAsDataURL(file);
  });
}

export function isPreviewableMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return (
    lower === 'application/pdf' ||
    lower === 'image/jpeg' ||
    lower === 'image/png' ||
    lower === 'image/webp' ||
    lower === 'image/gif'
  );
}

export interface PreparedAiPhoto {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  previewUrl: string;
  capturedDate: string | null;
  sizeBytes: number;
}

const AI_PHOTO_MAX_DIMENSION = 2000;
const AI_PHOTO_JPEG_QUALITY = 0.85;

function estimateBase64Bytes(base64: string): number {
  return Math.floor((base64.length * 3) / 4);
}

function resizeDataUrlForAi(
  dataUrl: string,
  fallbackMime: string
): Promise<{ contentBase64: string; mimeType: string; previewUrl: string }> {
  const fallbackResult = () => {
    const commaIdx = dataUrl.indexOf(',');
    return {
      contentBase64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mimeType: fallbackMime,
      previewUrl: dataUrl,
    };
  };

  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return Promise.resolve(fallbackResult());
  }

  // Prüfen, ob 2D-Canvas verfügbar ist (z. B. in JSDOM nicht vorhanden)
  try {
    const probeCanvas = document.createElement('canvas');
    if (typeof probeCanvas.getContext !== 'function' || !probeCanvas.getContext('2d')) {
      return Promise.resolve(fallbackResult());
    }
  } catch {
    return Promise.resolve(fallbackResult());
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { contentBase64: string; mimeType: string; previewUrl: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => finish(fallbackResult()), 4000);

    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width <= 0 || height <= 0) {
          finish(fallbackResult());
          return;
        }
        if (width > AI_PHOTO_MAX_DIMENSION || height > AI_PHOTO_MAX_DIMENSION) {
          if (width >= height) {
            height = Math.round((height * AI_PHOTO_MAX_DIMENSION) / width);
            width = AI_PHOTO_MAX_DIMENSION;
          } else {
            width = Math.round((width * AI_PHOTO_MAX_DIMENSION) / height);
            height = AI_PHOTO_MAX_DIMENSION;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(fallbackResult());
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outUrl = canvas.toDataURL('image/jpeg', AI_PHOTO_JPEG_QUALITY);
        if (!outUrl || !outUrl.startsWith('data:image/')) {
          finish(fallbackResult());
          return;
        }
        const commaIdx = outUrl.indexOf(',');
        finish({
          contentBase64: commaIdx >= 0 ? outUrl.slice(commaIdx + 1) : outUrl,
          mimeType: 'image/jpeg',
          previewUrl: outUrl,
        });
      } catch {
        finish(fallbackResult());
      }
    };
    img.onerror = () => finish(fallbackResult());
    img.src = dataUrl;
  });
}

export async function prepareImageForAiUpload(file: File): Promise<PreparedAiPhoto> {
  if (!isImageFile(file)) {
    throw new Error(`„${file.name}“ ist keine unterstützte Bilddatei (JPEG, PNG oder WebP).`);
  }
  if (file.size === 0) {
    throw new Error(`Die Datei „${file.name}“ ist leer.`);
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new Error(`Die Datei „${file.name}“ überschreitet das Limit von 15 MB.`);
  }

  const capturedDate = await extractImageCaptureDate(file);
  const rawBase64 = await readFileAsBase64(file);
  const fallbackMime =
    file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';
  const rawDataUrl = `data:${fallbackMime};base64,${rawBase64}`;

  const compressed = await resizeDataUrlForAi(rawDataUrl, fallbackMime);
  return {
    fileName: file.name,
    mimeType: compressed.mimeType,
    contentBase64: compressed.contentBase64,
    previewUrl: compressed.previewUrl,
    capturedDate,
    sizeBytes: estimateBase64Bytes(compressed.contentBase64),
  };
}
