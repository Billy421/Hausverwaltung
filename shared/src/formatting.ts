import type {
  AiVisionProvider,
  AllocationKey,
  AnlageVCategory,
  BankTransactionStatus,
  CalendarEventStatus,
  CalendarEventType,
  CalendarRecurrence,
  ChargeStatus,
  ContactCategory,
  ContactType,
  DepositStatus,
  DepositTransactionType,
  DocumentCategory,
  DunningLevel,
  DunningStatus,
  HandoverProtocolType,
  HandoverRoomCondition,
  LeaseStatus,
  LetterStatus,
  LetterType,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  MeterPhotoConfidence,
  MeterPhotoMatchMethod,
  MeterReadingType,
  MeterType,
  MoveInChecklistItemKey,
  TenantRole,
  UnitStatus,
  UnitType,
  UtilityAdvanceBasis,
  UtilitySettlementStatus,
} from './schemas.js';

const currencyFormatter = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCents(cents: number): string {
  const normalized = cents === 0 ? 0 : cents;
  return currencyFormatter.format(normalized / 100);
}

export function formatCentsInput(cents: number): string {
  const normalized = cents === 0 ? 0 : cents;
  return (normalized / 100).toFixed(2).replace('.', ',');
}

/**
 * Parses German or standard decimal euro input (e.g. "1.250,50", "1.250", "850,5", "850", "850.50", "1,250.50")
 * into non-negative integer cents. Returns null if invalid or negative.
 */
export function parseEuroToCents(input: string): number | null {
  const cleaned = input.replace(/[€\s\u00A0]/g, '').trim();
  if (!cleaned || cleaned.startsWith('-')) return null;

  let euroStr: string;
  let centStr = '00';

  if (/^\d+$/.test(cleaned)) {
    euroStr = cleaned;
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
    euroStr = cleaned.replace(/\./g, '');
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    [euroStr, centStr] = cleaned.split(',');
  } else if (/^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(cleaned)) {
    const [rawEuro, rawCent] = cleaned.split(',');
    euroStr = rawEuro.replace(/\./g, '');
    centStr = rawCent;
  } else if (/^\d+\.\d{1,2}$/.test(cleaned)) {
    [euroStr, centStr] = cleaned.split('.');
  } else if (/^[1-9]\d{0,2}(,\d{3})+\.\d{1,2}$/.test(cleaned)) {
    const [rawEuro, rawCent] = cleaned.split('.');
    euroStr = rawEuro.replace(/,/g, '');
    centStr = rawCent;
  } else {
    return null;
  }

  const euros = Number(euroStr);
  const centsPart = Number(centStr.padEnd(2, '0'));
  if (
    !Number.isSafeInteger(euros) ||
    !Number.isSafeInteger(centsPart) ||
    euros > Math.floor((Number.MAX_SAFE_INTEGER - centsPart) / 100)
  ) {
    return null;
  }
  return euros * 100 + centsPart;
}

export function formatDateDe(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatDateTimeDe(
  isoTimestamp: string | null | undefined,
  options?: { includeTime?: boolean }
): string {
  if (!isoTimestamp) return '—';
  const trimmed = isoTimestamp.trim();
  if (!trimmed) return '—';

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return formatDateDe(trimmed);
  }

  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  const datePart = `${dd}.${mm}.${yyyy}`;

  if (options?.includeTime === false) {
    return datePart;
  }

  const hh = String(parsed.getHours()).padStart(2, '0');
  const min = String(parsed.getMinutes()).padStart(2, '0');
  return `${datePart} um ${hh}:${min} Uhr`;
}

export function formatAreaSqm(sqm: number | null | undefined): string {
  if (sqm === null || sqm === undefined) return '—';
  return `${numberFormatter.format(sqm)} m²`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  apartment: 'Wohnung',
  parking: 'Stellplatz',
  garage: 'Garage',
  commercial: 'Gewerbe',
  other: 'Sonstiges',
};

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  rented: 'Vermietet',
  vacant: 'Leerstand',
  owner_occupied: 'Eigennutzung',
};

export const LEASE_STATUS_LABELS: Record<LeaseStatus, string> = {
  active: 'Aktiv',
  terminated: 'Gekündigt',
  ended: 'Beendet',
  draft: 'Entwurf',
};

export const DEPOSIT_STATUS_LABELS: Record<DepositStatus, string> = {
  open: 'Offen',
  partial: 'Teilweise bezahlt',
  paid: 'Vollständig bezahlt',
  returned: 'Zurückgezahlt',
};

export const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  primary: 'Hauptmieter',
  co_tenant: 'Mitmieter',
  guarantor: 'Bürge',
};

export const CONTACT_CATEGORY_LABELS: Record<ContactCategory, string> = {
  property_manager: 'Hausverwaltung',
  owner: 'Eigentümer',
  craftsman: 'Handwerker',
  service_provider: 'Dienstleister',
  utility: 'Versorger',
  insurance: 'Versicherung',
  authority: 'Behörde / Amt',
  other: 'Sonstige',
};

export const CONTACT_TYPE_LABELS: Record<ContactType, string> = {
  company: 'Firma / Organisation',
  person: 'Privatperson',
};

const GERMAN_MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

export function currentBillingMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatBillingMonthDe(billingMonth: string | null | undefined): string {
  if (!billingMonth) return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(billingMonth);
  if (!match) return billingMonth;
  const monthIdx = Number(match[2]) - 1;
  const monthName = GERMAN_MONTHS[monthIdx];
  if (!monthName) return billingMonth;
  return `${monthName} ${match[1]}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const CHARGE_STATUS_LABELS: Record<ChargeStatus, string> = {
  paid: 'Bezahlt',
  partial: 'Teilweise',
  open: 'Offen',
  overdue: 'Überfällig',
};

export const BANK_TX_STATUS_LABELS: Record<BankTransactionStatus, string> = {
  unassigned: 'Offen',
  partial: 'Teilweise zugeordnet',
  assigned: 'Zugeordnet',
  ignored: 'Ignoriert',
};

export const DEPOSIT_TX_TYPE_LABELS: Record<DepositTransactionType, string> = {
  payment_in: 'Einzahlung',
  interest: 'Zinsen',
  payout: 'Auszahlung',
  retention: 'Einbehalt',
};

export const DUNNING_LEVEL_LABELS: Record<DunningLevel, string> = {
  1: 'Zahlungserinnerung',
  2: '1. Mahnung',
  3: '2. Mahnung (Letzte Mahnung)',
};

export const DUNNING_STATUS_LABELS: Record<DunningStatus, string> = {
  created: 'Erstellt',
  sent: 'Versendet',
  settled: 'Erledigt',
};

export const ALLOCATION_KEY_LABELS: Record<AllocationKey, string> = {
  area_sqm: 'Wohnfläche (m²)',
  units: 'Einheiten',
  person_days: 'Personentage',
  consumption: 'Verbrauch (Zähler)',
  direct_external: 'Direkt / Messdienstleister',
};

export const ANLAGE_V_CATEGORY_LABELS: Record<AnlageVCategory, string> = {
  grundsteuer_abgaben: 'Grundsteuer & öffentliche Abgaben',
  betriebskosten: 'Umlagefähige Betriebskosten',
  versicherungen: 'Versicherungen',
  erhaltungsaufwand: 'Erhaltungsaufwand',
  verwaltungskosten: 'Verwaltungskosten',
  schuldzinsen: 'Schuldzinsen',
  sonstige_werbungskosten: 'Sonstige Werbungskosten',
};

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  invoice: 'Rechnung / Beleg',
  lease_contract: 'Mietvertrag',
  protocol: 'Übergabeprotokoll',
  utility_bill: 'Nebenkostenabrechnung',
  correspondence: 'Schriftverkehr',
  insurance: 'Versicherung',
  tax: 'Steuer / Anlage V',
  meter_reading: 'Zählerablesung',
  maintenance: 'Instandhaltung / Schaden',
  energy_certificate: 'Energieausweis',
  house_rules: 'Hausordnung',
  guide: 'Merkblatt / Anleitung',
  other: 'Sonstiges',
};

export const METER_TYPE_LABELS: Record<MeterType, string> = {
  electricity: 'Strom',
  cold_water: 'Kaltwasser',
  hot_water: 'Warmwasser',
  heating: 'Wärmemenge / Heizung',
  gas: 'Gas',
  other: 'Sonstiges',
};

export const METER_TYPE_DEFAULT_UNITS: Record<MeterType, string> = {
  electricity: 'kWh',
  cold_water: 'm³',
  hot_water: 'm³',
  heating: 'MWh',
  gas: 'm³',
  other: 'Einheit',
};

export const METER_READING_TYPE_LABELS: Record<MeterReadingType, string> = {
  regular: 'Regelablesung',
  initial: 'Anfangsstand',
  move_in: 'Einzug',
  move_out: 'Auszug',
  meter_change: 'Zählerwechsel',
  final: 'Schlussablesung',
};

const meterValueFormatter = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

export function formatMeterValue(value: number | null | undefined, unit?: string): string {
  if (value === null || value === undefined) return '—';
  const formatted = meterValueFormatter.format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export const UTILITY_SETTLEMENT_STATUS_LABELS: Record<UtilitySettlementStatus, string> = {
  draft: 'Entwurf',
  calculated: 'Berechnet',
  finalized: 'Abgeschlossen',
};

export const UTILITY_ADVANCE_BASIS_LABELS: Record<UtilityAdvanceBasis, string> = {
  scheduled: 'Soll-Vorauszahlungen (Mietvertrag)',
  paid: 'Gezahlte Vorauszahlungen (Zahlungseingänge)',
};


export function addMonthsIso(isoDate: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);

  const targetTotalMonths = year * 12 + monthIdx + months;
  const targetYear = Math.floor(targetTotalMonths / 12);
  const targetMonthIdx = ((targetTotalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  const m = String(targetMonthIdx + 1).padStart(2, '0');
  const d = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${m}-${d}`;
}

export const MAINTENANCE_CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  repair: 'Reparatur',
  maintenance: 'Wartung',
  inspection: 'Prüfung / Begehung',
  damage: 'Schadensmeldung',
  modernization: 'Modernisierung',
  other: 'Sonstiges',
};

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  low: 'Niedrig',
  normal: 'Normal',
  high: 'Hoch',
  urgent: 'Dringend / Notfall',
};

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  open: 'Offen',
  in_progress: 'In Bearbeitung',
  waiting: 'Wartend / Beauftragt',
  completed: 'Erledigt',
  cancelled: 'Storniert',
};

export const CALENDAR_EVENT_TYPE_LABELS: Record<CalendarEventType, string> = {
  deadline: 'Frist',
  appointment: 'Termin',
  inspection: 'Prüfung / Begehung',
  maintenance: 'Wartung',
  lease_notice: 'Vertragsfrist',
  rent_increase: 'Mieterhöhung',
  utility_deadline: 'NK-Abrechnungsfrist',
  other: 'Sonstiges',
};

export const CALENDAR_RECURRENCE_LABELS: Record<CalendarRecurrence, string> = {
  none: 'Einmalig',
  monthly: 'Monatlich',
  quarterly: 'Vierteljährlich',
  yearly: 'Jährlich',
};

export const CALENDAR_EVENT_STATUS_LABELS: Record<CalendarEventStatus, string> = {
  open: 'Offen',
  done: 'Erledigt',
  cancelled: 'Abgesagt',
};

export const HANDOVER_PROTOCOL_TYPE_LABELS: Record<HandoverProtocolType, string> = {
  move_in: 'Einzugsprotokoll',
  move_out: 'Auszugsprotokoll',
  interim: 'Zwischenabnahme',
};

export const HANDOVER_ROOM_CONDITION_LABELS: Record<HandoverRoomCondition, string> = {
  good: 'Einwandfrei',
  used: 'Gebraucht / vertragsgemäß',
  defects: 'Mängel festgestellt',
};

export const LETTER_TYPE_LABELS: Record<LetterType, string> = {
  rent_increase: 'Mieterhöhung (§ 558 BGB)',
  termination_confirmation: 'Kündigungsbestätigung',
  landlord_certificate: 'Wohnungsgeberbestätigung (§ 19 BMG)',
  advance_adjustment: 'Anpassung NK-Vorauszahlung (§ 560 BGB)',
  appointment_notice: 'Terminankündigung (Handwerker)',
  warning: 'Abmahnung / Hausordnung',
  privacy_notice: 'Datenschutzinformation (Art. 13 DSGVO)',
  deposit_confirmation: 'Kautionsbestätigung (§ 551 BGB)',
  welcome_info: 'Willkommens- & Einzugs-Infoblatt',
  heating_ventilation_guide: 'Merkblatt Heizen & Lüften',
  house_rules: 'Hausordnung',
  sepa_mandate: 'SEPA-Lastschriftmandat',
  general: 'Allgemeines Schreiben',
};

export interface MoveInChecklistDefinition {
  itemKey: MoveInChecklistItemKey;
  label: string;
  hint: string;
  isMandatory: boolean;
  actionKind: 'create_letter' | 'create_protocol' | 'upload_document';
  actionLetterType?: LetterType;
  actionDocumentCategory?: DocumentCategory;
  sortOrder: number;
}

export const MOVE_IN_CHECKLIST_DEFINITIONS: MoveInChecklistDefinition[] = [
  {
    itemKey: 'lease_contract',
    label: 'Mietvertrag (beiderseits unterzeichnet)',
    hint: 'Unterzeichnetes Vertragsexemplar archivieren bzw. dem Mieter aushändigen.',
    isMandatory: true,
    actionKind: 'upload_document',
    actionDocumentCategory: 'lease_contract',
    sortOrder: 10,
  },
  {
    itemKey: 'energy_certificate',
    label: 'Energieausweis (§ 80 Abs. 4 GEG)',
    hint: 'Bei Besichtigung vorlegen und unverzüglich nach Vertragsschluss als Kopie übergeben.',
    isMandatory: true,
    actionKind: 'upload_document',
    actionDocumentCategory: 'energy_certificate',
    sortOrder: 20,
  },
  {
    itemKey: 'privacy_notice',
    label: 'Datenschutzinformation (Art. 13 DSGVO)',
    hint: 'Information über Datenverarbeitung, Speicherdauer und Betroffenenrechte bei Vertragsschluss.',
    isMandatory: true,
    actionKind: 'create_letter',
    actionLetterType: 'privacy_notice',
    sortOrder: 30,
  },
  {
    itemKey: 'landlord_certificate',
    label: 'Wohnungsgeberbestätigung (§ 19 BMG)',
    hint: 'Spätestens 2 Wochen nach Einzug schriftlich oder elektronisch aushändigen.',
    isMandatory: true,
    actionKind: 'create_letter',
    actionLetterType: 'landlord_certificate',
    sortOrder: 40,
  },
  {
    itemKey: 'deposit_confirmation',
    label: 'Kautionsbestätigung / Anlagenachweis (§ 551 BGB)',
    hint: 'Quittung bei Einzahlung bzw. Nachweis über insolvenzfeste Verwahrung der Kaution.',
    isMandatory: true,
    actionKind: 'create_letter',
    actionLetterType: 'deposit_confirmation',
    sortOrder: 50,
  },
  {
    itemKey: 'handover_protocol',
    label: 'Wohnungsübergabeprotokoll (Einzug)',
    hint: 'Zustand der Räume, Mängel, Schlüsselanzahl, Zählerstände und optional Inventarliste.',
    isMandatory: false,
    actionKind: 'create_protocol',
    sortOrder: 60,
  },
  {
    itemKey: 'house_rules',
    label: 'Hausordnung',
    hint: 'Bei Vertragsschluss aushändigen und einbeziehen, damit Pflichten verbindlich gelten.',
    isMandatory: false,
    actionKind: 'create_letter',
    actionLetterType: 'house_rules',
    sortOrder: 70,
  },
  {
    itemKey: 'welcome_info',
    label: 'Willkommens- & Einzugs-Infoblatt',
    hint: 'Kontakte, Zählernummern/-standorte, Bankverbindung und Hinweise rund ums Haus.',
    isMandatory: false,
    actionKind: 'create_letter',
    actionLetterType: 'welcome_info',
    sortOrder: 80,
  },
  {
    itemKey: 'heating_ventilation_guide',
    label: 'Merkblatt „Richtig Heizen & Lüften“',
    hint: 'Praxis-Hinweise zur Schimmelprävention und zum energieeffizienten Heizen.',
    isMandatory: false,
    actionKind: 'create_letter',
    actionLetterType: 'heating_ventilation_guide',
    sortOrder: 90,
  },
  {
    itemKey: 'manuals_and_smoke_detectors',
    label: 'Bedienungsanleitungen & Rauchwarnmelder',
    hint: 'Anleitungen (z. B. Heizung, Küche, Rauchmelder) inkl. Wartungszuständigkeit.',
    isMandatory: false,
    actionKind: 'upload_document',
    actionDocumentCategory: 'guide',
    sortOrder: 100,
  },
  {
    itemKey: 'sepa_mandate',
    label: 'SEPA-Lastschriftmandat',
    hint: 'Nur erforderlich, sofern die Miete per Lastschrift eingezogen werden soll.',
    isMandatory: false,
    actionKind: 'create_letter',
    actionLetterType: 'sepa_mandate',
    sortOrder: 110,
  },
];

export const LETTER_STATUS_LABELS: Record<LetterStatus, string> = {
  draft: 'Entwurf',
  finalized: 'Fertiggestellt',
  sent: 'Versendet',
};

export const ANLAGE_V_LINE_HINTS: Record<AnlageVCategory, string> = {
  schuldzinsen: 'Zeile 37',
  erhaltungsaufwand: 'Zeile 40',
  grundsteuer_abgaben: 'Zeile 47',
  betriebskosten: 'Zeile 47',
  versicherungen: 'Zeile 47',
  verwaltungskosten: 'Zeile 48',
  sonstige_werbungskosten: 'Zeile 50',
};

export const AI_VISION_PROVIDER_LABELS: Record<AiVisionProvider, string> = {
  disabled: 'Deaktiviert',
  gemini: 'Google Gemini (Cloud)',
  openai: 'OpenAI (Cloud)',
  openai_compatible: 'Lokal / OpenAI-kompatibel (z. B. Ollama, LM Studio)',
};

export const AI_VISION_DEFAULT_MODELS: Record<Exclude<AiVisionProvider, 'disabled'>, string> = {
  gemini: 'gemini-3-flash-preview',
  openai: 'gpt-4.1-mini',
  openai_compatible: 'qwen2.5vl:7b',
};

export const METER_PHOTO_MATCH_METHOD_LABELS: Record<MeterPhotoMatchMethod, string> = {
  exact: 'Exakte Zählernummer',
  normalized: 'Normalisierte Nummer',
  fuzzy: 'Ähnliche Nummer (prüfen)',
  unmatched: 'Nicht zugeordnet',
};

export const METER_PHOTO_CONFIDENCE_LABELS: Record<MeterPhotoConfidence, string> = {
  high: 'Hohe Sicherheit',
  medium: 'Mittlere Sicherheit',
  low: 'Unsicher – bitte prüfen',
};
