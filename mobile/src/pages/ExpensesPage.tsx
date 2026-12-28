import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  formatCents,
  formatDateDe,
  parseEuroToCents,
  type CostCategory,
  type ExpenseDetail,
  type UnitWithCurrentLease,
} from '@hausverwaltung/shared';
import {
  Camera,
  CheckCircle2,
  Clock,
  FileUp,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isNetworkOrServerError, mobileApi } from '../lib/api';
import { capturePhoto, pickDocumentFile, type PickedMediaFile } from '../lib/media';
import { CACHE_CHANGED_EVENT, enqueueItem, getCache, setCache } from '../lib/offlineDb';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ExpensesPage() {
  const {
    isOnline,
    queueItems,
    pendingSharedFile,
    consumePendingSharedFile,
    showToast,
    refreshQueue,
  } = useApp();

  const [costCategories, setCostCategories] = useState<CostCategory[]>([]);
  const [units, setUnits] = useState<UnitWithCurrentLease[]>([]);
  const [recentExpenses, setRecentExpenses] = useState<ExpenseDetail[]>([]);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [costCategoryId, setCostCategoryId] = useState<string>('');
  const [unitId, setUnitId] = useState<string>('');
  const [vendorName, setVendorName] = useState('');
  const [isAllocatable, setIsAllocatable] = useState(true);
  const [notes, setNotes] = useState('');
  const [attachment, setAttachment] = useState<PickedMediaFile | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractBanner, setExtractBanner] = useState<{ kind: 'success' | 'info'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadFromCache = async () => {
    const [catCache, unitCache, expCache] = await Promise.all([
      getCache('costCategories'),
      getCache('units'),
      getCache('expenses'),
    ]);
    if (catCache?.value) {
      const activeCats = catCache.value.filter((c) => c.isActive);
      setCostCategories(activeCats);
      if (!costCategoryId && activeCats.length > 0) {
        setCostCategoryId(String(activeCats[0].id));
      }
    }
    if (unitCache?.value) {
      setUnits(unitCache.value);
    }
    if (expCache?.value?.expenses) {
      setRecentExpenses(expCache.value.expenses.slice(0, 15));
    }
  };

  useEffect(() => {
    void loadFromCache();
    window.addEventListener(CACHE_CHANGED_EVENT, loadFromCache);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadFromCache);
  }, []);

  const runExtraction = async (file: PickedMediaFile) => {
    setExtractBanner(null);
    if (file.mimeType.startsWith('image/')) {
      setExtractBanner({
        kind: 'info',
        text: 'Foto angehängt. Hinweis: Bei abfotografierten Papierbelegen erfolgt keine automatische Texterkennung – bitte Betrag und Titel kurz ergänzen.',
      });
      return;
    }

    if (!isOnline) {
      setExtractBanner({
        kind: 'info',
        text: 'Offline: Die Datei wird angehängt. Automatische Beleg-Erkennung ist nur mit Server-Verbindung verfügbar.',
      });
      return;
    }

    setExtracting(true);
    try {
      const result = await mobileApi.extractExpenseFromDocument({
        fileName: file.fileName,
        mimeType: file.mimeType,
        contentBase64: file.contentBase64,
      });

      const s = result.suggestions;
      if (s.title) setTitle(s.title);
      if (typeof s.amountCents === 'number' && s.amountCents > 0) {
        setAmountInput((s.amountCents / 100).toFixed(2).replace('.', ','));
      }
      if (s.paymentDate) setPaymentDate(s.paymentDate);
      else if (s.invoiceDate) setPaymentDate(s.invoiceDate);
      if (s.vendorName) setVendorName(s.vendorName);
      if (s.costCategoryId) setCostCategoryId(String(s.costCategoryId));

      if (result.extractedFields.length > 0) {
        setExtractBanner({
          kind: 'success',
          text: `${result.sourceLabel}: ${result.extractedFields.length} Felder erkannt und vorausgefüllt.`,
        });
      } else {
        setExtractBanner({
          kind: 'info',
          text: result.warnings[0] ?? 'Keine Rechnungsdaten automatisch erkannt.',
        });
      }
    } catch {
      setExtractBanner({
        kind: 'info',
        text: 'Beleg-Erkennung konnte nicht durchgeführt werden. Bitte Felder manuell ausfüllen.',
      });
    } finally {
      setExtracting(false);
    }
  };

  // Eingehende Datei vom Android Teilen-Menü übernehmen
  useEffect(() => {
    if (!pendingSharedFile) return;
    const file = consumePendingSharedFile();
    if (!file) return;
    const picked: PickedMediaFile = {
      fileName: file.fileName,
      mimeType: file.mimeType,
      contentBase64: file.contentBase64,
      previewUrl: file.mimeType.startsWith('image/')
        ? `data:${file.mimeType};base64,${file.contentBase64}`
        : '',
      sizeBytes: Math.floor((file.contentBase64.length * 3) / 4),
    };
    setAttachment(picked);
    void runExtraction(picked);
  }, [pendingSharedFile]);

  const handleCapture = async () => {
    try {
      const picked = await capturePhoto('camera');
      if (!picked) return;
      setAttachment(picked);
      void runExtraction(picked);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Kamera nicht verfügbar.', 'error');
    }
  };

  const handlePickDocument = async () => {
    try {
      const picked = await pickDocumentFile();
      if (!picked) return;
      setAttachment(picked);
      void runExtraction(picked);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Datei konnte nicht geladen werden.', 'error');
    }
  };

  const queuedExpenses = useMemo(
    () => queueItems.filter((q) => q.payload.type === 'expense_with_document'),
    [queueItems]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const amountCents = parseEuroToCents(amountInput);
    if (amountCents === null || amountCents <= 0) {
      setFormError('Bitte geben Sie einen gültigen Betrag größer als 0,00 € ein.');
      return;
    }

    const parsedCategoryId = Number(costCategoryId);
    if (!Number.isInteger(parsedCategoryId) || parsedCategoryId <= 0) {
      setFormError('Bitte wählen Sie eine Kostenart.');
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Bitte geben Sie einen Titel ein.');
      return;
    }

    const expenseInput = {
      costCategoryId: parsedCategoryId,
      unitId: unitId ? Number(unitId) : null,
      title: trimmedTitle,
      vendorName: vendorName.trim() || null,
      amountCents,
      paymentDate,
      servicePeriodStart: paymentDate,
      servicePeriodEnd: paymentDate,
      isAllocatable,
      notes: notes.trim() || null,
    };

    const docAttachment = attachment
      ? {
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          contentBase64: attachment.contentBase64,
          title: trimmedTitle,
          documentDate: paymentDate,
        }
      : undefined;

    setSaving(true);
    try {
      if (isOnline) {
        try {
          const created = await mobileApi.createExpense(expenseInput);
          if (docAttachment) {
            await mobileApi.uploadDocument({
              title: docAttachment.title,
              category: 'invoice',
              fileName: docAttachment.fileName,
              mimeType: docAttachment.mimeType,
              contentBase64: docAttachment.contentBase64,
              documentDate: docAttachment.documentDate,
              expenseId: created.id,
              unitId: expenseInput.unitId ?? undefined,
            });
          }

          const updatedList = [created, ...recentExpenses].slice(0, 15);
          setRecentExpenses(updatedList);
          const expCache = await getCache('expenses');
          if (expCache?.value) {
            await setCache('expenses', {
              ...expCache.value,
              expenses: [created, ...expCache.value.expenses],
            });
          }

          showToast(`Ausgabe „${trimmedTitle}“ (${formatCents(amountCents)}) gespeichert.`, 'success');
          setTitle('');
          setAmountInput('');
          setVendorName('');
          setNotes('');
          setAttachment(null);
          setExtractBanner(null);
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            setFormError(err instanceof Error ? err.message : 'Ausgabe konnte nicht gespeichert werden.');
            return;
          }
        }
      }

      await enqueueItem(`Ausgabe: ${trimmedTitle} (${formatCents(amountCents)})`, {
        type: 'expense_with_document',
        expense: expenseInput,
        attachment: docAttachment,
      });
      await refreshQueue();
      showToast('Offline gespeichert – wird automatisch synchronisiert.', 'info');
      setTitle('');
      setAmountInput('');
      setVendorName('');
      setNotes('');
      setAttachment(null);
      setExtractBanner(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => void handleCapture()}
          className="flex min-h-[60px] items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900 active:scale-[0.98]"
        >
          <Camera className="h-5 w-5" />
          <span>Beleg fotografieren</span>
        </button>
        <button
          type="button"
          onClick={() => void handlePickDocument()}
          className="flex min-h-[60px] items-center justify-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-3 text-sm font-semibold text-sky-900 active:scale-[0.98]"
        >
          <FileUp className="h-5 w-5" />
          <span>PDF / XML wählen</span>
        </button>
      </div>

      {extracting && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
          <Sparkles className="h-4 w-4 animate-pulse shrink-0" />
          <span>Beleg wird automatisch ausgelesen…</span>
        </div>
      )}

      {extractBanner && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            extractBanner.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {extractBanner.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{extractBanner.text}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        {attachment && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span className="truncate font-medium text-slate-800">
              Anhang: {attachment.fileName}
            </span>
            <button
              type="button"
              onClick={() => {
                setAttachment(null);
                setExtractBanner(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Entfernen
            </button>
          </div>
        )}

        <div>
          <label
            htmlFor="exp-title"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Titel / Zweck
          </label>
          <input
            id="exp-title"
            type="text"
            required
            placeholder="z. B. Heizungswartung"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="exp-amount"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Betrag (€)
            </label>
            <input
              id="exp-amount"
              type="text"
              inputMode="decimal"
              required
              placeholder="0,00"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"
            />
          </div>
          <div>
            <label
              htmlFor="exp-date"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Zahlungsdatum
            </label>
            <input
              id="exp-date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="exp-category"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Kostenart
          </label>
          <select
            id="exp-category"
            value={costCategoryId}
            onChange={(e) => setCostCategoryId(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            {costCategories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="exp-unit"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Zuordnung
            </label>
            <select
              id="exp-unit"
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
            >
              <option value="">Gesamthaus</option>
              {units.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.code} · {u.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="exp-vendor"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Empfänger (optional)
            </label>
            <input
              id="exp-vendor"
              type="text"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            />
          </div>
        </div>

        <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={isAllocatable}
            onChange={(e) => setIsAllocatable(e.target.checked)}
            className="h-4.5 w-4.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span>Umlagefähig auf Mieter (§ 2 BetrKV)</span>
        </label>

        {formError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {formError}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="min-h-[48px] w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white transition hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60"
        >
          {saving
            ? 'Wird gespeichert…'
            : isOnline
              ? 'Ausgabe speichern'
              : 'Offline in Warteschlange speichern'}
        </button>
      </form>

      {(queuedExpenses.length > 0 || recentExpenses.length > 0) && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Letzte Ausgaben
          </h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {queuedExpenses.map((q) => (
              <div key={q.id} className="flex items-center justify-between gap-3 bg-amber-50/60 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {q.payload.type === 'expense_with_document' ? q.payload.expense.title : q.label}
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                    <Clock className="h-3 w-3" />
                    Wartet auf Sync
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-slate-900">
                  {q.payload.type === 'expense_with_document'
                    ? formatCents(q.payload.expense.amountCents)
                    : ''}
                </span>
              </div>
            ))}
            {recentExpenses.map((exp) => (
              <div key={exp.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {exp.title}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {formatDateDe(exp.paymentDate)} · {exp.costCategoryName}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-slate-900">
                  {formatCents(exp.amountCents)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
