import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Check,
  ExternalLink,
  Pencil,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  CALENDAR_EVENT_STATUS_LABELS,
  CALENDAR_EVENT_TYPE_LABELS,
  CALENDAR_RECURRENCE_LABELS,
  formatDateDe,
  todayIsoDate,
  type CalendarEventDetail,
  type CalendarEventStatus,
  type CalendarEventType,
  type CalendarRecurrence,
  type CreateCalendarEventInput,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { CalendarUrgencyBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

const EVENT_TYPES = Object.keys(CALENDAR_EVENT_TYPE_LABELS) as CalendarEventType[];
const RECURRENCES = Object.keys(CALENDAR_RECURRENCE_LABELS) as CalendarRecurrence[];
const STATUSES = Object.keys(CALENDAR_EVENT_STATUS_LABELS) as CalendarEventStatus[];

interface EventFormState {
  title: string;
  eventType: CalendarEventType;
  eventDate: string;
  eventTime: string;
  reminderDays: string;
  recurrence: CalendarRecurrence;
  status: CalendarEventStatus;
  unitId: string;
  leaseId: string;
  contactId: string;
  ticketId: string;
  notes: string;
}

const EMPTY_FORM: EventFormState = {
  title: '',
  eventType: 'deadline',
  eventDate: todayIsoDate(),
  eventTime: '',
  reminderDays: '14',
  recurrence: 'none',
  status: 'open',
  unitId: '',
  leaseId: '',
  contactId: '',
  ticketId: '',
  notes: '',
};

export function CalendarTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [viewFilter, setViewFilter] = useState<'all' | 'open' | 'urgent' | 'done'>('open');
  const [typeFilter, setTypeFilter] = useState<CalendarEventType | ''>('');
  const [includeAuto, setIncludeAuto] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CalendarEventDetail | null>(null);
  const [form, setForm] = useState<EventFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEventDetail | null>(null);

  const { data: timeline = [], isLoading } = useQuery({
    queryKey: ['calendar-timeline', includeAuto],
    queryFn: () => api.getCalendarTimeline({ includeAuto }),
  });

  const { data: units = [] } = useQuery({
    queryKey: ['units'],
    queryFn: () => api.listUnits(),
  });

  const { data: leases = [] } = useQuery({
    queryKey: ['leases'],
    queryFn: () => api.listLeases(),
  });

  const { data: contacts = [] } = useQuery({
    queryKey: ['contacts'],
    queryFn: () => api.listContacts(),
  });

  const { data: tickets = [] } = useQuery({
    queryKey: ['maintenance-tickets'],
    queryFn: () => api.listMaintenanceTickets(),
  });

  const filteredItems = useMemo(() => {
    return timeline.filter((item) => {
      if (typeFilter && item.eventType !== typeFilter) return false;
      if (viewFilter === 'open' && item.status !== 'open') return false;
      if (viewFilter === 'done' && item.status === 'open') return false;
      if (
        viewFilter === 'urgent' &&
        !(item.status === 'open' && (item.urgency === 'overdue' || item.urgency === 'soon'))
      ) {
        return false;
      }
      return true;
    });
  }, [timeline, typeFilter, viewFilter]);

  const invalidateCalendar = () => {
    queryClient.invalidateQueries({ queryKey: ['calendar-timeline'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: CreateCalendarEventInput) =>
      editing
        ? api.updateCalendarEvent(editing.id, payload)
        : api.createCalendarEvent(payload),
    onSuccess: () => {
      invalidateCalendar();
      setModalOpen(false);
      showSuccess(editing ? 'Termin / Frist aktualisiert.' : 'Termin / Frist angelegt.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const completeMutation = useMutation({
    mutationFn: (id: number) => api.completeCalendarEvent(id),
    onSuccess: (res) => {
      invalidateCalendar();
      if (res.nextEvent) {
        showSuccess(
          `Termin erledigt. Folgetermin am ${formatDateDe(res.nextEvent.eventDate)} automatisch angelegt.`
        );
      } else {
        showSuccess('Termin als erledigt markiert.');
      }
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Aktion fehlgeschlagen.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteCalendarEvent(id),
    onSuccess: () => {
      invalidateCalendar();
      setDeleteTarget(null);
      showSuccess('Termin / Frist gelöscht.');
    },
    onError: (err) => {
      setDeleteTarget(null);
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (ev: CalendarEventDetail) => {
    setEditing(ev);
    setForm({
      title: ev.title,
      eventType: ev.eventType,
      eventDate: ev.eventDate,
      eventTime: ev.eventTime ?? '',
      reminderDays: String(ev.reminderDays),
      recurrence: ev.recurrence,
      status: ev.status,
      unitId: ev.unitId ? String(ev.unitId) : '',
      leaseId: ev.leaseId ? String(ev.leaseId) : '',
      contactId: ev.contactId ? String(ev.contactId) : '',
      ticketId: ev.ticketId ? String(ev.ticketId) : '',
      notes: ev.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      title: form.title.trim(),
      eventType: form.eventType,
      eventDate: form.eventDate,
      eventTime: form.eventTime || null,
      reminderDays: Math.max(0, Math.min(365, Number(form.reminderDays) || 14)),
      recurrence: form.recurrence,
      status: form.status,
      unitId: form.unitId ? Number(form.unitId) : null,
      leaseId: form.leaseId ? Number(form.leaseId) : null,
      contactId: form.contactId ? Number(form.contactId) : null,
      ticketId: form.ticketId ? Number(form.ticketId) : null,
      notes: form.notes.trim() || null,
    });
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['open', 'Offene Termine'],
              ['urgent', 'Überfällig & Bald fällig'],
              ['all', 'Alle'],
              ['done', 'Erledigt / Abgesagt'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setViewFilter(key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                viewFilter === key
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as CalendarEventType | '')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
          >
            <option value="">Alle Terminarten</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {CALENDAR_EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <label className="ml-2 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={includeAuto}
              onChange={(e) => setIncludeAuto(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>Automatische System-Fristen anzeigen</span>
          </label>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neuer Termin / Frist
        </button>
      </div>

      {/* Timeline List */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-6 w-6" />}
          title="Keine Termine oder Fristen in dieser Ansicht"
          description="Legen Sie Wartungstermine, Zählerprüfungen, Kündigungsfristen oder Mieterhöhungstermine an."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" />
              Ersten Termin anlegen
            </button>
          }
        />
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          {filteredItems.map((item) => {
            const borderAccent =
              item.urgency === 'overdue'
                ? 'border-l-4 border-l-rose-500'
                : item.urgency === 'soon'
                  ? 'border-l-4 border-l-amber-500'
                  : item.urgency === 'done'
                    ? 'border-l-4 border-l-emerald-500 opacity-75'
                    : 'border-l-4 border-l-slate-300';

            return (
              <div
                key={item.id}
                className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${borderAccent}`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-800">
                      {formatDateDe(item.eventDate)}
                      {item.eventTime ? ` · ${item.eventTime} Uhr` : ''}
                    </span>
                    <CalendarUrgencyBadge urgency={item.urgency} />
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {CALENDAR_EVENT_TYPE_LABELS[item.eventType]}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        item.source === 'auto'
                          ? 'bg-sky-50 text-sky-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {item.source === 'auto' ? 'Automatisch' : 'Manuell'}
                    </span>
                    {item.recurrence !== 'none' && (
                      <span className="inline-flex items-center gap-1 rounded bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                        <Repeat className="h-3 w-3" />
                        {CALENDAR_RECURRENCE_LABELS[item.recurrence]}
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  {item.subtitle && <p className="text-xs text-slate-500">{item.subtitle}</p>}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {item.linkTo && (
                    <Link
                      to={item.linkTo}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <span>Öffnen</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  )}

                  {item.manualEvent && item.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => completeMutation.mutate(item.manualEvent!.id)}
                      disabled={completeMutation.isPending}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Erledigen</span>
                    </button>
                  )}

                  {item.manualEvent && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(item.manualEvent!)}
                        title="Bearbeiten"
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item.manualEvent!)}
                        title="Löschen"
                        className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Termin / Frist bearbeiten' : 'Neuen Termin / Frist anlegen'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Titel *</label>
            <input
              type="text"
              required
              placeholder="z. B. Jährliche Heizungswartung"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Terminart</label>
              <select
                value={form.eventType}
                onChange={(e) => setForm({ ...form, eventType: e.target.value as CalendarEventType })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CALENDAR_EVENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Datum *</label>
              <input
                type="date"
                required
                value={form.eventDate}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Uhrzeit (optional)</label>
              <input
                type="time"
                value={form.eventTime}
                onChange={(e) => setForm({ ...form, eventTime: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Wiederholung</label>
              <select
                value={form.recurrence}
                onChange={(e) => setForm({ ...form, recurrence: e.target.value as CalendarRecurrence })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {RECURRENCES.map((r) => (
                  <option key={r} value={r}>
                    {CALENDAR_RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Vorlauf-Erinnerung (Tage)</label>
              <input
                type="number"
                min={0}
                max={365}
                value={form.reminderDays}
                onChange={(e) => setForm({ ...form, reminderDays: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as CalendarEventStatus })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {CALENDAR_EVENT_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Einheit (optional)</label>
              <select
                value={form.unitId}
                onChange={(e) => setForm({ ...form, unitId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Haus / Allgemein —</option>
                {units.map((u) => (
                  <option key={u.id} value={String(u.id)}>
                    {u.code} ({u.name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kontakt / Handwerker</label>
              <select
                value={form.contactId}
                onChange={(e) => setForm({ ...form, contactId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Kontakt —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Mietvertrag (optional)</label>
              <select
                value={form.leaseId}
                onChange={(e) => setForm({ ...form, leaseId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Vertrag —</option>
                {leases.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.unitCode} · {l.tenants.map((t) => t.fullName).join(', ')}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reparatur-Ticket (optional)</label>
              <select
                value={form.ticketId}
                onChange={(e) => setForm({ ...form, ticketId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="">— Kein Ticket —</option>
                {tickets.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    #{t.id} · {t.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notizen</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saveMutation.isPending ? 'Speichern…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Termin / Frist löschen"
        message={`Möchten Sie "${deleteTarget?.title}" wirklich löschen?`}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
