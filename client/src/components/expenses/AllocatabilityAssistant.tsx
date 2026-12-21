import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Info,
  RotateCcw,
  Split,
  XCircle,
} from 'lucide-react';
import {
  evaluateAllocatabilityCheck,
  evaluateAllocatabilityPlausibility,
  getCostCategoryGuidance,
  type AllocatabilityCheckAnswers,
  type AllocatabilityKeywordHit,
  type CostCategory,
} from '@hausverwaltung/shared';

interface CategoryGuidanceCardProps {
  category: CostCategory | null;
}

export function CategoryGuidanceCard({ category }: CategoryGuidanceCardProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [category?.id]);

  if (!category) return null;

  const guidance = getCostCategoryGuidance(category.code);

  if (!guidance) {
    return (
      <div className="mt-2 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        <p>
          Standard-Einstellung dieser Kostenart:{' '}
          <span className="font-medium">
            {category.isAllocatable ? 'umlagefähig' : 'nicht umlagefähig'}
          </span>
          {category.betrkvParagraph ? ` (${category.betrkvParagraph})` : ''}.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <p className="leading-relaxed">{guidance.summary}</p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100/70"
        >
          <span>Beispiele &amp; Stolperfallen</span>
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2 border-t border-slate-200/80 pt-2.5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="rounded-md border border-emerald-200/80 bg-emerald-50/60 p-2">
              <p className="font-semibold text-emerald-900">Typisch umlagefähig</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-emerald-900/90">
                {guidance.allocatableExamples.map((ex) => (
                  <li key={ex}>{ex}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-rose-200/70 bg-rose-50/50 p-2">
              <p className="font-semibold text-rose-900">Nicht umlagefähig</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-rose-900/90">
                {guidance.nonAllocatableExamples.map((ex) => (
                  <li key={ex}>{ex}</li>
                ))}
              </ul>
            </div>
          </div>

          {guidance.pitfall && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <p>
                <span className="font-semibold">Stolperfalle: </span>
                {guidance.pitfall}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const EMPTY_ANSWERS: AllocatabilityCheckAnswers = {
  isRecurring: null,
  isMaintenanceOrRepair: null,
  isAdminOrFinance: null,
  isInLeaseContract: null,
};

interface ChoiceButtonProps {
  selected: boolean;
  label: string;
  onClick: () => void;
}

function ChoiceButton({ selected, label, onClick }: ChoiceButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
        selected
          ? 'border-emerald-700 bg-emerald-700 text-white'
          : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-500 hover:bg-emerald-50'
      }`}
    >
      {label}
    </button>
  );
}

function formatShortCategoryName(name: string): string {
  return name.replace(/\s*\(nicht umlagefähig\)\s*/i, '').trim();
}

interface AllocatabilityCheckPanelProps {
  isAllocatable: boolean;
  category: CostCategory | null;
  categories: CostCategory[];
  unitId: string;
  title: string;
  notes: string;
  vendorName: string;
  documentFlags?: AllocatabilityKeywordHit[];
  resetKey: string | number;
  onApplyAllocatable: (value: boolean) => void;
  onApplyCategory: (categoryId: string, isAllocatable?: boolean) => void;
}

export function AllocatabilityCheckPanel({
  isAllocatable,
  category,
  categories,
  unitId,
  title,
  notes,
  vendorName,
  documentFlags,
  resetKey,
  onApplyAllocatable,
  onApplyCategory,
}: AllocatabilityCheckPanelProps) {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [answers, setAnswers] = useState<AllocatabilityCheckAnswers>(EMPTY_ANSWERS);

  useEffect(() => {
    setAssistantOpen(false);
    setAnswers(EMPTY_ANSWERS);
  }, [resetKey]);

  const warnings = evaluateAllocatabilityPlausibility({
    isAllocatable,
    category: category
      ? {
          code: category.code,
          name: category.name,
          isAllocatable: category.isAllocatable,
          betrkvParagraph: category.betrkvParagraph,
        }
      : null,
    unitId: unitId || null,
    title,
    notes,
    vendorName,
    documentFlags,
  });

  const checkResult = evaluateAllocatabilityCheck(
    answers,
    category
      ? {
          code: category.code,
          name: category.name,
          isAllocatable: category.isAllocatable,
        }
      : null
  );
  const checkSuggestedCategory =
    checkResult?.suggestedCategoryCode
      ? categories.find(
          (c) => c.code === checkResult.suggestedCategoryCode && c.id !== category?.id
        ) ?? null
      : null;
  const hasAnyAnswer =
    answers.isRecurring !== null ||
    answers.isMaintenanceOrRepair !== null ||
    answers.isAdminOrFinance !== null ||
    answers.isInLeaseContract !== null;

  return (
    <div className="space-y-2.5 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            id="exp-allocatable"
            type="checkbox"
            checked={isAllocatable}
            onChange={(e) => onApplyAllocatable(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-700"
          />
          <label htmlFor="exp-allocatable" className="text-sm font-medium text-slate-700">
            Umlagefähig auf Mieter (§ 2 BetrKV)
          </label>
        </div>

        <button
          type="button"
          onClick={() => setAssistantOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span>Unsicher? Umlagefähigkeits-Check</span>
          {assistantOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Automatische Plausibilitätswarnungen */}
      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w) => {
            const isWarn = w.severity === 'warning';
            const canApplySuggestion =
              w.suggestedAllocatable !== undefined && w.suggestedAllocatable !== isAllocatable;
            const suggestedCategory = w.suggestedCategoryCode
              ? categories.find(
                  (c) => c.code === w.suggestedCategoryCode && c.id !== category?.id
                ) ?? null
              : null;

            return (
              <div
                key={w.id}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  isWarn
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
                }`}
              >
                {isWarn ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold">{w.title}</p>
                  <p className="leading-relaxed">{w.message}</p>
                  {(canApplySuggestion || suggestedCategory) && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {canApplySuggestion && (
                        <button
                          type="button"
                          onClick={() => onApplyAllocatable(w.suggestedAllocatable!)}
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            isWarn
                              ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                              : 'border-sky-300 bg-white text-sky-900 hover:bg-sky-100'
                          }`}
                        >
                          {w.suggestedAllocatable
                            ? 'Auf „Umlagefähig“ umstellen'
                            : 'Auf „Nicht umlagefähig“ umstellen'}
                        </button>
                      )}
                      {suggestedCategory && (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyCategory(
                              String(suggestedCategory.id),
                              suggestedCategory.isAllocatable
                            )
                          }
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            isWarn
                              ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                              : 'border-sky-300 bg-white text-sky-900 hover:bg-sky-100'
                          }`}
                        >
                          Kostenart auf „{formatShortCategoryName(suggestedCategory.name)}“ umstellen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Interaktiver 4-Fragen-Assistent */}
      {assistantOpen && (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="font-semibold text-emerald-950">
                Umlagefähigkeits-Check (4 kurze Fragen)
              </h4>
              <p className="text-[11px] text-emerald-900/80">
                Hilft bei Grenzfällen wie Wartung vs. Reparatur, gemischten Rechnungen oder § 2 Nr. 17 BetrKV.
              </p>
            </div>
            {hasAnyAnswer && (
              <button
                type="button"
                onClick={() => setAnswers(EMPTY_ANSWERS)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <RotateCcw className="h-3 w-3" />
                Zurücksetzen
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1">
              <p className="font-medium text-slate-800">
                1. Entstehen die Kosten laufend regelmäßig (z. B. monatlich/jährlich)?
              </p>
              <div className="flex flex-wrap gap-1.5">
                <ChoiceButton
                  selected={answers.isRecurring === 'yes'}
                  label="Ja, laufend"
                  onClick={() => setAnswers((prev) => ({ ...prev, isRecurring: 'yes' }))}
                />
                <ChoiceButton
                  selected={answers.isRecurring === 'mixed'}
                  label="Teilweise / gemischt"
                  onClick={() => setAnswers((prev) => ({ ...prev, isRecurring: 'mixed' }))}
                />
                <ChoiceButton
                  selected={answers.isRecurring === 'no'}
                  label="Nein, einmalig"
                  onClick={() => setAnswers((prev) => ({ ...prev, isRecurring: 'no' }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <p className="font-medium text-slate-800">
                2. Dient die Rechnung einer Reparatur, Störungsbeseitigung oder Ersatzteilbeschaffung?
              </p>
              <div className="flex flex-wrap gap-1.5">
                <ChoiceButton
                  selected={answers.isMaintenanceOrRepair === 'no'}
                  label="Nein, nur Betrieb / Wartung"
                  onClick={() => setAnswers((prev) => ({ ...prev, isMaintenanceOrRepair: 'no' }))}
                />
                <ChoiceButton
                  selected={answers.isMaintenanceOrRepair === 'mixed'}
                  label="Gemischt (z. B. Wartung + Reparatur)"
                  onClick={() => setAnswers((prev) => ({ ...prev, isMaintenanceOrRepair: 'mixed' }))}
                />
                <ChoiceButton
                  selected={answers.isMaintenanceOrRepair === 'yes'}
                  label="Ja, Reparatur / Instandhaltung"
                  onClick={() => setAnswers((prev) => ({ ...prev, isMaintenanceOrRepair: 'yes' }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <p className="font-medium text-slate-800">
                3. Betrifft es Verwaltung, Bankgebühren, Zinsen, Rechtsschutz oder Steuerberatung?
              </p>
              <div className="flex flex-wrap gap-1.5">
                <ChoiceButton
                  selected={answers.isAdminOrFinance === 'no'}
                  label="Nein"
                  onClick={() => setAnswers((prev) => ({ ...prev, isAdminOrFinance: 'no' }))}
                />
                <ChoiceButton
                  selected={answers.isAdminOrFinance === 'yes'}
                  label="Ja"
                  onClick={() => setAnswers((prev) => ({ ...prev, isAdminOrFinance: 'yes' }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <p className="font-medium text-slate-800">
                4. Ist diese Kostenart im Mietvertrag als umlagefähig vereinbart?
                {category?.code === 'sonstige_betrk' && (
                  <span className="ml-1 font-semibold text-amber-800">
                    (bei § 2 Nr. 17 zwingend ausdrücklich!)
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <ChoiceButton
                  selected={answers.isInLeaseContract === 'yes'}
                  label="Ja"
                  onClick={() => setAnswers((prev) => ({ ...prev, isInLeaseContract: 'yes' }))}
                />
                <ChoiceButton
                  selected={answers.isInLeaseContract === 'unsure'}
                  label="Unsicher"
                  onClick={() => setAnswers((prev) => ({ ...prev, isInLeaseContract: 'unsure' }))}
                />
                <ChoiceButton
                  selected={answers.isInLeaseContract === 'no'}
                  label="Nein"
                  onClick={() => setAnswers((prev) => ({ ...prev, isInLeaseContract: 'no' }))}
                />
              </div>
            </div>
          </div>

          {checkResult && (
            <div
              className={`rounded-lg border p-3 ${
                checkResult.recommendation === 'allocatable'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : checkResult.recommendation === 'split'
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-rose-300 bg-rose-50 text-rose-950'
              }`}
            >
              <div className="flex items-start gap-2">
                {checkResult.recommendation === 'allocatable' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : checkResult.recommendation === 'split' ? (
                  <Split className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-semibold">{checkResult.headline}</p>
                  <p className="leading-relaxed">{checkResult.explanation}</p>
                  {checkResult.categoryHint && (
                    <div className="flex items-start gap-1.5 rounded-md border border-slate-200 bg-white/70 px-2.5 py-1.5 text-[11px]">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                      <p className="leading-relaxed">
                        <span className="font-semibold">Hinweis zur Kostenart: </span>
                        {checkResult.categoryHint}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {checkResult.suggestedAllocatable !== null && (
                      <button
                        type="button"
                        onClick={() => onApplyAllocatable(checkResult.suggestedAllocatable!)}
                        className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium text-white ${
                          checkResult.recommendation === 'allocatable'
                            ? 'bg-emerald-700 hover:bg-emerald-800'
                            : checkResult.recommendation === 'split'
                              ? 'bg-amber-700 hover:bg-amber-800'
                              : 'bg-rose-700 hover:bg-rose-800'
                        }`}
                      >
                        {checkResult.recommendation === 'split'
                          ? 'Auf „Nicht umlagefähig“ setzen'
                          : 'Empfehlung übernehmen'}
                      </button>
                    )}
                    {checkSuggestedCategory && checkResult.recommendation !== 'split' && (
                      <button
                        type="button"
                        onClick={() =>
                          onApplyCategory(
                            String(checkSuggestedCategory.id),
                            checkResult.suggestedAllocatable ?? checkSuggestedCategory.isAllocatable
                          )
                        }
                        className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Empfehlung &amp; Kostenart „
                        {formatShortCategoryName(checkSuggestedCategory.name)}“ übernehmen
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
