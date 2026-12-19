import { describe, expect, it } from 'vitest';
import {
  COST_CATEGORY_GUIDANCE,
  detectAllocatabilityFlags,
  evaluateAllocatabilityCheck,
  evaluateAllocatabilityPlausibility,
  getCostCategoryGuidance,
} from '../src/allocatability.js';

const EXPECTED_CATEGORY_CODES = [
  'grundsteuer',
  'wasserversorgung',
  'entwaesserung',
  'heizkosten',
  'warmwasser',
  'verbundene_heizung_ww',
  'aufzug',
  'strassenreinigung_muell',
  'gebaeudereinigung',
  'gartenpflege',
  'beleuchtung',
  'schornsteinreinigung',
  'versicherungen',
  'hauswart',
  'antenne_kabel',
  'waeschepflege',
  'sonstige_betrk',
  'instandhaltung',
  'verwaltung',
  'kontofuehrung',
  'schuldzinsen',
  'rechts_steuer',
];

describe('allocatability helpers', () => {
  it('provides guidance for all 22 default cost category codes', () => {
    for (const code of EXPECTED_CATEGORY_CODES) {
      const guidance = getCostCategoryGuidance(code);
      expect(guidance, `missing guidance for ${code}`).not.toBeNull();
      expect(COST_CATEGORY_GUIDANCE[code].summary.length).toBeGreaterThan(10);
      expect(COST_CATEGORY_GUIDANCE[code].allocatableExamples.length).toBeGreaterThan(0);
      expect(COST_CATEGORY_GUIDANCE[code].nonAllocatableExamples.length).toBeGreaterThan(0);
    }
    expect(getCostCategoryGuidance('unbekannt')).toBeNull();
    expect(getCostCategoryGuidance(null)).toBeNull();
  });

  it('detects critical keywords without false positives on regular maintenance', () => {
    expect(detectAllocatabilityFlags('Jährliche Heizungswartung und Messung')).toEqual([]);

    const repairHits = detectAllocatabilityFlags(
      'Heizungsreparatur mit Notdienst und Ersatzteilkosten'
    );
    expect(repairHits.map((h) => h.group)).toEqual(['repair_maintenance']);
    expect(repairHits[0].matchedTerms).toContain('reparatur');
    expect(repairHits[0].matchedTerms).toContain('notdienst');
    expect(repairHits[0].matchedTerms).toContain('ersatzteil');

    const adminHits = detectAllocatabilityFlags('Rechnung Hausverwaltungsgebühr und Kontoführung');
    expect(adminHits.map((h) => h.group)).toEqual(['administration']);

    // Recipient address containing "Hausverwaltung" must not trigger a false positive
    expect(
      detectAllocatabilityFlags('An: Hausverwaltung Mustermann GmbH\nTrinkwasserversorgung 2026')
    ).toEqual([]);

    expect(detectAllocatabilityFlags('Verwalterhonorar 2026').map((h) => h.group)).toEqual([
      'administration',
    ]);
    expect(detectAllocatabilityFlags('WEG-Verwaltung Abrechnung').map((h) => h.group)).toEqual([
      'administration',
    ]);

    const insuranceHits = detectAllocatabilityFlags('Rechtsschutz- und Mietausfallversicherung');
    expect(insuranceHits.map((h) => h.group)).toEqual(['non_allocatable_insurance']);

    const cableHits = detectAllocatabilityFlags('Vodafone Kabel TV-Sammelvertrag');
    expect(cableHits.map((h) => h.group)).toEqual(['cable_tv']);
  });

  it('evaluates plausibility warnings across keywords, document flags, category and unit', () => {
    const repairFromDoc = detectAllocatabilityFlags('Austausch defektes Ventil');
    const warnings = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'heizkosten',
        name: 'Heizkosten (Messdienstleister)',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 4 BetrKV',
      },
      unitId: 3,
      title: 'Heizung Service',
      notes: '',
      vendorName: 'Müller Heizung',
      documentFlags: repairFromDoc,
    });

    expect(warnings.some((w) => w.id === 'keyword_repair_maintenance' && w.severity === 'warning')).toBe(
      true
    );
    expect(warnings.some((w) => w.id === 'single_unit_allocatable' && w.severity === 'info')).toBe(
      true
    );

    const mismatch = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'instandhaltung',
        name: 'Instandhaltung & Reparaturen',
        isAllocatable: false,
        betrkvParagraph: null,
      },
      unitId: null,
      title: 'Dacharbeiten',
      notes: '',
    });
    expect(mismatch.some((w) => w.id === 'category_mismatch_allocatable')).toBe(true);

    const sonstige = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'sonstige_betrk',
        name: 'Sonstige Betriebskosten',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 17 BetrKV',
      },
      unitId: null,
      title: 'Rauchmelderwartung',
      notes: '',
    });
    expect(sonstige.some((w) => w.id === 'sonstige_betrk_lease')).toBe(true);

    const cable = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'antenne_kabel',
        name: 'Gemeinschaftsantenne / Breitbandkabel / Glasfaser',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 15 BetrKV',
      },
      unitId: null,
      title: 'TV Versorgung',
      notes: '',
    });
    expect(cable.some((w) => w.id === 'category_cable_tv')).toBe(true);
  });

  it('evaluates interactive 4-question allocatability check', () => {
    // Sofortiger Ausschluss bei Verwaltung
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: null,
        isMaintenanceOrRepair: null,
        isAdminOrFinance: 'yes',
        isInLeaseContract: null,
      })?.recommendation
    ).toBe('non_allocatable');

    // Sofortiger Ausschluss bei Reparatur
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'yes',
        isAdminOrFinance: 'no',
        isInLeaseContract: null,
      })?.recommendation
    ).toBe('non_allocatable');

    // Gemischte Rechnung -> split
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'mixed',
        isAdminOrFinance: 'no',
        isInLeaseContract: null,
      })?.recommendation
    ).toBe('split');

    // Nicht im Mietvertrag (auch bei mixed oder unvollständigen Fragen sofort non_allocatable)
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'no',
        isAdminOrFinance: 'no',
        isInLeaseContract: 'no',
      })?.recommendation
    ).toBe('non_allocatable');

    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'mixed',
        isAdminOrFinance: 'no',
        isInLeaseContract: 'no',
      })?.recommendation
    ).toBe('non_allocatable');

    expect(
      evaluateAllocatabilityCheck({
        isRecurring: null,
        isMaintenanceOrRepair: null,
        isAdminOrFinance: null,
        isInLeaseContract: 'no',
      })?.recommendation
    ).toBe('non_allocatable');

    // Mixed bei noch fehlender Frage 2 -> noch keine voreilige Empfehlung
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'mixed',
        isMaintenanceOrRepair: null,
        isAdminOrFinance: 'no',
        isInLeaseContract: null,
      })
    ).toBeNull();

    // Unsicher -> vorläufig umlagefähig
    const unsure = evaluateAllocatabilityCheck({
      isRecurring: 'yes',
      isMaintenanceOrRepair: 'no',
      isAdminOrFinance: 'no',
      isInLeaseContract: 'unsure',
    });
    expect(unsure?.recommendation).toBe('allocatable');
    expect(unsure?.suggestedAllocatable).toBe(true);
    expect(unsure?.headline).toContain('Mietvertrag prüfen');

    // Alles ja -> umlagefähig
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'no',
        isAdminOrFinance: 'no',
        isInLeaseContract: 'yes',
      })?.recommendation
    ).toBe('allocatable');

    // Unvollständig -> null
    expect(
      evaluateAllocatabilityCheck({
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'no',
        isAdminOrFinance: null,
        isInLeaseContract: null,
      })
    ).toBeNull();
  });

  it('provides category hints and suggestedCategoryCode on mismatches', () => {
    // 4-Fragen-Check: nicht umlagefähig bei eigentlich umlagefähiger Kostenart
    const repairOnCleaning = evaluateAllocatabilityCheck(
      {
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'yes',
        isAdminOrFinance: 'no',
        isInLeaseContract: null,
      },
      {
        code: 'gebaeudereinigung',
        name: 'Gebäudereinigung & Ungezieferbekämpfung',
        isAllocatable: true,
      }
    );
    expect(repairOnCleaning?.suggestedCategoryCode).toBe('instandhaltung');
    expect(repairOnCleaning?.categoryHint).toContain('Anlage V');

    // 4-Fragen-Check: umlagefähig bei eigentlich nicht umlagefähiger Kostenart
    const allocOnMaint = evaluateAllocatabilityCheck(
      {
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'no',
        isAdminOrFinance: 'no',
        isInLeaseContract: 'yes',
      },
      {
        code: 'instandhaltung',
        name: 'Instandhaltung & Reparaturen',
        isAllocatable: false,
      }
    );
    expect(allocOnMaint?.categoryHint).toContain('§ 2 BetrKV');

    // 4-Fragen-Check: split bei umlagefähiger Kostenart
    const splitOnAlloc = evaluateAllocatabilityCheck(
      {
        isRecurring: 'yes',
        isMaintenanceOrRepair: 'mixed',
        isAdminOrFinance: 'no',
        isInLeaseContract: null,
      },
      {
        code: 'hauswart',
        name: 'Hauswart',
        isAllocatable: true,
      }
    );
    expect(splitOnAlloc?.recommendation).toBe('split');
    expect(splitOnAlloc?.categoryHint).toContain('Anlage V');

    // Plausibilitätswarnung: Reparatur & Verwaltung liefern suggestedCategoryCode
    const repairWarning = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'gebaeudereinigung',
        name: 'Gebäudereinigung & Ungezieferbekämpfung',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 9 BetrKV',
      },
      unitId: null,
      title: 'Rohrreinigung Reparatur',
      notes: '',
    });
    expect(
      repairWarning.find((w) => w.id === 'keyword_repair_maintenance')?.suggestedCategoryCode
    ).toBe('instandhaltung');

    const adminWarning = evaluateAllocatabilityPlausibility({
      isAllocatable: true,
      category: {
        code: 'gebaeudereinigung',
        name: 'Gebäudereinigung & Ungezieferbekämpfung',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 9 BetrKV',
      },
      unitId: null,
      title: 'Verwaltergebühr Q1',
      notes: '',
    });
    expect(
      adminWarning.find((w) => w.id === 'keyword_administration')?.suggestedCategoryCode
    ).toBe('verwaltung');

    // Plausibilitätswarnung: manuell nicht umlagefähig bei umlagefähiger Kostenart
    const mismatchNonAlloc = evaluateAllocatabilityPlausibility({
      isAllocatable: false,
      category: {
        code: 'gebaeudereinigung',
        name: 'Gebäudereinigung & Ungezieferbekämpfung',
        isAllocatable: true,
        betrkvParagraph: '§ 2 Nr. 9 BetrKV',
      },
      unitId: null,
      title: 'Rohrreinigung Reparatur',
      notes: '',
    });
    const mismatchEntry = mismatchNonAlloc.find((w) => w.id === 'category_mismatch_non_allocatable');
    expect(mismatchEntry?.message).toContain('Anlage V');
    expect(mismatchEntry?.suggestedCategoryCode).toBe('instandhaltung');
  });
});
