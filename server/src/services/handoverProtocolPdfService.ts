import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  HANDOVER_PROTOCOL_TYPE_LABELS,
  HANDOVER_ROOM_CONDITION_LABELS,
  METER_TYPE_LABELS,
  formatDateDe,
  formatMeterValue,
} from '@hausverwaltung/shared';
import { getHandoverProtocol } from './handoverProtocolService.js';
import { getProperty } from './propertyService.js';

const mm = (val: number): number => (val * 72) / 25.4;

export async function generateHandoverProtocolPdfBuffer(
  db: DatabaseSync,
  protocolId: number
): Promise<{ buffer: Buffer; filename: string }> {
  const protocol = getHandoverProtocol(db, protocolId);
  const property = getProperty(db);

  const typeLabel = HANDOVER_PROTOCOL_TYPE_LABELS[protocol.protocolType];

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${typeLabel} - ${protocol.unitCode}`,
      Author: property.landlordName ?? property.name,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const pdfDone = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const leftMargin = mm(20);
  const rightEdge = mm(190);
  const contentWidth = rightEdge - leftMargin;
  const pageBottom = mm(275);
  let cursorY = mm(20);

  const ensureSpace = (neededHeight: number) => {
    if (cursorY + neededHeight > pageBottom) {
      doc.addPage({ size: 'A4', margin: 0 });
      cursorY = mm(20);
    }
  };

  // Kopfbereich
  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor('#0f172a')
    .text(typeLabel, leftMargin, cursorY, { width: contentWidth });

  cursorY = doc.y + mm(1.5);
  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor('#475569')
    .text(
      `${property.name}${property.street ? ` · ${property.street}` : ''}${property.city ? `, ${property.postalCode ?? ''} ${property.city}` : ''}`,
      leftMargin,
      cursorY,
      { width: contentWidth }
    );

  cursorY = doc.y + mm(4);
  doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#cbd5e1').lineWidth(0.75).stroke();
  cursorY += mm(5);

  // Stammdaten-Box
  const colW = contentWidth / 2 - mm(3);
  const metaStartY = cursorY;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155').text('Objekt & Einheit', leftMargin, metaStartY);
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#0f172a')
    .text(
      `Einheit: ${protocol.unitCode} (${protocol.unitName})\nÜbergabedatum: ${formatDateDe(protocol.protocolDate)}${protocol.leaseLabel ? `\nMietvertrag: ${protocol.leaseLabel}` : ''}`,
      leftMargin,
      metaStartY + mm(4.5),
      { width: colW, lineGap: 2 }
    );
  const leftEndY = doc.y;

  const rightColX = leftMargin + colW + mm(6);
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155').text('Beteiligte Personen', rightColX, metaStartY);
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#0f172a')
    .text(
      `Vermieter / Vertreter: ${protocol.landlordRepresentative || property.landlordName || '—'}\nMieter: ${protocol.tenantNames || '—'}${protocol.witnessNames ? `\nZeugen: ${protocol.witnessNames}` : ''}`,
      rightColX,
      metaStartY + mm(4.5),
      { width: colW, lineGap: 2 }
    );
  const rightEndY = doc.y;

  cursorY = Math.max(leftEndY, rightEndY) + mm(6);

  // 1. Schlüsselübergabe
  ensureSpace(mm(25));
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('1. Schlüsselübergabe', leftMargin, cursorY);
  cursorY = doc.y + mm(3);

  if (protocol.keys.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Keine Schlüsselpositionen erfasst.', leftMargin, cursorY);
    cursorY = doc.y + mm(5);
  } else {
    const drawKeysHeader = () => {
      doc.rect(leftMargin, cursorY, contentWidth, mm(6.5)).fill('#f1f5f9');
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
      doc.text('Schlüsselart', leftMargin + mm(2), cursorY + mm(1.8), { width: mm(65) });
      doc.text('Anzahl', leftMargin + mm(68), cursorY + mm(1.8), { width: mm(18), align: 'right' });
      doc.text('Schlüssel-Nr.', leftMargin + mm(90), cursorY + mm(1.8), { width: mm(32) });
      doc.text('Bemerkung', leftMargin + mm(124), cursorY + mm(1.8), { width: mm(44) });
      cursorY += mm(6.5);
    };
    drawKeysHeader();

    for (const k of protocol.keys) {
      ensureSpace(mm(7));
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
      doc.text(k.label, leftMargin + mm(2), cursorY + mm(1.5), { width: mm(65) });
      doc.text(String(k.count), leftMargin + mm(68), cursorY + mm(1.5), { width: mm(18), align: 'right' });
      doc.text(k.keyNumber || '—', leftMargin + mm(90), cursorY + mm(1.5), { width: mm(32) });
      doc.text(k.notes || '—', leftMargin + mm(124), cursorY + mm(1.5), { width: mm(44) });
      cursorY += mm(6.2);
      doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#e2e8f0').lineWidth(0.4).stroke();
    }
    cursorY += mm(5);
  }

  // 2. Zählerstände
  ensureSpace(mm(25));
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('2. Zählerstände', leftMargin, cursorY);
  cursorY = doc.y + mm(3);

  if (protocol.meters.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Keine Zählerstände erfasst.', leftMargin, cursorY);
    cursorY = doc.y + mm(5);
  } else {
    doc.rect(leftMargin, cursorY, contentWidth, mm(6.5)).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text('Zählerart', leftMargin + mm(2), cursorY + mm(1.8), { width: mm(42) });
    doc.text('Zählernummer', leftMargin + mm(46), cursorY + mm(1.8), { width: mm(42) });
    doc.text('Standort', leftMargin + mm(90), cursorY + mm(1.8), { width: mm(42) });
    doc.text('Zählerstand', leftMargin + mm(134), cursorY + mm(1.8), { width: mm(34), align: 'right' });
    cursorY += mm(6.5);

    for (const m of protocol.meters) {
      ensureSpace(mm(7));
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
      doc.text(METER_TYPE_LABELS[m.meterType], leftMargin + mm(2), cursorY + mm(1.5), { width: mm(42) });
      doc.text(m.meterNumber, leftMargin + mm(46), cursorY + mm(1.5), { width: mm(42) });
      doc.text(m.location || '—', leftMargin + mm(90), cursorY + mm(1.5), { width: mm(42) });
      doc.text(
        formatMeterValue(m.readingValue, m.measurementUnit),
        leftMargin + mm(134),
        cursorY + mm(1.5),
        { width: mm(34), align: 'right' }
      );
      cursorY += mm(6.2);
      doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#e2e8f0').lineWidth(0.4).stroke();
    }
    cursorY += mm(5);
  }

  // 3. Zustand der Räume & Mängel
  ensureSpace(mm(25));
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('3. Zustand der Räume & Feststellungen', leftMargin, cursorY);
  cursorY = doc.y + mm(3);

  if (protocol.rooms.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Keine Räume erfasst.', leftMargin, cursorY);
    cursorY = doc.y + mm(5);
  } else {
    doc.rect(leftMargin, cursorY, contentWidth, mm(6.5)).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text('Raum / Bereich', leftMargin + mm(2), cursorY + mm(1.8), { width: mm(40) });
    doc.text('Zustand', leftMargin + mm(44), cursorY + mm(1.8), { width: mm(38) });
    doc.text('Mängel / Bemerkungen', leftMargin + mm(84), cursorY + mm(1.8), { width: mm(84) });
    cursorY += mm(6.5);

    for (const r of protocol.rooms) {
      const detailText = [r.defects ? `Mängel: ${r.defects}` : null, r.notes].filter(Boolean).join(' · ') || '—';
      const rowHeight = Math.max(
        mm(6.5),
        doc.heightOfString(detailText, { width: mm(84) }) + mm(3)
      );
      ensureSpace(rowHeight + mm(2));
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
      doc.text(r.roomName, leftMargin + mm(2), cursorY + mm(1.5), { width: mm(40) });
      doc.text(HANDOVER_ROOM_CONDITION_LABELS[r.condition], leftMargin + mm(44), cursorY + mm(1.5), {
        width: mm(38),
      });
      doc.text(detailText, leftMargin + mm(84), cursorY + mm(1.5), { width: mm(84) });
      cursorY += rowHeight;
      doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#e2e8f0').lineWidth(0.4).stroke();
    }
    cursorY += mm(5);
  }

  // 4. Mitvermietetes Inventar & Ausstattung (optional)
  const hasInventory = protocol.inventory.length > 0;
  if (hasInventory) {
    ensureSpace(mm(25));
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0f172a')
      .text('4. Mitvermietetes Inventar & Ausstattung', leftMargin, cursorY);
    cursorY = doc.y + mm(3);

    doc.rect(leftMargin, cursorY, contentWidth, mm(6.5)).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text('Gegenstand / Gerät', leftMargin + mm(2), cursorY + mm(1.8), { width: mm(44) });
    doc.text('Anz.', leftMargin + mm(48), cursorY + mm(1.8), { width: mm(12), align: 'right' });
    doc.text('Hersteller / Modell', leftMargin + mm(62), cursorY + mm(1.8), { width: mm(38) });
    doc.text('Zustand', leftMargin + mm(102), cursorY + mm(1.8), { width: mm(30) });
    doc.text('Bemerkungen', leftMargin + mm(134), cursorY + mm(1.8), { width: mm(34) });
    cursorY += mm(6.5);

    for (const item of protocol.inventory) {
      const notesText = item.notes || '—';
      const brandText = item.brandModel || '—';
      doc.font('Helvetica').fontSize(8.5);
      const rowHeight = Math.max(
        mm(6.5),
        doc.heightOfString(item.itemName, { width: mm(44) }) + mm(3),
        doc.heightOfString(brandText, { width: mm(38) }) + mm(3),
        doc.heightOfString(notesText, { width: mm(34) }) + mm(3)
      );
      ensureSpace(rowHeight + mm(2));
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
      doc.text(item.itemName, leftMargin + mm(2), cursorY + mm(1.5), { width: mm(44) });
      doc.text(String(item.quantity), leftMargin + mm(48), cursorY + mm(1.5), {
        width: mm(12),
        align: 'right',
      });
      doc.text(brandText, leftMargin + mm(62), cursorY + mm(1.5), { width: mm(38) });
      doc.text(HANDOVER_ROOM_CONDITION_LABELS[item.condition], leftMargin + mm(102), cursorY + mm(1.5), {
        width: mm(30),
      });
      doc.text(notesText, leftMargin + mm(134), cursorY + mm(1.5), { width: mm(34) });
      cursorY += rowHeight;
      doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#e2e8f0').lineWidth(0.4).stroke();
    }
    cursorY += mm(5);
  }

  // Allgemeine Hinweise & Vereinbarungen
  if (protocol.generalNotes || protocol.agreements) {
    ensureSpace(mm(25));
    const notesSectionNumber = hasInventory ? '5.' : '4.';
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0f172a')
      .text(`${notesSectionNumber} Hinweise & Vereinbarungen`, leftMargin, cursorY);
    cursorY = doc.y + mm(3);
    if (protocol.generalNotes) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Allgemeine Hinweise:', leftMargin, cursorY);
      cursorY = doc.y + mm(1);
      doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(protocol.generalNotes, leftMargin, cursorY, {
        width: contentWidth,
        lineGap: 2,
      });
      cursorY = doc.y + mm(3);
    }
    if (protocol.agreements) {
      ensureSpace(mm(15));
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Vereinbarungen / Nacharbeiten:', leftMargin, cursorY);
      cursorY = doc.y + mm(1);
      doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(protocol.agreements, leftMargin, cursorY, {
        width: contentWidth,
        lineGap: 2,
      });
      cursorY = doc.y + mm(4);
    }
  }

  // Unterschriftenblock
  ensureSpace(mm(36));
  cursorY += mm(6);
  doc.font('Helvetica').fontSize(9).fillColor('#334155').text(
    `Ort, Datum: ${property.city || '________________'}, den ${formatDateDe(protocol.protocolDate)}`,
    leftMargin,
    cursorY
  );
  cursorY = doc.y + mm(14);

  const sigWidth = mm(72);
  doc.moveTo(leftMargin, cursorY).lineTo(leftMargin + sigWidth, cursorY).strokeColor('#475569').lineWidth(0.6).stroke();
  doc.moveTo(rightEdge - sigWidth, cursorY).lineTo(rightEdge, cursorY).strokeColor('#475569').lineWidth(0.6).stroke();

  doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
  doc.text('Unterschrift Vermieter / Vertreter', leftMargin, cursorY + mm(2), { width: sigWidth });
  doc.text('Unterschrift Mieter / Übernehmender', rightEdge - sigWidth, cursorY + mm(2), {
    width: sigWidth,
  });

  doc.end();
  const buffer = await pdfDone;
  const safeCode = protocol.unitCode.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Uebergabeprotokoll_${safeCode}_${protocol.protocolDate}.pdf`;

  return { buffer, filename };
}
