import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FilePlus2,
  Loader2,
  Save,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type {
  MoveInChecklistItemDetail,
  MoveInChecklistItemKey,
} from '@hausverwaltung/shared';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

interface MoveInChecklistCardProps {
  leaseId: number;
  unitId: number;
}

function buildActionLink(
  item: MoveInChecklistItemDetail,
  leaseId: number,
  unitId: number
): { to: string; label: string; isUpload: boolean } {
  if (item.actionKind === 'create_letter' && item.actionLetterType) {
    return {
      to: `/schreiben?tab=schreiben&createType=${item.actionLetterType}&leaseId=${leaseId}`,
      label: item.detectedSource ? 'Neu erstellen' : 'Erstellen',
      isUpload: false,
    };
  }
  if (item.actionKind === 'create_protocol') {
    return {
      to: `/schreiben?tab=protokolle&createForLeaseId=${leaseId}`,
      label: item.detectedSource ? 'Weiteres Protokoll' : 'Erstellen',
      isUpload: false,
    };
  }
  const cat = item.actionDocumentCategory ?? 'other';
  const isObjectLevelDoc = cat === 'energy_certificate' || cat === 'guide' || cat === 'house_rules';
  const query = isObjectLevelDoc
    ? `tab=belege&uploadCategory=${cat}`
    : `tab=belege&uploadCategory=${cat}&leaseId=${leaseId}&unitId=${unitId}`;
  return {
    to: `/ausgaben?${query}`,
    label: item.detectedSource ? 'Weitere Datei' : 'Hochladen',
    isUpload: true,
  };
}

interface ChecklistRowProps {
  item: MoveInChecklistItemDetail;
  leaseId: number;
  unitId: number;
  isSaving: boolean;
  onToggle: (itemKey: MoveInChecklistItemKey, nextDone: boolean, doneDate: string | null, notes: string | null) => void;
  onSaveDetails: (itemKey: MoveInChecklistItemKey, isDone: boolean, doneDate: string | null, notes: string | null) => void;
}

function ChecklistRow({
  item,
  leaseId,
  unitId,
  isSaving,
  onToggle,
  onSaveDetails,
}: ChecklistRowProps) {
  const [dateDraft, setDateDraft] = useState(item.doneDate ?? '');
  const [notesDraft, setNotesDraft] = useState(item.notes ?? '');

  useEffect(() => {
    setDateDraft(item.doneDate ?? '');
    setNotesDraft(item.notes ?? '');
  }, [item.doneDate, item.notes]);

  const hasChanges =
    dateDraft !== (item.doneDate ?? '') || notesDraft !== (item.notes ?? '');

  const checkboxId = `move-in-check-${item.itemKey}`;
  const hintId = `move-in-hint-${item.itemKey}`;
  const dateId = `move-in-date-${item.itemKey}`;
  const noteId = `move-in-note-${item.itemKey}`;
  const action = buildActionLink(item, leaseId, unitId);

  return (
    <div className="px-4 py-3.5 sm:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <input
            id={checkboxId}
            type="checkbox"
            checked={item.isDone}
            disabled={isSaving}
            aria-describedby={hintId}
            onChange={(e) => {
              const checked = e.target.checked;
              onToggle(
                item.itemKey,
                checked,
                checked ? (dateDraft || undefined) ?? null : null,
                notesDraft.trim() || null
              );
            }}
            className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor={checkboxId}
                className={`cursor-pointer text-sm font-medium ${
                  item.isDone ? 'text-slate-500 line-through' : 'text-slate-900'
                }`}
              >
                {item.label}
              </label>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  item.isMandatory
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-slate-100 text-slate-600'
                }`}
              >
                {item.isMandatory ? 'Pflicht' : 'Optional'}
              </span>
              {item.detectedSource && (
                <a
                  href={item.detectedSource.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                  title={item.detectedSource.label}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Vorhanden</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
            <p id={hintId} className="mt-0.5 text-xs text-slate-500">
              {item.hint}
            </p>
            {item.detectedSource && (
              <p className="mt-0.5 text-[11px] text-emerald-700">
                Erkannt: {item.detectedSource.label}
              </p>
            )}

            {/* Kompakte Inline-Bearbeitung für Datum & Notiz */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor={dateId} className="text-[11px] font-medium text-slate-500">
                  Datum
                </label>
                <input
                  id={dateId}
                  type="date"
                  value={dateDraft}
                  onChange={(e) => setDateDraft(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div className="flex min-w-[180px] flex-1 items-center gap-1.5 sm:max-w-xs">
                <label htmlFor={noteId} className="text-[11px] font-medium text-slate-500">
                  Notiz
                </label>
                <input
                  id={noteId}
                  type="text"
                  placeholder="z. B. Bei Übergabe ausgehändigt"
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              {hasChanges && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    onSaveDetails(
                      item.itemKey,
                      item.isDone || Boolean(dateDraft),
                      dateDraft || null,
                      notesDraft.trim() || null
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <Save className="h-3 w-3" />
                  <span>Speichern</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 pl-7 lg:pl-0">
          <Link
            to={action.to}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {action.isUpload ? (
              <Upload className="h-3.5 w-3.5 text-slate-500" />
            ) : (
              <FilePlus2 className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>{action.label}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export function MoveInChecklistCard({ leaseId, unitId }: MoveInChecklistCardProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const [downloading, setDownloading] = useState(false);

  const { data: checklist, isLoading } = useQuery({
    queryKey: ['lease-move-in-checklist', leaseId],
    queryFn: () => api.getLeaseMoveInChecklist(leaseId),
    enabled: Number.isInteger(leaseId) && leaseId > 0,
  });

  const updateItemMutation = useMutation({
    mutationFn: (vars: {
      itemKey: MoveInChecklistItemKey;
      isDone: boolean;
      doneDate: string | null;
      notes: string | null;
    }) =>
      api.updateLeaseMoveInChecklistItem(leaseId, vars.itemKey, {
        isDone: vars.isDone,
        doneDate: vars.doneDate === null && vars.isDone ? undefined : vars.doneDate,
        notes: vars.notes,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['lease-move-in-checklist', leaseId], updated);
      showSuccess('Checkliste aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    },
  });

  const handleDownloadPackage = async () => {
    setDownloading(true);
    try {
      const { blob, filename } = await api.downloadLeaseMoveInPackage(leaseId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showSuccess(`Einzugspaket „${filename}“ heruntergeladen.`);
    } catch (err) {
      showError(
        err instanceof Error ? err.message : 'Einzugspaket konnte nicht erstellt werden.'
      );
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading || !checklist) {
    return <div className="h-48 animate-pulse rounded-xl bg-slate-200" />;
  }

  const mandatoryItems = checklist.items.filter((i) => i.isMandatory);
  const optionalItems = checklist.items.filter((i) => !i.isMandatory);
  const { totalCount, doneCount, mandatoryCount, mandatoryDoneCount } = checklist.stats;
  const percent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <section
      aria-labelledby="move-in-checklist-heading"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-emerald-700" />
            <h2
              id="move-in-checklist-heading"
              className="text-base font-semibold text-slate-900"
            >
              Einzugs-Checkliste &amp; Dokumentenpaket
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Pflichtdokumente: <strong>{mandatoryDoneCount} von {mandatoryCount}</strong> erledigt ·
            Gesamt: <strong>{doneCount} von {totalCount}</strong> ({percent} %)
          </p>
          <div className="mt-2 flex max-w-md items-center gap-3">
            <progress
              value={doneCount}
              max={totalCount}
              aria-label="Fortschritt Einzugs-Checkliste"
              className="h-2 w-full overflow-hidden rounded-full accent-emerald-700"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownloadPackage}
          disabled={downloading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          <span>{downloading ? 'Erstelle ZIP…' : 'Einzugspaket (ZIP) herunterladen'}</span>
        </button>
      </div>

      {/* Pflichtdokumente */}
      <div className="bg-slate-50 px-6 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Gesetzliche Pflichtdokumente ({mandatoryDoneCount} / {mandatoryCount})
      </div>
      <div className="divide-y divide-slate-100">
        {mandatoryItems.map((item) => (
          <ChecklistRow
            key={item.itemKey}
            item={item}
            leaseId={leaseId}
            unitId={unitId}
            isSaving={updateItemMutation.isPending}
            onToggle={(itemKey, nextDone, doneDate, notes) =>
              updateItemMutation.mutate({ itemKey, isDone: nextDone, doneDate, notes })
            }
            onSaveDetails={(itemKey, isDone, doneDate, notes) =>
              updateItemMutation.mutate({ itemKey, isDone, doneDate, notes })
            }
          />
        ))}
      </div>

      {/* Empfohlene & optionale Unterlagen */}
      <div className="border-t border-slate-200 bg-slate-50 px-6 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Empfohlene &amp; optionale Unterlagen
      </div>
      <div className="divide-y divide-slate-100">
        {optionalItems.map((item) => (
          <ChecklistRow
            key={item.itemKey}
            item={item}
            leaseId={leaseId}
            unitId={unitId}
            isSaving={updateItemMutation.isPending}
            onToggle={(itemKey, nextDone, doneDate, notes) =>
              updateItemMutation.mutate({ itemKey, isDone: nextDone, doneDate, notes })
            }
            onSaveDetails={(itemKey, isDone, doneDate, notes) =>
              updateItemMutation.mutate({ itemKey, isDone, doneDate, notes })
            }
          />
        ))}
      </div>
    </section>
  );
}
