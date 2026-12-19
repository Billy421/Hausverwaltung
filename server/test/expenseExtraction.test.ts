import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExpenseDocumentExtractionResult } from '@hausverwaltung/shared';
import { buildApp } from '../src/app.js';

function createPdfBuffer(
  buildFn: (doc: InstanceType<typeof PDFDocument>) => void
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    buildFn(doc);
    doc.end();
  });
}

const SAMPLE_ZUGFERD_CII_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>RE-2026-1042</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20260415</udt:DateTimeString>
    </ram:IssueDateTime>
    <ram:IncludedNote>
      <ram:Content>Kehrgebühr und Immissionsschutzprüfung</ram:Content>
    </ram:IncludedNote>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedTradeProduct>
        <ram:Name>Schornsteinreinigung &amp; Feuerstättenschau</ram:Name>
      </ram:SpecifiedTradeProduct>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Schornsteinfegermeister Müller GmbH</ram:Name>
      </ram:SellerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:BillingSpecifiedPeriod>
        <ram:StartDateTime>
          <udt:DateTimeString format="102">20260101</udt:DateTimeString>
        </ram:StartDateTime>
        <ram:EndDateTime>
          <udt:DateTimeString format="102">20261231</udt:DateTimeString>
        </ram:EndDateTime>
      </ram:BillingSpecifiedPeriod>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>DE89370400440532013000</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradePaymentTerms>
        <ram:DueDateDateTime>
          <udt:DateTimeString format="102">20260430</udt:DateTimeString>
        </ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:GrandTotalAmount>189.50</ram:GrandTotalAmount>
        <ram:DuePayableAmount>189.50</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

const SAMPLE_XRECHNUNG_UBL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>INV-9981</cbc:ID>
  <cbc:IssueDate>2026-03-01</cbc:IssueDate>
  <cbc:DueDate>2026-03-15</cbc:DueDate>
  <cac:InvoicePeriod>
    <cbc:StartDate>2026-01-01</cbc:StartDate>
    <cbc:EndDate>2026-03-31</cbc:EndDate>
  </cac:InvoicePeriod>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Allianz Wohngebäudeversicherung AG</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:PaymentMeans>
    <cac:PayeeFinancialAccount>
      <cbc:ID>DE02120300000000202051</cbc:ID>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:LegalMonetaryTotal>
    <cbc:TaxInclusiveAmount currencyID="EUR">1240.80</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1240.80</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cac:Item>
      <cbc:Name>Wohngebäudeversicherung Q1 2026</cbc:Name>
    </cac:Item>
  </cac:InvoiceLine>
</ubl:Invoice>`;

describe('POST /api/expenses/extract-from-document', () => {
  let app: FastifyInstance;
  let tmpDocsDir: string;

  beforeEach(() => {
    tmpDocsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-extract-docs-'));
    app = buildApp({
      dbPath: ':memory:',
      documentsDir: tmpDocsDir,
      serveStatic: false,
    });
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tmpDocsDir, { recursive: true, force: true });
  });

  it('extracts structured fields from standalone ZUGFeRD CII XML and matches contact + cost category + bank tx', async () => {
    // Seed matching contact
    const contactRes = await app.inject({
      method: 'POST',
      url: '/api/contacts',
      payload: {
        category: 'craftsman',
        contactType: 'company',
        companyName: 'Schornsteinfegermeister Müller GmbH',
        iban: 'DE89370400440532013000',
      },
    });
    expect(contactRes.statusCode).toBe(201);
    const contact = contactRes.json();

    // Seed matching outgoing bank transaction via CSV import
    const csvText = [
      'Buchungstag;Valutadatum;Beguenstigter/Zahlungspflichtiger;IBAN;Verwendungszweck;Betrag',
      '20.04.2026;20.04.2026;Schornsteinfegermeister Müller GmbH;DE89370400440532013000;Rechnung RE-2026-1042 Kehrgebühr;-189,50',
    ].join('\n');
    const txRes = await app.inject({
      method: 'POST',
      url: '/api/bank-transactions/import-csv',
      payload: { csvText },
    });
    expect(txRes.statusCode).toBe(201);
    const tx = txRes.json().transactions[0];

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'rechnung.xml',
        mimeType: 'application/xml',
        contentBase64: Buffer.from(SAMPLE_ZUGFERD_CII_XML, 'utf8').toString('base64'),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('xrechnung_xml');
    expect(body.suggestions.invoiceNumber).toBe('RE-2026-1042');
    expect(body.suggestions.invoiceDate).toBe('2026-04-15');
    expect(body.suggestions.servicePeriodStart).toBe('2026-01-01');
    expect(body.suggestions.servicePeriodEnd).toBe('2026-12-31');
    expect(body.suggestions.amountCents).toBe(18950);
    expect(body.suggestions.vendorName).toBe('Schornsteinfegermeister Müller GmbH');
    expect(body.suggestions.contactId).toBe(contact.id);
    expect(body.suggestions.iban).toBe('DE89370400440532013000');
    expect(body.suggestions.costCategoryName).toContain('Schornsteinreinigung');
    expect(body.suggestions.title).toBe('Schornsteinfegermeister Müller GmbH – Rechnung RE-2026-1042');
    expect(body.suggestions.bankTransactionId).toBe(tx.id);
    expect(body.suggestions.paymentDate).toBe('2026-04-20');
  });

  it('extracts structured fields from XRechnung UBL XML', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'xrechnung_versicherung.xml',
        mimeType: 'text/xml',
        contentBase64: Buffer.from(SAMPLE_XRECHNUNG_UBL_XML, 'utf8').toString('base64'),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('xrechnung_xml');
    expect(body.suggestions.invoiceNumber).toBe('INV-9981');
    expect(body.suggestions.invoiceDate).toBe('2026-03-01');
    expect(body.suggestions.servicePeriodStart).toBe('2026-01-01');
    expect(body.suggestions.servicePeriodEnd).toBe('2026-03-31');
    expect(body.suggestions.amountCents).toBe(124080);
    expect(body.suggestions.vendorName).toBe('Allianz Wohngebäudeversicherung AG');
    expect(body.suggestions.iban).toBe('DE02120300000000202051');
    expect(body.suggestions.costCategoryName).toContain('versicherung');
  });

  it('extracts fields from a digital German PDF invoice using pdf_text heuristics', async () => {
    const pdfBuf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Stadtwerke Münster GmbH');
      doc.fontSize(10).text('Hafenplatz 1, 48155 Münster');
      doc.moveDown();
      doc.text('Rechnung Nr.: SW-2026-8831');
      doc.text('Rechnungsdatum: 12.05.2026');
      doc.text('Abrechnungszeitraum: 01.01.2026 bis 30.04.2026');
      doc.moveDown();
      doc.text('Position: Trinkwasserversorgung / Wasserverbrauch');
      doc.text('Nettobetrag: 310,00 EUR');
      doc.text('MwSt. 7%: 21,70 EUR');
      doc.text('Zu zahlender Betrag: 331,70 EUR');
      doc.moveDown();
      doc.text('Bankverbindung: IBAN DE44 4005 0150 0000 1234 56');
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'stadtwerke_wasser.pdf',
        mimeType: 'application/pdf',
        contentBase64: pdfBuf.toString('base64'),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('pdf_text');
    expect(body.suggestions.vendorName).toContain('Stadtwerke Münster GmbH');
    expect(body.suggestions.invoiceNumber).toBe('SW-2026-8831');
    expect(body.suggestions.invoiceDate).toBe('2026-05-12');
    expect(body.suggestions.servicePeriodStart).toBe('2026-01-01');
    expect(body.suggestions.servicePeriodEnd).toBe('2026-04-30');
    expect(body.suggestions.amountCents).toBe(33170);
    expect(body.suggestions.iban).toBe('DE44400501500000123456');
    expect(body.suggestions.costCategoryName).toContain('Wasserversorgung');
  });

  it('extracts embedded ZUGFeRD XML from PDF attachment before falling back to PDF text', async () => {
    const pdfBuf = await createPdfBuffer((doc) => {
      doc.fontSize(12).text('Begleit-PDF zur E-Rechnung');
      doc.file(Buffer.from(SAMPLE_ZUGFERD_CII_XML, 'utf8'), {
        name: 'factur-x.xml',
        type: 'text/xml',
      });
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'zugferd_rechnung.pdf',
        mimeType: 'application/pdf',
        contentBase64: pdfBuf.toString('base64'),
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('zugferd_xml');
    expect(body.suggestions.invoiceNumber).toBe('RE-2026-1042');
    expect(body.suggestions.amountCents).toBe(18950);
    expect(body.suggestions.vendorName).toBe('Schornsteinfegermeister Müller GmbH');
  });

  it('recognizes Arbeitstag (single day, multi-day range, and two-line layout) as service period without confusing invoice date', async () => {
    const singleDayPdf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Elektro Service Beispiel GmbH');
      doc.fontSize(10).text('Rechnung Nr.: EL-2026-301');
      doc.text('Rechnungsdatum: 06.12.26');
      doc.text('Arbeitstag: 04.12.26');
      doc.text('Reparatur Treppenhausbeleuchtung');
      doc.text('Rechnungsbetrag: 149,90 EUR');
    });

    const singleRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'elektro_arbeitstag.pdf',
        mimeType: 'application/pdf',
        contentBase64: singleDayPdf.toString('base64'),
      },
    });
    expect(singleRes.statusCode).toBe(200);
    const singleBody = singleRes.json() as ExpenseDocumentExtractionResult;
    expect(singleBody.source).toBe('pdf_text');
    expect(singleBody.suggestions.invoiceDate).toBe('2026-12-06');
    expect(singleBody.suggestions.servicePeriodStart).toBe('2026-12-04');
    expect(singleBody.suggestions.servicePeriodEnd).toBe('2026-12-04');
    expect(singleBody.suggestions.amountCents).toBe(14990);

    const multiDayPdf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Sanitär Service Beispiel GmbH');
      doc.fontSize(10).text('Rechnungsnummer: SA-2026-12');
      doc.text('Arbeitstage: 02.12.26 - 04.12.26');
      doc.text('Gesamtbetrag: 320,00 EUR');
    });

    const multiRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'sanitaer_arbeitstage.pdf',
        mimeType: 'application/pdf',
        contentBase64: multiDayPdf.toString('base64'),
      },
    });
    expect(multiRes.statusCode).toBe(200);
    const multiBody = multiRes.json() as ExpenseDocumentExtractionResult;
    expect(multiBody.suggestions.servicePeriodStart).toBe('2026-12-02');
    expect(multiBody.suggestions.servicePeriodEnd).toBe('2026-12-04');

    const twoLinePdf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Malermeister Beispiel GmbH');
      doc.fontSize(10).text('Rechnungsdatum: 08.12.2026');
      doc.text('Arbeitstag');
      doc.text('04.12.26');
      doc.text('Zahlbetrag: 210,00 EUR');
    });

    const twoLineRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'maler_zweizeilig.pdf',
        mimeType: 'application/pdf',
        contentBase64: twoLinePdf.toString('base64'),
      },
    });
    expect(twoLineRes.statusCode).toBe(200);
    const twoLineBody = twoLineRes.json() as ExpenseDocumentExtractionResult;
    expect(twoLineBody.suggestions.invoiceDate).toBe('2026-12-08');
    expect(twoLineBody.suggestions.servicePeriodStart).toBe('2026-12-04');
    expect(twoLineBody.suggestions.servicePeriodEnd).toBe('2026-12-04');
  });

  it('returns warning for scanned/empty PDFs and images', async () => {
    const emptyPdf = await createPdfBuffer(() => {
      // no text
    });

    const pdfRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'scan.pdf',
        mimeType: 'application/pdf',
        contentBase64: emptyPdf.toString('base64'),
      },
    });
    expect(pdfRes.statusCode).toBe(200);
    const pdfBody = pdfRes.json() as ExpenseDocumentExtractionResult;
    expect(pdfBody.source).toBe('none');
    expect(pdfBody.extractedFields).toEqual([]);
    expect(pdfBody.warnings[0]).toContain('keinen auslesbaren Text');

    const imgRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'quittung.jpg',
        mimeType: 'image/jpeg',
        contentBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64'),
      },
    });
    expect(imgRes.statusCode).toBe(200);
    const imgBody = imgRes.json() as ExpenseDocumentExtractionResult;
    expect(imgBody.source).toBe('none');
    expect(imgBody.warnings[0]).toContain('Bilddateien');
  });

  it('detects allocatabilityFlags for repair invoices and leaves regular operating bills empty', async () => {
    const repairPdf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Heizungstechnik Muster GmbH');
      doc.fontSize(10).text('Rechnungsnummer: RE-2026-991');
      doc.text('Rechnungsdatum: 10.12.2026');
      doc.text('Leistung: Heizungsreparatur und Austausch eines Ersatzteil-Ventils');
      doc.text('Zahlbetrag: 345,00 EUR');
    });

    const repairRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'heizung_reparatur.pdf',
        mimeType: 'application/pdf',
        contentBase64: repairPdf.toString('base64'),
      },
    });
    expect(repairRes.statusCode).toBe(200);
    const repairBody = repairRes.json() as ExpenseDocumentExtractionResult;
    expect(repairBody.allocatabilityFlags.some((f) => f.group === 'repair_maintenance')).toBe(true);

    const operatingRes = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'schornsteinfeger_2026.xml',
        mimeType: 'application/xml',
        contentBase64: Buffer.from(SAMPLE_ZUGFERD_CII_XML, 'utf8').toString('base64'),
      },
    });
    expect(operatingRes.statusCode).toBe(200);
    const operatingBody = operatingRes.json() as ExpenseDocumentExtractionResult;
    expect(operatingBody.allocatabilityFlags).toEqual([]);
  });

  it('classifies Rohrreinigung/Verstopfung as Instandhaltung instead of Gebäudereinigung', async () => {
    const drainPdf = await createPdfBuffer((doc) => {
      doc.fontSize(14).text('Rohrservice Express GmbH');
      doc.fontSize(10).text('Rechnungsnummer: RE-2026-777');
      doc.text('Rechnungsdatum: 15.12.2026');
      doc.text('Leistung: Rohrreinigung und Verstopfung beseitigt in der Küche');
      doc.text('Zahlbetrag: 289,00 EUR');
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'rohrreinigung_kueche.pdf',
        mimeType: 'application/pdf',
        contentBase64: drainPdf.toString('base64'),
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.suggestions.costCategoryName).toContain('Instandhaltung');
    expect(body.suggestions.costCategoryName).not.toContain('Gebäudereinigung');
    expect(body.suggestions.title).toBe('Rohrservice Express GmbH – Rechnung RE-2026-777');
  });

  it('handles corrupt PDFs gracefully without returning HTTP 500', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'beschaedigt.pdf',
        mimeType: 'application/pdf',
        contentBase64: Buffer.from('%PDF-1.4\ncorrupted garbage bytes', 'utf8').toString('base64'),
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('none');
    expect(body.warnings.some((w) => w.includes('beschädigt') || w.includes('passwortgeschützt'))).toBe(true);
  });

  it('handles invalid numeric XML entities safely and prevents double-unescaping', async () => {
    const weirdXml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>RE-SAFE-1</ram:ID>
    <ram:IssueDateTime><udt:DateTimeString format="102">20260401</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Test &amp;lt;Safe&amp;gt; GmbH &#99999999;</ram:Name>
      </ram:SellerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:DuePayableAmount>123.45</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'safe.xml',
        mimeType: 'application/xml',
        contentBase64: Buffer.from(weirdXml, 'utf8').toString('base64'),
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.suggestions.amountCents).toBe(12345);
    expect(body.suggestions.vendorName).toBe('Test &lt;Safe&gt; GmbH');
  });

  it('falls back to PDF text extraction when embedded XML attachment is not a valid invoice', async () => {
    const pdfWithBadXml = await createPdfBuffer((doc) => {
      doc.file(Buffer.from('<Invoice><!-- not actually valid invoice XML --><foo/>', 'utf8'), {
        name: 'invalid.xml',
        type: 'application/xml',
      });
      doc.fontSize(14).text('Muster Dienstleister GmbH');
      doc.fontSize(10).text('Rechnungsnummer: RE-FB-2026');
      doc.text('Rechnungsdatum: 12.11.2026');
      doc.text('Zahlbetrag: 412,50 EUR');
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/expenses/extract-from-document',
      payload: {
        fileName: 'fallback.pdf',
        mimeType: 'application/pdf',
        contentBase64: pdfWithBadXml.toString('base64'),
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ExpenseDocumentExtractionResult;
    expect(body.source).toBe('pdf_text');
    expect(body.suggestions.amountCents).toBe(41250);
  });
});
