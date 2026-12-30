import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CALENDAR_EVENT_TYPE_LABELS,
  formatDateDe,
  MAINTENANCE_CATEGORY_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
  type CalendarEventType,
  type CalendarTimelineItem,
  type Contact,
  type DocumentDetail,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MaintenanceTicketDetail,
  type UnitWithCurrentLease,
} from '@hausverwaltung/shared';
import {
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  Mail,
  Phone,
  Plus,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { isNetworkOrServerError, mobileApi } from '../lib/api';
import { capturePhoto, type PickedMediaFile } from '../lib/media';
import { CACHE_CHANGED_EVENT, enqueueItem, getCache, setCache } from '../lib/offlineDb';
import { collectPhoneEntries } from '../lib/phones';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const STATUS_BADGE_STYLES: Record<MaintenanceStatus, string> = {
  open: 'border border-amber-200 bg-amber-50 text-amber-800',
  in_progress: 'border border-sky-200 bg-sky-50 text-sky-700',
  waiting: 'border border-violet-200 bg-violet-50 text-violet-700',
  completed: 'border border-emerald-200 bg-emerald-50 text-emerald-700',
  cancelled: 'border border-slate-200 bg-slate-100 text-slate-600',
};

export function TicketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'termine' ? 'termine' : 'reparaturen';
  const [activeTab, setActiveTab] = useState<'reparaturen' | 'termine'>(initialTab);
  const { isOnline, queueItems, showToast, refreshQueue } = useApp();

  const [tickets, setTickets] = useState<MaintenanceTicketDetail[]>([]);
  const [timeline, setTimeline] = useState<CalendarTimelineItem[]>([]);
  const [units, setUnits] = useState<UnitWithCurrentLease[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [statusFilter, setStatusFilter] = useState<'open' | 'in_progress' | 'all'>('open');

  // Neues Ticket Sheet
  const [showNewTicket, setShowNewTicket] = useState(searchParams.get('new') === '1');
  const [tTitle, setTTitle] = useState('');
  const [tUnitId, setTUnitId] = useState('');
  const [tContactId, setTContactId] = useState('');
  const [tCategory, setTCategory] = useState<MaintenanceCategory>('repair');
  const [tPriority, setTPriority] = useState<MaintenancePriority>('normal');
  const [tDescription, setTDescription] = useState('');
  const [tPhotos, setTPhotos] = useState<PickedMediaFile[]>([]);
  const [savingTicket, setSavingTicket] = useState(false);

  // Ticket Detail Sheet
  const [selectedTicket, setSelectedTicket] = useState<MaintenanceTicketDetail | null>(null);
  const [ticketDocs, setTicketDocs] = useState<DocumentDetail[]>([]);
  const [ticketDocUrls, setTicketDocUrls] = useState<Record<number, string>>({});
  const [detailPhotos, setDetailPhotos] = useState<PickedMediaFile[]>([]);
  const [detailSaving, setDetailSaving] = useState(false);

  type PreviewItem =
    | { kind: 'doc'; doc: DocumentDetail; imageUrl: string | null }
    | { kind: 'pending'; source: 'new' | 'detail'; index: number; file: PickedMediaFile };

  const [previewItem, setPreviewItem] = useState<PreviewItem | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<DocumentDetail | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<number | null>(null);

  const revokeIfBlobUrl = (url: string | undefined | null) => {
    if (url?.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  };

  // Neuer Termin Sheet
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [eTitle, setETitle] = useState('');
  const [eDate, setEDate] = useState(todayIso());
  const [eType, setEType] = useState<CalendarEventType>('inspection');
  const [eNotes, setENotes] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);

  const loadFromCache = async () => {
    const [tickCache, calCache, unitCache, contactCache] = await Promise.all([
      getCache('maintenanceTickets'),
      getCache('calendarTimeline'),
      getCache('units'),
      getCache('contacts'),
    ]);
    if (tickCache?.value) setTickets(tickCache.value);
    if (calCache?.value) setTimeline(calCache.value);
    if (unitCache?.value) setUnits(unitCache.value);
    if (contactCache?.value) setContacts(contactCache.value);
  };

  useEffect(() => {
    void loadFromCache();
    window.addEventListener(CACHE_CHANGED_EVENT, loadFromCache);
    return () => window.removeEventListener(CACHE_CHANGED_EVENT, loadFromCache);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setActiveTab('reparaturen');
      setShowNewTicket(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    } else if (searchParams.get('tab') === 'termine') {
      setActiveTab('termine');
    }
  }, [searchParams, setSearchParams]);

  // Fotos eines geöffneten Tickets laden (nur online)
  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    async function loadTicketPhotos() {
      setTicketDocs([]);
      setTicketDocUrls({});
      if (!selectedTicket || !isOnline) return;
      try {
        const docs = await mobileApi.listDocuments({ maintenanceTicketId: selectedTicket.id });
        if (cancelled) return;
        setTicketDocs(docs);
        const urlMap: Record<number, string> = {};
        for (const doc of docs) {
          if (!doc.mimeType.startsWith('image/')) continue;
          try {
            const blobUrl = await mobileApi.fetchDocumentBlobUrl(doc.id);
            if (cancelled) {
              revokeIfBlobUrl(blobUrl);
              return;
            }
            createdUrls.push(blobUrl);
            urlMap[doc.id] = blobUrl;
          } catch {
            // ignore preview failure
          }
        }
        if (!cancelled) setTicketDocUrls(urlMap);
      } catch {
        // ignore offline/error
      }
    }

    void loadTicketPhotos();
    return () => {
      cancelled = true;
      for (const u of createdUrls) revokeIfBlobUrl(u);
    };
  }, [selectedTicket, isOnline]);

  useEffect(() => {
    if (!deleteDocTarget && !previewItem && !selectedTicket) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteDocTarget) {
        setDeleteDocTarget(null);
      } else if (previewItem) {
        setPreviewItem(null);
      } else if (selectedTicket) {
        setSelectedTicket(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteDocTarget, previewItem, selectedTicket]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (statusFilter === 'open') {
        return t.status === 'open' || t.status === 'in_progress' || t.status === 'waiting';
      }
      if (statusFilter === 'in_progress') {
        return t.status === 'in_progress';
      }
      return true;
    });
  }, [tickets, statusFilter]);

  const queuedNewTickets = useMemo(
    () => queueItems.filter((q) => q.payload.type === 'maintenance_ticket_create'),
    [queueItems]
  );

  const openTimeline = useMemo(
    () =>
      timeline
        .filter((item) => item.status === 'open')
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate)),
    [timeline]
  );

  const addPhotoTo = async (
    source: 'camera' | 'gallery',
    setter: React.Dispatch<React.SetStateAction<PickedMediaFile[]>>
  ) => {
    try {
      const picked = await capturePhoto(source);
      if (picked) {
        setter((prev) => [...prev, picked]);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Foto konnte nicht geladen werden.', 'error');
    }
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = tTitle.trim();
    if (!trimmedTitle) return;

    const ticketInput = {
      title: trimmedTitle,
      unitId: tUnitId ? Number(tUnitId) : null,
      contactId: tContactId ? Number(tContactId) : null,
      category: tCategory,
      priority: tPriority,
      status: 'open' as const,
      reportedDate: todayIso(),
      description: tDescription.trim() || null,
    };

    const photosPayload = tPhotos.map((p, idx) => ({
      fileName: p.fileName,
      mimeType: p.mimeType,
      contentBase64: p.contentBase64,
      title: `${trimmedTitle} – Foto ${idx + 1}`,
      documentDate: p.capturedDate ?? ticketInput.reportedDate,
    }));

    setSavingTicket(true);
    try {
      if (isOnline) {
        try {
          const created = await mobileApi.createMaintenanceTicket(ticketInput);
          for (const photo of photosPayload) {
            await mobileApi.uploadDocument({
              title: photo.title,
              category: 'maintenance',
              fileName: photo.fileName,
              mimeType: photo.mimeType,
              contentBase64: photo.contentBase64,
              documentDate: photo.documentDate,
              maintenanceTicketId: created.id,
              unitId: ticketInput.unitId ?? undefined,
            });
          }
          const updated = [created, ...tickets];
          setTickets(updated);
          await setCache('maintenanceTickets', updated);
          showToast('Reparatur-Ticket angelegt.', 'success');
          setShowNewTicket(false);
          setTTitle('');
          setTDescription('');
          setTUnitId('');
          setTContactId('');
          setTPhotos([]);
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            showToast(err instanceof Error ? err.message : 'Fehler beim Anlegen.', 'error');
            return;
          }
        }
      }

      await enqueueItem(`Ticket: ${trimmedTitle}`, {
        type: 'maintenance_ticket_create',
        ticket: ticketInput,
        photos: photosPayload,
      });
      await refreshQueue();
      showToast('Ticket offline gespeichert – wird synchronisiert.', 'info');
      setShowNewTicket(false);
      setTTitle('');
      setTDescription('');
      setTUnitId('');
      setTContactId('');
      setTPhotos([]);
    } finally {
      setSavingTicket(false);
    }
  };

  const handleStatusChange = async (ticket: MaintenanceTicketDetail, nextStatus: MaintenanceStatus) => {
    const patch = {
      status: nextStatus,
      completedDate: nextStatus === 'completed' ? todayIso() : null,
    };

    setDetailSaving(true);
    try {
      if (isOnline) {
        try {
          const updated = await mobileApi.updateMaintenanceTicket(ticket.id, patch);
          const nextList = tickets.map((t) => (t.id === ticket.id ? updated : t));
          setTickets(nextList);
          setSelectedTicket(updated);
          await setCache('maintenanceTickets', nextList);
          showToast(`Status auf „${MAINTENANCE_STATUS_LABELS[nextStatus]}“ geändert.`, 'success');
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            showToast(err instanceof Error ? err.message : 'Status konnte nicht geändert werden.', 'error');
            return;
          }
        }
      }

      await enqueueItem(`Status ${ticket.title}: ${MAINTENANCE_STATUS_LABELS[nextStatus]}`, {
        type: 'maintenance_ticket_update',
        ticketId: ticket.id,
        ticketTitle: ticket.title,
        patch,
        photos: [],
      });
      const optimistic = tickets.map((t) => (t.id === ticket.id ? { ...t, ...patch } : t));
      setTickets(optimistic);
      setSelectedTicket({ ...ticket, ...patch });
      await setCache('maintenanceTickets', optimistic);
      await refreshQueue();
      showToast('Statusänderung offline vorgemerkt.', 'info');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleUploadDetailPhotos = async () => {
    if (!selectedTicket || detailPhotos.length === 0) return;
    const photosPayload = detailPhotos.map((p, idx) => ({
      fileName: p.fileName,
      mimeType: p.mimeType,
      contentBase64: p.contentBase64,
      title: `${selectedTicket.title} – Foto ${ticketDocs.length + idx + 1}`,
      documentDate: p.capturedDate ?? todayIso(),
    }));

    setDetailSaving(true);
    try {
      if (isOnline) {
        try {
          const uploadedDocs: DocumentDetail[] = [];
          for (const photo of photosPayload) {
            const doc = await mobileApi.uploadDocument({
              title: photo.title,
              category: 'maintenance',
              fileName: photo.fileName,
              mimeType: photo.mimeType,
              contentBase64: photo.contentBase64,
              documentDate: photo.documentDate,
              maintenanceTicketId: selectedTicket.id,
              unitId: selectedTicket.unitId ?? undefined,
            });
            uploadedDocs.push(doc);
          }
          const addedUrls: Record<number, string> = {};
          uploadedDocs.forEach((doc, idx) => {
            const pUrl = detailPhotos[idx]?.previewUrl;
            if (pUrl) {
              addedUrls[doc.id] = pUrl;
            }
          });
          setTicketDocs((prev) => [...uploadedDocs, ...prev]);
          if (Object.keys(addedUrls).length > 0) {
            setTicketDocUrls((prev) => ({ ...prev, ...addedUrls }));
          }
          setDetailPhotos([]);
          showToast(`${uploadedDocs.length} Foto(s) hochgeladen.`, 'success');
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            showToast(err instanceof Error ? err.message : 'Upload fehlgeschlagen.', 'error');
            return;
          }
        }
      }

      await enqueueItem(`Fotos für Ticket: ${selectedTicket.title}`, {
        type: 'maintenance_ticket_update',
        ticketId: selectedTicket.id,
        ticketTitle: selectedTicket.title,
        patch: {},
        photos: photosPayload,
      });
      setDetailPhotos([]);
      await refreshQueue();
      showToast('Fotos offline gespeichert – werden synchronisiert.', 'info');
    } finally {
      setDetailSaving(false);
    }
  };

  const openDocPreview = async (doc: DocumentDetail) => {
    if (doc.mimeType.toLowerCase().startsWith('image/')) {
      let imageUrl: string | null = ticketDocUrls[doc.id] ?? null;
      if (!imageUrl && isOnline) {
        try {
          const blobUrl = await mobileApi.fetchDocumentBlobUrl(doc.id);
          imageUrl = blobUrl;
          setTicketDocUrls((prev) => ({ ...prev, [doc.id]: blobUrl }));
        } catch {
          showToast('Bild konnte nicht geladen werden.', 'error');
          return;
        }
      }
      setPreviewItem({ kind: 'doc', doc, imageUrl });
      return;
    }

    if (!isOnline) {
      showToast('Dokumente können nur online geöffnet werden.', 'info');
      return;
    }
    try {
      const blobUrl = await mobileApi.fetchDocumentBlobUrl(doc.id);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch {
      showToast('Dokument konnte nicht geöffnet werden.', 'error');
    }
  };

  const handleDeleteTicketDoc = async (doc: DocumentDetail) => {
    if (!isOnline) {
      showToast('Bilder können nur bei aktiver Serververbindung gelöscht werden.', 'error');
      setDeleteDocTarget(null);
      return;
    }

    setDeletingDocId(doc.id);
    try {
      await mobileApi.deleteDocument(doc.id);
      setTicketDocs((prev) => prev.filter((item) => item.id !== doc.id));
      setTicketDocUrls((prev) => {
        const next = { ...prev };
        revokeIfBlobUrl(next[doc.id]);
        delete next[doc.id];
        return next;
      });
      setPreviewItem((prev) =>
        prev?.kind === 'doc' && prev.doc.id === doc.id ? null : prev
      );
      setDeleteDocTarget(null);
      showToast('Bild gelöscht.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Bild konnte nicht gelöscht werden.',
        'error'
      );
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleCompleteEvent = async (item: CalendarTimelineItem) => {
    const manualEventId = item.manualEvent?.id;
    if (item.source !== 'manual' || !manualEventId) return;
    if (isOnline) {
      try {
        await mobileApi.completeCalendarEvent(manualEventId);
        const updated = timeline.map((ev) =>
          ev.manualEvent?.id === manualEventId ? { ...ev, status: 'done' as const } : ev
        );
        setTimeline(updated);
        await setCache('calendarTimeline', updated);
        showToast(`Termin „${item.title}“ erledigt.`, 'success');
        return;
      } catch (err) {
        if (!isNetworkOrServerError(err)) {
          showToast(err instanceof Error ? err.message : 'Fehler beim Abschließen.', 'error');
          return;
        }
      }
    }

    await enqueueItem(`Termin erledigen: ${item.title}`, {
      type: 'calendar_complete',
      eventId: manualEventId,
      eventTitle: item.title,
    });
    setTimeline((prev) =>
      prev.map((ev) =>
        ev.manualEvent?.id === manualEventId ? { ...ev, status: 'done' as const } : ev
      )
    );
    await refreshQueue();
    showToast('Offline vorgemerkt.', 'info');
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = eTitle.trim();
    if (!trimmed) return;
    const eventInput = {
      title: trimmed,
      eventDate: eDate,
      eventType: eType,
      status: 'open' as const,
      reminderDays: 7,
      recurrence: 'none' as const,
      notes: eNotes.trim() || null,
    };

    setSavingEvent(true);
    try {
      if (isOnline) {
        try {
          await mobileApi.createCalendarEvent(eventInput);
          const freshTimeline = await mobileApi.getCalendarTimeline();
          setTimeline(freshTimeline);
          await setCache('calendarTimeline', freshTimeline);
          showToast('Termin angelegt.', 'success');
          setShowNewEvent(false);
          setETitle('');
          setENotes('');
          return;
        } catch (err) {
          if (!isNetworkOrServerError(err)) {
            showToast(err instanceof Error ? err.message : 'Fehler beim Anlegen.', 'error');
            return;
          }
        }
      }

      await enqueueItem(`Termin: ${trimmed}`, {
        type: 'calendar_create',
        event: eventInput,
      });
      await refreshQueue();
      showToast('Termin offline gespeichert.', 'info');
      setShowNewEvent(false);
      setETitle('');
      setENotes('');
    } finally {
      setSavingEvent(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 rounded-xl bg-slate-200/80 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('reparaturen')}
          className={`min-h-[40px] rounded-lg text-sm font-semibold transition ${
            activeTab === 'reparaturen'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600'
          }`}
        >
          Reparaturen
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('termine')}
          className={`min-h-[40px] rounded-lg text-sm font-semibold transition ${
            activeTab === 'termine'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600'
          }`}
        >
          Termine
        </button>
      </div>

      {activeTab === 'reparaturen' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              {(
                [
                  { id: 'open', label: 'Offen' },
                  { id: 'in_progress', label: 'In Arbeit' },
                  { id: 'all', label: 'Alle' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`min-h-[36px] rounded-full border px-3 text-xs font-medium ${
                    statusFilter === f.id
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowNewTicket(true)}
              className="flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Ticket
            </button>
          </div>

          <div className="space-y-2.5">
            {queuedNewTickets.map((q) => (
              <div
                key={q.id}
                className="rounded-2xl border border-amber-300 bg-amber-50 p-4"
              >
                <p className="text-sm font-semibold text-slate-900">
                  {q.payload.type === 'maintenance_ticket_create' ? q.payload.ticket.title : q.label}
                </p>
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                  <Clock className="h-3.5 w-3.5" />
                  Wartet auf Sync
                </p>
              </div>
            ))}

            {filteredTickets.length === 0 && queuedNewTickets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Keine passenden Tickets gefunden.
              </div>
            ) : (
              filteredTickets.map((ticket) => (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => {
                    setSelectedTicket(ticket);
                    setDetailPhotos([]);
                  }}
                  className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition active:scale-[0.99]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {ticket.title}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE_STYLES[ticket.status]}`}
                    >
                      {MAINTENANCE_STATUS_LABELS[ticket.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {ticket.unitCode ? `${ticket.unitCode} · ` : 'Gesamthaus · '}
                    {MAINTENANCE_PRIORITY_LABELS[ticket.priority]} · {formatDateDe(ticket.reportedDate)}
                  </p>
                  {ticket.contactName && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      Handwerker: {ticket.contactName}
                    </p>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowNewEvent(true)}
              className="flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Termin
            </button>
          </div>

          {openTimeline.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Keine offenen Termine vorhanden.
            </div>
          ) : (
            <div className="space-y-2">
              {openTimeline.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateDe(item.eventDate)} · {CALENDAR_EVENT_TYPE_LABELS[item.eventType]}
                      {item.subtitle ? ` · ${item.subtitle}` : ''}
                    </p>
                  </div>
                  {item.source === 'manual' && item.manualEvent?.id && (
                    <button
                      type="button"
                      onClick={() => void handleCompleteEvent(item)}
                      className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Erledigt
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sheet: Neues Ticket */}
      {showNewTicket && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="safe-bottom max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">Neues Reparatur-Ticket</h2>
              <button type="button" onClick={() => setShowNewTicket(false)} className="p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTicket} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium">Titel / Schaden</label>
                <input
                  type="text"
                  required
                  placeholder="z. B. Kellerlicht defekt"
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Kategorie</label>
                  <select
                    value={tCategory}
                    onChange={(e) => setTCategory(e.target.value as MaintenanceCategory)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
                  >
                    {Object.entries(MAINTENANCE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Priorität</label>
                  <select
                    value={tPriority}
                    onChange={(e) => setTPriority(e.target.value as MaintenancePriority)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
                  >
                    {Object.entries(MAINTENANCE_PRIORITY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Einheit</label>
                  <select
                    value={tUnitId}
                    onChange={(e) => setTUnitId(e.target.value)}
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
                  <label className="mb-1 block text-xs font-medium">Handwerker</label>
                  <select
                    value={tContactId}
                    onChange={(e) => setTContactId(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
                  >
                    <option value="">Nicht zugewiesen</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.companyName || [c.firstName, c.lastName].filter(Boolean).join(' ')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Beschreibung (optional)</label>
                <textarea
                  rows={3}
                  value={tDescription}
                  onChange={(e) => setTDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium">Schadensfotos ({tPhotos.length})</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void addPhotoTo('camera', setTPhotos)}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
                  >
                    <Camera className="h-4 w-4" />
                    Foto aufnehmen
                  </button>
                  <button
                    type="button"
                    onClick={() => void addPhotoTo('gallery', setTPhotos)}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
                  >
                    <ImagePlus className="h-4 w-4" />
                    Galerie
                  </button>
                </div>
                {tPhotos.length > 0 && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {tPhotos.map((p, idx) => (
                      <div key={idx} className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                        <button
                          type="button"
                          onClick={() => setPreviewItem({ kind: 'pending', source: 'new', index: idx, file: p })}
                          aria-label={`Bild öffnen: ${p.fileName}`}
                          className="block w-full text-left focus-visible:outline-2 focus-visible:outline-emerald-700"
                        >
                          {p.previewUrl ? (
                            <img src={p.previewUrl} alt={p.fileName} className="h-20 w-full object-cover" />
                          ) : (
                            <div className="flex h-20 items-center justify-center p-1 text-center text-[10px] text-slate-500">
                              {p.fileName}
                            </div>
                          )}
                          {p.capturedDate && (
                            <div className="truncate bg-slate-50 px-1.5 py-0.5 text-center text-[10px] font-medium text-slate-600">
                              {formatDateDe(p.capturedDate)}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setTPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Foto entfernen: ${p.fileName}`}
                          className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={savingTicket}
                className="min-h-[48px] w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white disabled:opacity-60"
              >
                {savingTicket ? 'Wird gespeichert…' : isOnline ? 'Ticket anlegen' : 'Offline speichern'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Sheet: Ticket-Detail */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="safe-bottom max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">{selectedTicket.title}</h2>
                <p className="text-xs text-slate-500">
                  {selectedTicket.unitCode ? `${selectedTicket.unitCode} · ` : 'Gesamthaus · '}
                  {MAINTENANCE_CATEGORY_LABELS[selectedTicket.category]} ·{' '}
                  {formatDateDe(selectedTicket.reportedDate)}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedTicket(null)} className="p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedTicket.description && (
              <p className="mb-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                {selectedTicket.description}
              </p>
            )}

            {(() => {
              const linkedContact = selectedTicket.contactId
                ? contacts.find((c) => c.id === selectedTicket.contactId)
                : undefined;
              const phoneEntries = linkedContact
                ? collectPhoneEntries(linkedContact.phone, linkedContact.mobile)
                : collectPhoneEntries(selectedTicket.contactPhone, null);
              const contactEmail = linkedContact
                ? linkedContact.email
                : selectedTicket.contactEmail;
              const showTypeLabel = phoneEntries.length > 1;

              if (phoneEntries.length === 0 && !contactEmail) return null;
              return (
                <div className="mb-4 flex flex-wrap gap-2">
                  {phoneEntries.map((entry) => (
                    <a
                      key={`${entry.kind}-${entry.number}`}
                      href={`tel:${entry.number}`}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800"
                    >
                      {entry.kind === 'mobile' ? (
                        <Smartphone className="h-4 w-4" />
                      ) : (
                        <Phone className="h-4 w-4" />
                      )}
                      <span>
                        {showTypeLabel ? `${entry.label}: ` : ''}
                        {entry.number}
                      </span>
                    </a>
                  ))}
                  {contactEmail && (
                    <a
                      href={`mailto:${contactEmail}`}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700"
                    >
                      <Mail className="h-4 w-4" />
                      E-Mail
                    </a>
                  )}
                </div>
              );
            })()}

            <div className="mb-4">
              <p className="mb-1.5 text-xs font-medium text-slate-500">Status wechseln</p>
              <div className="grid grid-cols-2 gap-2">
                {(['open', 'in_progress', 'waiting', 'completed'] as MaintenanceStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={detailSaving}
                    onClick={() => void handleStatusChange(selectedTicket, st)}
                    className={`min-h-[40px] rounded-xl border text-xs font-semibold transition ${
                      selectedTicket.status === st
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {MAINTENANCE_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-700">
                Schadensfotos ({ticketDocs.length})
              </p>

              {ticketDocs.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {ticketDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                    >
                      <button
                        type="button"
                        onClick={() => void openDocPreview(doc)}
                        aria-label={`Bild öffnen: ${doc.title}`}
                        className="block w-full text-left focus-visible:outline-2 focus-visible:outline-emerald-700"
                      >
                        {ticketDocUrls[doc.id] ? (
                          <img
                            src={ticketDocUrls[doc.id]}
                            alt={doc.title}
                            className="h-20 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-20 items-center justify-center p-1 text-center text-[10px] text-slate-500">
                            {doc.originalFilename}
                          </div>
                        )}
                        {doc.documentDate && (
                          <div className="truncate bg-slate-50 px-1.5 py-0.5 text-center text-[10px] font-medium text-slate-600">
                            {formatDateDe(doc.documentDate)}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteDocTarget(doc)}
                        disabled={!isOnline || deletingDocId === doc.id}
                        aria-label={`Bild entfernen: ${doc.title}`}
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {detailPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {detailPhotos.map((p, idx) => (
                    <div
                      key={`${p.fileName}-${idx}`}
                      className="relative overflow-hidden rounded-lg border border-emerald-200 bg-slate-100"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewItem({ kind: 'pending', source: 'detail', index: idx, file: p })
                        }
                        aria-label={`Bild öffnen: ${p.fileName}`}
                        className="block w-full text-left focus-visible:outline-2 focus-visible:outline-emerald-700"
                      >
                        {p.previewUrl ? (
                          <img
                            src={p.previewUrl}
                            alt={p.fileName}
                            className="h-20 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-20 items-center justify-center p-1 text-center text-[10px] text-slate-500">
                            {p.fileName}
                          </div>
                        )}
                        {p.capturedDate && (
                          <div className="truncate bg-slate-50 px-1.5 py-0.5 text-center text-[10px] font-medium text-slate-600">
                            {formatDateDe(p.capturedDate)}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Foto entfernen: ${p.fileName}`}
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void addPhotoTo('camera', setDetailPhotos)}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
                >
                  <Camera className="h-4 w-4" />
                  Kamera
                </button>
                <button
                  type="button"
                  onClick={() => void addPhotoTo('gallery', setDetailPhotos)}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
                >
                  <ImagePlus className="h-4 w-4" />
                  Galerie
                </button>
              </div>

              {detailPhotos.length > 0 && (
                <button
                  type="button"
                  disabled={detailSaving}
                  onClick={() => void handleUploadDetailPhotos()}
                  className="min-h-[44px] w-full rounded-xl bg-emerald-700 text-xs font-semibold text-white"
                >
                  {detailPhotos.length} neues Foto speichern
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sheet: Neuer Termin */}
      {showNewEvent && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="safe-bottom w-full max-w-lg rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">Neuer Termin</h2>
              <button type="button" onClick={() => setShowNewEvent(false)} className="p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateEvent} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium">Titel</label>
                <input
                  type="text"
                  required
                  value={eTitle}
                  onChange={(e) => setETitle(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium">Fällig am</label>
                  <input
                    type="date"
                    required
                    value={eDate}
                    onChange={(e) => setEDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Art</label>
                  <select
                    value={eType}
                    onChange={(e) => setEType(e.target.value as CalendarEventType)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm"
                  >
                    {Object.entries(CALENDAR_EVENT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Notiz (optional)</label>
                <input
                  type="text"
                  value={eNotes}
                  onChange={(e) => setENotes(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingEvent}
                className="min-h-[48px] w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white"
              >
                {savingEvent ? 'Wird gespeichert…' : 'Termin speichern'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox: Bildvorschau */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewItem.kind === 'doc' ? previewItem.doc.title : previewItem.file.fileName}
          className="fixed inset-0 z-[60] flex flex-col bg-black/95 text-white"
        >
          <div className="safe-top flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {previewItem.kind === 'doc' ? previewItem.doc.title : previewItem.file.fileName}
              </p>
              {previewItem.kind === 'doc' && previewItem.doc.documentDate && (
                <p className="text-xs text-white/75">
                  Aufgenommen am {formatDateDe(previewItem.doc.documentDate)}
                </p>
              )}
              {previewItem.kind === 'pending' && previewItem.file.capturedDate && (
                <p className="text-xs text-white/75">
                  Aufgenommen am {formatDateDe(previewItem.file.capturedDate)}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPreviewItem(null)}
              aria-label="Vorschau schließen"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-1 items-center justify-center overflow-auto p-4">
            {previewItem.kind === 'doc' ? (
              previewItem.imageUrl ? (
                <img
                  src={previewItem.imageUrl}
                  alt={previewItem.doc.title}
                  className="max-h-[75vh] max-w-full rounded-lg object-contain"
                />
              ) : (
                <p className="text-sm text-white/75">Vorschau nicht verfügbar.</p>
              )
            ) : previewItem.file.previewUrl ? (
              <img
                src={previewItem.file.previewUrl}
                alt={previewItem.file.fileName}
                className="max-h-[75vh] max-w-full rounded-lg object-contain"
              />
            ) : (
              <p className="text-sm text-white/75">Vorschau nicht verfügbar.</p>
            )}
          </div>

          <div className="safe-bottom flex justify-end gap-2 border-t border-white/10 px-4 py-3">
            {previewItem.kind === 'doc' ? (
              <button
                type="button"
                disabled={!isOnline || deletingDocId === previewItem.doc.id}
                onClick={() => setDeleteDocTarget(previewItem.doc)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Bild löschen
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const target = previewItem;
                  if (target.source === 'new') {
                    setTPhotos((prev) => prev.filter((_, i) => i !== target.index));
                  } else {
                    setDetailPhotos((prev) => prev.filter((_, i) => i !== target.index));
                  }
                  setPreviewItem(null);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Entfernen
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bestätigung: Bild löschen */}
      {deleteDocTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-doc-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <h3 id="delete-doc-title" className="text-base font-semibold text-slate-900">
              Bild löschen?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Möchten Sie „{deleteDocTarget.title}“ endgültig löschen?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingDocId === deleteDocTarget.id}
                onClick={() => setDeleteDocTarget(null)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={deletingDocId === deleteDocTarget.id}
                onClick={() => void handleDeleteTicketDoc(deleteDocTarget)}
                className="min-h-[42px] rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {deletingDocId === deleteDocTarget.id ? 'Wird gelöscht…' : 'Löschen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
