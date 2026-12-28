import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  LETTER_TYPE_LABELS,
  formatCents,
  formatDateDe,
} from '@hausverwaltung/shared';
import { getLetter } from './letterService.js';
import { getProperty } from './propertyService.js';

const mm = (val: number): number => (val * 72) / 25.4;

export async function generateLetterPdfBuffer(
  db: DatabaseSync,
  letterId: number
): Promise<{ buffer: Buffer; filename: string }> {
  const letter = getLetter(db, letterId);
  const property = getProperty(db);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `${LETTER_TYPE_LABELS[letter.letterType]} - ${letter.recipientName}`,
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
  const pageBottom = mm(272);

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

  // Empfänger-Anschriftenfeld (y = 52 mm)
  const recipientAddressLines = letter.recipientAddress
    ? letter.recipientAddress.split(/\r?\n/).filter((l) => l.trim() !== '')
    : [
        property.street || property.name,
        [property.postalCode, property.city].filter(Boolean).join(' '),
      ].filter(Boolean);

  const recipientBlock = [letter.recipientName, ...recipientAddressLines].join('\n');
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#0f172a')
    .text(recipientBlock, leftMargin, mm(52), {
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
    `Datum: ${formatDateDe(letter.letterDate)}`,
    `Objekt: ${property.name}`,
    letter.unitCode ? `Einheit: ${letter.unitCode} (${letter.unitName ?? ''})` : null,
    letter.leaseId ? `Vertrags-Nr.: MV-${letter.leaseId}` : null,
  ].filter((v): v is string => v !== null && v !== undefined);

  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#334155')
    .text(contactDetails.join('\n'), infoX, mm(51), {
      width: infoWidth,
      lineGap: 1.5,
    });

  let cursorY = Math.max(mm(100), doc.y + mm(8));

  const ensureSpace = (neededHeight: number) => {
    if (cursorY + neededHeight > pageBottom) {
      doc.addPage({ size: 'A4', margin: 0 });
      cursorY = mm(25);
    }
  };

  // Betreff
  doc
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .fillColor('#0f172a')
    .text(letter.subject, leftMargin, cursorY, { width: contentWidth });
  cursorY = doc.y + mm(6);

  // Anrede
  doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(letter.salutation, leftMargin, cursorY, {
    width: contentWidth,
  });
  cursorY = doc.y + mm(4);

  const NUMBERED_SECTION_LETTER_TYPES = new Set([
    'privacy_notice',
    'welcome_info',
    'heating_ventilation_guide',
    'house_rules',
  ]);

  // Brieftext Absatzweise (für sauberen Seitenumbruch)
  const paragraphs = letter.body.split(/\r?\n\r?\n/);
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    const numberedMatch = NUMBERED_SECTION_LETTER_TYPES.has(letter.letterType)
      ? /^(\d+\.\s+[^\n]+)\n([\s\S]+)$/.exec(trimmed)
      : null;

    if (numberedMatch) {
      const heading = numberedMatch[1].trim();
      const rest = numberedMatch[2].trim();
      doc.font('Helvetica-Bold').fontSize(10);
      const headingHeight = doc.heightOfString(heading, { width: contentWidth, lineGap: 1.5 });
      doc.font('Helvetica').fontSize(10);
      const restHeight = doc.heightOfString(rest, { width: contentWidth, lineGap: 2 });
      ensureSpace(headingHeight + restHeight + mm(5));

      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text(heading, leftMargin, cursorY, {
        width: contentWidth,
        lineGap: 1.5,
      });
      cursorY = doc.y + mm(1);

      doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(rest, leftMargin, cursorY, {
        width: contentWidth,
        lineGap: 2,
      });
      cursorY = doc.y + mm(3.5);
      continue;
    }

    doc.font('Helvetica').fontSize(10);
    const h = doc.heightOfString(trimmed, { width: contentWidth, lineGap: 2 });
    ensureSpace(h + mm(4));
    doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(trimmed, leftMargin, cursorY, {
      width: contentWidth,
      lineGap: 2,
    });
    cursorY = doc.y + mm(3.5);
  }

  // Mieterhöhungs-Übersicht + Zustimmungsabschnitt
  if (letter.letterType === 'rent_increase' && letter.metadata) {
    const m = letter.metadata;
    if (
      typeof m.currentColdRentCents === 'number' &&
      typeof m.newColdRentCents === 'number' &&
      m.effectiveDate
    ) {
      ensureSpace(mm(32));
      cursorY += mm(2);
      const boxTop = cursorY;
      doc.rect(leftMargin, boxTop, contentWidth, mm(25)).fillAndStroke('#f8fafc', '#cbd5e1');

      const increaseCents = m.increaseCents ?? m.newColdRentCents - m.currentColdRentCents;
      const increasePercent =
        m.increasePercent ??
        (m.currentColdRentCents > 0
          ? Math.round((increaseCents / m.currentColdRentCents) * 10000) / 100
          : 0);

      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text('Übersicht der Mietanpassung', leftMargin + mm(4), boxTop + mm(3));

      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      doc.text(
        `Bisherige Nettokaltmiete: ${formatCents(m.currentColdRentCents)} / Monat`,
        leftMargin + mm(4),
        boxTop + mm(9)
      );
      doc.text(
        `Neue Nettokaltmiete: ${formatCents(m.newColdRentCents)} / Monat (+${formatCents(increaseCents)} / +${increasePercent.toFixed(2).replace('.', ',')} %)`,
        leftMargin + mm(4),
        boxTop + mm(14)
      );
      doc.text(
        `Wirksam ab: ${formatDateDe(m.effectiveDate)}${m.consentDeadline ? `   ·   Zustimmungsfrist bis: ${formatDateDe(m.consentDeadline)}` : ''}`,
        leftMargin + mm(4),
        boxTop + mm(19)
      );
      cursorY = boxTop + mm(30);
    }
  }

  // Kautions-Übersichtsbox
  if (letter.letterType === 'deposit_confirmation' && letter.metadata) {
    const m = letter.metadata;
    const hasExpected = typeof m.depositExpectedCents === 'number';
    const hasPaid = typeof m.depositPaidCents === 'number';
    const hasAccount = Boolean(m.depositAccountInfo && m.depositAccountInfo.trim() !== '');
    if (hasExpected || hasPaid || hasAccount) {
      const lines: string[] = [];
      if (hasExpected) {
        lines.push(`Vereinbarte Soll-Kaution: ${formatCents(m.depositExpectedCents!)}`);
      }
      if (hasPaid) {
        const paidDateHint = m.depositPaymentDate ? ` (Stand / Eingang: ${formatDateDe(m.depositPaymentDate)})` : '';
        lines.push(`Eingezahlter Betrag: ${formatCents(m.depositPaidCents!)}${paidDateHint}`);
      }
      if (hasExpected && hasPaid) {
        const openCents =
          typeof m.depositOpenCents === 'number'
            ? m.depositOpenCents
            : Math.max(0, m.depositExpectedCents! - m.depositPaidCents!);
        if (openCents > 0) {
          lines.push(`Offener Restbetrag: ${formatCents(openCents)}`);
        }
      }
      if (hasAccount) {
        lines.push(`Verwahrung / Kautionskonto: ${m.depositAccountInfo!.trim()}`);
      }

      const boxHeight = mm(12) + lines.length * mm(5);
      ensureSpace(boxHeight + mm(6));
      cursorY += mm(2);
      const boxTop = cursorY;
      doc.rect(leftMargin, boxTop, contentWidth, boxHeight).fillAndStroke('#f8fafc', '#cbd5e1');
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text('Übersicht der Mietkaution (§ 551 BGB)', leftMargin + mm(4), boxTop + mm(3));

      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      let lineY = boxTop + mm(9);
      for (const line of lines) {
        doc.text(line, leftMargin + mm(4), lineY, { width: contentWidth - mm(8) });
        lineY += mm(5);
      }
      cursorY = boxTop + boxHeight + mm(5);
    }
  }

  // SEPA-Lastschriftmandat-Box
  if (letter.letterType === 'sepa_mandate') {
    const m = letter.metadata ?? {};
    const rows: Array<[string, string]> = [
      ['Zahlungsempfänger', `${landlordName}${senderAddressLine ? `, ${senderAddressLine}` : ''}`],
      ['Gläubiger-ID', m.creditorId?.trim() || '____________________________'],
      ['Mandatsreferenz', m.mandateReference?.trim() || 'wird separat mitgeteilt'],
      ['Zahlungsart', 'Wiederkehrende Zahlung'],
      ['Kontoinhaber', m.accountHolder?.trim() || letter.recipientName],
      ['IBAN', m.debtorIban?.trim() || '____________________________________'],
      ['BIC', m.debtorBic?.trim() || '—'],
    ];

    const boxHeight = mm(11) + rows.length * mm(5.6);
    ensureSpace(boxHeight + mm(6));
    cursorY += mm(2);
    const boxTop = cursorY;
    doc.rect(leftMargin, boxTop, contentWidth, boxHeight).fillAndStroke('#f8fafc', '#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text('SEPA-Lastschriftmandat – Mandatsdaten', leftMargin + mm(4), boxTop + mm(3));

    let rowY = boxTop + mm(9);
    for (const [label, val] of rows) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text(label, leftMargin + mm(4), rowY, {
        width: mm(42),
      });
      doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a').text(val, leftMargin + mm(48), rowY, {
        width: contentWidth - mm(52),
      });
      rowY += mm(5.6);
    }
    cursorY = boxTop + boxHeight + mm(5);
  }

  // Grußformel & Unterschrift Vermieter
  ensureSpace(mm(26));
  cursorY += mm(2);
  doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(letter.closing, leftMargin, cursorY);
  cursorY = doc.y + mm(10);
  doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(landlordName, leftMargin, cursorY);
  cursorY = doc.y + mm(6);

  // Abtrennbarer Zustimmungsabschnitt bei Mieterhöhung
  if (letter.letterType === 'rent_increase') {
    ensureSpace(mm(40));
    cursorY += mm(4);
    doc
      .save()
      .dash(3, { space: 3 })
      .moveTo(leftMargin, cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#94a3b8')
      .lineWidth(0.7)
      .stroke()
      .restore();
    cursorY += mm(4);

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text('Zustimmungserklärung des Mieters (bitte unterschrieben zurücksenden)', leftMargin, cursorY);
    cursorY = doc.y + mm(2.5);

    const effectiveLabel = letter.metadata?.effectiveDate
      ? formatDateDe(letter.metadata.effectiveDate)
      : 'dem genannten Termin';
    const newRentLabel =
      typeof letter.metadata?.newColdRentCents === 'number'
        ? formatCents(letter.metadata.newColdRentCents)
        : 'der neuen Nettokaltmiete';

    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#334155')
      .text(
        `Hiermit stimme ich / stimmen wir der Mieterhöhung auf eine monatliche Nettokaltmiete von ${newRentLabel} ab ${effectiveLabel} zu.`,
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 1.5 }
      );
    cursorY = doc.y + mm(11);

    doc
      .moveTo(leftMargin, cursorY)
      .lineTo(leftMargin + mm(55), cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();
    doc
      .moveTo(leftMargin + mm(70), cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();

    doc.font('Helvetica').fontSize(8).fillColor('#64748b');
    doc.text('Ort, Datum', leftMargin, cursorY + mm(1.5), { width: mm(55) });
    doc.text('Unterschrift(en) Mieter', leftMargin + mm(70), cursorY + mm(1.5), {
      width: rightEdge - (leftMargin + mm(70)),
    });
  }

  // Abtrennbarer Unterschriftenblock bei SEPA-Lastschriftmandat
  if (letter.letterType === 'sepa_mandate') {
    ensureSpace(mm(38));
    cursorY += mm(4);
    doc
      .save()
      .dash(3, { space: 3 })
      .moveTo(leftMargin, cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#94a3b8')
      .lineWidth(0.7)
      .stroke()
      .restore();
    cursorY += mm(4);

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text('Erteilung des SEPA-Lastschriftmandats (Kontoinhaber / Mieter)', leftMargin, cursorY);
    cursorY = doc.y + mm(2.5);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(
        'Hiermit ermächtige ich den oben genannten Zahlungsempfänger, fällige Mietzahlungen mittels Lastschrift von meinem Konto einzuziehen.',
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 1.5 }
      );
    cursorY = doc.y + mm(12);

    doc
      .moveTo(leftMargin, cursorY)
      .lineTo(leftMargin + mm(55), cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();
    doc
      .moveTo(leftMargin + mm(70), cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();

    doc.font('Helvetica').fontSize(8).fillColor('#64748b');
    doc.text('Ort, Datum', leftMargin, cursorY + mm(1.5), { width: mm(55) });
    doc.text('Unterschrift Kontoinhaber', leftMargin + mm(70), cursorY + mm(1.5), {
      width: rightEdge - (leftMargin + mm(70)),
    });
  }

  // Kenntnisnahme-Unterschriftenblock bei Hausordnung
  if (letter.letterType === 'house_rules') {
    ensureSpace(mm(34));
    cursorY += mm(4);
    doc.moveTo(leftMargin, cursorY).lineTo(rightEdge, cursorY).strokeColor('#cbd5e1').lineWidth(0.6).stroke();
    cursorY += mm(4);

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text('Kenntnisnahme durch den Mieter', leftMargin, cursorY);
    cursorY = doc.y + mm(2);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(
        'Die vorstehende Hausordnung habe ich / haben wir erhalten und als Bestandteil des Mietvertrags zur Kenntnis genommen.',
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 1.5 }
      );
    cursorY = doc.y + mm(12);

    doc
      .moveTo(leftMargin, cursorY)
      .lineTo(leftMargin + mm(55), cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();
    doc
      .moveTo(leftMargin + mm(70), cursorY)
      .lineTo(rightEdge, cursorY)
      .strokeColor('#475569')
      .lineWidth(0.5)
      .stroke();

    doc.font('Helvetica').fontSize(8).fillColor('#64748b');
    doc.text('Ort, Datum', leftMargin, cursorY + mm(1.5), { width: mm(55) });
    doc.text('Unterschrift(en) Mieter', leftMargin + mm(70), cursorY + mm(1.5), {
      width: rightEdge - (leftMargin + mm(70)),
    });
  }

  // Fußzeile auf jeder Seite (inkl. Seitenzahl bei mehrseitigen Schreiben)
  const footerParts = [
    landlordName,
    property.bankName ? `Bank: ${property.bankName}` : null,
    property.iban ? `IBAN: ${property.iban}` : null,
    property.bic ? `BIC: ${property.bic}` : null,
  ].filter((part): part is string => Boolean(part));

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    const pageParts = [...footerParts];
    if (range.count > 1) {
      pageParts.push(`Seite ${i + 1} von ${range.count}`);
    }
    if (pageParts.length === 0) continue;

    doc.switchToPage(range.start + i);
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(pageParts.join('  ·  '), leftMargin, mm(282), {
        width: contentWidth,
        align: 'center',
        lineBreak: false,
      });
  }

  doc.end();
  const buffer = await pdfDone;
  const safeSubject = letter.subject.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const filename = `Schreiben_${safeSubject}_${letter.letterDate}.pdf`;

  return { buffer, filename };
}
