import crypto from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { AppError } from '../errors.js';

const MAX_ZIP_ENTRIES = 10_000;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 500 * 1024 * 1024; // 500 MB

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function invalidZipError(detail?: string): AppError {
  return new AppError(
    400,
    detail
      ? `Die hochgeladene Datei ist kein gültiges ZIP-Archiv (${detail}).`
      : 'Die hochgeladene Datei ist kein gültiges ZIP-Archiv.'
  );
}

interface WinZipAeInfo {
  aeVersion: 1 | 2;
  strength: 1 | 2 | 3; // 1=AES-128, 2=AES-192, 3=AES-256
  actualMethod: 0 | 8;
}

interface ParsedZipEntry {
  name: string;
  flags: number;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  aeInfo: WinZipAeInfo | null;
  isDirectory: boolean;
}

function parseWinZipAeExtraField(extra: Buffer): WinZipAeInfo | null {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(offset);
    const dataSize = extra.readUInt16LE(offset + 2);
    offset += 4;
    if (offset + dataSize > extra.length) {
      throw invalidZipError('fehlerhaftes Extra-Field');
    }
    if (headerId === 0x9901 && dataSize === 7) {
      const aeVersion = extra.readUInt16LE(offset);
      const vendor = extra.toString('ascii', offset + 2, offset + 4);
      const strength = extra.readUInt8(offset + 4);
      const actualMethod = extra.readUInt16LE(offset + 5);
      if (vendor !== 'AE') {
        throw invalidZipError('unbekannter AES-Vendor');
      }
      if (aeVersion !== 1 && aeVersion !== 2) {
        throw new AppError(400, `Nicht unterstützte WinZip-AES-Version (${aeVersion}).`);
      }
      if (strength !== 1 && strength !== 2 && strength !== 3) {
        throw new AppError(400, `Nicht unterstützte AES-Schlüsselstärke (${strength}).`);
      }
      if (actualMethod !== 0 && actualMethod !== 8) {
        throw new AppError(
          400,
          `Nicht unterstützte ZIP-Kompressionsmethode (${actualMethod}) im AES-Container.`
        );
      }
      return {
        aeVersion,
        strength,
        actualMethod,
      };
    }
    offset += dataSize;
  }
  return null;
}

function aesStrengthParams(strength: 1 | 2 | 3): {
  saltLen: number;
  keyLen: number;
  algorithm: string;
  label: string;
} {
  if (strength === 1) {
    return { saltLen: 8, keyLen: 16, algorithm: 'aes-128-ecb', label: 'WinZip AES-128' };
  }
  if (strength === 2) {
    return { saltLen: 12, keyLen: 24, algorithm: 'aes-192-ecb', label: 'WinZip AES-192' };
  }
  return { saltLen: 16, keyLen: 32, algorithm: 'aes-256-ecb', label: 'WinZip AES-256' };
}

function normalizeAndValidateEntryName(rawName: string): {
  normalized: string;
  isDirectory: boolean;
} {
  if (rawName.includes('\0')) {
    throw new AppError(400, 'Das ZIP-Archiv enthält einen unzulässigen Dateipfad.');
  }
  const normalized = rawName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new AppError(400, 'Das ZIP-Archiv enthält einen absoluten Dateipfad.');
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (seg === '..') {
      throw new AppError(400, 'Das ZIP-Archiv enthält einen unzulässigen Pfad (Path Traversal).');
    }
  }
  const isDirectory = normalized.endsWith('/');
  return { normalized, isDirectory };
}

function decryptWinZipAePayload(
  payload: Buffer,
  aeInfo: WinZipAeInfo,
  password: string
): Buffer {
  const { saltLen, keyLen, algorithm } = aesStrengthParams(aeInfo.strength);
  const overhead = saltLen + 2 + 10; // salt + pwVerify + hmac
  if (payload.length < overhead) {
    throw new AppError(
      400,
      'Das angegebene Backup-Passwort ist falsch oder die Datei ist beschädigt.',
      { code: 'INVALID_PASSWORD' }
    );
  }

  const salt = payload.subarray(0, saltLen);
  const pwVerify = payload.subarray(saltLen, saltLen + 2);
  const ciphertext = payload.subarray(saltLen + 2, payload.length - 10);
  const authCode = payload.subarray(payload.length - 10);

  const derived = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, keyLen * 2 + 2, 'sha1');
  const encKey = derived.subarray(0, keyLen);
  const authKey = derived.subarray(keyLen, keyLen * 2);
  const expectedPwVerify = derived.subarray(keyLen * 2, keyLen * 2 + 2);

  if (!crypto.timingSafeEqual(pwVerify, expectedPwVerify)) {
    throw new AppError(
      400,
      'Das angegebene Backup-Passwort ist falsch oder die Datei ist beschädigt.',
      { code: 'INVALID_PASSWORD' }
    );
  }

  const expectedMac = crypto.createHmac('sha1', authKey).update(ciphertext).digest().subarray(0, 10);
  if (!crypto.timingSafeEqual(authCode, expectedMac)) {
    throw new AppError(
      400,
      'Das angegebene Backup-Passwort ist falsch oder die Datei ist beschädigt.',
      { code: 'INVALID_PASSWORD' }
    );
  }

  if (ciphertext.length === 0) {
    return Buffer.alloc(0);
  }

  const numBlocks = Math.ceil(ciphertext.length / 16);
  const counterBlocks = Buffer.alloc(numBlocks * 16);
  for (let i = 0; i < numBlocks; i += 1) {
    counterBlocks.writeBigUInt64LE(BigInt(i + 1), i * 16);
  }
  const cipher = crypto.createCipheriv(algorithm, encKey, null);
  cipher.setAutoPadding(false);
  const keystream = Buffer.concat([cipher.update(counterBlocks), cipher.final()]);

  const plaintext = Buffer.allocUnsafe(ciphertext.length);
  for (let i = 0; i < ciphertext.length; i += 1) {
    plaintext[i] = ciphertext[i] ^ keystream[i];
  }
  return plaintext;
}

function parseCentralDirectory(buffer: Buffer, maxEntries: number): ParsedZipEntry[] {
  if (buffer.length < 22) {
    throw invalidZipError('Datei ist zu klein');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw invalidZipError('ZIP-Verzeichnisende (EOCD) nicht gefunden');
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const cdStartDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0xffff ||
    entriesOnDisk === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new AppError(400, 'ZIP64-Archive werden derzeit nicht unterstützt.');
  }

  if (diskNumber !== 0 || cdStartDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new AppError(400, 'Mehrteilige ZIP-Archive werden nicht unterstützt.');
  }

  if (totalEntries > maxEntries) {
    throw new AppError(400, `Das ZIP-Archiv enthält zu viele Einträge (max. ${maxEntries}).`);
  }

  if (cdOffset + cdSize > buffer.length || cdOffset > eocdOffset) {
    throw invalidZipError('Central Directory außerhalb der Dateigrenzen');
  }

  const entries: ParsedZipEntry[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdEnd || cursor + 46 > buffer.length) {
      throw invalidZipError('Central Directory abgeschnitten');
    }
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw invalidZipError('Central Directory Header fehlerhaft');
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new AppError(400, 'ZIP64-Archive werden derzeit nicht unterstützt.');
    }

    const headerEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > cdEnd || headerEnd > buffer.length) {
      throw invalidZipError('Central Directory Eintrag abgeschnitten');
    }

    const rawName = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    const { normalized, isDirectory } = normalizeAndValidateEntryName(rawName);
    const extra = buffer.subarray(cursor + 46 + nameLen, cursor + 46 + nameLen + extraLen);

    const isEncryptedFlag = (flags & 1) !== 0;
    if (isEncryptedFlag && method !== 99) {
      throw new AppError(
        400,
        'Traditionell verschlüsselte ZIP-Archive (ZipCrypto) werden nicht unterstützt. Bitte verwenden Sie ein unverschlüsseltes oder AES-256-verschlüsseltes Backup der Hausverwaltung.'
      );
    }

    const aeInfo = method === 99 ? parseWinZipAeExtraField(extra) : null;
    if (method === 99 && !aeInfo) {
      throw invalidZipError('fehlender WinZip-AES-Header');
    }

    entries.push({
      name: normalized,
      flags,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      aeInfo,
      isDirectory,
    });

    cursor = headerEnd;
  }

  return entries;
}

export interface ZipInspectSummary {
  encrypted: boolean;
  encryptionMethod: string | null;
  entryNames: string[];
  entryCount: number;
}

export function inspectZipArchive(buffer: Buffer): ZipInspectSummary {
  const entries = parseCentralDirectory(buffer, MAX_ZIP_ENTRIES);
  const fileEntries = entries.filter((e) => !e.isDirectory);
  let encrypted = false;
  let encryptionMethod: string | null = null;

  for (const entry of fileEntries) {
    if (entry.method === 99 && entry.aeInfo) {
      encrypted = true;
      const params = aesStrengthParams(entry.aeInfo.strength);
      encryptionMethod = `${params.label} (AE-${entry.aeInfo.aeVersion})`;
      break;
    }
  }

  return {
    encrypted,
    encryptionMethod,
    entryNames: fileEntries.map((e) => e.name),
    entryCount: fileEntries.length,
  };
}

export interface ExtractZipOptions {
  password?: string;
  maxTotalUncompressedBytes?: number;
  maxEntries?: number;
}

export function extractZipEntries(
  buffer: Buffer,
  options?: ExtractZipOptions
): Map<string, Buffer> {
  const maxEntries = options?.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxTotalBytes = options?.maxTotalUncompressedBytes ?? MAX_TOTAL_UNCOMPRESSED_BYTES;
  const password = options?.password && options.password.length > 0 ? options.password : undefined;

  const entries = parseCentralDirectory(buffer, maxEntries);
  const result = new Map<string, Buffer>();
  let totalBytes = 0;

  for (const entry of entries) {
    if (entry.isDirectory) {
      continue;
    }

    if (result.has(entry.name)) {
      throw new AppError(400, `Das ZIP-Archiv enthält einen doppelten Eintrag: ${entry.name}`);
    }

    const lh = entry.localHeaderOffset;
    if (lh + 30 > buffer.length) {
      throw invalidZipError('Local File Header außerhalb der Dateigrenzen');
    }
    if (buffer.readUInt32LE(lh) !== 0x04034b50) {
      throw invalidZipError(`Local File Header fehlerhaft für ${entry.name}`);
    }

    const lhNameLen = buffer.readUInt16LE(lh + 26);
    const lhExtraLen = buffer.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buffer.length) {
      throw invalidZipError(`Eintrag ${entry.name} ist abgeschnitten`);
    }

    const rawSlice = buffer.subarray(dataStart, dataEnd);
    const remainingBudget = maxTotalBytes - totalBytes;
    if (remainingBudget < 0) {
      throw new AppError(
        400,
        'Das entpackte Backup überschreitet die maximal zulässige Gesamtgröße.'
      );
    }

    let compressedData: Buffer;
    let effectiveMethod: number;

    if (entry.method === 99 && entry.aeInfo) {
      if (!password) {
        throw new AppError(
          400,
          'Dieses Backup ist passwortgeschützt. Bitte geben Sie das Backup-Passwort ein.',
          { code: 'PASSWORD_REQUIRED' }
        );
      }
      compressedData = decryptWinZipAePayload(rawSlice, entry.aeInfo, password);
      effectiveMethod = entry.aeInfo.actualMethod;
    } else {
      compressedData = rawSlice;
      effectiveMethod = entry.method;
    }

    let uncompressed: Buffer;
    if (effectiveMethod === 0) {
      if (compressedData.length > remainingBudget) {
        throw new AppError(
          400,
          'Das entpackte Backup überschreitet die maximal zulässige Gesamtgröße.'
        );
      }
      uncompressed = Buffer.from(compressedData);
    } else if (effectiveMethod === 8) {
      try {
        uncompressed = inflateRawSync(compressedData, {
          maxOutputLength: Math.max(1, remainingBudget),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('maxOutputLength') || msg.includes('Cannot create a Buffer larger')) {
          throw new AppError(
            400,
            'Das entpackte Backup überschreitet die maximal zulässige Gesamtgröße.'
          );
        }
        throw invalidZipError(`Fehler beim Entpacken von ${entry.name}`);
      }
    } else {
      throw new AppError(
        400,
        `Nicht unterstützte ZIP-Kompressionsmethode (${effectiveMethod}) in ${entry.name}.`
      );
    }

    if (uncompressed.length > remainingBudget) {
      throw new AppError(
        400,
        'Das entpackte Backup überschreitet die maximal zulässige Gesamtgröße.'
      );
    }

    // AE-2 setzt CRC im Header auf 0 (Prüfung erfolgt über HMAC-SHA1).
    // Für unverschlüsselte Einträge und AE-1 prüfen wir die CRC-32-Prüfsumme.
    const shouldCheckCrc = !entry.aeInfo || entry.aeInfo.aeVersion === 1;
    if (shouldCheckCrc && crc32(uncompressed) !== entry.crc) {
      throw invalidZipError(`CRC-Prüfsumme stimmt nicht überein für ${entry.name}`);
    }

    totalBytes += uncompressed.length;
    result.set(entry.name, uncompressed);
  }

  return result;
}
