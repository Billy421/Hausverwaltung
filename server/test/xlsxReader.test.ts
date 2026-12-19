import { describe, expect, it } from 'vitest';
import {
  readXlsxRawRows,
  readXlsxTableFromBuffer,
  readZipEntries,
} from '../src/db/xlsxReader.js';
import { buildZipBuffer } from '../src/services/zipBuilder.js';

function createSampleXlsxBuffer(): Buffer {
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <si><t>Name</t></si>
  <si><t>Betrag</t></si>
  <si><t>Notiz</t></si>
  <si><t>M&amp;ller &#228; &#99999999;</t></si>
  <si><t>&lt;Test&gt;</t></si>
</sst>`;

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Export</t></is></c></row>
    <row r="3">
      <c r="A3" t="s"><v>0</v></c>
      <c r="B3" t="s"><v>1</v></c>
      <c r="C3" t="s"><v>2</v></c>
    </row>
    <row r="4">
      <c r="A4" t="s"><v>3</v></c>
      <c r="B4"><v>850.5</v></c>
      <c r="C4" t="inlineStr"><is><t>Inline &amp; OK</t></is></c>
    </row>
    <row r="5">
      <c r="A5" t="s"><v>4</v></c>
      <c r="B5"><v>100</v></c>
    </row>
  </sheetData>
</worksheet>`;

  return buildZipBuffer([
    { name: 'xl/sharedStrings.xml', data: Buffer.from(sharedStringsXml, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(sheet1Xml, 'utf8') },
  ]);
}

describe('xlsxReader', () => {
  it('reads ZIP entries, raw rows, and table records including XML entities safely', () => {
    const buf = createSampleXlsxBuffer();
    const entries = readZipEntries(buf);
    expect(entries.has('xl/sharedStrings.xml')).toBe(true);
    expect(entries.has('xl/worksheets/sheet1.xml')).toBe(true);

    const rawRows = readXlsxRawRows(buf);
    expect(rawRows.get(1)?.get('A')).toBe('Export');

    const table = readXlsxTableFromBuffer(buf, 3);
    expect(table).toHaveLength(2);
    expect(table[0]).toEqual({
      Name: 'M&ller ä',
      Betrag: '850.5',
      Notiz: 'Inline & OK',
    });
    expect(table[1]).toEqual({
      Name: '<Test>',
      Betrag: '100',
      Notiz: '',
    });
  });

  it('throws clear errors on invalid ZIP, missing sheet1.xml, or missing header row', () => {
    expect(() => readZipEntries(Buffer.from('not-a-zip'))).toThrow(/ZIP-EOCD/i);

    const missingSheet = buildZipBuffer([
      { name: 'xl/other.xml', data: Buffer.from('<root/>', 'utf8') },
    ]);
    expect(() => readXlsxRawRows(missingSheet)).toThrow(/sheet1\.xml/i);

    const sample = createSampleXlsxBuffer();
    expect(() => readXlsxTableFromBuffer(sample, 99)).toThrow(/Kopfzeile/i);
  });
});
