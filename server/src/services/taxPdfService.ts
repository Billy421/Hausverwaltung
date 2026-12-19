import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import {
  ANLAGE_V_CATEGORY_LABELS,
  type DocumentDetail,
  formatCents,
  formatDateDe,
  todayIsoDate,
} from '@hausverwaltung/shared';
import { uploadDocument } from './documentService.js';
import { buildAnlageVReport } from './taxService.js';

const mm = (val: number): number => (val * 72) / 25.4;

export async function generateAnlageVPdfBuffer(
  db: DatabaseSync,
  year: number
): Promise<{ buffer: Buffer; filename: string }> {
  const report = buildAnlageVReport(db, year);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Anlage V Auswertung ${year} – ${report.property.name}`,
      Author: report.property.landlordName ?? report.property.name,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const pdfDone = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = mm(18);
  const right = mm(192);
  const width = right - left;
  const pageBottom = mm(277);
  let y = mm(18);

  const ensureSpace = (needed: number) => {
    if (y + needed > pageBottom) {
      doc.addPage();
      y = mm(18);
    }
  };

  // Header
  doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a').text(
    `Anlage V – Auswertung Steuerjahr ${report.year}`,
    left,
    y,
    { width }
  );
  y += 22;

  const addressLine = [
    report.property.street,
    [report.property.postalCode, report.property.city].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ');

  doc.font('Helvetica').fontSize(9.5).fillColor('#475569');
  doc.text(
    `Objekt: ${report.property.name}${addressLine ? ` (${addressLine})` : ''}`,
    left,
    y,
    { width }
  );
  y += 13;
  doc.text(
    `Vermieter: ${report.property.landlordName ?? '—'}   ·   Steuernummer: ${
      report.property.taxNumber ?? 'nicht hinterlegt'
    }   ·   Prinzip: § 11 EStG (Zufluss / Abfluss)`,
    left,
    y,
    { width }
  );
  y += 18;

  // Divider
  doc.strokeColor('#cbd5e1').lineWidth(0.75).moveTo(left, y).lineTo(right, y).stroke();
  y += 12;

  const drawRow = (
    label: string,
    hint: string,
    amountText: string,
    options?: { bold?: boolean; bg?: string; textColor?: string }
  ) => {
    ensureSpace(18);
    if (options?.bg) {
      doc.save().fillColor(options.bg).rect(left, y - 2, width, 16).fill().restore();
    }
    const fontName = options?.bold ? 'Helvetica-Bold' : 'Helvetica';
    const color = options?.textColor ?? '#0f172a';
    doc.font(fontName).fontSize(9).fillColor(color);
    doc.text(label, left + 4, y + 1, { width: width - 165 });
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b');
    doc.text(hint, right - 155, y + 1, { width: 70 });
    doc.font(fontName).fontSize(9).fillColor(color);
    doc.text(amountText, right - 85, y + 1, { width: 81, align: 'right' });
    y += 16;
  };

  // Section 1: Einnahmen
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#065f46').text('1. Einnahmen (Zufluss)', left, y);
  y += 16;

  drawRow('Kaltmieten Wohnungen', 'Zeile 9', formatCents(report.income.coldRentApartmentsCents));
  drawRow(
    'Kaltmieten Stellplätze / Garagen / Gewerbe',
    'Zeile 10',
    formatCents(report.income.coldRentOtherUnitsCents)
  );
  drawRow(
    'Vereinnahmte Umlagen / Nebenkostenvorauszahlungen',
    'Zeile 13',
    formatCents(report.income.utilityAdvancesReceivedCents)
  );
  if (report.income.utilityRefundsCents > 0) {
    drawRow(
      'Abzgl. erstattete Nebenkostenguthaben an Mieter',
      'Zeile 13 (-)',
      `-${formatCents(report.income.utilityRefundsCents)}`,
      { textColor: '#b91c1c' }
    );
  }
  if (report.income.otherIncomeCents > 0 || report.income.otherIncomeNote) {
    drawRow(
      `Sonstige Einnahmen${report.income.otherIncomeNote ? ` (${report.income.otherIncomeNote})` : ''}`,
      'Zeile 14/15',
      formatCents(report.income.otherIncomeCents)
    );
  }
  drawRow('Summe Einnahmen', 'Zeile 21', formatCents(report.income.totalIncomeCents), {
    bold: true,
    bg: '#ecfdf5',
    textColor: '#065f46',
  });
  y += 10;

  // Section 2: Werbungskosten
  ensureSpace(40);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('2. Werbungskosten (Abfluss)', left, y);
  y += 16;

  drawRow('Gebäude-AfA (Abschreibung)', 'Zeile 33', formatCents(report.expenses.afaCents));
  for (const cat of report.expenses.categories) {
    drawRow(
      `${cat.label} (${cat.expenseCount} Pos.)`,
      cat.anlageVLine,
      formatCents(cat.totalCents)
    );
  }
  drawRow('Summe Werbungskosten', 'Zeile 51', formatCents(report.expenses.totalExpensesCents), {
    bold: true,
    bg: '#f1f5f9',
  });
  y += 12;

  // Result box
  ensureSpace(34);
  const isPositive = report.netResultCents >= 0;
  const boxBg = isPositive ? '#ecfdf5' : '#fef2f2';
  const boxBorder = isPositive ? '#10b981' : '#ef4444';
  const boxColor = isPositive ? '#065f46' : '#991b1b';

  doc.save().fillColor(boxBg).strokeColor(boxBorder).lineWidth(1).rect(left, y, width, 26).fillAndStroke().restore();
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(boxColor);
  doc.text(
    isPositive
      ? 'Einkünfte aus Vermietung und Verpachtung (Überschuss)'
      : 'Einkünfte aus Vermietung und Verpachtung (Verlust)',
    left + 8,
    y + 7,
    { width: width - 130 }
  );
  doc.text(formatCents(report.netResultCents), right - 120, y + 7, { width: 112, align: 'right' });
  y += 38;

  // Section 3: Monats-Cashflow
  ensureSpace(160);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text('3. Monatsübersicht (Cashflow)', left, y);
  y += 16;

  doc.save().fillColor('#f1f5f9').rect(left, y - 2, width, 15).fill().restore();
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
  doc.text('Monat', left + 4, y + 1, { width: 55 });
  doc.text('Soll-Miete', left + 65, y + 1, { width: 85, align: 'right' });
  doc.text('Einnahmen', left + 155, y + 1, { width: 85, align: 'right' });
  doc.text('Ausgaben', left + 245, y + 1, { width: 85, align: 'right' });
  doc.text('Netto', left + 335, y + 1, { width: 85, align: 'right' });
  doc.text('Quote', right - 55, y + 1, { width: 51, align: 'right' });
  y += 15;

  for (const m of report.monthlyCashflow) {
    ensureSpace(15);
    doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
    doc.text(`${m.monthLabel} ${report.year}`, left + 4, y + 1, { width: 55 });
    doc.text(formatCents(m.billedRentCents), left + 65, y + 1, { width: 85, align: 'right' });
    doc.text(formatCents(m.incomeCents), left + 155, y + 1, { width: 85, align: 'right' });
    doc.text(formatCents(m.expenseCents), left + 245, y + 1, { width: 85, align: 'right' });
    doc.fillColor(m.netCents >= 0 ? '#065f46' : '#991b1b');
    doc.text(formatCents(m.netCents), left + 335, y + 1, { width: 85, align: 'right' });
    doc.fillColor('#475569');
    doc.text(`${m.collectionRatePercent}%`, right - 55, y + 1, { width: 51, align: 'right' });
    y += 14;
  }
  y += 12;

  // Section 4: Einzelaufstellung Ausgaben
  if (report.expenseItems.length > 0) {
    ensureSpace(40);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text(
      `4. Einzelaufstellung Ausgaben (${report.expenseItems.length} Buchungen)`,
      left,
      y
    );
    y += 16;

    const drawExpenseHeader = () => {
      doc.save().fillColor('#f1f5f9').rect(left, y - 2, width, 15).fill().restore();
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
      doc.text('Zahlung', left + 4, y + 1, { width: 54 });
      doc.text('Bezeichnung / Lieferant', left + 62, y + 1, { width: 195 });
      doc.text('Anlage-V-Kategorie', left + 262, y + 1, { width: 140 });
      doc.text('Betrag', right - 75, y + 1, { width: 71, align: 'right' });
      y += 15;
    };

    drawExpenseHeader();

    for (const item of report.expenseItems) {
      if (y + 15 > pageBottom) {
        doc.addPage();
        y = mm(18);
        drawExpenseHeader();
      }
      const titleText = item.vendorName ? `${item.title} (${item.vendorName})` : item.title;
      doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
      doc.text(formatDateDe(item.paymentDate), left + 4, y + 1, { width: 54 });
      doc.text(titleText, left + 62, y + 1, { width: 195, ellipsis: true, lineBreak: false });
      doc.fillColor('#475569');
      doc.text(ANLAGE_V_CATEGORY_LABELS[item.anlageVCategory], left + 262, y + 1, {
        width: 140,
        ellipsis: true,
        lineBreak: false,
      });
      doc.fillColor('#0f172a');
      doc.text(formatCents(item.amountCents), right - 75, y + 1, { width: 71, align: 'right' });
      y += 14;
    }
  }

  // Page footers
  const range = doc.bufferedPageRange();
  const generatedLabel = `Erstellt am ${formatDateDe(todayIsoDate())} · Hausverwaltung`;
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font('Helvetica').fontSize(7.5).fillColor('#94a3b8');
    doc.text(generatedLabel, left, mm(286), { width: width / 2 });
    doc.text(`Seite ${i + 1} von ${range.count}`, left + width / 2, mm(286), {
      width: width / 2,
      align: 'right',
    });
  }

  doc.end();
  const buffer = await pdfDone;
  return {
    buffer,
    filename: `anlage-v-${year}.pdf`,
  };
}

export async function archiveAnlageVPdf(
  db: DatabaseSync,
  documentsDir: string,
  year: number
): Promise<DocumentDetail> {
  const { buffer, filename } = await generateAnlageVPdfBuffer(db, year);
  return uploadDocument(db, documentsDir, {
    title: `Anlage V Auswertung ${year}`,
    category: 'tax',
    fileName: filename,
    mimeType: 'application/pdf',
    contentBase64: buffer.toString('base64'),
    documentDate: todayIsoDate(),
    notes: `Automatisch archivierte Anlage-V-Auswertung für das Steuerjahr ${year} (§ 11 EStG).`,
  });
}
