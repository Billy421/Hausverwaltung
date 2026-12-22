import crypto from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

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

function getDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function encryptAes256CtrLe(plaintext: Buffer, encKey: Buffer): Buffer {
  if (plaintext.length === 0) {
    return Buffer.alloc(0);
  }
  const numBlocks = Math.ceil(plaintext.length / 16);
  const counterBlocks = Buffer.alloc(numBlocks * 16);
  for (let i = 0; i < numBlocks; i += 1) {
    counterBlocks.writeBigUInt64LE(BigInt(i + 1), i * 16);
  }
  const cipher = crypto.createCipheriv('aes-256-ecb', encKey, null);
  cipher.setAutoPadding(false);
  const keystream = Buffer.concat([cipher.update(counterBlocks), cipher.final()]);

  const ciphertext = Buffer.allocUnsafe(plaintext.length);
  for (let i = 0; i < plaintext.length; i += 1) {
    ciphertext[i] = plaintext[i] ^ keystream[i];
  }
  return ciphertext;
}

function buildWinZipAe2Payload(
  plaintext: Buffer,
  actualMethod: number,
  password: string
): { payload: Buffer; extraField: Buffer } {
  const salt = crypto.randomBytes(16);
  const derived = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, 66, 'sha1');
  const encKey = derived.subarray(0, 32);
  const authKey = derived.subarray(32, 64);
  const pwVerify = derived.subarray(64, 66);

  const ciphertext = encryptAes256CtrLe(plaintext, encKey);
  const authCode = crypto.createHmac('sha1', authKey).update(ciphertext).digest().subarray(0, 10);
  const payload = Buffer.concat([salt, pwVerify, ciphertext, authCode]);

  const extraField = Buffer.alloc(11);
  extraField.writeUInt16LE(0x9901, 0); // WinZip AE-x Header ID
  extraField.writeUInt16LE(7, 2); // Data Size
  extraField.writeUInt16LE(2, 4); // AE-2 Version
  extraField.write('AE', 6, 'ascii'); // Vendor ID
  extraField.writeUInt8(3, 8); // Strength: 3 = AES-256
  extraField.writeUInt16LE(actualMethod, 9); // Actual compression method (0 or 8)

  return { payload, extraField };
}

export interface ZipEntryInput {
  name: string;
  data: Buffer;
}

export interface BuildZipOptions {
  password?: string;
}

export function buildZipBuffer(
  entries: ZipEntryInput[],
  now: Date = new Date(),
  options?: BuildZipOptions
): Buffer {
  const password = options?.password && options.password.length > 0 ? options.password : undefined;
  const isEncrypted = Boolean(password);
  const { dosTime, dosDate } = getDosDateTime(now);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const normalizedName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(normalizedName, 'utf8');
    const rawData = entry.data;

    const deflated = deflateRawSync(rawData);
    const useDeflate = deflated.length < rawData.length;
    const actualMethod = useDeflate ? 8 : 0;
    const plaintext = useDeflate ? deflated : rawData;

    const version = isEncrypted ? 51 : 20;
    const flags = isEncrypted ? 0x0801 : 0x0800; // UTF-8 (+ Encrypted bit 0)
    const method = isEncrypted ? 99 : actualMethod;
    const checksum = isEncrypted ? 0 : crc32(rawData); // AE-2 requires CRC = 0

    let payload: Buffer = plaintext;
    let extraField: Buffer = Buffer.alloc(0);
    if (isEncrypted && password) {
      const ae2 = buildWinZipAe2Payload(plaintext, actualMethod, password);
      payload = ae2.payload;
      extraField = ae2.extraField;
    }

    // Local File Header (30 bytes + filename + optional AE-2 extra field)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(version, 4); // version needed
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(extraField.length, 28);

    localParts.push(localHeader, nameBuf, extraField, payload);

    // Central Directory Header (46 bytes + filename + optional AE-2 extra field)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(version, 4); // version made by
    centralHeader.writeUInt16LE(version, 6); // version needed
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(extraField.length, 30);
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf, extraField);

    offset += localHeader.length + nameBuf.length + extraField.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}
