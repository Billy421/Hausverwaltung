import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  ALLOCATION_KEY_LABELS,
  formatCents,
  formatDateDe,
  type AllocationKey,
  type UtilityStatementLineType,
} from '@hausverwaltung/shared';
import { toPlainRow, toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';
import { getProperty } from './propertyService.js';

const mm = (val: number): number => (val * 72) / 25.4;

interface PdfSettlementRow {
  [key: string]: unknown;
  id: number;
  title: string;
  billing_year: number;
  period_start: string;
  period_end: string;
  settlement_date: string;
  payment_due_date: string;
}

interface PdfStatementRow {
  [key: string]: unknown;
  id: number;
  settlement_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  lease_id: number | null;
  is_vacancy: number;
  recipient_name: string;
  period_start: string;
  period_end: string;
  occupancy_days: number;
  total_period_days: number;
  unit_area_sqm: number;
  person_count: number;
  operating_cost_cents: number;
  heating_cost_cents: number;
  total_cost_cents: number;
  operating_advance_cents: number;
  heating_advance_cents: number;
  advance_adjustment_cents: number;
  total_advance_cents: number;
  balance_cents: number;
}

interface PdfLineRow {
  [key: string]: unknown;
  id: number;
  line_type: UtilityStatementLineType;
  label: string;
  betrkv_paragraph: string | null;
  allocation_key: AllocationKey;
  total_cost_cents: number;
  total_basis_label: string;
  unit_share_label: string;
  allocated_cents: number;
}

export async function generateUtilityStatementPdfBuffer(
  db: DatabaseSync,
  settlementId: number,
  statementId: number
): Promise<{ buffer: Buffer; filename: string }> {
  const settlement = toPlainRow<PdfSettlementRow>(
    db
      .prepare(
        'SELECT id, title, billing_year, period_start, period_end, settlement_date, payment_due_date FROM utility_settlements WHERE id = ?'
      )
      .get(settlementId)
  );
  if (!settlement) {
    throw new AppError(404, 'Nebenkostenabrechnung nicht gefunden.');
  }

  const stmt = toPlainRow<PdfStatementRow>(
    db
      .prepare(
        `SELECT st.*, u.code AS unit_code, u.name AS unit_name
         FROM utility_statements st
         JOIN units u ON u.id = st.unit_id
         WHERE st.id = ? AND st.settlement_id = ?`
      )
      .get(statementId, settlementId)
  );
  if (!stmt) {
    throw new AppError(404, 'Einzelabrechnung nicht gefunden.');
  }

  const lines = toPlainRows<PdfLineRow>(
    db
      .prepare(
        `SELECT id, line_type, label, betrkv_paragraph, allocation_key,
                total_cost_cents, total_basis_label, unit_share_label, allocated_cents
         FROM utility_statement_lines
         WHERE statement_id = ?
         ORDER BY sort_order ASC, id ASC`
      )
      .all(statementId)
  );

  const property = getProperty(db);
  const isVacancy = stmt.is_vacancy === 1;

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${settlement.title} - ${stmt.unit_code}`,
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
  const pageBottomLimit = mm(272);

  const propertyCityLine = [property.postalCode, property.city].filter(Boolean).join(' ');
  const landlordName = property.landlordName || property.name;
  const senderAddressLine =
    property.landlordAddress ||
    [property.street, propertyCityLine].filter(Boolean).join(', ');

  let pageNumber = 1;
  const drawFooter = () => {
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        `${property.name} · ${[property.street, propertyCityLine].filter(Boolean).join(', ')} · Seite ${pageNumber}`,
        leftMargin,
        mm(282),
        { width: contentWidth, align: 'center' }
      );
  };

  // DIN 5008 Form B: Falzmarken & Lochmarke auf Seite 1
  doc.save();
  doc.strokeColor('#cbd5e1').lineWidth(0.5);
  doc.moveTo(mm(5), mm(105)).lineTo(mm(11), mm(105)).stroke();
  doc.moveTo(mm(5), mm(148.5)).lineTo(mm(13), mm(148.5)).stroke();
  doc.moveTo(mm(5), mm(210)).lineTo(mm(11), mm(210)).stroke();
  doc.restore();

  // Absenderzeile im Fenster
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#475569')
    .text(`${landlordName}${senderAddressLine ? ` · ${senderAddressLine}` : ''}`, leftMargin, mm(45), {
      width: mm(85),
      underline: true,
    });

  // Empfängerfeld
  const recipientLines = [
    stmt.recipient_name,
    property.street || property.name,
    propertyCityLine,
    `Wohneinheit: ${stmt.unit_code} (${stmt.unit_name})`,
  ].filter(Boolean);

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#0f172a')
    .text(recipientLines.join('\n'), leftMargin, mm(52), {
      width: mm(85),
      lineGap: 2,
    });

  // Informationsblock rechts
  const infoX = mm(120);
  const infoWidth = rightEdge - infoX;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a').text(landlordName, infoX, mm(45), {
    width: infoWidth,
  });

  const infoLines = [
    property.landlordAddress,
    property.landlordPhone ? `Tel.: ${property.landlordPhone}` : null,
    property.landlordEmail ? `E-Mail: ${property.landlordEmail}` : null,
    '',
    `Abrechnungsdatum: ${formatDateDe(settlement.settlement_date)}`,
    `Abrechnungszeitraum: ${formatDateDe(settlement.period_start)} – ${formatDateDe(settlement.period_end)}`,
    `Ihr Nutzungszeitraum: ${formatDateDe(stmt.period_start)} – ${formatDateDe(stmt.period_end)} (${stmt.occupancy_days}/${stmt.total_period_days} Tage)`,
    `Wohnfläche: ${stmt.unit_area_sqm.toFixed(2).replace('.', ',')} m² · Personen: ${stmt.person_count}`,
    stmt.lease_id ? `Vertrags-Nr.: MV-${stmt.lease_id}` : 'Zuordnung: Vermieteranteil',
  ].filter((v) => v !== null && v !== undefined);

  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#334155')
    .text(infoLines.join('\n'), infoX, mm(51), {
      width: infoWidth,
      lineGap: 1.5,
    });

  // Betreff
  let cursorY = mm(102);
  const subject = isVacancy
    ? `Leerstandsabrechnung (Vermieteranteil) ${settlement.billing_year} – ${stmt.unit_code} (${stmt.unit_name})`
    : `Betriebs- und Heizkostenabrechnung ${settlement.billing_year} – ${stmt.unit_code} (${stmt.unit_name})`;

  doc
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .fillColor('#0f172a')
    .text(subject, leftMargin, cursorY, { width: contentWidth });

  cursorY = doc.y + mm(4);

  if (!isVacancy) {
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text(
        `Sehr geehrte(r) ${stmt.recipient_name},\n\nnachfolgend erhalten Sie die Abrechnung der Betriebs- und Heizkosten für den Zeitraum ${formatDateDe(stmt.period_start)} bis ${formatDateDe(stmt.period_end)} (${stmt.occupancy_days} von ${stmt.total_period_days} Tagen).`,
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 2 }
      );
    cursorY = doc.y + mm(5);
  } else {
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#334155')
      .text(
        `Interne Aufstellung der auf den Leerstand / die Eigennutzung entfallenden Kosten (${formatDateDe(stmt.period_start)} – ${formatDateDe(stmt.period_end)}, ${stmt.occupancy_days} von ${stmt.total_period_days} Tagen).`,
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 2 }
      );
    cursorY = doc.y + mm(5);
  }

  // Tabellenspalten
  const colPosX = leftMargin;
  const colPosW = mm(56);
  const colTotalX = leftMargin + mm(57);
  const colTotalW = mm(24);
  const colKeyX = leftMargin + mm(83);
  const colKeyW = mm(35);
  const colShareX = leftMargin + mm(120);
  const colShareW = mm(26);
  const colAmtX = leftMargin + mm(147);
  const colAmtW = mm(23);

  const drawTableHeader = () => {
    doc.save();
    doc.rect(leftMargin, cursorY, contentWidth, mm(7)).fill('#f1f5f9');
    doc.restore();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
    doc.text('Kostenart (§ 2 BetrKV)', colPosX + mm(1.5), cursorY + mm(2), { width: colPosW });
    doc.text('Gesamtkosten', colTotalX, cursorY + mm(2), { width: colTotalW, align: 'right' });
    doc.text('Schlüssel / Basis', colKeyX, cursorY + mm(2), { width: colKeyW });
    doc.text('Ihr Anteil', colShareX, cursorY + mm(2), { width: colShareW });
    doc.text('Ihr Betrag', colAmtX, cursorY + mm(2), { width: colAmtW, align: 'right' });
    cursorY += mm(7.5);
  };

  const ensureSpace = (neededMm: number, repeatHeader = false) => {
    if (cursorY + mm(neededMm) > pageBottomLimit) {
      drawFooter();
      doc.addPage();
      pageNumber += 1;
      cursorY = mm(20);
      if (repeatHeader) {
        drawTableHeader();
      }
    }
  };

  const operatingLines = lines.filter((l) => l.line_type === 'operating');
  const heatingLines = lines.filter((l) => l.line_type === 'external_heating');

  const renderLinesSection = (sectionTitle: string, sectionLines: PdfLineRow[]) => {
    if (sectionLines.length === 0) return;
    ensureSpace(16, false);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text(sectionTitle, leftMargin, cursorY);
    cursorY = doc.y + mm(2);
    drawTableHeader();

    for (const line of sectionLines) {
      ensureSpace(10, true);
      const labelText = line.betrkv_paragraph
        ? `${line.label} (${line.betrkv_paragraph})`
        : line.label;
      const keyText = `${ALLOCATION_KEY_LABELS[line.allocation_key]}\n${line.total_basis_label}`;

      const rowStartY = cursorY + mm(1.2);
      doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
      doc.text(labelText, colPosX + mm(1.5), rowStartY, { width: colPosW });
      const y1 = doc.y;
      doc.text(formatCents(line.total_cost_cents), colTotalX, rowStartY, {
        width: colTotalW,
        align: 'right',
      });
      doc.fontSize(7.5).fillColor('#475569');
      doc.text(keyText, colKeyX, rowStartY, { width: colKeyW });
      const y2 = doc.y;
      doc.text(line.unit_share_label, colShareX, rowStartY, { width: colShareW });
      const y3 = doc.y;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a');
      doc.text(formatCents(line.allocated_cents), colAmtX, rowStartY, {
        width: colAmtW,
        align: 'right',
      });

      cursorY = Math.max(y1, y2, y3, cursorY + mm(6)) + mm(1.5);
      doc
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .moveTo(leftMargin, cursorY)
        .lineTo(rightEdge, cursorY)
        .stroke();
    }
    cursorY += mm(4);
  };

  renderLinesSection('1. Umlagefähige Betriebskosten', operatingLines);
  renderLinesSection('2. Heiz- und Warmwasserkosten (Messdienstleister)', heatingLines);

  // Ergebniskasten
  ensureSpace(46, false);
  const boxTop = cursorY;
  const summaryRows: Array<{ label: string; amount: string; bold?: boolean }> = [
    {
      label: 'Summe anteilige Betriebskosten',
      amount: formatCents(stmt.operating_cost_cents),
    },
    {
      label: 'Summe anteilige Heiz- und Warmwasserkosten',
      amount: formatCents(stmt.heating_cost_cents),
    },
    {
      label: 'Gesamtkosten Ihres Nutzungszeitraums',
      amount: formatCents(stmt.total_cost_cents),
      bold: true,
    },
  ];

  if (!isVacancy) {
    summaryRows.push({
      label: 'Abzüglich Betriebskosten-Vorauszahlungen',
      amount: `- ${formatCents(stmt.operating_advance_cents)}`,
    });
    summaryRows.push({
      label: 'Abzüglich Heizkosten-Vorauszahlungen',
      amount: `- ${formatCents(stmt.heating_advance_cents)}`,
    });
    if (stmt.advance_adjustment_cents !== 0) {
      summaryRows.push({
        label: 'Manuelle Vorauszahlungskorrektur',
        amount:
          stmt.advance_adjustment_cents > 0
            ? `- ${formatCents(stmt.advance_adjustment_cents)}`
            : `+ ${formatCents(Math.abs(stmt.advance_adjustment_cents))}`,
      });
    }
  }

  const boxHeight = mm(12 + summaryRows.length * 5.2);
  doc.save();
  doc.rect(leftMargin, boxTop, contentWidth, boxHeight).fill('#f8fafc');
  doc.restore();

  let rowY = boxTop + mm(3);
  for (const sr of summaryRows) {
    doc
      .font(sr.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(9)
      .fillColor('#0f172a');
    doc.text(sr.label, leftMargin + mm(4), rowY, { width: mm(115) });
    doc.text(sr.amount, leftMargin + mm(120), rowY, { width: mm(46), align: 'right' });
    rowY += mm(5);
  }

  doc
    .strokeColor('#cbd5e1')
    .lineWidth(0.7)
    .moveTo(leftMargin + mm(4), rowY)
    .lineTo(rightEdge - mm(4), rowY)
    .stroke();
  rowY += mm(2);

  const balanceLabel = isVacancy
    ? 'Vermieteranteil (nicht umlagefähig)'
    : stmt.balance_cents > 0
      ? 'Nachzahlung zu Ihren Lasten'
      : stmt.balance_cents < 0
        ? 'Guthaben zu Ihren Gunsten'
        : 'Abrechnungssaldo (ausgeglichen)';

  const balanceDisplay = isVacancy
    ? formatCents(stmt.total_cost_cents)
    : formatCents(Math.abs(stmt.balance_cents));

  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor(stmt.balance_cents > 0 ? '#9f1239' : '#065f46');
  doc.text(balanceLabel, leftMargin + mm(4), rowY, { width: mm(115) });
  doc.text(balanceDisplay, leftMargin + mm(120), rowY, { width: mm(46), align: 'right' });

  cursorY = boxTop + boxHeight + mm(5);

  if (!isVacancy) {
    ensureSpace(35, false);
    if (stmt.balance_cents > 0) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#0f172a')
        .text(
          `Bitte überweisen Sie den Nachzahlungsbetrag von ${formatCents(stmt.balance_cents)} bis spätestens zum ${formatDateDe(settlement.payment_due_date)} auf folgendes Konto:`,
          leftMargin,
          cursorY,
          { width: contentWidth }
        );
      cursorY = doc.y + mm(2);

      const bankText = [
        `Empfänger: ${landlordName}`,
        property.bankName ? `Bank: ${property.bankName}` : null,
        property.iban ? `IBAN: ${property.iban}` : null,
        property.bic ? `BIC: ${property.bic}` : null,
        `Verwendungszweck: Nebenkosten ${settlement.billing_year} ${stmt.unit_code}`,
      ]
        .filter(Boolean)
        .join(' · ');

      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e293b').text(bankText, leftMargin, cursorY, {
        width: contentWidth,
      });
      cursorY = doc.y + mm(4);
    } else if (stmt.balance_cents < 0) {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#0f172a')
        .text(
          `Das Guthaben in Höhe von ${formatCents(Math.abs(stmt.balance_cents))} wird Ihnen bis zum ${formatDateDe(settlement.payment_due_date)} auf Ihr bekanntes Konto erstattet bzw. mit der nächsten Mietzahlung verrechnet.`,
          leftMargin,
          cursorY,
          { width: contentWidth }
        );
      cursorY = doc.y + mm(4);
    }

    ensureSpace(26, false);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#475569')
      .text(
        'Hinweise: Die zugrundeliegenden Belege können nach vorheriger Terminabsprache eingesehen werden (§ 259 BGB). Einwendungen gegen diese Abrechnung sind innerhalb von 12 Monaten nach Zugang mitzuteilen (§ 556 Abs. 3 Satz 5 BGB). Eine Anpassung der laufenden Vorauszahlungen nach § 560 Abs. 4 BGB bleibt ggf. einem gesonderten Schreiben vorbehalten.',
        leftMargin,
        cursorY,
        { width: contentWidth, lineGap: 1.5 }
      );
    cursorY = doc.y + mm(6);

    doc.font('Helvetica').fontSize(9.5).fillColor('#0f172a').text('Mit freundlichen Grüßen', leftMargin, cursorY);
    cursorY = doc.y + mm(6);
    doc.font('Helvetica-Bold').text(landlordName, leftMargin, cursorY);
  }

  drawFooter();
  doc.end();

  const buffer = await pdfDone;
  const safeCode = stmt.unit_code.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const filename = `Nebenkostenabrechnung_${settlement.billing_year}_${safeCode}_${stmt.id}.pdf`;
  return { buffer, filename };
}
