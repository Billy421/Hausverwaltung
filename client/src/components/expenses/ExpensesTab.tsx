import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ALLOCATION_KEY_LABELS,
  formatCents,
  formatDateDe,
  todayIsoDate,
  type AllocationKey,
  type CostCategory,
  type ExpenseDetail,
  type ExpenseDocumentExtractionResult,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { AllocatableBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';
import { isPreviewableMimeType, readFileAsBase64 } from '../../lib/fileUpload';
import { AllocatabilityCheckPanel, CategoryGuidanceCard } from './AllocatabilityAssistant';

interface ExpenseFormState {
  costCategoryId: string;
  unitId: string;
  contactId: string;
  bankTransactionId: string;
  title: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  paymentDate: string;
  servicePeriodStart: string;
  servicePeriodEnd: string;
  amountCents: number;
  isAllocatable: boolean;
  allocationKey: AllocationKey;
  notes: string;
}

function formatCostCategoryOptionLabel(c: CostCategory): string {
  if (c.betrkvParagraph) {
    return `${c.name} (${c.betrkvParagraph})`;
  }
  if (!c.isAllocatable) {
    return /\(nicht umlagefähig\)/i.test(c.name) ? c.name : `${c.name} (nicht umlagefähig)`;
  }
  return c.name;
}

function buildInitialForm(categories: CostCategory[], year: number): ExpenseFormState {
  const firstCat = categories[0];
  const today = todayIsoDate();
  return {
    costCategoryId: firstCat ? String(firstCat.id) : '',
    unitId: '',
    contactId: '',
    bankTransactionId: '',
    title: '',
    vendorName: '',
    invoiceNumber: '',
    invoiceDate: today,
    paymentDate: today,
    servicePeriodStart: `${year}-01-01`,
    servicePeriodEnd: `${year}-12-31`,
    amountCents: 0,
    isAllocatable: firstCat ? firstCat.isAllocatable : true,
    allocationKey: firstCat ? firstCat.defaultAllocationKey : 'area_sqm',
    notes: '',
  };
}

export function ExpensesTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<string>(String(currentYear));
  const [dateBasis, setDateBasis] = useState<'payment' | 'service'>('payment');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [allocatableFilter, setAllocatableFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [modalSessionId, setModalSessionId] = useState(0);
  const [editingExpense, setEditingExpense] = useState<ExpenseDetail | null>(null);
  const [form, setForm] = useState<ExpenseFormState | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [autoFilledFields, setAutoFilledFields] = useState<Set<keyof ExpenseFormState>>(() => new Set());
  const [extractionState, setExtractionState] = useState<{
    status: 'idle' | 'loading' | 'done' | 'error';
    result: ExpenseDocumentExtractionResult | null;
    error: string | null;
  }>({ status: 'idle', result: null, error: null });
  const extractionSeqRef = useRef(0);
  const touchedFieldsRef = useRef<Set<keyof ExpenseFormState>>(new Set());
  const pendingCreatedExpenseRef = useRef<ExpenseDetail | null>(null);
  const submitInFlightRef = useRef(false);

  const [uploadTargetExpense, setUploadTargetExpense] = useState<ExpenseDetail | null>(null);
  const [quickUploadFile, setQuickUploadFile] = useState<File | null>(null);
  const [quickUploadTitle, setQuickUploadTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ExpenseDetail | null>(null);

  const yearOptions = [currentYear + 1, currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

  const { data: categories = [] } = useQuery({
    queryKey: ['cost-categories', { includeInactive: false }],
    queryFn: () => api.listCostCategories(),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => api.listContacts(),
  });

  const { data: bankTransactions = [] } = useQuery({
    queryKey: ['bank-transactions'],
    queryFn: () => api.listBankTransactions(),
  });

  const linkedBankTxId = editingExpense?.bankTransactionId ?? null;
  const selectableOutgoingBankTx = bankTransactions.filter(
    (tx) =>
      tx.id === linkedBankTxId ||
      (tx.amountCents < 0 && (tx.status === 'unassigned' || tx.status === 'partial'))
  );

  const { data, isLoading } = useQuery({
    queryKey: [
      'expenses',
      { selectedYear, dateBasis, categoryFilter, allocatableFilter, search },
    ],
    queryFn: () =>
      api.listExpenses({
        year: selectedYear === 'all' ? 'all' : Number(selectedYear),
        dateBasis,
        costCategoryId: categoryFilter ? Number(categoryFilter) : undefined,
        allocatable:
          allocatableFilter === 'true'
            ? true
            : allocatableFilter === 'false'
              ? false
              : undefined,
        search: search.trim() || undefined,
      }),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
    queryClient.invalidateQueries({ queryKey: ['documents'] });
    queryClient.invalidateQueries({ queryKey: ['cost-categories'] });
    queryClient.invalidateQueries({ queryKey: ['bank-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const closeModal = () => {
    extractionSeqRef.current += 1;
    pendingCreatedExpenseRef.current = null;
    setModalOpen(false);
    setEditingExpense(null);
    setAttachedFile(null);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      submitInFlightRef.current = true;
      try {
        if (!form) throw new Error('Formular fehlt.');
        if (!form.costCategoryId) throw new Error('Bitte eine Kostenart auswählen.');
        if (!form.title.trim()) throw new Error('Bitte eine Bezeichnung angeben.');
        if (!form.amountCents || form.amountCents <= 0) {
          throw new Error('Bitte einen Betrag größer als 0,00 € angeben.');
        }

        const contentBase64 = attachedFile ? await readFileAsBase64(attachedFile) : null;

        const payload = {
          costCategoryId: Number(form.costCategoryId),
          unitId: form.unitId ? Number(form.unitId) : null,
          contactId: form.contactId ? Number(form.contactId) : null,
          bankTransactionId: form.bankTransactionId ? Number(form.bankTransactionId) : null,
          title: form.title.trim(),
          vendorName: form.vendorName.trim() || null,
          invoiceNumber: form.invoiceNumber.trim() || null,
          invoiceDate: form.invoiceDate || null,
          paymentDate: form.paymentDate,
          servicePeriodStart: form.servicePeriodStart,
          servicePeriodEnd: form.servicePeriodEnd,
          amountCents: form.amountCents,
          isAllocatable: form.isAllocatable,
          allocationKey: form.allocationKey,
          notes: form.notes.trim() || null,
        };

        const existingTarget = editingExpense ?? pendingCreatedExpenseRef.current;
        const saved = existingTarget
          ? await api.updateExpense(existingTarget.id, payload)
          : await api.createExpense(payload);
        const createdNew = !existingTarget;

        if (attachedFile && contentBase64) {
          try {
            await api.uploadDocument({
              title: `${saved.title} (Beleg)`,
              category: 'invoice',
              fileName: attachedFile.name,
              mimeType: attachedFile.type || 'application/octet-stream',
              contentBase64,
              documentDate: saved.invoiceDate ?? saved.paymentDate,
              expenseId: saved.id,
              unitId: saved.unitId,
            });
          } catch (uploadErr) {
            const msg =
              uploadErr instanceof Error ? uploadErr.message : 'Unbekannter Fehler beim Upload.';
            if (createdNew) {
              try {
                await api.deleteExpense(saved.id);
                pendingCreatedExpenseRef.current = null;
              } catch {
                pendingCreatedExpenseRef.current = saved;
                invalidateAll();
                throw new Error(
                  `Ausgabe wurde gespeichert, aber der Beleg-Upload ist fehlgeschlagen (${msg}). Ein erneutes Speichern aktualisiert die Ausgabe ohne Duplikat.`
                );
              }
            }
            invalidateAll();
            throw uploadErr;
          }
        }

        pendingCreatedExpenseRef.current = null;
        return saved;
      } finally {
        submitInFlightRef.current = false;
      }
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess(editingExpense ? 'Ausgabe aktualisiert.' : 'Ausgabe erfasst.');
      closeModal();
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    },
  });

  const quickUploadMutation = useMutation({
    mutationFn: async () => {
      if (!uploadTargetExpense || !quickUploadFile) {
        throw new Error('Bitte eine Datei auswählen.');
      }
      const contentBase64 = await readFileAsBase64(quickUploadFile);
      return api.uploadDocument({
        title: quickUploadTitle.trim() || quickUploadFile.name,
        category: 'invoice',
        fileName: quickUploadFile.name,
        mimeType: quickUploadFile.type || 'application/octet-stream',
        contentBase64,
        documentDate: uploadTargetExpense.invoiceDate ?? uploadTargetExpense.paymentDate,
        expenseId: uploadTargetExpense.id,
        unitId: uploadTargetExpense.unitId,
      });
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess('Beleg hochgeladen und verknüpft.');
      setUploadTargetExpense(null);
      setQuickUploadFile(null);
      setQuickUploadTitle('');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteExpense(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Ausgabe gelöscht.');
      setDeleteTarget(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreateModal = () => {
    extractionSeqRef.current += 1;
    pendingCreatedExpenseRef.current = null;
    touchedFieldsRef.current = new Set();
    setEditingExpense(null);
    setAttachedFile(null);
    setAutoFilledFields(new Set());
    setExtractionState({ status: 'idle', result: null, error: null });
    setForm(buildInitialForm(categories, selectedYear === 'all' ? currentYear : Number(selectedYear)));
    setModalSessionId((prev) => prev + 1);
    setModalOpen(true);
  };

  const openEditModal = (exp: ExpenseDetail) => {
    extractionSeqRef.current += 1;
    pendingCreatedExpenseRef.current = null;
    touchedFieldsRef.current = new Set();
    setEditingExpense(exp);
    setAttachedFile(null);
    setAutoFilledFields(new Set());
    setExtractionState({ status: 'idle', result: null, error: null });
    setForm({
      costCategoryId: String(exp.costCategoryId),
      unitId: exp.unitId ? String(exp.unitId) : '',
      contactId: exp.contactId ? String(exp.contactId) : '',
      bankTransactionId: exp.bankTransactionId ? String(exp.bankTransactionId) : '',
      title: exp.title,
      vendorName: exp.vendorName ?? '',
      invoiceNumber: exp.invoiceNumber ?? '',
      invoiceDate: exp.invoiceDate ?? '',
      paymentDate: exp.paymentDate,
      servicePeriodStart: exp.servicePeriodStart,
      servicePeriodEnd: exp.servicePeriodEnd,
      amountCents: exp.amountCents,
      isAllocatable: exp.isAllocatable,
      allocationKey: exp.allocationKey,
      notes: exp.notes ?? '',
    });
    setModalSessionId((prev) => prev + 1);
    setModalOpen(true);
  };

  const markFieldsTouched = (...fields: Array<keyof ExpenseFormState>) => {
    for (const field of fields) {
      touchedFieldsRef.current.add(field);
    }
  };

  const clearAutoFilledField = (field: keyof ExpenseFormState) => {
    setAutoFilledFields((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  };

  const isAutoFilled = (field: keyof ExpenseFormState) => autoFilledFields.has(field);

  const fieldInputClass = (field: keyof ExpenseFormState) =>
    `mt-1 w-full rounded-lg border px-3 py-2 text-sm ${
      isAutoFilled(field) ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-300'
    }`;

  const renderLabel = (text: string, field: keyof ExpenseFormState) => (
    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
      <span>{text}</span>
      {isAutoFilled(field) && (
        <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-emerald-800">
          Aus Beleg
        </span>
      )}
    </label>
  );

  const updateFormField = <K extends keyof ExpenseFormState>(
    field: K,
    value: ExpenseFormState[K]
  ) => {
    clearAutoFilledField(field);
    markFieldsTouched(field);
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleCategoryChange = (newCategoryId: string) => {
    const cat = categories.find((c) => String(c.id) === newCategoryId);
    clearAutoFilledField('costCategoryId');
    markFieldsTouched('costCategoryId');
    setForm((prev) => {
      if (!prev) return prev;
      if (!editingExpense && cat) {
        return {
          ...prev,
          costCategoryId: newCategoryId,
          isAllocatable: cat.isAllocatable,
          allocationKey: cat.defaultAllocationKey,
        };
      }
      return { ...prev, costCategoryId: newCategoryId };
    });
  };

  const handleApplySuggestedCategory = (categoryId: string, nextAllocatable?: boolean) => {
    const cat = categories.find((c) => String(c.id) === categoryId);
    if (!cat) return;

    clearAutoFilledField('costCategoryId');
    clearAutoFilledField('isAllocatable');
    markFieldsTouched('costCategoryId', 'isAllocatable');
    setForm((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        costCategoryId: categoryId,
        isAllocatable: nextAllocatable ?? cat.isAllocatable,
        allocationKey: touchedFieldsRef.current.has('allocationKey')
          ? prev.allocationKey
          : cat.defaultAllocationKey,
      };
    });
  };

  const handleAttachFileChange = async (file: File | null) => {
    setAttachedFile(file);
    const seq = ++extractionSeqRef.current;

    if (!file) {
      setAutoFilledFields(new Set());
      setExtractionState({ status: 'idle', result: null, error: null });
      return;
    }

    setExtractionState({ status: 'loading', result: null, error: null });

    try {
      const contentBase64 = await readFileAsBase64(file);
      const result = await api.extractExpenseFromDocument({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64,
      });

      if (seq !== extractionSeqRef.current) return;

      const touched = touchedFieldsRef.current;
      const s = result.suggestions;
      const nextAutoFilled = new Set<keyof ExpenseFormState>();

      if (!touched.has('costCategoryId') && s.costCategoryId !== null) {
        const cat = categories.find((c) => c.id === s.costCategoryId);
        if (cat) nextAutoFilled.add('costCategoryId');
      }
      if (!touched.has('title') && s.title) {
        nextAutoFilled.add('title');
      }
      if (!touched.has('amountCents') && s.amountCents !== null && s.amountCents > 0) {
        nextAutoFilled.add('amountCents');
      }
      if (!touched.has('paymentDate') && s.paymentDate) {
        nextAutoFilled.add('paymentDate');
      }
      if (!touched.has('invoiceDate') && s.invoiceDate) {
        nextAutoFilled.add('invoiceDate');
      }
      if (!touched.has('invoiceNumber') && s.invoiceNumber) {
        nextAutoFilled.add('invoiceNumber');
      }
      if (!touched.has('servicePeriodStart') && s.servicePeriodStart) {
        nextAutoFilled.add('servicePeriodStart');
      }
      if (!touched.has('servicePeriodEnd') && s.servicePeriodEnd) {
        nextAutoFilled.add('servicePeriodEnd');
      }
      if (!touched.has('contactId') && s.contactId !== null) {
        nextAutoFilled.add('contactId');
      }
      if (!touched.has('vendorName') && s.vendorName) {
        nextAutoFilled.add('vendorName');
      }
      if (!touched.has('bankTransactionId') && s.bankTransactionId !== null) {
        nextAutoFilled.add('bankTransactionId');
      }

      setForm((prev) => {
        if (!prev) return prev;
        const currentTouched = touchedFieldsRef.current;
        const next: ExpenseFormState = { ...prev };

        if (
          nextAutoFilled.has('costCategoryId') &&
          !currentTouched.has('costCategoryId') &&
          s.costCategoryId !== null
        ) {
          const cat = categories.find((c) => c.id === s.costCategoryId);
          if (cat) {
            next.costCategoryId = String(cat.id);
            if (!currentTouched.has('isAllocatable')) {
              next.isAllocatable = cat.isAllocatable;
            }
            if (!currentTouched.has('allocationKey')) {
              next.allocationKey = cat.defaultAllocationKey;
            }
          }
        }
        if (nextAutoFilled.has('title') && !currentTouched.has('title') && s.title) {
          next.title = s.title;
        }
        if (
          nextAutoFilled.has('amountCents') &&
          !currentTouched.has('amountCents') &&
          s.amountCents !== null &&
          s.amountCents > 0
        ) {
          next.amountCents = s.amountCents;
        }
        if (
          nextAutoFilled.has('paymentDate') &&
          !currentTouched.has('paymentDate') &&
          s.paymentDate
        ) {
          next.paymentDate = s.paymentDate;
        }
        if (
          nextAutoFilled.has('invoiceDate') &&
          !currentTouched.has('invoiceDate') &&
          s.invoiceDate
        ) {
          next.invoiceDate = s.invoiceDate;
        }
        if (
          nextAutoFilled.has('invoiceNumber') &&
          !currentTouched.has('invoiceNumber') &&
          s.invoiceNumber
        ) {
          next.invoiceNumber = s.invoiceNumber;
        }
        if (
          nextAutoFilled.has('servicePeriodStart') &&
          !currentTouched.has('servicePeriodStart') &&
          s.servicePeriodStart
        ) {
          next.servicePeriodStart = s.servicePeriodStart;
        }
        if (
          nextAutoFilled.has('servicePeriodEnd') &&
          !currentTouched.has('servicePeriodEnd') &&
          s.servicePeriodEnd
        ) {
          next.servicePeriodEnd = s.servicePeriodEnd;
        }
        if (
          nextAutoFilled.has('contactId') &&
          !currentTouched.has('contactId') &&
          s.contactId !== null
        ) {
          next.contactId = String(s.contactId);
        }
        if (
          nextAutoFilled.has('vendorName') &&
          !currentTouched.has('vendorName') &&
          s.vendorName
        ) {
          next.vendorName = s.vendorName;
        }
        if (
          nextAutoFilled.has('bankTransactionId') &&
          !currentTouched.has('bankTransactionId') &&
          s.bankTransactionId !== null
        ) {
          next.bankTransactionId = String(s.bankTransactionId);
        }

        return next;
      });

      setAutoFilledFields(nextAutoFilled);
      setExtractionState({ status: 'done', result, error: null });
    } catch (err) {
      if (seq !== extractionSeqRef.current) return;
      setAutoFilledFields(new Set());
      setExtractionState({
        status: 'error',
        result: null,
        error:
          err instanceof Error
            ? err.message
            : 'Beleg konnte nicht analysiert werden. Die Datei bleibt trotzdem angehängt.',
      });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saveMutation.isPending || submitInFlightRef.current) return;
    saveMutation.mutate();
  };

  const summary = data?.summary;
  const expenses = data?.expenses ?? [];
  const selectedCategory = form
    ? categories.find((c) => String(c.id) === form.costCategoryId) ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Gesamtausgaben
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {formatCents(summary?.totalCents ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">{summary?.count ?? 0} Buchungen</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Umlagefähig (§ 2 BetrKV)
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
            {formatCents(summary?.allocatableCents ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Für Nebenkostenabrechnung</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Nicht umlagefähig
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-700">
            {formatCents(summary?.nonAllocatableCents ?? 0)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Instandhaltung / Verwaltung</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Belege hinterlegt
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {summary?.withDocumentCount ?? 0} / {summary?.count ?? 0}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Ausgaben mit Dokument</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="all">Alle Jahre</option>
            {yearOptions.map((y) => (
              <option key={y} value={String(y)}>
                Jahr {y}
              </option>
            ))}
          </select>

          <select
            value={dateBasis}
            onChange={(e) => setDateBasis(e.target.value as 'payment' | 'service')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="payment">Nach Zahlungsdatum</option>
            <option value="service">Nach Leistungszeitraum</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Kostenarten</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={allocatableFilter}
            onChange={(e) => setAllocatableFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle (Umlage)</option>
            <option value="true">Nur umlagefähig</option>
            <option value="false">Nicht umlagefähig</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Suche nach Titel, Lieferant..."
              className="w-56 rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neue Ausgabe
        </button>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : expenses.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="Keine Ausgaben gefunden"
          description="Erfassen Sie Rechnungen und Betriebskosten mit Leistungszeitraum und optionalem Beleg-Upload."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Erste Ausgabe erfassen
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Zahlung</th>
                <th className="px-4 py-3">Bezeichnung & Lieferant</th>
                <th className="px-4 py-3">Kostenart</th>
                <th className="px-4 py-3">Leistungszeitraum</th>
                <th className="px-4 py-3">Belege</th>
                <th className="px-4 py-3 text-right">Betrag</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                    {formatDateDe(exp.paymentDate)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{exp.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      {exp.vendorName && <span>{exp.vendorName}</span>}
                      {exp.invoiceNumber && <span>· Re.-Nr. {exp.invoiceNumber}</span>}
                      {exp.unitCode && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {exp.unitCode}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800">{exp.costCategoryName}</div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <AllocatableBadge isAllocatable={exp.isAllocatable} />
                      <span className="text-xs text-slate-400">
                        {ALLOCATION_KEY_LABELS[exp.allocationKey]}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                    {formatDateDe(exp.servicePeriodStart)} – {formatDateDe(exp.servicePeriodEnd)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {exp.documents.map((doc) => (
                        <a
                          key={doc.id}
                          href={api.getDocumentFileUrl(doc.id, !isPreviewableMimeType(doc.mimeType))}
                          target="_blank"
                          rel="noreferrer"
                          title={doc.originalFilename}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Paperclip className="h-3 w-3 text-emerald-700" />
                          <span className="max-w-[110px] truncate">{doc.originalFilename}</span>
                        </a>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setUploadTargetExpense(exp);
                          setQuickUploadFile(null);
                          setQuickUploadTitle(`${exp.title} (Beleg)`);
                        }}
                        title="Beleg anhängen"
                        className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-xs text-slate-500 hover:border-emerald-600 hover:text-emerald-700"
                      >
                        <Upload className="h-3 w-3" />
                        Beleg
                      </button>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {formatCents(exp.amountCents)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(exp)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        title="Bearbeiten"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(exp)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        title="Löschen"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editingExpense ? 'Ausgabe bearbeiten' : 'Neue Ausgabe erfassen'}
        maxWidthClass="max-w-2xl"
      >
        {form && (
          <form onSubmit={handleSubmit} className="space-y-4">
            {!editingExpense && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <label
                        htmlFor="exp-attach-file"
                        className="block text-xs font-semibold text-emerald-900"
                      >
                        Beleg anhängen &amp; Felder automatisch vorausfüllen (optional, max. 15 MB)
                      </label>
                      <p className="text-[11px] text-emerald-800/80">
                        Unterstützt ZUGFeRD-/Factur-X-PDFs, XRechnungen (XML) und digitale PDF-Rechnungen.
                      </p>
                    </div>
                    <input
                      id="exp-attach-file"
                      type="file"
                      accept=".pdf,.xml,image/*"
                      onChange={(e) => void handleAttachFileChange(e.target.files?.[0] ?? null)}
                      className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-700 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-emerald-800"
                    />

                    {extractionState.status === 'loading' && (
                      <div className="flex items-center gap-2 text-xs text-slate-700">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
                        <span>Beleg wird analysiert…</span>
                      </div>
                    )}

                    {extractionState.status === 'done' &&
                      extractionState.result &&
                      extractionState.result.extractedFields.length > 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-white/80 px-2.5 py-2 text-xs text-emerald-900">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <div>
                            <span className="font-medium">
                              {autoFilledFields.size > 0
                                ? `${autoFilledFields.size} ${autoFilledFields.size === 1 ? 'Feld' : 'Felder'} aus „${extractionState.result.sourceLabel}“ vorausgefüllt (grün markiert)`
                                : `Aus „${extractionState.result.sourceLabel}“ analysiert (alle erkannten Felder bereits angepasst)`}
                            </span>{' '}
                            – bitte Angaben prüfen.
                            {extractionState.result.warnings.length > 0 && (
                              <p className="mt-1 text-amber-800">
                                {extractionState.result.warnings[0]}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                    {extractionState.status === 'done' &&
                      extractionState.result &&
                      extractionState.result.extractedFields.length === 0 && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>
                            {extractionState.result.warnings[0] ??
                              'Es konnten keine Felder automatisch erkannt werden. Bitte manuell ausfüllen.'}
                          </span>
                        </div>
                      )}

                    {extractionState.status === 'error' && extractionState.error && (
                      <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-800">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                        <span>{extractionState.error}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                {renderLabel('Kostenart *', 'costCategoryId')}
                <select
                  value={form.costCategoryId}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className={fieldInputClass('costCategoryId')}
                  required
                >
                  <option value="">Bitte wählen...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {formatCostCategoryOptionLabel(c)}
                    </option>
                  ))}
                </select>
                <CategoryGuidanceCard category={selectedCategory} />
              </div>

              <div className="sm:col-span-2">
                {renderLabel('Bezeichnung *', 'title')}
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => updateFormField('title', e.target.value)}
                  placeholder="z. B. Grundsteuerbescheid 2026"
                  className={fieldInputClass('title')}
                  required
                />
              </div>

              <div>
                {renderLabel('Betrag (€) *', 'amountCents')}
                <div className="mt-1">
                  <EuroInput
                    valueCents={form.amountCents}
                    onChangeCents={(c) => updateFormField('amountCents', c)}
                    className={
                      isAutoFilled('amountCents')
                        ? 'border-emerald-400 bg-emerald-50/40'
                        : undefined
                    }
                  />
                </div>
              </div>

              <div>
                {renderLabel('Zahlungsdatum *', 'paymentDate')}
                <input
                  type="date"
                  value={form.paymentDate}
                  onChange={(e) => updateFormField('paymentDate', e.target.value)}
                  className={fieldInputClass('paymentDate')}
                  required
                />
              </div>

              <div>
                {renderLabel('Leistungszeitraum von *', 'servicePeriodStart')}
                <input
                  type="date"
                  value={form.servicePeriodStart}
                  onChange={(e) => updateFormField('servicePeriodStart', e.target.value)}
                  className={fieldInputClass('servicePeriodStart')}
                  required
                />
              </div>

              <div>
                {renderLabel('Leistungszeitraum bis *', 'servicePeriodEnd')}
                <input
                  type="date"
                  value={form.servicePeriodEnd}
                  onChange={(e) => updateFormField('servicePeriodEnd', e.target.value)}
                  className={fieldInputClass('servicePeriodEnd')}
                  required
                />
              </div>

              <div>
                {renderLabel('Kontakt / Lieferant', 'contactId')}
                <select
                  value={form.contactId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    const contact = contacts.find((c) => String(c.id) === cid);
                    clearAutoFilledField('contactId');
                    markFieldsTouched('contactId');
                    setForm((prev) => {
                      if (!prev) return prev;
                      const fillVendor = !prev.vendorName && Boolean(contact);
                      if (fillVendor) {
                        clearAutoFilledField('vendorName');
                        markFieldsTouched('vendorName');
                      }
                      return {
                        ...prev,
                        contactId: cid,
                        vendorName: fillVendor && contact ? contact.displayName : prev.vendorName,
                      };
                    });
                  }}
                  className={fieldInputClass('contactId')}
                >
                  <option value="">— Kein Kontakt verknüpft —</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                {renderLabel('Lieferant (Freitext)', 'vendorName')}
                <input
                  type="text"
                  value={form.vendorName}
                  onChange={(e) => updateFormField('vendorName', e.target.value)}
                  placeholder="z. B. Stadtwerke Münster"
                  className={fieldInputClass('vendorName')}
                />
              </div>

              <div>
                {renderLabel('Rechnungsnummer', 'invoiceNumber')}
                <input
                  type="text"
                  value={form.invoiceNumber}
                  onChange={(e) => updateFormField('invoiceNumber', e.target.value)}
                  className={fieldInputClass('invoiceNumber')}
                />
              </div>

              <div>
                {renderLabel('Rechnungsdatum', 'invoiceDate')}
                <input
                  type="date"
                  value={form.invoiceDate}
                  onChange={(e) => updateFormField('invoiceDate', e.target.value)}
                  className={fieldInputClass('invoiceDate')}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Zuordnung (Haus / Einheit)
                </label>
                <select
                  value={form.unitId}
                  onChange={(e) => updateFormField('unitId', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Gesamtes Haus (Allgemein)</option>
                  {units.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.code} · {u.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Verteilerschlüssel
                </label>
                <select
                  value={form.allocationKey}
                  onChange={(e) =>
                    updateFormField('allocationKey', e.target.value as AllocationKey)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {Object.entries(ALLOCATION_KEY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {(selectableOutgoingBankTx.length > 0 || Boolean(form.bankTransactionId)) && (
                <div className="sm:col-span-2">
                  {renderLabel('Kontoauszugsumsatz verknüpfen (optional)', 'bankTransactionId')}
                  <select
                    aria-label="Kontoauszugsumsatz verknüpfen (optional)"
                    value={form.bankTransactionId}
                    onChange={(e) => updateFormField('bankTransactionId', e.target.value)}
                    className={fieldInputClass('bankTransactionId')}
                  >
                    <option value="">— Keine Verknüpfung —</option>
                    {form.bankTransactionId &&
                      !selectableOutgoingBankTx.some(
                        (tx) => String(tx.id) === form.bankTransactionId
                      ) && (
                        <option value={form.bankTransactionId}>
                          Verknüpfter Umsatz #{form.bankTransactionId}
                        </option>
                      )}
                    {selectableOutgoingBankTx.map((tx) => (
                      <option key={tx.id} value={String(tx.id)}>
                        {formatDateDe(tx.bookingDate)} · {formatCents(tx.amountCents)} ·{' '}
                        {tx.counterpartyName ?? tx.purpose ?? 'Umsatz'}
                        {tx.id === linkedBankTxId ? ' (aktuell verknüpft)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <AllocatabilityCheckPanel
                isAllocatable={form.isAllocatable}
                category={selectedCategory}
                categories={categories}
                unitId={form.unitId}
                title={form.title}
                notes={form.notes}
                vendorName={form.vendorName}
                documentFlags={extractionState.result?.allocatabilityFlags}
                resetKey={`${editingExpense?.id ?? 'new'}-${modalSessionId}`}
                onApplyAllocatable={(val) => updateFormField('isAllocatable', val)}
                onApplyCategory={handleApplySuggestedCategory}
              />

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Notizen</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => updateFormField('notes', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {saveMutation.isPending ? 'Speichern...' : 'Speichern'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Quick Upload Receipt Modal */}
      <Modal
        open={Boolean(uploadTargetExpense)}
        onClose={() => setUploadTargetExpense(null)}
        title="Beleg an Ausgabe anhängen"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (quickUploadMutation.isPending) return;
            quickUploadMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700">Dokumenttitel</label>
            <input
              type="text"
              value={quickUploadTitle}
              onChange={(e) => setQuickUploadTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Datei (PDF, Bild, max. 15 MB) *
            </label>
            <input
              type="file"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setQuickUploadFile(file);
                if (file && !quickUploadTitle) {
                  setQuickUploadTitle(file.name);
                }
              }}
              className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadTargetExpense(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={quickUploadMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {quickUploadMutation.isPending ? 'Wird hochgeladen...' : 'Hochladen'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Ausgabe löschen"
        message={`Möchten Sie die Ausgabe "${deleteTarget?.title ?? ''}" wirklich löschen? Verknüpfte Belege bleiben in der Dokumentenablage erhalten.`}
        confirmLabel="Löschen"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
