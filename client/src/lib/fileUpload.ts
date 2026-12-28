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
