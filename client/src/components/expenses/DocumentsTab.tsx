import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Download,
  Eye,
  FolderOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORY_LABELS,
  formatDateDe,
  formatFileSize,
  todayIsoDate,
  type DocumentCategory,
  type DocumentDetail,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { DocumentCategoryBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';
import {
  extractImageCaptureDate,
  isPreviewableMimeType,
  readFileAsBase64,
} from '../../lib/fileUpload';

export function DocumentsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const autoOpenedFromQueryRef = useRef(false);
  const documentDateTouchedRef = useRef(false);
  const filePickSeqRef = useRef(0);

  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [unitFilter, setUnitFilter] = useState<string>('');
  const [ticketFilter, setTicketFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentDetail | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentDetail | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentDetail | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('invoice');
  const [documentDate, setDocumentDate] = useState(todayIsoDate());
  const [autoDetectedCaptureDate, setAutoDetectedCaptureDate] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [expenseId, setExpenseId] = useState('');
  const [leaseId, setLeaseId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [maintenanceTicketId, setMaintenanceTicketId] = useState('');
  const [notes, setNotes] = useState('');

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ['documents', { categoryFilter, unitFilter, ticketFilter, search }],
    queryFn: () =>
      api.listDocuments({
        category: (categoryFilter as DocumentCategory) || undefined,
        unitId: unitFilter ? Number(unitFilter) : undefined,
        maintenanceTicketId: ticketFilter ? Number(ticketFilter) : undefined,
        search: search.trim() || undefined,
      }),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: expensesData } = useQuery({
    queryKey: ['expenses', { year: 'all' }],
    queryFn: () => api.listExpenses({ year: 'all' }),
  });
  const expenses = expensesData?.expenses ?? [];

  const { data: leases = [] } = useQuery({
    queryKey: ['leases'],
    queryFn: () => api.listLeases(),
  });

  const { data: tenants = [] } = useQuery({
    queryKey: ['tenants'],
    queryFn: () => api.listTenants(),
  });

  const { data: maintenanceTickets = [] } = useQuery({
    queryKey: ['maintenance-tickets'],
    queryFn: () => api.listMaintenanceTickets(),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['documents'] });
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
  };

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Bitte eine Datei auswählen.');
      const contentBase64 = await readFileAsBase64(selectedFile);
      return api.uploadDocument({
        title: title.trim() || selectedFile.name,
        category,
        fileName: selectedFile.name,
        mimeType: selectedFile.type || 'application/octet-stream',
        contentBase64,
        documentDate: documentDate || null,
        unitId: unitId ? Number(unitId) : null,
        expenseId: expenseId ? Number(expenseId) : null,
        leaseId: leaseId ? Number(leaseId) : null,
        tenantId: tenantId ? Number(tenantId) : null,
        maintenanceTicketId: maintenanceTicketId ? Number(maintenanceTicketId) : null,
        notes: notes.trim() || null,
      });
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess('Dokument hochgeladen.');
      setUploadOpen(false);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Upload fehlgeschlagen.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editingDoc) throw new Error('Dokument fehlt.');
      return api.updateDocument(editingDoc.id, {
        title: title.trim(),
        category,
        documentDate: documentDate || null,
        unitId: unitId ? Number(unitId) : null,
        expenseId: expenseId ? Number(expenseId) : null,
        leaseId: leaseId ? Number(leaseId) : null,
        tenantId: tenantId ? Number(tenantId) : null,
        maintenanceTicketId: maintenanceTicketId ? Number(maintenanceTicketId) : null,
        notes: notes.trim() || null,
      });
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess('Dokument aktualisiert.');
      setEditingDoc(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteDocument(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Dokument gelöscht.');
      setDeleteTarget(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openUploadModal = (overrides?: {
    category?: DocumentCategory;
    leaseId?: string;
    unitId?: string;
    maintenanceTicketId?: string;
  }) => {
    documentDateTouchedRef.current = false;
    setAutoDetectedCaptureDate(false);
    setEditingDoc(null);
    setSelectedFile(null);
    setTitle('');
    setCategory(overrides?.category ?? 'invoice');
    setDocumentDate(todayIsoDate());
    setUnitId(overrides?.unitId ?? '');
    setExpenseId('');
    setLeaseId(overrides?.leaseId ?? '');
    setTenantId('');
    setMaintenanceTicketId(overrides?.maintenanceTicketId ?? '');
    setNotes('');
    setUploadOpen(true);
  };

  useEffect(() => {
    if (autoOpenedFromQueryRef.current) return;
    const rawCat = searchParams.get('uploadCategory') as DocumentCategory | null;
    if (!rawCat || !(rawCat in DOCUMENT_CATEGORY_LABELS)) return;
    autoOpenedFromQueryRef.current = true;
    openUploadModal({
      category: rawCat,
      leaseId: searchParams.get('leaseId') ?? '',
      unitId: searchParams.get('unitId') ?? '',
      maintenanceTicketId: searchParams.get('maintenanceTicketId') ?? '',
    });
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('uploadCategory');
    nextParams.delete('leaseId');
    nextParams.delete('unitId');
    nextParams.delete('maintenanceTicketId');
    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const openEditModal = (doc: DocumentDetail) => {
    documentDateTouchedRef.current = false;
    setAutoDetectedCaptureDate(false);
    setEditingDoc(doc);
    setTitle(doc.title);
    setCategory(doc.category);
    setDocumentDate(doc.documentDate ?? '');
    setUnitId(doc.unitId ? String(doc.unitId) : '');
    setExpenseId(doc.expenseId ? String(doc.expenseId) : '');
    setLeaseId(doc.leaseId ? String(doc.leaseId) : '');
    setTenantId(doc.tenantId ? String(doc.tenantId) : '');
    setMaintenanceTicketId(doc.maintenanceTicketId ? String(doc.maintenanceTicketId) : '');
    setNotes(doc.notes ?? '');
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (editingDoc) {
      updateMutation.mutate();
    } else {
      uploadMutation.mutate();
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Kategorien</option>
            {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Einheiten</option>
            {units.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.code} · {u.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Nach Reparatur-Ticket filtern"
            value={ticketFilter}
            onChange={(e) => setTicketFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">Alle Tickets</option>
            {maintenanceTickets.map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.unitCode ? `${t.unitCode} · ` : ''}
                {t.title}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Suche nach Titel, Dateiname..."
              className="w-60 rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => openUploadModal()}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Dokument hochladen
        </button>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : documents.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-6 w-6" />}
          title="Keine Dokumente vorhanden"
          description="Laden Sie Rechnungen, Mietverträge, Übergabeprotokolle oder Bescheide sicher in Ihre lokale Belegablage hoch."
          action={
            <button
              type="button"
              onClick={() => openUploadModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Erstes Dokument hochladen
            </button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Dokument</th>
                <th className="px-4 py-3">Kategorie</th>
                <th className="px-4 py-3">Zuordnung</th>
                <th className="px-4 py-3">Datum</th>
                <th className="px-4 py-3 text-right">Größe</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {documents.map((doc) => {
                const canPreview = isPreviewableMimeType(doc.mimeType);
                return (
                  <tr key={doc.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{doc.title}</div>
                      <div className="mt-0.5 text-xs text-slate-500">{doc.originalFilename}</div>
                    </td>
                    <td className="px-4 py-3">
                      <DocumentCategoryBadge category={doc.category} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div className="flex flex-wrap gap-1.5">
                        {doc.unitCode && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                            {doc.unitCode}
                          </span>
                        )}
                        {doc.expenseTitle && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
                            Ausgabe: {doc.expenseTitle}
                          </span>
                        )}
                        {doc.leaseLabel && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">
                            {doc.leaseLabel}
                          </span>
                        )}
                        {doc.tenantName && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                            {doc.tenantName}
                          </span>
                        )}
                        {doc.maintenanceTicketTitle && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                            Ticket: {doc.maintenanceTicketTitle}
                          </span>
                        )}
                        {!doc.unitCode &&
                          !doc.expenseTitle &&
                          !doc.leaseLabel &&
                          !doc.tenantName &&
                          !doc.maintenanceTicketTitle && (
                            <span className="text-slate-400">Allgemein</span>
                          )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {formatDateDe(doc.documentDate)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600">
                      {formatFileSize(doc.fileSizeBytes)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canPreview && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-emerald-700"
                            title="Vorschau"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        )}
                        <a
                          href={api.getDocumentFileUrl(doc.id, true)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Herunterladen"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => openEditModal(doc)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Metadaten bearbeiten"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          title="Löschen"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Upload / Edit Modal */}
      <Modal
        open={uploadOpen || Boolean(editingDoc)}
        onClose={() => {
          setUploadOpen(false);
          setEditingDoc(null);
        }}
        title={editingDoc ? 'Dokument bearbeiten' : 'Dokument hochladen'}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          {!editingDoc && (
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Datei auswählen (max. 15 MB) *
              </label>
              <input
                type="file"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  const seq = ++filePickSeqRef.current;
                  setSelectedFile(f);
                  setAutoDetectedCaptureDate(false);
                  if (f && !title) {
                    setTitle(f.name.replace(/\.[^.]+$/, ''));
                  }
                  if (f) {
                    void extractImageCaptureDate(f).then((detected) => {
                      if (
                        seq === filePickSeqRef.current &&
                        detected &&
                        !documentDateTouchedRef.current
                      ) {
                        setDocumentDate(detected);
                        setAutoDetectedCaptureDate(true);
                      }
                    });
                  }
                }}
                className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Titel *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Kategorie *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(DOCUMENT_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              {(category === 'energy_certificate' ||
                category === 'house_rules' ||
                category === 'guide') && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Tipp: Ohne Zuordnung zu einer einzelnen Einheit oder einem Vertrag gilt das
                  Dokument für das gesamte Objekt und wird automatisch in Einzugspaketen
                  berücksichtigt.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Dokumentdatum</label>
              <input
                type="date"
                value={documentDate}
                onChange={(e) => {
                  documentDateTouchedRef.current = true;
                  setAutoDetectedCaptureDate(false);
                  setDocumentDate(e.target.value);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              {autoDetectedCaptureDate && (
                <p className="mt-1 text-[11px] text-emerald-700">
                  Aufnahmedatum automatisch aus dem Bild übernommen.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Einheit (optional)</label>
              <select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keine —</option>
                {units.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.code} · {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Ausgabe (optional)</label>
              <select
                value={expenseId}
                onChange={(e) => setExpenseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keine —</option>
                {expenses.map((exp) => (
                  <option key={exp.id} value={String(exp.id)}>
                    {formatDateDe(exp.paymentDate)} · {exp.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Mietvertrag (optional)
              </label>
              <select
                value={leaseId}
                onChange={(e) => setLeaseId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keiner —</option>
                {leases.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.unitCode} · {l.tenants.map((t) => t.fullName).join(', ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Mieter (optional)</label>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keiner —</option>
                {tenants.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="doc-maintenance-ticket"
                className="block text-xs font-medium text-slate-700"
              >
                Reparatur-Ticket (optional)
              </label>
              <select
                id="doc-maintenance-ticket"
                name="maintenanceTicketId"
                value={maintenanceTicketId}
                onChange={(e) => setMaintenanceTicketId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keines —</option>
                {maintenanceTickets.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.unitCode ? `${t.unitCode} · ` : ''}
                    {t.title} ({formatDateDe(t.reportedDate)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notizen</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                setUploadOpen(false);
                setEditingDoc(null);
              }}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={uploadMutation.isPending || updateMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {uploadMutation.isPending || updateMutation.isPending ? 'Speichern...' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.title} (${previewDoc.originalFilename})` : 'Vorschau'}
        subtitle={
          previewDoc?.documentDate
            ? `${
                previewDoc.mimeType.toLowerCase().startsWith('image/')
                  ? 'Aufgenommen am'
                  : 'Datum:'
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
                <Download className="h-4 w-4" />
                Herunterladen
              </a>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Dokument löschen"
        message={`Möchten Sie "${deleteTarget?.title ?? ''}" endgültig löschen? Die Datei wird ebenfalls vom Datenträger entfernt.`}
        confirmLabel="Löschen"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
