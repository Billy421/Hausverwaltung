export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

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
