import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  ImagePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import {
  MAINTENANCE_CATEGORY_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  formatCents,
  formatDateDe,
  formatFileSize,
  todayIsoDate,
  type CreateMaintenanceTicketInput,
  type DocumentDetail,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MaintenanceTicketDetail,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { MaintenancePriorityBadge, MaintenanceStatusBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';
import {
  extractImageCaptureDate,
  isPreviewableMimeType,
  MAX_DOCUMENT_BYTES,
  readFileAsBase64,
} from '../../lib/fileUpload';

const CATEGORIES = Object.keys(MAINTENANCE_CATEGORY_LABELS) as MaintenanceCategory[];
const PRIORITIES = Object.keys(MAINTENANCE_PRIORITY_LABELS) as MaintenancePriority[];
const STATUSES = Object.keys(MAINTENANCE_STATUS_LABELS) as MaintenanceStatus[];

function isImageMimeType(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

function buildDocumentTitle(fileName: string, fallbackTitle: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || fallbackTitle;
}

interface PendingTicketFile {
  id: string;
  file: File;
  previewUrl: string | null;
  captureDate: string | null;
}

function revokePreviewUrl(url: string | null): void {
  if (url && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

interface TicketFormState {
  title: string;
  description: string;
  category: MaintenanceCategory;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  unitId: string;
  tenantId: string;
  contactId: string;
  expenseId: string;
  reportedDate: string;
  scheduledDate: string;
  dueDate: string;
  completedDate: string;
  estimatedCostCents: number | null;
  actualCostCents: number | null;
  notes: string;
}

function makeEmptyForm(defaultContactId = ''): TicketFormState {
  return {
    title: '',
    description: '',
    category: 'repair',
    priority: 'normal',
    status: 'open',
    unitId: '',
    tenantId: '',
    contactId: defaultContactId,
    expenseId: '',
    reportedDate: todayIsoDate(),
    scheduledDate: '',
    dueDate: '',
    completedDate: '',
    estimatedCostCents: null,
    actualCostCents: null,
    notes: '',
  };
}

export function TicketsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialContactId = searchParams.get('contactId') ?? '';
  const shouldOpenNew = searchParams.get('neu') === '1';

  const [statusFilter, setStatusFilter] = useState<MaintenanceStatus | 'open_only' | ''>('open_only');
  const [priorityFilter, setPriorityFilter] = useState<MaintenancePriority | ''>('');
  const [unitFilter, setUnitFilter] = useState<string>('');
  const [contactFilter, setContactFilter] = useState<string>(initialContactId);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MaintenanceTicketDetail | null>(null);
  const [form, setForm] = useState<TicketFormState>(() => makeEmptyForm(initialContactId));
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceTicketDetail | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingTicketFile[]>([]);
  const pendingFilesRef = useRef<PendingTicketFile[]>([]);
  const [uploadingDocs, setUploadingDocs] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentDetail | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<DocumentDetail | null>(null);
  const fileInputId = useId();
  const fileHintId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    pendingFilesRef.current = pendingFiles;
  }, [pendingFiles]);

  useEffect(() => {
    return () => {
      for (const pf of pendingFilesRef.current) {
        revokePreviewUrl(pf.previewUrl);
      }
    };
  }, []);

  const clearPendingFiles = () => {
    for (const pf of pendingFilesRef.current) {
      revokePreviewUrl(pf.previewUrl);
    }
    setPendingFiles([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    setPreviewDoc(null);
    setDeleteDocTarget(null);
    clearPendingFiles();
  };

  useEffect(() => {
    if (shouldOpenNew) {
      setEditing(null);
      setForm(makeEmptyForm(initialContactId));
      setModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('neu');
      setSearchParams(next, { replace: true });
    }
  }, [shouldOpenNew, initialContactId, searchParams, setSearchParams]);

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ['maintenance-tickets'],
    queryFn: () => api.listMaintenanceTickets(),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: tenants = [] } = useQuery({
    queryKey: ['tenants'],
    queryFn: () => api.listTenants(),
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => api.listContacts(),
  });

  const { data: expensesResp } = useQuery({
    queryKey: ['expenses'],
    queryFn: () => api.listExpenses(),
  });
  const expenses = expensesResp?.expenses ?? [];

  const today = todayIsoDate();

  const kpis = useMemo(() => {
    let openCount = 0;
    let inProgressCount = 0;
    let urgentOrOverdueCount = 0;
    let completedCount = 0;
    let totalActualCents = 0;

    for (const t of tickets) {
      const isOpen = t.status === 'open' || t.status === 'in_progress' || t.status === 'waiting';
      if (t.status === 'open') openCount++;
      if (t.status === 'in_progress' || t.status === 'waiting') inProgressCount++;
      if (isOpen && (t.priority === 'urgent' || (t.dueDate !== null && t.dueDate < today))) {
        urgentOrOverdueCount++;
      }
      if (t.status === 'completed') {
        completedCount++;
        totalActualCents += t.actualCostCents ?? 0;
      }
    }
    return { openCount, inProgressCount, urgentOrOverdueCount, completedCount, totalActualCents };
  }, [tickets, today]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter === 'open_only') {
        if (t.status !== 'open' && t.status !== 'in_progress' && t.status !== 'waiting') {
          return false;
        }
      } else if (statusFilter && t.status !== statusFilter) {
        return false;
      }
      if (priorityFilter && t.priority !== priorityFilter) return false;
      if (unitFilter && String(t.unitId ?? '') !== unitFilter) return false;
      if (contactFilter && String(t.contactId ?? '') !== contactFilter) return false;
      if (q) {
        const hay = [
          t.title,
          t.description,
          t.unitCode,
          t.unitName,
          t.contactName,
          t.tenantName,
          t.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, statusFilter, priorityFilter, unitFilter, contactFilter, search]);

  const { data: ticketDocuments = [] } = useQuery({
    queryKey: ['documents', 'maintenanceTicket', editing?.id],
    queryFn: () => api.listDocuments({ maintenanceTicketId: editing!.id }),
    enabled: modalOpen && Boolean(editing),
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: CreateMaintenanceTicketInput) => {
      const wasEditing = Boolean(editing);
      const saved = editing
        ? await api.updateMaintenanceTicket(editing.id, payload)
        : await api.createMaintenanceTicket(payload);

      const queue = [...pendingFiles];
      const failedFiles: PendingTicketFile[] = [];
      let firstError: string | null = null;

      if (queue.length > 0) {
        for (const item of queue) {
          try {
            const contentBase64 = await readFileAsBase64(item.file);
            await api.uploadDocument({
              title: buildDocumentTitle(item.file.name, saved.title),
              category: 'maintenance',
              fileName: item.file.name,
              mimeType: item.file.type || 'application/octet-stream',
              contentBase64,
              documentDate: item.captureDate ?? (saved.reportedDate || todayIsoDate()),
              maintenanceTicketId: saved.id,
              unitId: saved.unitId,
            });
            revokePreviewUrl(item.previewUrl);
          } catch (err) {
            failedFiles.push(item);
            if (!firstError) {
              firstError =
                err instanceof Error ? err.message : 'Upload fehlgeschlagen.';
            }
          }
        }
      }

      return { saved, failedFiles, firstError, wasEditing };
    },
    onSuccess: ({ saved, failedFiles, firstError, wasEditing }) => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-timeline'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      if (failedFiles.length > 0) {
        setEditing(saved);
        setPendingFiles(failedFiles);
        showError(
          `Ticket gespeichert, aber ${failedFiles.length} Datei(en) konnten nicht hochgeladen werden: ${firstError}`
        );
      } else {
        closeModal();
        showSuccess(wasEditing ? 'Ticket aktualisiert.' : 'Reparatur-Ticket angelegt.');
      }
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const handleFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (selected.length === 0) return;

    const validFiles: File[] = [];
    const invalidMessages: string[] = [];

    for (const file of selected) {
      if (file.size === 0) {
        invalidMessages.push(`„${file.name}“ ist leer.`);
      } else if (file.size > MAX_DOCUMENT_BYTES) {
        invalidMessages.push(`„${file.name}“ überschreitet 15 MB.`);
      } else {
        validFiles.push(file);
      }
    }

    if (invalidMessages.length > 0) {
      showError(invalidMessages.join(' '));
    }
    if (validFiles.length === 0) return;

    if (editing) {
      setUploadingDocs(true);
      let uploadedCount = 0;
      const uploadErrors: string[] = [];
      try {
        for (const file of validFiles) {
          try {
            const [contentBase64, captureDate] = await Promise.all([
              readFileAsBase64(file),
              extractImageCaptureDate(file),
            ]);
            await api.uploadDocument({
              title: buildDocumentTitle(file.name, editing.title),
              category: 'maintenance',
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              contentBase64,
              documentDate: captureDate ?? todayIsoDate(),
              maintenanceTicketId: editing.id,
              unitId: form.unitId ? Number(form.unitId) : editing.unitId,
            });
            uploadedCount += 1;
          } catch (err) {
            const msg =
              err instanceof Error ? err.message : 'Upload fehlgeschlagen.';
            uploadErrors.push(`„${file.name}“: ${msg}`);
          }
        }
      } finally {
        setUploadingDocs(false);
        queryClient.invalidateQueries({ queryKey: ['documents'] });
      }

      if (uploadedCount > 0) {
        showSuccess(
          uploadedCount === 1
            ? '1 Datei hochgeladen und verknüpft.'
            : `${uploadedCount} Dateien hochgeladen und verknüpft.`
        );
      }
      if (uploadErrors.length > 0) {
        showError(uploadErrors.join(' '));
      }
    } else {
      const additions: PendingTicketFile[] = await Promise.all(
        validFiles.map(async (file, idx) => ({
          id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl:
            isImageMimeType(file.type) && typeof URL.createObjectURL === 'function'
              ? URL.createObjectURL(file)
              : null,
          captureDate: await extractImageCaptureDate(file),
        }))
      );
      setPendingFiles((prev) => [...prev, ...additions]);
    }
  };

  const removePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        revokePreviewUrl(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: MaintenanceStatus }) =>
      api.updateMaintenanceTicket(id, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-timeline'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      showSuccess('Ticket-Status aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Statuswechsel fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteMaintenanceTicket(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance-tickets'] });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
      queryClient.invalidateQueries({ queryKey: ['calendar-timeline'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      setDeleteTarget(null);
      showSuccess('Reparatur-Ticket gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const deleteDocMutation = useMutation({
    mutationFn: (id: number) => api.deleteDocument(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['documents'] });
      setDeleteDocTarget(null);
      showSuccess('Dokument gelöscht.');
    },
    onError: (err) => {
      setDeleteDocTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreate = () => {
    clearPendingFiles();
    setEditing(null);
    setForm(makeEmptyForm(contactFilter));
    setModalOpen(true);
  };

  const openEdit = (t: MaintenanceTicketDetail) => {
    clearPendingFiles();
    setEditing(t);
    setForm({
      title: t.title,
      description: t.description ?? '',
      category: t.category,
      priority: t.priority,
      status: t.status,
      unitId: t.unitId ? String(t.unitId) : '',
      tenantId: t.tenantId ? String(t.tenantId) : '',
      contactId: t.contactId ? String(t.contactId) : '',
      expenseId: t.expenseId ? String(t.expenseId) : '',
      reportedDate: t.reportedDate,
      scheduledDate: t.scheduledDate ?? '',
      dueDate: t.dueDate ?? '',
      completedDate: t.completedDate ?? '',
      estimatedCostCents: t.estimatedCostCents,
      actualCostCents: t.actualCostCents,
      notes: t.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      title: form.title.trim(),
      description: form.description.trim() || null,
      category: form.category,
      priority: form.priority,
      status: form.status,
      unitId: form.unitId ? Number(form.unitId) : null,
      tenantId: form.tenantId ? Number(form.tenantId) : null,
      contactId: form.contactId ? Number(form.contactId) : null,
      expenseId: form.expenseId ? Number(form.expenseId) : null,
      reportedDate: form.reportedDate,
      scheduledDate: form.scheduledDate || null,
      dueDate: form.dueDate || null,
      completedDate: form.completedDate || null,
      estimatedCostCents: form.estimatedCostCents,
      actualCostCents: form.actualCostCents,
      notes: form.notes.trim() || null,
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Offen</span>
            <Wrench className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{kpis.openCount}</p>
          <p className="mt-0.5 text-xs text-slate-500">Noch nicht begonnen</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>In Bearbeitung / Wartend</span>
            <Clock className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{kpis.inProgressCount}</p>
          <p className="mt-0.5 text-xs text-slate-500">Handwerker beauftragt</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Dringend / Überfällig</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-700">{kpis.urgentOrOverdueCount}</p>
          <p className="mt-0.5 text-xs text-slate-500">Sofortige Aufmerksamkeit</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500">
            <span>Erledigt</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{kpis.completedCount}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Erfasste Kosten: {formatCents(kpis.totalActualCents)}
          </p>
        </div>
      </div>

      {/* Filters & Action */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as MaintenanceStatus | 'open_only' | '')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              <option value="open_only">Alle offenen Tickets</option>
              <option value="">Alle Status</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {MAINTENANCE_STATUS_LABELS[s]}
                </option>
              ))}
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as MaintenancePriority | '')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Alle Prioritäten</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {MAINTENANCE_PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>

            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Alle Einheiten</option>
              {units.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.code} ({u.name})
                </option>
              ))}
            </select>

            <select
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Alle Handwerker / Kontakte</option>
              {contacts.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.displayName}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Neues Ticket
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Suche nach Titel, Beschreibung, Einheit oder Handwerker…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
          />
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={<Wrench className="h-6 w-6" />}
          title="Keine Reparatur-Tickets vorhanden"
          description="Erfassen Sie Mängel, Reparaturen oder Wartungsaufträge und weisen Sie direkt einen Handwerker aus Ihrem Kontaktbuch zu."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Erstes Ticket anlegen
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ticket / Mangel</th>
                  <th className="px-4 py-3">Einheit</th>
                  <th className="px-4 py-3">Handwerker</th>
                  <th className="px-4 py-3">Priorität</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Termine</th>
                  <th className="px-4 py-3 text-right">Kosten</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTickets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Keine Tickets für den aktuellen Filter gefunden.
                    </td>
                  </tr>
                ) : (
                  filteredTickets.map((t) => {
                    const isOverdue =
                      t.dueDate &&
                      t.dueDate < today &&
                      (t.status === 'open' || t.status === 'in_progress' || t.status === 'waiting');

                    return (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{t.title}</div>
                          <div className="text-xs text-slate-500">
                            {MAINTENANCE_CATEGORY_LABELS[t.category]} · Gemeldet am{' '}
                            {formatDateDe(t.reportedDate)}
                          </div>
                          {t.description && (
                            <div className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                              {t.description}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {t.unitCode ? (
                            <div>
                              <span className="font-medium">{t.unitCode}</span>
                              <span className="block text-xs text-slate-500">{t.unitName}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">Haus (Allgemein)</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {t.contactName ? (
                            <div>
                              <div className="font-medium text-slate-800">{t.contactName}</div>
                              {t.contactPhone && (
                                <a
                                  href={`tel:${t.contactPhone}`}
                                  className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
                                >
                                  <Phone className="h-3 w-3" />
                                  {t.contactPhone}
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <MaintenancePriorityBadge priority={t.priority} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="space-y-1">
                            <MaintenanceStatusBadge status={t.status} />
                            <select
                              value={t.status}
                              onChange={(e) =>
                                quickStatusMutation.mutate({
                                  id: t.id,
                                  status: e.target.value as MaintenanceStatus,
                                })
                              }
                              aria-label="Status ändern"
                              className="block rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600 focus:border-emerald-600 focus:outline-none"
                            >
                              {STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {MAINTENANCE_STATUS_LABELS[s]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {t.scheduledDate && (
                            <div className="text-slate-700">
                              Termin: {formatDateDe(t.scheduledDate)}
                            </div>
                          )}
                          {t.dueDate && (
                            <div className={isOverdue ? 'font-semibold text-rose-700' : 'text-slate-500'}>
                              Frist: {formatDateDe(t.dueDate)}
                            </div>
                          )}
                          {t.completedDate && (
                            <div className="text-emerald-700">
                              Erledigt: {formatDateDe(t.completedDate)}
                            </div>
                          )}
                          {!t.scheduledDate && !t.dueDate && !t.completedDate && (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right text-xs tabular-nums">
                          {t.actualCostCents !== null ? (
                            <div className="font-medium text-slate-900">
                              {formatCents(t.actualCostCents)}
                            </div>
                          ) : t.estimatedCostCents !== null ? (
                            <div className="text-slate-500">
                              ca. {formatCents(t.estimatedCostCents)}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              title="Bearbeiten"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(t)}
                              title="Löschen"
                              className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (previewDoc || deleteDocTarget) return;
          closeModal();
        }}
        title={editing ? 'Reparatur-Ticket bearbeiten' : 'Neues Reparatur-Ticket'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Titel *</label>
            <input
              type="text"
              required
              placeholder="z. B. Tropfender Wasserhahn im Bad"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Kategorie</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as MaintenanceCategory })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {MAINTENANCE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Priorität</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as MaintenancePriority })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {MAINTENANCE_PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as MaintenanceStatus })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {MAINTENANCE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Einheit</label>
              <select
                value={form.unitId}
                onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Haus (Allgemein)</option>
                {units.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.code} ({u.name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Handwerker / Kontakt</label>
              <select
                value={form.contactId}
                onChange={(e) => setForm({ ...form, contactId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Kontakt —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.displayName}
                    {c.trade ? ` (${c.trade})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Gemeldet von (Mieter)</label>
              <select
                value={form.tenantId}
                onChange={(e) => setForm({ ...form, tenantId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Mieter —</option>
                {tenants.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.firstName} {t.lastName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">Meldedatum *</label>
              <input
                type="date"
                required
                value={form.reportedDate}
                onChange={(e) => setForm({ ...form, reportedDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Handwerkertermin</label>
              <input
                type="date"
                value={form.scheduledDate}
                onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Frist / Fälligkeit</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Erledigt am</label>
              <input
                type="date"
                value={form.completedDate}
                onChange={(e) => setForm({ ...form, completedDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Geschätzte Kosten</label>
              <EuroInput
                valueCents={form.estimatedCostCents ?? 0}
                onChangeCents={(c: number) =>
                  setForm({ ...form, estimatedCostCents: c > 0 ? c : null })
                }
                placeholder="0,00"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Tatsächliche Kosten</label>
              <EuroInput
                valueCents={form.actualCostCents ?? 0}
                onChangeCents={(c: number) =>
                  setForm({ ...form, actualCostCents: c > 0 ? c : null })
                }
                placeholder="0,00"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Verknüpfte Ausgabe</label>
              <select
                value={form.expenseId}
                onChange={(e) => setForm({ ...form, expenseId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Keine Ausgabe —</option>
                {expenses.map((ex) => (
                  <option key={ex.id} value={String(ex.id)}>
                    {formatDateDe(ex.paymentDate)} · {ex.title} ({formatCents(ex.amountCents)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Beschreibung</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Interne Notizen</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div>
              <label
                htmlFor={fileInputId}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <ImagePlus className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Schadensfotos &amp; Dokumente
                {editing && ticketDocuments.length > 0 ? ` (${ticketDocuments.length})` : ''}
              </label>
              <p id={fileHintId} className="mt-1 text-xs text-slate-500">
                Bilder (JPG, PNG, WebP, GIF) oder PDF, max. 15 MB pro Datei.{' '}
                {editing
                  ? 'Ausgewählte Dateien werden direkt hochgeladen.'
                  : 'Ausgewählte Dateien werden beim Speichern des Tickets hochgeladen.'}
              </p>
              <input
                id={fileInputId}
                ref={fileInputRef}
                name="ticketFiles"
                type="file"
                multiple
                accept="image/*,.pdf"
                aria-describedby={fileHintId}
                disabled={uploadingDocs || saveMutation.isPending}
                onChange={handleFileSelection}
                className="mt-2 block w-full cursor-pointer text-xs text-slate-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-slate-300 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200 disabled:opacity-50"
              />
            </div>

            {uploadingDocs && (
              <p role="status" className="text-xs font-medium text-emerald-700">
                Dateien werden hochgeladen…
              </p>
            )}

            {pendingFiles.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Zum Upload vorgemerkt ({pendingFiles.length})
                </p>
                <ul className="space-y-1.5">
                  {pendingFiles.map((pf) => (
                    <li
                      key={pf.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {pf.previewUrl ? (
                          <img
                            src={pf.previewUrl}
                            alt={pf.file.name}
                            className="h-10 w-10 shrink-0 rounded border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-100 text-slate-500">
                            <FileText className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-800">
                            {pf.file.name}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            {pf.captureDate && (
                              <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                                Aufgenommen am {formatDateDe(pf.captureDate)}
                              </span>
                            )}
                            <span>{formatFileSize(pf.file.size)}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingFile(pf.id)}
                        aria-label={`Vorgemerkte Datei entfernen: ${pf.file.name}`}
                        title="Entfernen"
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {editing &&
              (ticketDocuments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Noch keine Bilder oder Dokumente mit diesem Ticket verknüpft.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {ticketDocuments.map((doc) => {
                    const isImage = isImageMimeType(doc.mimeType);
                    const canPreview = isPreviewableMimeType(doc.mimeType);
                    return (
                      <li
                        key={doc.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {isImage ? (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              aria-label={`Vorschau öffnen: ${doc.title}`}
                              className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                            >
                              <img
                                src={api.getDocumentFileUrl(doc.id, false)}
                                alt={doc.title}
                                className="h-12 w-12 shrink-0 rounded border border-slate-200 object-cover"
                              />
                            </button>
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-100 text-slate-500">
                              <FileText className="h-5 w-5" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-slate-800">
                              {doc.title}
                            </p>
                            {doc.documentDate && (
                              <p
                                className={`mt-0.5 inline-flex items-center gap-1 text-[11px] ${
                                  isImage ? 'font-medium text-slate-600' : 'text-slate-500'
                                }`}
                              >
                                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {isImage
                                  ? `Aufgenommen am ${formatDateDe(doc.documentDate)}`
                                  : `Datum: ${formatDateDe(doc.documentDate)}`}
                              </p>
                            )}
                            <p className="truncate text-[11px] text-slate-500">
                              {doc.originalFilename} · {formatFileSize(doc.fileSizeBytes)}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {canPreview && (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(doc)}
                              aria-label={`Vorschau: ${doc.title}`}
                              title="Vorschau"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-emerald-700"
                            >
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          <a
                            href={api.getDocumentFileUrl(doc.id, true)}
                            aria-label={`Herunterladen: ${doc.title}`}
                            title="Herunterladen"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                          </a>
                          <button
                            type="button"
                            onClick={() => setDeleteDocTarget(doc)}
                            aria-label={`Dokument löschen: ${doc.title}`}
                            title="Löschen"
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ))}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={closeModal}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending || uploadingDocs}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.title} (${previewDoc.originalFilename})` : 'Vorschau'}
        subtitle={
          previewDoc?.documentDate
            ? `${
                isImageMimeType(previewDoc.mimeType) ? 'Aufgenommen am' : 'Datum:'
              } ${formatDateDe(previewDoc.documentDate)}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {previewDoc && (
          <div className="space-y-4">
            {previewDoc.mimeType.toLowerCase() === 'application/pdf' ? (
              <iframe
                src={api.getDocumentFileUrl(previewDoc.id, false)}
                title={previewDoc.title}
                className="h-[70vh] w-full rounded-lg border border-slate-200"
              />
            ) : (
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
                <img
                  src={api.getDocumentFileUrl(previewDoc.id, false)}
                  alt={previewDoc.title}
                  className="max-h-[65vh] max-w-full rounded object-contain"
                />
              </div>
            )}
            <div className="flex justify-end">
              <a
                href={api.getDocumentFileUrl(previewDoc.id, true)}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Herunterladen
              </a>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        onClose={() => setDeleteDocTarget(null)}
        onConfirm={() => deleteDocTarget && deleteDocMutation.mutate(deleteDocTarget.id)}
        title="Dokument löschen"
        message={`Möchten Sie "${deleteDocTarget?.title ?? ''}" endgültig löschen? Die Datei wird ebenfalls vom Datenträger entfernt.`}
        confirmLabel="Löschen"
        isLoading={deleteDocMutation.isPending}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Reparatur-Ticket löschen"
        message={`Möchten Sie das Ticket "${deleteTarget?.title}" wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
