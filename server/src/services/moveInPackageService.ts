import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  DOCUMENT_CATEGORY_LABELS,
  formatDateDe,
  todayIsoDate,
  type DocumentCategory,
  type LeaseDetail,
  type LeaseMoveInChecklistSummary,
  type LetterType,
  type Property,
} from '@hausverwaltung/shared';
import { toPlainRows } from '../db/connection.js';
import { getDocumentFilePayload } from './documentService.js';
import { generateHandoverProtocolPdfBuffer } from './handoverProtocolPdfService.js';
import { getLeaseDetail } from './leaseService.js';
import { generateLetterPdfBuffer } from './letterPdfService.js';
import { getLeaseMoveInChecklist } from './moveInChecklistService.js';
import { getProperty } from './propertyService.js';
import { buildZipBuffer, type ZipEntryInput } from './zipBuilder.js';

const mm = (val: number): number => (val * 72) / 25.4;

const MOVE_IN_LETTER_TYPES: LetterType[] = [
  'landlord_certificate',
  'privacy_notice',
  'deposit_confirmation',
  'welcome_info',
  'house_rules',
  'heating_ventilation_guide',
  'sepa_mandate',
];

function sanitizeFilenameSegment(raw: string, fallback = 'Dokument'): string {
  const cleaned = raw
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function makeUniqueFilename(usedNames: Set<string>, desired: string): string {
  if (!usedNames.has(desired.toLowerCase())) {
    usedNames.add(desired.toLowerCase());
    return desired;
  }
  const ext = path.extname(desired);
  const base = ext ? desired.slice(0, -ext.length) : desired;
  let counter = 2;
  while (counter < 1000) {
    const candidate = `${base}_${counter}${ext}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }
  return `${base}_${Date.now()}${ext}`;
}

async function generateChecklistOverviewPdf(
  property: Property,
  lease: LeaseDetail,
  checklist: LeaseMoveInChecklistSummary,
  includedFilenames: string[]
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `Einzugs-Checkliste - ${lease.unitCode}`,
      Author: property.landlordName ?? property.name,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const leftMargin = mm(20);
  const rightEdge = mm(190);
  const contentWidth = rightEdge - leftMargin;
  const pageBottom = mm(275);
  let cursorY = mm(20);

  const ensureSpace = (needed: number) => {
    if (cursorY + needed > pageBottom) {
      doc.addPage({ size: 'A4', margin: 0 });
      cursorY = mm(20);
    }
  };

  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor('#0f172a')
    .text('Einzugs-Checkliste & Dokumentenpaket', leftMargin, cursorY, { width: contentWidth });
  cursorY = doc.y + mm(1.5);

  const propertyLine = [
    property.name,
    property.street,
    [property.postalCode, property.city].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(' · ');
  doc.font('Helvetica').fontSize(9).fillColor('#475569').text(propertyLine, leftMargin, cursorY, {
    width: contentWidth,
  });
  cursorY = doc.y + mm(4);

  doc
    .moveTo(leftMargin, cursorY)
    .lineTo(rightEdge, cursorY)
    .strokeColor('#cbd5e1')
    .lineWidth(0.75)
    .stroke();
  cursorY += mm(4);

  const tenantNames = lease.tenants.map((t) => t.fullName).join(', ') || '—';
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#0f172a')
    .text(
      `Einheit: ${lease.unitCode} (${lease.unitName})\nMieter: ${tenantNames}\nMietbeginn: ${formatDateDe(lease.startDate)}\nErstellt am: ${formatDateDe(todayIsoDate())}\nFortschritt: ${checklist.stats.mandatoryDoneCount} / ${checklist.stats.mandatoryCount} Pflichtdokumente · ${checklist.stats.doneCount} / ${checklist.stats.totalCount} gesamt`,
      leftMargin,
      cursorY,
      { width: contentWidth, lineGap: 2 }
    );
  cursorY = doc.y + mm(6);

  // Tabellenkopf Checkliste
  doc.rect(leftMargin, cursorY, contentWidth, mm(6.5)).fill('#f1f5f9');
  doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#334155');
  doc.text('Dokument / Punkt', leftMargin + mm(2), cursorY + mm(1.8), { width: mm(78) });
  doc.text('Art', leftMargin + mm(82), cursorY + mm(1.8), { width: mm(20) });
  doc.text('Status', leftMargin + mm(104), cursorY + mm(1.8), { width: mm(22) });
  doc.text('Datum', leftMargin + mm(128), cursorY + mm(1.8), { width: mm(22) });
  doc.text('Notiz', leftMargin + mm(152), cursorY + mm(1.8), { width: mm(16) });
  cursorY += mm(6.5);

  for (const item of checklist.items) {
    const statusText = item.isDone ? 'Erledigt' : 'Offen';
    const noteText = item.notes || (item.detectedSource ? 'Vorhanden' : '—');
    doc.font('Helvetica').fontSize(8);
    const rowHeight = Math.max(
      mm(7),
      doc.heightOfString(item.label, { width: mm(78) }) + mm(3),
      doc.heightOfString(noteText, { width: mm(16) }) + mm(3)
    );
    ensureSpace(rowHeight + mm(2));

    doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
    doc.text(item.label, leftMargin + mm(2), cursorY + mm(1.6), { width: mm(78) });
    doc.fillColor(item.isMandatory ? '#991b1b' : '#475569').text(
      item.isMandatory ? 'Pflicht' : 'Optional',
      leftMargin + mm(82),
      cursorY + mm(1.6),
      { width: mm(20) }
    );
    doc.fillColor(item.isDone ? '#166534' : '#92400e').text(
      statusText,
      leftMargin + mm(104),
      cursorY + mm(1.6),
      { width: mm(22) }
    );
    doc.fillColor('#334155').text(
      item.doneDate ? formatDateDe(item.doneDate) : '—',
      leftMargin + mm(128),
      cursorY + mm(1.6),
      { width: mm(22) }
    );
    doc.text(noteText, leftMargin + mm(152), cursorY + mm(1.6), { width: mm(16) });
    cursorY += rowHeight;
    doc
      .moveTo(leftMargin, cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#e2e8f0')
      .lineWidth(0.4)
      .stroke();
  }

  cursorY += mm(7);
  ensureSpace(mm(20));
  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor('#0f172a')
    .text('Im Paket enthaltene Dateien', leftMargin, cursorY);
  cursorY = doc.y + mm(2.5);

  if (includedFilenames.length === 0) {
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#64748b')
      .text(
        'Aktuell sind noch keine Schreiben, Protokolle oder Dokumente für dieses Mietverhältnis hinterlegt.',
        leftMargin,
        cursorY,
        { width: contentWidth }
      );
  } else {
    for (const name of includedFilenames) {
      ensureSpace(mm(5.5));
      doc.font('Helvetica').fontSize(8.5).fillColor('#334155').text(`• ${name}`, leftMargin + mm(2), cursorY, {
        width: contentWidth - mm(4),
      });
      cursorY = doc.y + mm(1.2);
    }
  }

  doc.end();
  return done;
}

export async function buildLeaseMoveInPackageZip(
  db: DatabaseSync,
  documentsDir: string,
  leaseId: number
): Promise<{ buffer: Buffer; filename: string; includedFiles: string[] }> {
  const lease = getLeaseDetail(db, leaseId);
  const property = getProperty(db);
  const checklist = getLeaseMoveInChecklist(db, leaseId);

  const usedNames = new Set<string>(['00_einzugs_checkliste.pdf']);
  const contentEntries: ZipEntryInput[] = [];
  const skipDocumentIds = new Set<number>();

  // 1. Einzugs-Schreiben (alle passenden Typen für diesen Mietvertrag)
  const typePlaceholders = MOVE_IN_LETTER_TYPES.map(() => '?').join(',');
  const letterRows = toPlainRows<{
    id: number;
    letter_type: LetterType;
    letter_date: string;
    document_id: number | null;
  }>(
    db
      .prepare(
        `SELECT id, letter_type, letter_date, document_id
         FROM letters
         WHERE lease_id = ? AND letter_type IN (${typePlaceholders})
         ORDER BY letter_type ASC, letter_date DESC, id DESC`
      )
      .all(lease.id, ...MOVE_IN_LETTER_TYPES)
  );

  for (const row of letterRows) {
    if (row.document_id) {
      skipDocumentIds.add(row.document_id);
    }
    const { buffer, filename } = await generateLetterPdfBuffer(db, row.id);
    const entryName = makeUniqueFilename(
      usedNames,
      `10_Schreiben_${sanitizeFilenameSegment(filename)}`
    );
    contentEntries.push({ name: entryName, data: buffer });
  }

  // 2. Einzugs-Übergabeprotokolle
  const protocolRows = toPlainRows<{
    id: number;
    document_id: number | null;
  }>(
    db
      .prepare(
        `SELECT id, document_id
         FROM handover_protocols
         WHERE lease_id = ? AND protocol_type = 'move_in'
         ORDER BY protocol_date DESC, id DESC`
      )
      .all(lease.id)
  );

  for (const row of protocolRows) {
    if (row.document_id) {
      skipDocumentIds.add(row.document_id);
    }
    const { buffer, filename } = await generateHandoverProtocolPdfBuffer(db, row.id);
    const entryName = makeUniqueFilename(
      usedNames,
      `20_${sanitizeFilenameSegment(filename)}`
    );
    contentEntries.push({ name: entryName, data: buffer });
  }

  // 3. Passende Dokumente (Vertrag, Einheit ohne Vertrag, Objektweit) ohne Duplikate
  const docRows = toPlainRows<{
    id: number;
    title: string;
    category: DocumentCategory;
    original_filename: string;
  }>(
    db
      .prepare(
        `SELECT id, title, category, original_filename
         FROM documents
         WHERE (
           (lease_id = ? AND category IN ('lease_contract', 'energy_certificate', 'house_rules', 'guide'))
           OR (unit_id = ? AND lease_id IS NULL AND category IN ('energy_certificate', 'house_rules', 'guide'))
           OR (unit_id IS NULL AND lease_id IS NULL AND tenant_id IS NULL AND expense_id IS NULL AND category IN ('energy_certificate', 'house_rules', 'guide'))
         )
         ORDER BY category ASC, id DESC`
      )
      .all(lease.id, lease.unitId)
  );

  for (const row of docRows) {
    if (skipDocumentIds.has(row.id)) {
      continue;
    }
    try {
      const payload = getDocumentFilePayload(db, documentsDir, row.id, true);
      const ext = path.extname(row.original_filename) || '';
      const catLabel = sanitizeFilenameSegment(DOCUMENT_CATEGORY_LABELS[row.category] ?? row.category);
      const titleSlug = sanitizeFilenameSegment(row.title, 'Dokument');
      const entryName = makeUniqueFilename(usedNames, `30_${catLabel}_${titleSlug}${ext}`);
      contentEntries.push({ name: entryName, data: payload.buffer });
      skipDocumentIds.add(row.id);
    } catch {
      // Fehlende physische Datei überspringen, damit der ZIP-Export nicht abbricht
    }
  }

  const includedFiles = contentEntries.map((e) => e.name);
  const overviewPdf = await generateChecklistOverviewPdf(
    property,
    lease,
    checklist,
    includedFiles
  );

  const entries: ZipEntryInput[] = [
    { name: '00_Einzugs_Checkliste.pdf', data: overviewPdf },
    ...contentEntries,
  ];

  const buffer = buildZipBuffer(entries);
  const safeUnitCode = sanitizeFilenameSegment(lease.unitCode, `MV_${lease.id}`);
  const filename = `Einzugspaket_${safeUnitCode}_${lease.startDate}.zip`;

  return { buffer, filename, includedFiles: ['00_Einzugs_Checkliste.pdf', ...includedFiles] };
}
