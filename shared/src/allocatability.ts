export interface CostCategoryGuidance {
  summary: string;
  allocatableExamples: string[];
  nonAllocatableExamples: string[];
  pitfall?: string;
}

export type AllocatabilityFlagGroup =
  | 'repair_maintenance'
  | 'administration'
  | 'non_allocatable_insurance'
  | 'cable_tv';

export interface AllocatabilityKeywordHit {
  group: AllocatabilityFlagGroup;
  label: string;
  matchedTerms: string[];
  message: string;
}

export interface AllocatabilityWarning {
  id: string;
  severity: 'warning' | 'info';
  title: string;
  message: string;
  suggestedAllocatable?: boolean;
  suggestedCategoryCode?: string;
}

export interface AllocatabilityPlausibilityInput {
  isAllocatable: boolean;
  category: {
    code: string;
    name: string;
    isAllocatable: boolean;
    betrkvParagraph: string | null;
  } | null;
  unitId: string | number | null;
  title: string;
  notes: string;
  vendorName?: string;
  documentFlags?: AllocatabilityKeywordHit[];
}

export interface AllocatabilityCheckAnswers {
  isRecurring: 'yes' | 'no' | 'mixed' | null;
  isMaintenanceOrRepair: 'no' | 'yes' | 'mixed' | null;
  isAdminOrFinance: 'no' | 'yes' | null;
  isInLeaseContract: 'yes' | 'no' | 'unsure' | null;
}

export type AllocatabilityRecommendation = 'allocatable' | 'non_allocatable' | 'split';

export interface AllocatabilityCheckResult {
  recommendation: AllocatabilityRecommendation;
  headline: string;
  explanation: string;
  suggestedAllocatable: boolean | null;
  suggestedCategoryCode?: string;
  categoryHint?: string;
}

export const COST_CATEGORY_GUIDANCE: Record<string, CostCategoryGuidance> = {
  grundsteuer: {
    summary: 'Laufende öffentliche Lasten des Grundstücks nach § 2 Nr. 1 BetrKV sind grundsätzlich umlagefähig.',
    allocatableExamples: ['Laufende Grundsteuer laut Bescheid', 'Nachzahlungen für abgerechnete Zeiträume'],
    nonAllocatableExamples: ['Säumniszuschläge oder Mahngebühren', 'Grunderwerbsteuer beim Kauf'],
  },
  wasserversorgung: {
    summary: 'Laufende Kosten für Frischwasser, Zählermiete und Eichung nach § 2 Nr. 2 BetrKV sind umlagefähig.',
    allocatableExamples: ['Trinkwasserverbrauch', 'Grundgebühr & Zählermiete', 'Turnusmäßige Eichkosten / Eichservice'],
    nonAllocatableExamples: ['Rohrbruchreparatur oder Erneuerung von Leitungen', 'Einmalige Anschlussgebühren'],
  },
  entwaesserung: {
    summary: 'Laufende Gebühren für Schmutz- und Niederschlagswasser nach § 2 Nr. 3 BetrKV sind umlagefähig.',
    allocatableExamples: ['Schmutzwasser- und Kanalgebühren', 'Niederschlagswasser- / Regenwassergebühr', 'Abfuhr bei Grundstücksentwässerung'],
    nonAllocatableExamples: ['Kanalsanierung oder Rohrreinigung nach Verstopfung', 'Instandsetzung der Rückstauklappe'],
  },
  heizkosten: {
    summary: 'Brennstoff-, Betriebsstrom- und laufende Wartungskosten der Heizung nach § 2 Nr. 4 BetrKV sind umlagefähig.',
    allocatableExamples: ['Gas, Heizöl, Fernwärme', 'Betriebsstrom der Heizungsanlage', 'Laufende Heizungswartung & Emissionsmessung', 'Heizkostenablesung / Messdienst'],
    nonAllocatableExamples: ['Heizungsreparatur & Störungseinsätze', 'Ersatzteile (z. B. Pumpe, Brenner, Ventil)', 'Austausch / Erneuerung des Heizkessels'],
    pitfall: 'Nur laufende Wartung und Betriebsstrom sind umlagefähig – Reparaturen, Störungseinsätze und Ersatzteile sind Instandhaltung (ggf. Rechnung aufteilen).',
  },
  warmwasser: {
    summary: 'Kosten der laufenden Warmwasserbereitung nach § 2 Nr. 5 BetrKV sind umlagefähig.',
    allocatableExamples: ['Brennstoff- / Energieanteil Warmwasser', 'Laufende Reinigung und Wartung von Warmwassergeräten', 'Legionellenprüfung (wenn turnusmäßig)'],
    nonAllocatableExamples: ['Reparatur oder Austausch von Durchlauferhitzer/Boiler', 'Störungsbeseitigung & Ersatzteile'],
    pitfall: 'Nur laufende Wartung und Betriebskosten sind umlagefähig – Reparaturen, Störungseinsätze und Ersatzteile gehören zur Instandhaltung.',
  },
  verbundene_heizung_ww: {
    summary: 'Laufende Kosten einer zentralen Heizungs- und Warmwasseranlage nach § 2 Nr. 6 BetrKV sind umlagefähig.',
    allocatableExamples: ['Gesamtabrechnung Messdienstleister (ista, Techem, Brunata)', 'Brennstoffe & Betriebsstrom', 'Regelmäßige Wartung'],
    nonAllocatableExamples: ['Instandsetzung / Reparatur der Zentralheizung', 'Ersatzteile & Notdiensteinsätze', 'Hydraulischer Abgleich als Einmalmaßnahme'],
    pitfall: 'Wartung & Betriebsstrom ja, Reparaturen/Störungseinsätze/Ersatzteile nein. Gemischte Handwerkerrechnungen bitte trennen.',
  },
  aufzug: {
    summary: 'Betriebsstrom, Überwachung, Pflege und laufende Wartung des Aufzugs nach § 2 Nr. 7 BetrKV sind umlagefähig.',
    allocatableExamples: ['Betriebsstrom Aufzug', 'Laufender Wartungsvertrag (ohne Reparaturanteil)', 'TÜV-Prüfung & Notrufbereitschaft'],
    nonAllocatableExamples: ['Reparatur- / Störungseinsätze', 'Austausch von Seilen, Motoren oder Steuerung', 'Vollwartungsvertrag – Reparaturanteil abziehen'],
    pitfall: 'Bei Vollwartungsverträgen muss der enthaltene Reparatur-/Instandhaltungsanteil pauschal abgezogen werden (nur Betrieb & Wartung sind umlagefähig).',
  },
  strassenreinigung_muell: {
    summary: 'Laufende öffentliche Gebühren für Straßenreinigung, Winterdienst und Müllabfuhr nach § 2 Nr. 8 BetrKV sind umlagefähig.',
    allocatableExamples: ['Restmüll-, Bio-, Papierabfuhrgebühren', 'Öffentliche Straßenreinigung', 'Laufender Winterdienst / Streudienst'],
    nonAllocatableExamples: ['Einmalige Sperrmüll- oder Bauschuttentsorgung nach Sanierung', 'Anschaffung neuer Mülltonnen/Container'],
  },
  gebaeudereinigung: {
    summary: 'Regelmäßige Reinigung der Gemeinschaftsflächen und Ungezieferbekämpfung nach § 2 Nr. 9 BetrKV sind umlagefähig.',
    allocatableExamples: ['Treppenhaus- und Flurreinigung', 'Fensterreinigung im Treppenhaus', 'Turnusmäßige Ungezieferbekämpfung'],
    nonAllocatableExamples: ['Einmalige Bauendreinigung nach Umbau', 'Grundreinigung einer einzelnen Wohnung bei Mieterwechsel'],
  },
  gartenpflege: {
    summary: 'Laufende Pflege von Gemeinschaftsgrünflächen nach § 2 Nr. 10 BetrKV ist umlagefähig.',
    allocatableExamples: ['Rasenmähen & Laubentsorgung', 'Regelmäßiger Hecken- und Strauchschnitt', 'Pflege von Spielplätzen und Zuwegen'],
    nonAllocatableExamples: ['Erstmalige Neuanlage eines Gartens', 'Größere Neugestaltung / neue Pflasterung', 'Fällung kranker Bäume (oft Streitfall, i. d. R. Instandhaltung)'],
    pitfall: 'Nur die laufende Pflege ist umlagefähig – die erstmalige Neuanlage oder größere Neugestaltung des Gartens zählt nicht zu den Betriebskosten.',
  },
  beleuchtung: {
    summary: 'Stromkosten für gemeinschaftlich genutzte Beleuchtung nach § 2 Nr. 11 BetrKV sind umlagefähig.',
    allocatableExamples: ['Treppenhaus- und Kellerstrom', 'Außenbeleuchtung & Hofbeleuchtung', 'Zählergrundgebühr Allgemeinstrom'],
    nonAllocatableExamples: ['Austausch defekter Lampen/Leuchten oder Bewegungsmelder', 'Elektroreparaturen an der Anlage'],
  },
  schornsteinreinigung: {
    summary: 'Laufende Kehr-, Mess- und Überprüfungsgebühren nach § 2 Nr. 12 BetrKV sind umlagefähig.',
    allocatableExamples: ['Kehrgebühren des Schornsteinfegers', 'Abgaswegprüfung & Immissionsschutzmessung', 'Regelmäßige Feuerstättenschau'],
    nonAllocatableExamples: ['Sanierung oder Reparatur des Schornsteins', 'Einbau einer neuen Abgasleitung'],
  },
  versicherungen: {
    summary: 'Sach- und Haftpflichtversicherungen für das Gebäude nach § 2 Nr. 13 BetrKV sind umlagefähig.',
    allocatableExamples: ['Wohngebäudeversicherung (Feuer, Sturm, Leitungswasser)', 'Glasversicherung (Gemeinschaft)', 'Haus- und Grundbesitzerhaftpflicht', 'Elementarschadenversicherung'],
    nonAllocatableExamples: ['Rechtsschutzversicherung', 'Mietausfallversicherung', 'Hausratversicherung', 'Bauherrenhaftpflichtversicherung'],
    pitfall: 'Rechtsschutz-, Mietausfall-, Hausrat- und Bauherrenhaftpflichtversicherungen sind nicht umlagefähig. Bei Kombipolicen bitte nur den umlagefähigen Anteil ansetzen.',
  },
  hauswart: {
    summary: 'Vergütung für laufende Betreuungs- und Pflegetätigkeiten nach § 2 Nr. 14 BetrKV ist umlagefähig.',
    allocatableExamples: ['Kontrolle von Ordnung & Sicherheit', 'Treppenhausreinigung, Winterdienst, Gartenpflege', 'Ablesen von Zählern, Mülltonnen rausstellen'],
    nonAllocatableExamples: ['Kleinreparaturen & Instandhaltungsarbeiten', 'Wohnungsübergaben, Mietvertrags- oder Verwaltungstätigkeiten'],
    pitfall: 'Enthält die Hauswartrechnung Instandhaltungs- oder Verwaltungsanteile, müssen diese herausgerechnet (Rechnung aufgeteilt) werden – ein pauschaler Abzug ist Pflicht.',
  },
  antenne_kabel: {
    summary: 'Seit der TKG-Novelle (01.07.2024) sind laufende TV-Kabelgebühren grundsätzlich nicht mehr umlagefähig.',
    allocatableExamples: ['Glasfaser-Bereitstellungsentgelt (eng begrenzte Ausnahme nach § 2 Nr. 15 Buchst. c BetrKV)', 'Betriebsstrom einer Gemeinschaftsantenne'],
    nonAllocatableExamples: ['Laufende Kabel-TV-Sammelverträge (Nebenkostenprivileg seit 01.07.2024 abgeschafft)', 'Reparatur oder Neuinstallation der Hausverteilung'],
    pitfall: 'TKG-Novelle: Seit dem 01.07.2024 sind laufende TV-Kabelgebühren grundsätzlich nicht mehr auf Mieter umlagefähig (Ausnahme u. a. Glasfaser-Bereitstellungsentgelt).',
  },
  waeschepflege: {
    summary: 'Laufende Betriebskosten gemeinschaftlicher Waschmaschinen/Trockner nach § 2 Nr. 16 BetrKV sind umlagefähig.',
    allocatableExamples: ['Betriebsstrom und Wasser für Gemeinschaftsgeräte', 'Regelmäßige Überwachung und Reinigung'],
    nonAllocatableExamples: ['Reparatur oder Neuanschaffung von Waschmaschine/Trockner'],
  },
  sonstige_betrk: {
    summary: 'Weitere regelmäßig wiederkehrende Betriebskosten nach § 2 Nr. 17 BetrKV – aber nur mit Mietvertragsvereinbarung.',
    allocatableExamples: ['Rauchwarnmelder-Wartung (nicht die Anschaffung/Miete)', 'Dachrinnenreinigung (regelmäßig)', 'Blitzschutz- & Brandschutzprüfung', 'Trinkwasser-/Legionellenprüfung'],
    nonAllocatableExamples: ['Rauchmelder-Kauf / -Einbau', 'Unbenannte Kosten ohne ausdrückliche Mietvertragsnennung'],
    pitfall: 'Nur umlagefähig, wenn diese konkrete Kostenart im Mietvertrag ausdrücklich und namentlich vereinbart wurde („sonstige Betriebskosten“ allein genügt nicht).',
  },
  instandhaltung: {
    summary: 'Reparaturen, Störungsbeseitigung und Ersatzteile sind grundsätzlich Vermietersache und nicht umlagefähig.',
    allocatableExamples: ['Keine (nur in Ausnahmefällen über Kleinreparaturklausel im Mietvertrag separat geregelt)'],
    nonAllocatableExamples: ['Handwerkerrechnungen & Reparaturen', 'Austausch defekter Bauteile & Geräte', 'Maler-, Dach-, Elektro- und Sanitärarbeiten'],
  },
  verwaltung: {
    summary: 'Kosten der Miet- oder WEG-Verwaltung sind nach § 1 Abs. 2 Nr. 1 BetrKV nicht umlagefähig.',
    allocatableExamples: ['Keine'],
    nonAllocatableExamples: ['Verwaltergebühren & Hausverwaltung', 'Portokosten, Software, Bürobedarf', 'Sondervergütungen für Mieterwechsel'],
  },
  kontofuehrung: {
    summary: 'Bank- und Kontoführungsgebühren gehören zu den Verwaltungskosten (§ 1 Abs. 2 BetrKV) und sind nicht umlagefähig.',
    allocatableExamples: ['Keine'],
    nonAllocatableExamples: ['Kontoführungsgebühren', 'Überweisungs- und Kartenentgelte', 'Bankgebühren für Mietkonto'],
  },
  schuldzinsen: {
    summary: 'Zinsen und Finanzierungskosten sind steuerlich Werbungskosten (Anlage V), aber niemals auf Mieter umlagefähig.',
    allocatableExamples: ['Keine'],
    nonAllocatableExamples: ['Darlehens- und Schuldzinsen', 'Bereitstellungszinsen', 'Disagio / Vorfälligkeitsentschädigung'],
  },
  rechts_steuer: {
    summary: 'Rechts- und Steuerberatungskosten zählen zu den Verwaltungskosten und sind nicht umlagefähig.',
    allocatableExamples: ['Keine'],
    nonAllocatableExamples: ['Steuerberater / Anlage V', 'Rechtsanwalt & Beratung', 'Notarkosten & Gerichtskosten'],
  },
};

export function getCostCategoryGuidance(
  categoryCode: string | null | undefined
): CostCategoryGuidance | null {
  if (!categoryCode) return null;
  return COST_CATEGORY_GUIDANCE[categoryCode] ?? null;
}

interface KeywordRule {
  group: AllocatabilityFlagGroup;
  label: string;
  terms: string[];
  message: string;
}

const ALLOCATABILITY_KEYWORD_RULES: KeywordRule[] = [
  {
    group: 'repair_maintenance',
    label: 'Reparatur / Instandhaltung',
    terms: [
      'reparatur',
      'störung',
      'störungsbeseitigung',
      'notdienst',
      'defekt',
      'ersatzteil',
      'instandsetzung',
      'instandhaltung',
      'austausch',
      'sanierung',
      'erneuerung',
      'leckage',
      'rohrbruch',
      'schadensbeseitigung',
    ],
    message:
      'Es wurden Hinweise auf Reparatur- oder Instandhaltungskosten erkannt. Diese sind nicht umlagefähig (§ 1 Abs. 2 BetrKV) – bei gemischten Rechnungen (z. B. Wartung + Reparatur) bitte aufteilen.',
  },
  {
    group: 'administration',
    label: 'Verwaltung / Finanzierung',
    terms: [
      'hausverwaltungsgebühr',
      'hausverwaltungskosten',
      'verwaltergebühr',
      'verwalterhonorar',
      'verwaltungsgebühr',
      'verwaltungsvergütung',
      'verwaltungskosten',
      'mietverwaltung',
      'weg-verwaltung',
      'kontoführung',
      'bankgebühr',
      'mahngebühr',
      'verzugszins',
      'schuldzins',
      'darlehenszins',
      'steuerberatung',
      'rechtsberatung',
      'rechtsanwalt',
      'notar',
    ],
    message:
      'Es wurden Hinweise auf Verwaltungs- oder Finanzierungskosten erkannt. Diese sind grundsätzlich nicht umlagefähig (§ 1 Abs. 2 BetrKV).',
  },
  {
    group: 'non_allocatable_insurance',
    label: 'Nicht umlagefähige Versicherung',
    terms: [
      'rechtsschutz',
      'mietausfall',
      'hausratversicherung',
      'umweltschadenversicherung',
      'bauherrenhaftpflicht',
    ],
    message:
      'Diese Versicherungsart ist in der Regel nicht auf Mieter umlagefähig (nach § 2 Nr. 13 BetrKV nur Sach- und Haftpflichtversicherungen für das Gebäude).',
  },
  {
    group: 'cable_tv',
    label: 'TV-Kabelgebühren (TKG-Novelle)',
    terms: [
      'kabelanschluss',
      'kabel-tv',
      'kabel tv',
      'tv-kabel',
      'breitbandkabel',
      'vodafone kabel',
      'pyur',
    ],
    message:
      'Hinweis zur TKG-Novelle: Seit 01.07.2024 sind laufende TV-Kabelgebühren grundsätzlich nicht mehr umlagefähig (Ausnahme u. a. Glasfaser-Bereitstellungsentgelt).',
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForKeywordSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ');
}

function matchesTerm(normalizedText: string, term: string): boolean {
  const escaped = escapeRegExp(term.toLowerCase());
  // Erlaubt Treffer innerhalb deutscher Komposita (z. B. "Heizungsreparatur", "Ersatzteilkosten"),
  // verhindert aber kurze Fehlmatches bei Begriffen mit Leerzeichen oder Bindestrich.
  if (term.includes(' ') || term.includes('-')) {
    return new RegExp(`(?:^|[^a-zäöüß0-9])${escaped}(?:$|[^a-zäöüß0-9])`, 'i').test(
      normalizedText
    );
  }
  return normalizedText.includes(term.toLowerCase());
}

export function detectAllocatabilityFlags(text: string): AllocatabilityKeywordHit[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const normalized = normalizeForKeywordSearch(trimmed);
  const hits: AllocatabilityKeywordHit[] = [];

  for (const rule of ALLOCATABILITY_KEYWORD_RULES) {
    const matchedTerms = Array.from(
      new Set(rule.terms.filter((term) => matchesTerm(normalized, term)))
    );
    if (matchedTerms.length > 0) {
      hits.push({
        group: rule.group,
        label: rule.label,
        matchedTerms,
        message: rule.message,
      });
    }
  }

  return hits;
}

export function evaluateAllocatabilityPlausibility(
  input: AllocatabilityPlausibilityInput
): AllocatabilityWarning[] {
  const warnings: AllocatabilityWarning[] = [];

  const formText = [input.title, input.notes, input.vendorName ?? ''].join(' ');
  const formFlags = detectAllocatabilityFlags(formText);
  const docFlags = input.documentFlags ?? [];

  const mergedByGroup = new Map<
    AllocatabilityFlagGroup,
    { hit: AllocatabilityKeywordHit; sources: Set<'form' | 'document'> }
  >();

  for (const hit of formFlags) {
    mergedByGroup.set(hit.group, {
      hit: { ...hit, matchedTerms: [...hit.matchedTerms] },
      sources: new Set(['form']),
    });
  }

  for (const hit of docFlags) {
    const existing = mergedByGroup.get(hit.group);
    if (existing) {
      existing.hit.matchedTerms = Array.from(
        new Set([...existing.hit.matchedTerms, ...hit.matchedTerms])
      );
      existing.sources.add('document');
    } else {
      mergedByGroup.set(hit.group, {
        hit: { ...hit, matchedTerms: [...hit.matchedTerms] },
        sources: new Set(['document']),
      });
    }
  }

  // 1. Schlüsselwort-Warnungen bei aktiver Umlagefähigkeit
  if (input.isAllocatable) {
    let cableWarningAdded = false;

    for (const [group, entry] of mergedByGroup) {
      const sourceLabel =
        entry.sources.has('document') && entry.sources.has('form')
          ? 'im Formular und im Beleg'
          : entry.sources.has('document')
            ? 'im Belegtext'
            : 'in Bezeichnung/Notizen';
      const termsText = entry.hit.matchedTerms.join(', ');

      if (group === 'cable_tv') {
        cableWarningAdded = true;
        warnings.push({
          id: `keyword_${group}`,
          severity: 'warning',
          title: entry.hit.label,
          message: `Erkannt ${sourceLabel}: ${termsText}. ${entry.hit.message}`,
          suggestedAllocatable: false,
        });
      } else if (group === 'repair_maintenance') {
        const categorySuffix =
          input.category?.isAllocatable !== false
            ? ' Prüfen Sie ggf., ob auch die Kostenart umgestellt werden sollte (z. B. auf „Instandhaltung & Reparaturen“).'
            : '';
        warnings.push({
          id: `keyword_${group}`,
          severity: 'warning',
          title: entry.hit.label,
          message: `Erkannt ${sourceLabel}: ${termsText}. ${entry.hit.message}${categorySuffix}`,
          suggestedAllocatable: false,
          suggestedCategoryCode: 'instandhaltung',
        });
      } else if (group === 'administration') {
        const categorySuffix =
          input.category?.isAllocatable !== false
            ? ' Prüfen Sie ggf., ob auch die Kostenart umgestellt werden sollte (z. B. auf „Verwaltungskosten“).'
            : '';
        warnings.push({
          id: `keyword_${group}`,
          severity: 'warning',
          title: entry.hit.label,
          message: `Erkannt ${sourceLabel}: ${termsText}. ${entry.hit.message}${categorySuffix}`,
          suggestedAllocatable: false,
          suggestedCategoryCode: 'verwaltung',
        });
      } else {
        warnings.push({
          id: `keyword_${group}`,
          severity: 'warning',
          title: entry.hit.label,
          message: `Erkannt ${sourceLabel}: ${termsText}. ${entry.hit.message}`,
          suggestedAllocatable: false,
        });
      }
    }

    if (!cableWarningAdded && input.category?.code === 'antenne_kabel') {
      warnings.push({
        id: 'category_cable_tv',
        severity: 'warning',
        title: 'TV-Kabelgebühren (TKG-Novelle)',
        message:
          'Seit 01.07.2024 sind laufende TV-Kabelgebühren grundsätzlich nicht mehr auf Mieter umlagefähig. Prüfen Sie, ob es sich tatsächlich um eine zulässige Ausnahme (z. B. Glasfaser-Bereitstellungsentgelt) handelt.',
      });
    }
  }

  // 2. Abweichung vom Standard der gewählten Kostenart
  if (input.category && input.isAllocatable !== input.category.isAllocatable) {
    if (input.isAllocatable && !input.category.isAllocatable) {
      warnings.push({
        id: 'category_mismatch_allocatable',
        severity: 'warning',
        title: 'Abweichung von der Kostenart',
        message: `Die Kostenart „${input.category.name}“ ist standardmäßig nicht umlagefähig. Bitte prüfen Sie diese Einstellung und begründen Sie eine Ausnahme ggf. im Notizfeld. Handelt es sich tatsächlich um laufende Betriebskosten, wählen Sie bitte eine passende Kostenart nach § 2 BetrKV.`,
        suggestedAllocatable: false,
      });
    } else {
      const suggestedCategoryCode = mergedByGroup.has('repair_maintenance')
        ? 'instandhaltung'
        : mergedByGroup.has('administration')
          ? 'verwaltung'
          : undefined;
      warnings.push({
        id: 'category_mismatch_non_allocatable',
        severity: 'info',
        title: 'Abweichung vom Standard der Kostenart',
        message: `Die Kostenart „${input.category.name}“ ist standardmäßig umlagefähig, diese Ausgabe wurde jedoch als nicht umlagefähig markiert (z. B. sinnvoll bei einer Einmalreparatur oder einem Vermieteranteil). Falls die Kostenart nicht passt (z. B. nach fehlerhafter Beleg-Erkennung), sollten Sie auch die Kostenart umstellen (z. B. auf „Instandhaltung & Reparaturen“ oder „Verwaltungskosten“), damit die Zuordnung in der Steuer-Auswertung (Anlage V) stimmt.`,
        suggestedCategoryCode,
      });
    }
  }

  // 3. Einzelne Einheit gewählt + umlagefähig
  if (input.isAllocatable && input.unitId !== null && input.unitId !== '') {
    warnings.push({
      id: 'single_unit_allocatable',
      severity: 'info',
      title: 'Einzelwohnungsbezogene umlagefähige Ausgabe',
      message:
        'Diese Ausgabe ist einer einzelnen Einheit zugeordnet. Nur echte Direktkosten (z. B. wohnungsbezogene Messkosten) sind umlagefähig – typische Wohnungsreparaturen sind Instandhaltung und nicht umlagefähig.',
    });
  }

  // 4. Sonstige Betriebskosten (§ 2 Nr. 17 BetrKV)
  if (input.isAllocatable && input.category?.code === 'sonstige_betrk') {
    warnings.push({
      id: 'sonstige_betrk_lease',
      severity: 'info',
      title: 'Mietvertrags-Prüfung (§ 2 Nr. 17 BetrKV)',
      message:
        'Sonstige Betriebskosten dürfen nur umgelegt werden, wenn die konkrete Kostenart im Mietvertrag ausdrücklich vereinbart wurde.',
    });
  }

  return warnings;
}

export function evaluateAllocatabilityCheck(
  answers: AllocatabilityCheckAnswers,
  category?: { code: string; name: string; isAllocatable: boolean } | null
): AllocatabilityCheckResult | null {
  const buildResult = (
    base: Omit<AllocatabilityCheckResult, 'categoryHint'>
  ): AllocatabilityCheckResult => {
    let categoryHint: string | undefined;

    if (base.recommendation === 'non_allocatable' && category?.isAllocatable === true) {
      categoryHint = `Die aktuell gewählte Kostenart „${category.name}“ ist standardmäßig umlagefähig. Prüfen Sie, ob Sie auch die Kostenart ändern sollten (z. B. auf „Instandhaltung & Reparaturen“ oder „Verwaltungskosten“), damit Nebenkostenabrechnung und Anlage V korrekt bleiben.`;
    } else if (base.recommendation === 'allocatable' && category && !category.isAllocatable) {
      categoryHint = `Die aktuell gewählte Kostenart „${category.name}“ ist standardmäßig nicht umlagefähig. Prüfen Sie, ob eine passende Betriebskostenart nach § 2 BetrKV gewählt werden sollte.`;
    } else if (base.recommendation === 'split' && category?.isAllocatable === true) {
      categoryHint =
        'Erfassen Sie den nicht umlagefähigen Anteil am besten unter einer passenden nicht umlagefähigen Kostenart (z. B. „Instandhaltung & Reparaturen“ oder „Verwaltungskosten“), damit auch die Anlage V stimmt.';
    }

    return categoryHint ? { ...base, categoryHint } : base;
  };

  // Sofortige Ausschlussgründe
  if (answers.isAdminOrFinance === 'yes') {
    return buildResult({
      recommendation: 'non_allocatable',
      headline: 'Empfehlung: Nicht umlagefähig',
      explanation:
        'Verwaltungs-, Bank-, Finanzierungs-, Rechts- und Steuerberatungskosten sind nach § 1 Abs. 2 BetrKV grundsätzlich nicht auf Mieter umlagefähig.',
      suggestedAllocatable: false,
      suggestedCategoryCode: 'verwaltung',
    });
  }

  if (answers.isMaintenanceOrRepair === 'yes') {
    return buildResult({
      recommendation: 'non_allocatable',
      headline: 'Empfehlung: Nicht umlagefähig',
      explanation:
        'Kosten für Reparaturen, Störungsbeseitigung, Ersatzteile oder Neuanschaffungen gelten als Instandhaltung und sind nicht umlagefähig.',
      suggestedAllocatable: false,
      suggestedCategoryCode: 'instandhaltung',
    });
  }

  if (answers.isRecurring === 'no') {
    return buildResult({
      recommendation: 'non_allocatable',
      headline: 'Empfehlung: Nicht umlagefähig',
      explanation:
        'Einmalige Ausgaben (z. B. Reparatur, Erneuerung, Erstanschaffung) erfüllen nicht das Kriterium laufend entstehender Betriebskosten nach § 1 BetrKV.',
      suggestedAllocatable: false,
      suggestedCategoryCode: 'instandhaltung',
    });
  }

  if (answers.isInLeaseContract === 'no') {
    return buildResult({
      recommendation: 'non_allocatable',
      headline: 'Empfehlung: Nicht umlagefähig',
      explanation:
        'Ohne wirksame Vereinbarung im Mietvertrag dürfen Kosten (insbesondere sonstige Betriebskosten nach § 2 Nr. 17 BetrKV) nicht auf die Mieter umgelegt werden.',
      suggestedAllocatable: false,
    });
  }

  // Gemischte Rechnungen
  if (
    (answers.isRecurring === 'mixed' || answers.isMaintenanceOrRepair === 'mixed') &&
    answers.isRecurring !== null &&
    answers.isMaintenanceOrRepair !== null &&
    answers.isAdminOrFinance !== null
  ) {
    return buildResult({
      recommendation: 'split',
      headline: 'Empfehlung: Rechnung aufteilen',
      explanation:
        'Die Rechnung enthält sowohl umlagefähige als auch nicht umlagefähige Anteile (z. B. Wartung + Reparatur oder Hauswart + Instandhaltung). Bitte erfassen Sie zwei getrennte Buchungen zum selben Beleg.',
      suggestedAllocatable: false,
    });
  }

  // Alle 4 Fragen beantwortet
  if (
    answers.isRecurring === null ||
    answers.isMaintenanceOrRepair === null ||
    answers.isAdminOrFinance === null ||
    answers.isInLeaseContract === null
  ) {
    return null;
  }

  if (answers.isInLeaseContract === 'unsure') {
    return buildResult({
      recommendation: 'allocatable',
      headline: 'Vorläufig umlagefähig – Mietvertrag prüfen',
      explanation:
        'Die Kostenart selbst wirkt umlagefähig. Prüfen Sie jedoch vor der Nebenkostenabrechnung unbedingt, ob diese Kostenart im Mietvertrag (insbesondere bei § 2 Nr. 17 BetrKV) ausdrücklich vereinbart ist.',
      suggestedAllocatable: true,
    });
  }

  return buildResult({
    recommendation: 'allocatable',
    headline: 'Empfehlung: Umlagefähig',
    explanation:
      'Die Ausgabe ist laufend, keine Instandhaltung oder Verwaltungskosten und laut Ihrer Angabe im Mietvertrag vereinbart – sie darf in die Nebenkostenabrechnung einfließen.',
    suggestedAllocatable: true,
  });
}
