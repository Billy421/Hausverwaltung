import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  detectAllocatabilityFlags,
  formatCents,
  formatDateDe,
  type ExpenseDocumentExtractionResult,
  type ExpenseDocumentExtractionSource,
  type ExpenseDocumentExtractionSuggestions,
  type ExtractExpenseDocumentInput,
} from '@hausverwaltung/shared';
import { extractAttachments, getDocumentProxy } from 'unpdf';
import { toPlainRows } from '../db/connection.js';
import { AppError } from '../errors.js';
import { MAX_DOCUMENT_BYTES } from './documentService.js';

interface ParsedInvoiceData {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  paymentDate: string | null;
  servicePeriodStart: string | null;
  servicePeriodEnd: string | null;
  amountCents: number | null;
  vendorName: string | null;
  iban: string | null;
  fullText: string;
}

interface ContactRow {
  [key: string]: unknown;
  id: number;
  category: string;
  contact_type: string;
  company_name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  iban: string | null;
}

interface CostCategoryRow {
  [key: string]: unknown;
  id: number;
  code: string;
  name: string;
  is_active: number;
}

interface BankTransactionRow {
  [key: string]: unknown;
  id: number;
  booking_date: string;
  amount_cents: number;
  counterparty_name: string | null;
  counterparty_iban: string | null;
  purpose: string | null;
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff']);
const MAX_PDF_PAGES_TO_SCAN = 10;

const GERMAN_MONTHS: Record<string, string> = {
  januar: '01',
  jan: '01',
  jänner: '01',
  februar: '02',
  feb: '02',
  märz: '03',
  maerz: '03',
  mrz: '03',
  april: '04',
  apr: '04',
  mai: '05',
  juni: '06',
  jun: '06',
  juli: '07',
  jul: '07',
  august: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  oktober: '10',
  okt: '10',
  november: '11',
  nov: '11',
  dezember: '12',
  dez: '12',
};

const COST_CATEGORY_KEYWORDS: Record<string, string[]> = {
  grundsteuer: ['grundsteuer', 'grundbesitzabgaben', 'hebesatz', 'messbetrag'],
  wasserversorgung: ['trinkwasser', 'frischwasser', 'wasserversorgung', 'wasserverbrauch', 'kaltwasser', 'stadtwerke wasser'],
  entwaesserung: ['abwasser', 'schmutzwasser', 'niederschlagswasser', 'entwässerung', 'kanalgebühr', 'kanalgebuehr', 'regenwasser'],
  heizkosten: ['heizkosten', 'wärmemengenzähler', 'fernwärme', 'heizöl', 'erdgas', 'gasverbrauch', 'brennstoff', 'heizung'],
  warmwasser: ['warmwasser', 'warmwasserkosten'],
  verbundene_heizung_ww: ['heizkostenabrechnung', 'ista', 'techem', 'brunata', 'kalorimeta', 'heizung und warmwasser'],
  aufzug: ['aufzug', 'fahrstuhl', 'aufzugsanlage', 'aufzugswartung', 'notruf aufzug', 'tüv aufzug'],
  strassenreinigung_muell: ['müll', 'abfall', 'restmüll', 'biomüll', 'straßenreinigung', 'strassenreinigung', 'winterdienst', 'abfallentsorgung', 'abfallgebühr'],
  gebaeudereinigung: [
    'gebäudereinigung',
    'treppenhausreinigung',
    'hausreinigung',
    'flurreinigung',
    'hausflurreinigung',
    'unterhaltsreinigung',
    'fensterreinigung',
    'reinigungsdienst',
    'gebäudereiniger',
    'ungeziefer',
    'schädlingsbekämpfung',
  ],
  gartenpflege: ['gartenpflege', 'gartendienst', 'rasen', 'heckenschnitt', 'baumschnitt', 'grünanlagen', 'laubentsorgung'],
  beleuchtung: ['allgemeinstrom', 'hausstrom', 'treppenhausstrom', 'außenbeleuchtung', 'beleuchtung', 'stromlieferung'],
  schornsteinreinigung: ['schornsteinfeger', 'schornsteinreinigung', 'kehrgebühr', 'immissionsschutz', 'feuerstättenschau', 'abgaswegprüfung'],
  versicherungen: ['wohngebäudeversicherung', 'gebäudeversicherung', 'haftpflichtversicherung', 'haus- und grundbesitzerhaftpflicht', 'feuerversicherung', 'elementarschaden', 'versicherung', 'versicherungsschein', 'beitragsrechnung'],
  hauswart: ['hauswart', 'hausmeister', 'objektbetreuung'],
  antenne_kabel: ['kabelanschluss', 'breitbandkabel', 'gemeinschaftsantenne', 'tv-versorgung', 'glasfaser', 'vodafone kabel', 'pyur'],
  waeschepflege: ['wäschepflege', 'waschmaschine', 'trockner'],
  sonstige_betrk: ['rauchmelder', 'rauchwarnmelder', 'dachrinnenreinigung', 'brandschutz', 'blitzschutz', 'trinkwasseruntersuchung', 'legionellen'],
  instandhaltung: [
    'reparatur',
    'instandhaltung',
    'instandsetzung',
    'sanitär',
    'klempner',
    'installateur',
    'elektriker',
    'maler',
    'dachdecker',
    'schreiner',
    'heizungsreparatur',
    'rohrreinigung',
    'abflussreinigung',
    'verstopfung',
    'notdienst',
    'störung',
    'ersatzteil',
    'sanierung',
    'handwerker',
    'austausch',
    'defekt',
  ],
  verwaltung: ['hausverwaltung', 'verwaltergebühr', 'verwaltungskosten', 'mietverwaltung', 'weg-verwaltung'],
  kontofuehrung: ['kontoführung', 'kontoführungsgebühr', 'bankgebühr', 'entgeltabrechnung'],
  schuldzinsen: ['schuldzinsen', 'darlehenszinsen', 'kreditzinsen', 'annuität', 'tilgungsplan', 'baufinanzierung'],
  rechts_steuer: ['steuerberater', 'rechtsanwalt', 'kanzlei', 'notar', 'steuererklärung', 'anlage v', 'rechtsberatung', 'steuerberatung'],
};

const SOURCE_LABELS: Record<ExpenseDocumentExtractionSource, string> = {
  zugferd_xml: 'ZUGFeRD-/Factur-X-Rechnung',
  xrechnung_xml: 'XRechnung (XML)',
  pdf_text: 'Digitales PDF',
  none: 'Keine automatische Erkennung',
};

function decodeBase64Content(rawContent: string): Buffer {
  const stripped = rawContent.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/]*={0,2}$/.test(stripped) || stripped.length % 4 !== 0) {
    throw new AppError(400, 'Ungültige Base64-Dateidaten.');
  }
  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, 'Die hochgeladene Datei ist leer.');
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new AppError(400, 'Die Datei überschreitet die maximale Größe von 15 MB.');
  }
  return buffer;
}

function emptySuggestions(): ExpenseDocumentExtractionSuggestions {
  return {
    title: null,
    vendorName: null,
    contactId: null,
    contactDisplayName: null,
    costCategoryId: null,
    costCategoryName: null,
    invoiceNumber: null,
    invoiceDate: null,
    paymentDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    amountCents: null,
    bankTransactionId: null,
    bankTransactionLabel: null,
    iban: null,
  };
}

const MAX_XML_LENGTH = 2 * 1024 * 1024; // 2 MB

function safeFromCodePoint(cp: number): string {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return '';
  }
  return String.fromCodePoint(cp);
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => safeFromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function findXmlBlocks(xml: string, localName: string, firstOnly: boolean): string[] {
  const results: string[] = [];
  const openRegex = new RegExp(`<(?:[A-Za-z0-9_.-]+:)?${localName}(?:\\s[^<>]*)?>`, 'gi');
  const closeRegex = new RegExp(`</(?:[A-Za-z0-9_.-]+:)?${localName}\\s*>`, 'gi');

  let openMatch: RegExpExecArray | null;
  while ((openMatch = openRegex.exec(xml)) !== null) {
    if (openMatch[0].endsWith('/>')) {
      continue;
    }
    const contentStart = openRegex.lastIndex;
    closeRegex.lastIndex = contentStart;
    const closeMatch = closeRegex.exec(xml);
    if (!closeMatch) {
      break;
    }
    results.push(xml.slice(contentStart, closeMatch.index));
    if (firstOnly) {
      break;
    }
    openRegex.lastIndex = closeRegex.lastIndex;
  }

  return results;
}

function getXmlBlock(xml: string, localName: string): string | null {
  const blocks = findXmlBlocks(xml, localName, true);
  return blocks.length > 0 ? blocks[0] : null;
}

function getAllXmlValues(xml: string, localName: string): string[] {
  const blocks = findXmlBlocks(xml, localName, false);
  const values: string[] = [];
  for (const block of blocks) {
    const cleaned = decodeXmlEntities(block.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (cleaned) values.push(cleaned);
  }
  return values;
}

function getXmlValue(xml: string | null, localName: string): string | null {
  if (!xml) return null;
  const block = getXmlBlock(xml, localName);
  if (block === null) return null;
  const cleaned = decodeXmlEntities(block.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  return cleaned || null;
}

function isValidIsoDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatIsoDate(year: number, month: number, day: number): string | null {
  if (!isValidIsoDate(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeXmlDate(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(cleaned);
  if (compact) {
    return formatIsoDate(Number(compact[1]), Number(compact[2]), Number(compact[3]));
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
  if (iso) {
    return formatIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  return null;
}

function parseXmlAmountToCents(raw: string | null): number | null {
  if (!raw) return null;
  const normalized = raw.trim().replace(/\s+/g, '');
  if (!/^-?\d+(?:[.,]\d{1,4})?$/.test(normalized)) return null;
  const num = Number(normalized.replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

function normalizeIban(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, '').toUpperCase();
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

function parseInvoiceXml(rawXml: string): ParsedInvoiceData | null {
  if (rawXml.length > MAX_XML_LENGTH) {
    return null;
  }
  const xml = rawXml.replace(/<!--[\s\S]*?-->/g, '');
  const isCii = /<(?:[A-Za-z0-9_.-]+:)?CrossIndustryInvoice(?:\s|>)/i.test(xml);
  const isUbl = /<(?:[A-Za-z0-9_.-]+:)?(?:Invoice|CreditNote)(?:\s|>)/i.test(xml);

  if (isCii) {
    const exchangedDoc = getXmlBlock(xml, 'ExchangedDocument');
    const invoiceNumber = getXmlValue(exchangedDoc, 'ID');
    const issueDateTime = getXmlBlock(exchangedDoc ?? '', 'IssueDateTime');
    const invoiceDate = normalizeXmlDate(getXmlValue(issueDateTime, 'DateTimeString'));

    const sellerParty = getXmlBlock(xml, 'SellerTradeParty');
    const vendorName = getXmlValue(sellerParty, 'Name');

    const creditorAccount = getXmlBlock(xml, 'PayeePartyCreditorFinancialAccount');
    const iban = normalizeIban(getXmlValue(creditorAccount, 'IBANID'));

    const monetary = getXmlBlock(xml, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    const amountCents =
      parseXmlAmountToCents(getXmlValue(monetary, 'DuePayableAmount')) ??
      parseXmlAmountToCents(getXmlValue(monetary, 'GrandTotalAmount'));

    const billingPeriod = getXmlBlock(xml, 'BillingSpecifiedPeriod');
    let servicePeriodStart = normalizeXmlDate(
      getXmlValue(getXmlBlock(billingPeriod ?? '', 'StartDateTime'), 'DateTimeString')
    );
    let servicePeriodEnd = normalizeXmlDate(
      getXmlValue(getXmlBlock(billingPeriod ?? '', 'EndDateTime'), 'DateTimeString')
    );

    if (!servicePeriodStart && !servicePeriodEnd) {
      const deliveryEvent = getXmlBlock(xml, 'ActualDeliverySupplyChainEvent');
      const occDate = normalizeXmlDate(
        getXmlValue(getXmlBlock(deliveryEvent ?? '', 'OccurrenceDateTime'), 'DateTimeString')
      );
      if (occDate) {
        servicePeriodStart = occDate;
        servicePeriodEnd = occDate;
      }
    }

    const paymentTerms = getXmlBlock(xml, 'SpecifiedTradePaymentTerms');
    const paymentDate = normalizeXmlDate(
      getXmlValue(getXmlBlock(paymentTerms ?? '', 'DueDateDateTime'), 'DateTimeString')
    );

    const productNames = getAllXmlValues(xml, 'SpecifiedTradeProduct')
      .map((b) => b.trim())
      .filter(Boolean);
    const noteContents = getAllXmlValues(xml, 'IncludedNote');
    const fullText = [vendorName, invoiceNumber, ...productNames, ...noteContents]
      .filter(Boolean)
      .join('\n');

    if (!invoiceNumber && !invoiceDate && !vendorName && amountCents === null) {
      return null;
    }

    return {
      invoiceNumber,
      invoiceDate,
      paymentDate,
      servicePeriodStart,
      servicePeriodEnd,
      amountCents,
      vendorName,
      iban,
      fullText,
    };
  }

  if (isUbl) {
    // Top-level ID before IssueDate
    const issueDateIdx = xml.search(/<(?:[A-Za-z0-9_.-]+:)?IssueDate(?:\s|>)/i);
    const headerSlice = issueDateIdx > 0 ? xml.slice(0, issueDateIdx) : xml;
    const invoiceNumber = getXmlValue(headerSlice, 'ID');
    const invoiceDate = normalizeXmlDate(getXmlValue(xml, 'IssueDate'));

    const supplierParty = getXmlBlock(xml, 'AccountingSupplierParty');
    const vendorName =
      getXmlValue(getXmlBlock(supplierParty ?? '', 'PartyLegalEntity'), 'RegistrationName') ??
      getXmlValue(getXmlBlock(supplierParty ?? '', 'PartyName'), 'Name') ??
      getXmlValue(supplierParty, 'Name');

    const paymentMeans = getXmlBlock(xml, 'PaymentMeans');
    const payeeAccount = getXmlBlock(paymentMeans ?? '', 'PayeeFinancialAccount');
    const iban = normalizeIban(getXmlValue(payeeAccount, 'ID'));

    const legalTotal = getXmlBlock(xml, 'LegalMonetaryTotal');
    const amountCents =
      parseXmlAmountToCents(getXmlValue(legalTotal, 'PayableAmount')) ??
      parseXmlAmountToCents(getXmlValue(legalTotal, 'TaxInclusiveAmount'));

    const invoicePeriod = getXmlBlock(xml, 'InvoicePeriod');
    const servicePeriodStart = normalizeXmlDate(getXmlValue(invoicePeriod, 'StartDate'));
    const servicePeriodEnd = normalizeXmlDate(getXmlValue(invoicePeriod, 'EndDate'));

    const paymentDate = normalizeXmlDate(getXmlValue(xml, 'DueDate'));

    const lineNames = getAllXmlValues(xml, 'Item');
    const notes = getAllXmlValues(xml, 'Note');
    const fullText = [vendorName, invoiceNumber, ...lineNames, ...notes]
      .filter(Boolean)
      .join('\n');

    if (!invoiceNumber && !invoiceDate && !vendorName && amountCents === null) {
      return null;
    }

    return {
      invoiceNumber,
      invoiceDate,
      paymentDate,
      servicePeriodStart,
      servicePeriodEnd,
      amountCents,
      vendorName,
      iban,
      fullText,
    };
  }

  return null;
}

function parseGermanAmountToCents(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, '').replace(/€|EUR/gi, '');
  const match = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})$/.exec(cleaned);
  if (!match) return null;
  const euros = Number(match[1].replace(/\./g, ''));
  const cents = Number(match[2]);
  const total = euros * 100 + cents;
  return total > 0 && Number.isSafeInteger(total) ? total : null;
}

function extractDatesFromText(text: string): string[] {
  const results: string[] = [];

  // DD.MM.YYYY or DD.MM.YY
  const dmyRegex = /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/g;
  let match: RegExpExecArray | null;
  while ((match = dmyRegex.exec(text)) !== null) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const iso = formatIsoDate(year, month, day);
    if (iso) results.push(iso);
  }

  // D. Monat YYYY
  const monthNames = Object.keys(GERMAN_MONTHS).join('|');
  const namedRegex = new RegExp(`\\b(\\d{1,2})\\.\\s*(${monthNames})\\s+(\\d{4})\\b`, 'gi');
  while ((match = namedRegex.exec(text)) !== null) {
    const day = Number(match[1]);
    const month = Number(GERMAN_MONTHS[match[2].toLowerCase()]);
    const year = Number(match[3]);
    const iso = formatIsoDate(year, month, day);
    if (iso) results.push(iso);
  }

  // YYYY-MM-DD
  const isoRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  while ((match = isoRegex.exec(text)) !== null) {
    const iso = formatIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (iso) results.push(iso);
  }

  return results;
}

function parseSingleGermanDate(text: string): string | null {
  return extractDatesFromText(text)[0] ?? null;
}

function parseGermanInvoiceText(rawText: string, fileName: string): ParsedInvoiceData {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

  // 1. Amount (two priority tiers, prefer last match within highest tier)
  const prio1Regex =
    /(zu zahlender betrag|zahlbetrag|rechnungsbetrag|gesamtbetrag|endbetrag|gesamtsumme|bruttobetrag|gesamt\s*brutto|summe\s*brutto|abrechnungsbetrag|fälliger betrag|forderung)/i;
  const prio2Regex = /\b(gesamt|summe|brutto|total)\b/i;
  const excludeAmountRegex = /(zwischensumme|netto|mwst|ust\b|mehrwertsteuer|steuerbetrag|rabatt|skonto)/i;
  const amountRegex = /(\d{1,3}(?:\.\d{3})*|\d+),\d{2}/g;

  const findLastAmountOnLine = (line: string): number | null => {
    const matches = line.match(amountRegex);
    if (!matches || matches.length === 0) return null;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const parsed = parseGermanAmountToCents(matches[i]);
      if (parsed !== null) return parsed;
    }
    return null;
  };

  let prio1Amount: number | null = null;
  let prio2Amount: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (prio1Regex.test(line)) {
      const direct = findLastAmountOnLine(line);
      if (direct !== null) {
        prio1Amount = direct;
      } else if (i + 1 < lines.length) {
        const nextLine = findLastAmountOnLine(lines[i + 1]);
        if (nextLine !== null) prio1Amount = nextLine;
      }
    } else if (prio2Regex.test(line) && !excludeAmountRegex.test(line)) {
      const direct = findLastAmountOnLine(line);
      if (direct !== null) {
        prio2Amount = direct;
      }
    }
  }
  const amountCents = prio1Amount ?? prio2Amount;

  // 2. Invoice number
  const invoiceNoRegex =
    /(?:rechnungsnummer|rechnungs-nr\.?|rechnung\s*nr\.?|rg\.?-?nr\.?|belegnummer|beleg-nr\.?|abrechnungsnummer|kassenzeichen|bescheid-nr\.?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9\-/_.]{2,39})/i;
  let invoiceNumber: string | null = null;
  for (const line of lines) {
    const match = invoiceNoRegex.exec(line);
    if (match) {
      const candidate = match[1].replace(/[.,;:]+$/, '');
      if (candidate.length >= 3 && /\d/.test(candidate)) {
        invoiceNumber = candidate;
        break;
      }
    }
  }

  // 3. Invoice date
  const invoiceDateLabelRegex =
    /(rechnungsdatum|belegdatum|ausstellungsdatum|bescheiddatum|datum)\s*[:.]?\s*(.*)/i;
  const excludeDateLabelRegex =
    /(fälligkeitsdatum|zahlbar bis|geburtsdatum|lieferdatum|leistungsdatum|druckdatum|arbeitstag|ausführungsdatum|ausführungstag|einsatzdatum|einsatztag|montagedatum|montagetag|reparaturdatum|wartungsdatum|prüfdatum|kehrdatum)/i;
  let invoiceDate: string | null = null;

  for (const line of lines) {
    if (excludeDateLabelRegex.test(line)) continue;
    const match = invoiceDateLabelRegex.exec(line);
    if (match) {
      const found = parseSingleGermanDate(match[2] || line);
      if (found) {
        invoiceDate = found;
        break;
      }
    }
  }
  if (!invoiceDate) {
    const upperThird = lines.slice(0, Math.max(5, Math.ceil(lines.length / 3))).join('\n');
    const upperDates = extractDatesFromText(upperThird);
    if (upperDates.length > 0) {
      invoiceDate = upperDates[0];
    }
  }

  // 4. Service period
  const periodLabelRegex =
    /(leistungszeitraum|abrechnungszeitraum|zeitraum|versicherungszeitraum|verbrauchszeitraum|belieferungszeitraum|arbeitstag(?:e)?|ausführungszeitraum|einsatzzeitraum|montagezeitraum|vom\s+\d)/i;
  const dateToken = '(?:\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4}|\\d{2})|\\d{4}-\\d{2}-\\d{2})';
  const rangeRegex = new RegExp(`(${dateToken})\\s*(?:bis|–|—|-)\\s*(${dateToken})`, 'i');

  let servicePeriodStart: string | null = null;
  let servicePeriodEnd: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (periodLabelRegex.test(line)) {
      const combined = i + 1 < lines.length ? `${line} ${lines[i + 1]}` : line;
      const rangeMatch = rangeRegex.exec(combined);
      if (rangeMatch) {
        const start = parseSingleGermanDate(rangeMatch[1]);
        const end = parseSingleGermanDate(rangeMatch[2]);
        if (start && end && start <= end) {
          servicePeriodStart = start;
          servicePeriodEnd = end;
          break;
        }
      }
    }
  }

  if (!servicePeriodStart && !servicePeriodEnd) {
    const singleServiceRegex =
      /(?:leistungsdatum|lieferdatum|arbeitstag(?:e)?|ausführungsdatum|ausführungstag|ausgeführt am|durchgeführt am|einsatzdatum|einsatztag|montagedatum|montagetag|reparaturdatum|wartungsdatum|prüfdatum|kehrdatum|leistung am|leistungserbringung(?:\s+am)?)\s*[:.]?\s*(.*)/i;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const match = singleServiceRegex.exec(line);
      if (match) {
        let dates = extractDatesFromText(match[1] || '');
        if (dates.length === 0 && i + 1 < lines.length) {
          dates = extractDatesFromText(lines[i + 1]);
        }
        if (dates.length > 0) {
          const sorted = [...dates].sort();
          servicePeriodStart = sorted[0];
          servicePeriodEnd = sorted[sorted.length - 1];
          break;
        }
      }
    }
  }

  if (!servicePeriodStart && !servicePeriodEnd) {
    const yearContext = `${rawText}\n${fileName}`;
    const yearMatch =
      /(?:abrechnungsjahr|für das jahr|wirtschaftsjahr|grundsteuer|jahresabrechnung)\s+(20\d{2})/i.exec(
        yearContext
      );
    if (yearMatch) {
      const year = yearMatch[1];
      servicePeriodStart = `${year}-01-01`;
      servicePeriodEnd = `${year}-12-31`;
    }
  }

  // 5. IBAN
  const ibanRegex = /\bDE\d{2}\s?(?:\d{4}\s?){4}\d{2}\b/i;
  const ibanMatch = ibanRegex.exec(rawText);
  const iban = ibanMatch ? normalizeIban(ibanMatch[0]) : null;

  // 6. Vendor name (first lines, preferring legal forms / typical issuers)
  const legalFormRegex =
    /\b(GmbH|AG|KG|OHG|GbR|UG|e\.K\.|mbH|Stadtwerke|Gemeinde|Stadt|Finanzamt|Versicherung|Kasse|Genossenschaft)\b/i;
  const topLines = lines.slice(0, 12).filter((line) => line.length >= 3 && line.length <= 80);
  let vendorName: string | null =
    topLines.find(
      (line) =>
        legalFormRegex.test(line) &&
        !/^(rechnung|angebot|gutschrift|bescheid|seite\s+\d)/i.test(line)
    ) ?? null;

  if (!vendorName) {
    vendorName =
      topLines.find(
        (line) =>
          !/^(rechnung|beleg|datum|seite\s+\d|kunden|ihr\s+zeichen|unser\s+zeichen)/i.test(
            line
          ) && !/^\d{5}\s/.test(line)
      ) ?? null;
  }

  return {
    invoiceNumber,
    invoiceDate,
    paymentDate: null,
    servicePeriodStart,
    servicePeriodEnd,
    amountCents,
    vendorName,
    iban,
    fullText: rawText,
  };
}

function getContactDisplayName(contact: ContactRow): string {
  if (contact.company_name && contact.company_name.trim() !== '') {
    return contact.company_name.trim();
  }
  return [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim();
}

function matchContact(
  db: DatabaseSync,
  parsed: ParsedInvoiceData
): ContactRow | null {
  const contacts = toPlainRows<ContactRow>(
    db
      .prepare(
        'SELECT id, category, contact_type, company_name, first_name, last_name, email, iban FROM contacts'
      )
      .all()
  );
  if (contacts.length === 0) return null;

  const textLower = parsed.fullText.toLowerCase();

  // 1. IBAN match
  if (parsed.iban) {
    const byIban = contacts.find(
      (c) => c.iban && c.iban.replace(/\s+/g, '').toUpperCase() === parsed.iban
    );
    if (byIban) return byIban;
  }

  // 2. Email match
  const byEmail = contacts.find(
    (c) => c.email && c.email.trim().length >= 5 && textLower.includes(c.email.trim().toLowerCase())
  );
  if (byEmail) return byEmail;

  // 3. Name match (longest >= 4 chars wins)
  const candidates: Array<{ contact: ContactRow; score: number }> = [];
  for (const contact of contacts) {
    const displayName = getContactDisplayName(contact);
    if (displayName.length < 4) continue;
    const lowerName = displayName.toLowerCase();
    if (
      (parsed.vendorName && parsed.vendorName.toLowerCase().includes(lowerName)) ||
      textLower.includes(lowerName)
    ) {
      candidates.push({ contact, score: lowerName.length });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.contact ?? null;
}

function matchCostCategory(
  db: DatabaseSync,
  parsed: ParsedInvoiceData,
  fileName: string,
  contact: ContactRow | null
): CostCategoryRow | null {
  const categories = toPlainRows<CostCategoryRow>(
    db.prepare('SELECT id, code, name, is_active FROM cost_categories WHERE is_active = 1').all()
  );
  if (categories.length === 0) return null;

  const byId = new Map(categories.map((c) => [c.id, c]));
  const byCode = new Map(categories.map((c) => [c.code, c]));

  // 1. History for matched contact
  if (contact) {
    const historyRows = toPlainRows<{ [key: string]: unknown; cost_category_id: number; cnt: number }>(
      db
        .prepare(
          `SELECT cost_category_id, COUNT(*) AS cnt
           FROM expenses
           WHERE contact_id = ?
           GROUP BY cost_category_id
           ORDER BY cnt DESC, MAX(payment_date) DESC
           LIMIT 5`
        )
        .all(contact.id)
    );
    for (const row of historyRows) {
      const cat = byId.get(row.cost_category_id);
      if (cat) return cat;
    }
  }

  // 2. Keyword matching against full text + filename
  const haystack = `${parsed.fullText}\n${fileName}`.toLowerCase();
  let bestCategory: CostCategoryRow | null = null;
  let bestScore = 0;

  for (const cat of categories) {
    const keywords = COST_CATEGORY_KEYWORDS[cat.code] ?? [];
    let score = 0;
    for (const kw of keywords) {
      if (haystack.includes(kw.toLowerCase())) {
        score += kw.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestCategory = cat;
    }
  }
  if (bestCategory) return bestCategory;

  // 3. Weak fallback by contact category
  if (contact) {
    if (contact.category === 'insurance') {
      return byCode.get('versicherungen') ?? null;
    }
    if (contact.category === 'craftsman') {
      return byCode.get('instandhaltung') ?? null;
    }
  }

  return null;
}

function dayDiffIso(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function matchBankTransaction(
  db: DatabaseSync,
  parsed: ParsedInvoiceData,
  vendorName: string | null
): BankTransactionRow | null {
  if (!parsed.amountCents || parsed.amountCents <= 0) return null;

  const candidates = toPlainRows<BankTransactionRow>(
    db
      .prepare(
        `SELECT id, booking_date, amount_cents, counterparty_name, counterparty_iban, purpose
         FROM bank_transactions
         WHERE status = 'unassigned' AND amount_cents = ?
         ORDER BY booking_date DESC`
      )
      .all(-parsed.amountCents)
  );
  if (candidates.length === 0) return null;

  const invNoLower = parsed.invoiceNumber?.toLowerCase() ?? null;
  const vendorLower = vendorName?.toLowerCase() ?? null;

  const scored = candidates.map((tx) => {
    let score = 0;
    const purposeLower = (tx.purpose ?? '').toLowerCase();
    const cpLower = (tx.counterparty_name ?? '').toLowerCase();
    const txIban = normalizeIban(tx.counterparty_iban);

    if (invNoLower && invNoLower.length >= 3 && purposeLower.includes(invNoLower)) {
      score += 100;
    }
    if (parsed.iban && txIban && txIban === parsed.iban) {
      score += 60;
    }
    if (vendorLower && vendorLower.length >= 4 && (cpLower.includes(vendorLower) || vendorLower.includes(cpLower))) {
      score += 40;
    }
    if (parsed.invoiceDate) {
      const diff = dayDiffIso(parsed.invoiceDate, tx.booking_date);
      if (diff >= -5 && diff <= 45) {
        score += 30 - Math.min(20, Math.abs(diff) / 2);
      }
    }
    return { tx, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (candidates.length === 1 && (!parsed.invoiceDate || top.score >= 10)) {
    return top.tx;
  }
  if (top.score >= 40) {
    return top.tx;
  }
  return null;
}

function buildTitleSuggestion(
  vendorName: string | null,
  costCategory: CostCategoryRow | null,
  invoiceNumber: string | null,
  servicePeriodStart: string | null,
  invoiceDate: string | null,
  fileName: string
): string | null {
  const year = (servicePeriodStart ?? invoiceDate)?.slice(0, 4) ?? null;

  if (vendorName && invoiceNumber) {
    return `${vendorName} – Rechnung ${invoiceNumber}`;
  }
  if (vendorName && year) {
    return `${vendorName} (${year})`;
  }
  if (vendorName) {
    return vendorName;
  }
  if (invoiceNumber) {
    return `Rechnung ${invoiceNumber}`;
  }
  const baseName = path.basename(fileName, path.extname(fileName)).replace(/[_-]+/g, ' ').trim();
  if (baseName) {
    return baseName;
  }
  if (costCategory) {
    const cleanCat = costCategory.name.replace(/\s*\(nicht umlagefähig\)\s*/i, '').trim();
    return year ? `${cleanCat} ${year}` : cleanCat;
  }
  return null;
}

function buildResult(
  db: DatabaseSync,
  source: ExpenseDocumentExtractionSource,
  parsed: ParsedInvoiceData,
  fileName: string
): ExpenseDocumentExtractionResult {
  const matchedContact = matchContact(db, parsed);
  const vendorName =
    parsed.vendorName ?? (matchedContact ? getContactDisplayName(matchedContact) : null);
  const matchedCategory = matchCostCategory(db, parsed, fileName, matchedContact);
  const matchedTx = matchBankTransaction(db, parsed, vendorName);

  const paymentDate = matchedTx ? matchedTx.booking_date : parsed.paymentDate;
  const title = buildTitleSuggestion(
    vendorName,
    matchedCategory,
    parsed.invoiceNumber,
    parsed.servicePeriodStart,
    parsed.invoiceDate,
    fileName
  );

  const suggestions: ExpenseDocumentExtractionSuggestions = {
    title,
    vendorName,
    contactId: matchedContact ? matchedContact.id : null,
    contactDisplayName: matchedContact ? getContactDisplayName(matchedContact) : null,
    costCategoryId: matchedCategory ? matchedCategory.id : null,
    costCategoryName: matchedCategory ? matchedCategory.name : null,
    invoiceNumber: parsed.invoiceNumber,
    invoiceDate: parsed.invoiceDate,
    paymentDate,
    servicePeriodStart: parsed.servicePeriodStart,
    servicePeriodEnd: parsed.servicePeriodEnd,
    amountCents: parsed.amountCents,
    bankTransactionId: matchedTx ? matchedTx.id : null,
    bankTransactionLabel: matchedTx
      ? `${formatDateDe(matchedTx.booking_date)} · ${formatCents(matchedTx.amount_cents)} · ${matchedTx.counterparty_name ?? matchedTx.purpose ?? 'Umsatz'}`
      : null,
    iban: parsed.iban,
  };

  const extractedFields: string[] = [];
  if (suggestions.costCategoryId !== null) extractedFields.push('Kostenart');
  if (suggestions.title) extractedFields.push('Bezeichnung');
  if (suggestions.amountCents !== null) extractedFields.push('Betrag');
  if (suggestions.paymentDate) extractedFields.push('Zahlungsdatum');
  if (suggestions.invoiceDate) extractedFields.push('Rechnungsdatum');
  if (suggestions.invoiceNumber) extractedFields.push('Rechnungsnummer');
  if (suggestions.servicePeriodStart || suggestions.servicePeriodEnd) {
    extractedFields.push('Leistungszeitraum');
  }
  if (suggestions.contactId !== null) extractedFields.push('Kontakt');
  if (suggestions.vendorName) extractedFields.push('Lieferant');
  if (suggestions.bankTransactionId !== null) extractedFields.push('Kontoauszugsumsatz');

  const warnings: string[] = [];
  if (suggestions.amountCents === null) {
    warnings.push('Der Rechnungsbetrag konnte nicht eindeutig erkannt werden.');
  }

  const allocatabilityFlags = detectAllocatabilityFlags(parsed.fullText);

  return {
    source,
    sourceLabel: SOURCE_LABELS[source],
    extractedFields,
    warnings,
    allocatabilityFlags,
    suggestions,
  };
}

async function extractTextWithLines(pdfBuffer: Uint8Array): Promise<{
  xmlAttachment: string | null;
  text: string;
}> {
  const doc = await getDocumentProxy(pdfBuffer, {
    disableFontFace: true,
    useSystemFonts: true,
  });

  try {
    // Check embedded attachments first (ZUGFeRD / Factur-X)
    const attachments = await extractAttachments(doc);
    for (const att of attachments) {
      const lowerName = att.filename.toLowerCase();
      if (lowerName.endsWith('.xml')) {
        const xmlText = new TextDecoder('utf-8').decode(att.data);
        if (/(CrossIndustryInvoice|Invoice|CreditNote)/i.test(xmlText) && parseInvoiceXml(xmlText)) {
          return { xmlAttachment: xmlText, text: '' };
        }
      }
    }

    // Fallback: extract text preserving line breaks by Y coordinate
    const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES_TO_SCAN);
    const allLines: string[] = [];

    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rows = new Map<number, Array<{ x: number; str: string }>>();

      for (const item of textContent.items) {
        if (!('str' in item) || !item.str) continue;
        const x = Array.isArray(item.transform) ? Number(item.transform[4] ?? 0) : 0;
        const y = Array.isArray(item.transform) ? Math.round(Number(item.transform[5] ?? 0) / 3) * 3 : 0;
        const list = rows.get(y) ?? [];
        list.push({ x, str: item.str });
        rows.set(y, list);
      }

      const sortedY = Array.from(rows.keys()).sort((a, b) => b - a);
      for (const y of sortedY) {
        const items = rows.get(y)!.sort((a, b) => a.x - b.x);
        const line = items
          .map((i) => i.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (line) allLines.push(line);
      }
    }

    return { xmlAttachment: null, text: allLines.join('\n') };
  } finally {
    const disposable = doc as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
    if (typeof disposable.destroy === 'function') {
      await disposable.destroy();
    } else if (typeof disposable.cleanup === 'function') {
      await disposable.cleanup();
    }
  }
}

export async function extractExpenseFromDocument(
  db: DatabaseSync,
  input: ExtractExpenseDocumentInput
): Promise<ExpenseDocumentExtractionResult> {
  const buffer = decodeBase64Content(input.contentBase64);
  const ext = path.extname(input.fileName).toLowerCase();
  const mimeLower = (input.mimeType ?? '').toLowerCase();

  // 1. Images -> no OCR in stage 1
  if (mimeLower.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    return {
      source: 'none',
      sourceLabel: SOURCE_LABELS.none,
      extractedFields: [],
      warnings: ['Bilddateien enthalten keinen auslesbaren Text. Bitte die Felder manuell ausfüllen.'],
      allocatabilityFlags: [],
      suggestions: emptySuggestions(),
    };
  }

  // 2. Standalone XML (XRechnung / ZUGFeRD XML)
  const headText = buffer.subarray(0, 512).toString('utf8').trimStart();
  const isXml =
    ext === '.xml' ||
    mimeLower === 'application/xml' ||
    mimeLower === 'text/xml' ||
    headText.startsWith('<?xml') ||
    /^<(?:[A-Za-z0-9_.-]+:)?(?:CrossIndustryInvoice|Invoice|CreditNote)\b/i.test(headText);

  if (isXml) {
    const xmlText = buffer.toString('utf8');
    const parsed = parseInvoiceXml(xmlText);
    if (!parsed) {
      return {
        source: 'none',
        sourceLabel: SOURCE_LABELS.none,
        extractedFields: [],
        warnings: ['Die XML-Datei entspricht keinem unterstützten Rechnungsformat (ZUGFeRD/XRechnung).'],
        allocatabilityFlags: [],
        suggestions: emptySuggestions(),
      };
    }
    return buildResult(db, 'xrechnung_xml', parsed, input.fileName);
  }

  // 3. PDF
  const isPdf =
    ext === '.pdf' ||
    mimeLower === 'application/pdf' ||
    buffer.subarray(0, 5).toString('ascii') === '%PDF-';

  if (isPdf) {
    let xmlAttachment: string | null = null;
    let text = '';
    try {
      const extracted = await extractTextWithLines(new Uint8Array(buffer));
      xmlAttachment = extracted.xmlAttachment;
      text = extracted.text;
    } catch {
      return {
        source: 'none',
        sourceLabel: SOURCE_LABELS.none,
        extractedFields: [],
        warnings: [
          'Das PDF konnte nicht ausgelesen werden (möglicherweise beschädigt oder passwortgeschützt). Bitte die Felder manuell ausfüllen.',
        ],
        allocatabilityFlags: [],
        suggestions: emptySuggestions(),
      };
    }

    if (xmlAttachment) {
      const parsedXml = parseInvoiceXml(xmlAttachment);
      if (parsedXml) {
        return buildResult(db, 'zugferd_xml', parsedXml, input.fileName);
      }
    }

    const nonWhitespaceLen = text.replace(/\s+/g, '').length;
    if (nonWhitespaceLen < 20) {
      return {
        source: 'none',
        sourceLabel: SOURCE_LABELS.none,
        extractedFields: [],
        warnings: [
          'Das PDF enthält keinen auslesbaren Text (vermutlich ein gescannter Beleg). Bitte die Felder manuell ausfüllen.',
        ],
        allocatabilityFlags: [],
        suggestions: emptySuggestions(),
      };
    }

    const parsed = parseGermanInvoiceText(text, input.fileName);
    return buildResult(db, 'pdf_text', parsed, input.fileName);
  }

  // 4. Unsupported type
  return {
    source: 'none',
    sourceLabel: SOURCE_LABELS.none,
    extractedFields: [],
    warnings: ['Dieser Dateityp wird für die automatische Auslesung nicht unterstützt.'],
    allocatabilityFlags: [],
    suggestions: emptySuggestions(),
  };
}
