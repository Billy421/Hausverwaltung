import fs from 'node:fs';
import { inflateRawSync } from 'node:zlib';

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

export function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Ungültige XLSX-Datei: ZIP-EOCD nicht gefunden.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Ungültige XLSX-Datei: Central Directory Header fehlerhaft.');
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + fileNameLen);

    entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  const files = new Map<string, Buffer>();
  for (const entry of entries) {
    const lh = entry.localHeaderOffset;
    if (buffer.readUInt32LE(lh) !== 0x04034b50) {
      throw new Error(`Ungültiger Local File Header für ${entry.name}.`);
    }
    const nameLen = buffer.readUInt16LE(lh + 26);
    const extraLen = buffer.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + nameLen + extraLen;
    const rawSlice = buffer.subarray(dataStart, dataStart + entry.compressedSize);

    if (entry.compressionMethod === 0) {
      files.set(entry.name, rawSlice);
    } else if (entry.compressionMethod === 8) {
      files.set(entry.name, inflateRawSync(rawSlice));
    } else {
      throw new Error(
        `Nicht unterstützte ZIP-Kompression (${entry.compressionMethod}) in ${entry.name}.`
      );
    }
  }

  return files;
}

function safeFromCodePoint(cp: number): string {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return '';
  }
  return String.fromCodePoint(cp);
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeFromCodePoint(parseInt(dec, 10)))
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    const parts: string[] = [];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(''));
  }
  return strings;
}

function parseSheetRows(
  sheetXml: string,
  sharedStrings: string[]
): Map<number, Map<string, string>> {
  const rows = new Map<number, Map<string, string>>();
  const rowRegex = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowAttrs = rowMatch[1];
    const rowBody = rowMatch[2] ?? '';
    if (!rowBody) continue;

    const rAttrMatch = /\br="(\d+)"/.exec(rowAttrs);
    if (!rAttrMatch) continue;
    const rowNum = Number(rAttrMatch[1]);
    const cells = new Map<string, string>();

    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? '';

      const refMatch = /\br="([A-Z]+)\d+"/.exec(attrs);
      if (!refMatch) continue;
      const col = refMatch[1];

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body);
        value = tMatch ? decodeXmlEntities(tMatch[1]) : '';
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1]) : '';
        if (cellType === 's' && rawV !== '') {
          value = sharedStrings[Number(rawV)] ?? '';
        } else {
          value = rawV;
        }
      }

      if (value !== '') {
        cells.set(col, value);
      }
    }

    rows.set(rowNum, cells);
  }

  return rows;
}

export function readXlsxRawRows(
  input: string | Buffer
): Map<number, Map<string, string>> {
  const buf = typeof input === 'string' ? fs.readFileSync(input) : input;
  const files = readZipEntries(buf);

  const ssBuf = files.get('xl/sharedStrings.xml');
  const sharedStrings = ssBuf ? parseSharedStrings(ssBuf.toString('utf8')) : [];

  const sheetBuf = files.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    const source = typeof input === 'string' ? input : 'Buffer';
    throw new Error(`Worksheet xl/worksheets/sheet1.xml nicht gefunden in ${source}.`);
  }

  return parseSheetRows(sheetBuf.toString('utf8'), sharedStrings);
}

export function readXlsxTableFromBuffer(
  buf: Buffer,
  headerRowNumber: number = 3
): Array<Record<string, string>> {
  const rows = readXlsxRawRows(buf);
  return rowsMapToTable(rows, headerRowNumber, 'Buffer');
}

export function readXlsxTable(
  filePath: string,
  headerRowNumber: number = 3
): Array<Record<string, string>> {
  const rows = readXlsxRawRows(filePath);
  return rowsMapToTable(rows, headerRowNumber, filePath);
}

function rowsMapToTable(
  rows: Map<number, Map<string, string>>,
  headerRowNumber: number,
  sourceLabel: string
): Array<Record<string, string>> {
  const headerCells = rows.get(headerRowNumber);
  if (!headerCells || headerCells.size === 0) {
    throw new Error(`Kopfzeile (Zeile ${headerRowNumber}) nicht gefunden in ${sourceLabel}.`);
  }

  const result: Array<Record<string, string>> = [];
  const sortedRowNums = Array.from(rows.keys())
    .filter((n) => n > headerRowNumber)
    .sort((a, b) => a - b);

  for (const rowNum of sortedRowNums) {
    const cells = rows.get(rowNum)!;
    const record: Record<string, string> = {};
    let hasAnyValue = false;

    for (const [col, headerName] of headerCells.entries()) {
      const trimmedHeader = headerName.trim();
      const val = (cells.get(col) ?? '').trim();
      if (val !== '') hasAnyValue = true;
      record[trimmedHeader] = val;
    }

    if (hasAnyValue) {
      result.push(record);
    }
  }

  return result;
}
