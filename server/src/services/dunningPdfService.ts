import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  DUNNING_LEVEL_LABELS,
  formatBillingMonthDe,
  formatCents,
  formatDateDe,
} from '@hausverwaltung/shared';
import { getDunningNotice } from './dunningService.js';
import { getProperty } from './propertyService.js';

const mm = (val: number): number => (val * 72) / 25.4;

export async function generateDunningPdfBuffer(
  db: DatabaseSync,
  noticeId: number
): Promise<{ buffer: Buffer; filename: string }> {
  const notice = getDunningNotice(db, noticeId);
  const property = getProperty(db);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${DUNNING_LEVEL_LABELS[notice.level]} - ${notice.unitCode}`,
      Author: property.landlordName ?? property.name,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const pdfDone = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const leftMargin = mm(25);
  const rightEdge = mm(190);
  const contentWidth = rightEdge - leftMargin;

  // DIN 5008 Form B: Falzmarken & Lochmarke
  doc.save();
  doc.strokeColor('#cbd5e1').lineWidth(0.5);
  doc.moveTo(mm(5), mm(105)).lineTo(mm(11), mm(105)).stroke();
  doc.moveTo(mm(5), mm(148.5)).lineTo(mm(13), mm(148.5)).stroke();
  doc.moveTo(mm(5), mm(210)).lineTo(mm(11), mm(210)).stroke();
  doc.restore();

  const landlordName = property.landlordName || property.name;
  const senderAddressLine =
    property.landlordAddress ||
    [property.street, [property.postalCode, property.city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', ');

  // Absenderzeile im Fenster (DIN 5008 Form B: y = 45 mm)
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#475569')
    .text(`${landlordName}${senderAddressLine ? ` · ${senderAddressLine}` : ''}`, leftMargin, mm(45), {
      width: mm(85),
      underline: true,
    });

  // Empfänger-Anschriftenfeld (y = 51 mm)
  const recipientName =
    notice.tenantNames.length > 0 ? notice.tenantNames.join(' & ') : 'Mieter/in';
  const propertyCityLine = [property.postalCode, property.city].filter(Boolean).join(' ');
  const recipientLines = [
    recipientName,
    property.street || property.name,
    propertyCityLine,
    `Wohneinheit: ${notice.unitCode} (${notice.unitName})`,
  ].filter(Boolean);

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#0f172a')
    .text(recipientLines.join('\n'), leftMargin, mm(52), {
      width: mm(85),
      lineGap: 2,
    });

  // Informationsblock rechts (x = 125 mm, y = 45 mm)
  const infoX = mm(125);
  const infoWidth = rightEdge - infoX;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a').text(landlordName, infoX, mm(45), {
    width: infoWidth,
  });

  const contactDetails = [
    property.landlordAddress,
    property.landlordPhone ? `Tel.: ${property.landlordPhone}` : null,
    property.landlordEmail ? `E-Mail: ${property.landlordEmail}` : null,
    '',
    `Datum: ${formatDateDe(notice.noticeDate)}`,
    `Objekt: ${property.name}`,
    `Einheit: ${notice.unitCode} (${notice.unitName})`,
    `Vertrags-Nr.: MV-${notice.leaseId}`,
  ].filter((v) => v !== null && v !== undefined);

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#334155')
    .text(contactDetails.join('\n'), infoX, mm(51), {
      width: infoWidth,
      lineGap: 1.5,
    });

  // Betreff (y = 98 mm)
  const subjectByLevel: Record<1 | 2 | 3, string> = {
    1: `Zahlungserinnerung – Mietzahlung ${notice.unitCode} (${notice.unitName})`,
    2: `1. Mahnung – Mietrückstand ${notice.unitCode} (${notice.unitName})`,
    3: `2. Mahnung (Letzte Mahnung) – Mietrückstand ${notice.unitCode} (${notice.unitName})`,
  };

  let cursorY = mm(100);
  doc
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .fillColor('#0f172a')
    .text(subjectByLevel[notice.level], leftMargin, cursorY, { width: contentWidth });

  cursorY = doc.y + mm(6);

  // Anrede
  const salutation =
    notice.tenantNames.length > 0
      ? `Sehr geehrte(r) ${notice.tenantNames.join(', ')},`
      : 'Sehr geehrte Damen und Herren,';

  doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(salutation, leftMargin, cursorY, {
    width: contentWidth,
  });
  cursorY = doc.y + mm(4);

  // Einleitungstext nach Mahnstufe
  const introByLevel: Record<1 | 2 | 3, string> = {
    1: 'bei der Überprüfung unserer Mieteingänge haben wir festgestellt, dass für die oben genannte Einheit noch nachfolgende Mietforderungen offen sind. Möglicherweise handelt es sich um ein Versehen.',
    2: 'trotz unserer Zahlungserinnerung konnten wir bis heute leider keinen vollständigen Ausgleich der offenen Mietforderungen verzeichnen. Wir bitten Sie nunmehr um umgehende Begleichung des Rückstands.',
    3: 'trotz bisheriger Zahlungsaufforderungen besteht weiterhin ein erheblicher Mietrückstand. Wir fordern Sie hiermit letztmalig auf, den gesamten offenen Betrag fristgerecht auszugleichen. Vorsorglich weisen wir auf die gesetzlichen Folgen des Zahlungsverzugs nach § 543 Abs. 2 Nr. 3 BGB hin.',
  };

  doc.text(introByLevel[notice.level], leftMargin, cursorY, {
    width: contentWidth,
    lineGap: 2,
  });
  cursorY = doc.y + mm(5);

  // Forderungstabelle
  const colMonthX = leftMargin;
  const colDueX = leftMargin + mm(42);
  const colSollX = leftMargin + mm(75);
  const colPaidX = leftMargin + mm(105);
  const colOpenX = leftMargin + mm(135);
  const colNumWidth = mm(30);

  doc.save();
  doc.rect(leftMargin, cursorY, contentWidth, mm(7)).fill('#f1f5f9');
  doc.restore();

  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
  doc.text('Abrechnungsmonat', colMonthX + mm(2), cursorY + mm(2), { width: mm(38) });
  doc.text('Fällig am', colDueX, cursorY + mm(2), { width: mm(30) });
  doc.text('Soll', colSollX, cursorY + mm(2), { width: colNumWidth, align: 'right' });
  doc.text('Gezahlt', colPaidX, cursorY + mm(2), { width: colNumWidth, align: 'right' });
  doc.text('Offen', colOpenX, cursorY + mm(2), { width: colNumWidth, align: 'right' });

  cursorY += mm(7.5);

  doc.font('Helvetica').fontSize(9).fillColor('#0f172a');
  if (notice.includedCharges.length > 0) {
    for (const ch of notice.includedCharges) {
      doc.text(formatBillingMonthDe(ch.billingMonth), colMonthX + mm(2), cursorY + mm(1.5), {
        width: mm(38),
      });
      doc.text(formatDateDe(ch.dueDate), colDueX, cursorY + mm(1.5), { width: mm(30) });
      doc.text(formatCents(ch.totalDueCents), colSollX, cursorY + mm(1.5), {
        width: colNumWidth,
        align: 'right',
      });
      doc.text(formatCents(ch.paidCents), colPaidX, cursorY + mm(1.5), {
        width: colNumWidth,
        align: 'right',
      });
      doc.text(formatCents(ch.openCents), colOpenX, cursorY + mm(1.5), {
        width: colNumWidth,
        align: 'right',
      });
      cursorY += mm(6);
      doc
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .moveTo(leftMargin, cursorY)
        .lineTo(rightEdge, cursorY)
        .stroke();
    }
  } else {
    doc.text('Offene Mietforderungen', colMonthX + mm(2), cursorY + mm(1.5), { width: mm(80) });
    doc.text(formatCents(notice.principalCents), colOpenX, cursorY + mm(1.5), {
      width: colNumWidth,
      align: 'right',
    });
    cursorY += mm(6);
  }

  if (notice.feeCents > 0) {
    doc.text('Mahngebühr / Auslagen', colMonthX + mm(2), cursorY + mm(1.5), { width: mm(80) });
    doc.text(formatCents(notice.feeCents), colOpenX, cursorY + mm(1.5), {
      width: colNumWidth,
      align: 'right',
    });
    cursorY += mm(6);
    doc
      .strokeColor('#e2e8f0')
      .lineWidth(0.5)
      .moveTo(leftMargin, cursorY)
      .lineTo(rightEdge, cursorY)
      .stroke();
  }

  // Gesamtbetrag
  cursorY += mm(1.5);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a');
  doc.text('Gesamtforderung', colMonthX + mm(2), cursorY + mm(1), { width: mm(80) });
  doc.text(formatCents(notice.totalCents), colOpenX, cursorY + mm(1), {
    width: colNumWidth,
    align: 'right',
  });
  cursorY += mm(9);

  // Zahlungsaufforderung & Bankverbindung
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#0f172a')
    .text(
      `Bitte überweisen Sie den Gesamtbetrag von ${formatCents(notice.totalCents)} bis spätestens zum ${formatDateDe(notice.dueDate)} auf folgendes Konto:`,
      leftMargin,
      cursorY,
      { width: contentWidth, lineGap: 2 }
    );
  cursorY = doc.y + mm(3);

  const bankLines = [
    `Empfänger: ${landlordName}`,
    property.bankName ? `Bank: ${property.bankName}` : null,
    property.iban ? `IBAN: ${property.iban}` : null,
    property.bic ? `BIC: ${property.bic}` : null,
    `Verwendungszweck: ${notice.unitCode} Mietrückstand`,
  ].filter(Boolean);

  doc.save();
  doc.rect(leftMargin, cursorY, contentWidth, mm(4 + bankLines.length * 4.5)).fill('#f8fafc');
  doc.restore();

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#1e293b')
    .text(bankLines.join('\n'), leftMargin + mm(3), cursorY + mm(2.5), {
      width: contentWidth - mm(6),
      lineGap: 1.5,
    });

  cursorY = doc.y + mm(5);

  doc
    .font('Helvetica')
    .fontSize(9.5)
    .fillColor('#0f172a')
    .text(
      'Sollte sich Ihre Zahlung mit diesem Schreiben gekreuzt haben, betrachten Sie diese Erinnerung bitte als gegenstandslos.',
      leftMargin,
      cursorY,
      { width: contentWidth, lineGap: 2 }
    );

  cursorY = doc.y + mm(8);

  doc.text('Mit freundlichen Grüßen', leftMargin, cursorY);
  cursorY = doc.y + mm(8);
  doc.font('Helvetica-Bold').text(landlordName, leftMargin, cursorY);

  // Dezente Fußzeile
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#64748b')
    .text(
      `${property.name} · ${[property.street, propertyCityLine].filter(Boolean).join(', ')}`,
      leftMargin,
      mm(280),
      { width: contentWidth, align: 'center' }
    );

  doc.end();

  const buffer = await pdfDone;
  const safeCode = notice.unitCode.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const filename = `Mahnung_Stufe${notice.level}_${safeCode}_${notice.noticeDate}.pdf`;
  return { buffer, filename };
}
