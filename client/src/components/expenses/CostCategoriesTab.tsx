import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  ALLOCATION_KEY_LABELS,
  ANLAGE_V_CATEGORY_LABELS,
  type AllocationKey,
  type AnlageVCategory,
  type CostCategory,
} from '@hausverwaltung/shared';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { AllocatableBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

export function CostCategoriesTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [includeInactive, setIncludeInactive] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<CostCategory | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CostCategory | null>(null);

  const [name, setName] = useState('');
  const [betrkvParagraph, setBetrkvParagraph] = useState('');
  const [isAllocatable, setIsAllocatable] = useState(true);
  const [defaultAllocationKey, setDefaultAllocationKey] = useState<AllocationKey>('area_sqm');
  const [anlageVCategory, setAnlageVCategory] = useState<AnlageVCategory | ''>('betriebskosten');
  const [isActive, setIsActive] = useState(true);
  const [sortOrder, setSortOrder] = useState('300');

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ['cost-categories', { includeInactive }],
    queryFn: () => api.listCostCategories({ includeInactive }),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['cost-categories'] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        betrkvParagraph: betrkvParagraph.trim() || null,
        isAllocatable,
        defaultAllocationKey,
        anlageVCategory: anlageVCategory ? (anlageVCategory as AnlageVCategory) : null,
        isActive,
        sortOrder: Number(sortOrder) || 300,
      };
      if (editingCat) {
        return api.updateCostCategory(editingCat.id, payload);
      }
      return api.createCostCategory(payload);
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess(editingCat ? 'Kostenart aktualisiert.' : 'Kostenart angelegt.');
      setModalOpen(false);
      setEditingCat(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Fehler beim Speichern.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteCostCategory(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Kostenart gelöscht.');
      setDeleteTarget(null);
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const openCreateModal = () => {
    setEditingCat(null);
    setName('');
    setBetrkvParagraph('');
    setIsAllocatable(true);
    setDefaultAllocationKey('area_sqm');
    setAnlageVCategory('betriebskosten');
    setIsActive(true);
    setSortOrder('300');
    setModalOpen(true);
  };

  const openEditModal = (cat: CostCategory) => {
    setEditingCat(cat);
    setName(cat.name);
    setBetrkvParagraph(cat.betrkvParagraph ?? '');
    setIsAllocatable(cat.isAllocatable);
    setDefaultAllocationKey(cat.defaultAllocationKey);
    setAnlageVCategory(cat.anlageVCategory ?? '');
    setIsActive(cat.isActive);
    setSortOrder(String(cat.sortOrder));
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <label className="inline-flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => setIncludeInactive(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-700"
          />
          Deaktivierte Kostenarten anzeigen
        </label>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <Plus className="h-4 w-4" />
          Neue Kostenart
        </button>
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Kostenart</th>
                <th className="px-4 py-3">Umlagefähigkeit</th>
                <th className="px-4 py-3">Standard-Schlüssel</th>
                <th className="px-4 py-3">Anlage V</th>
                <th className="px-4 py-3 text-right">Ausgaben</th>
                <th className="px-4 py-3 text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categories.map((cat) => (
                <tr
                  key={cat.id}
                  className={`hover:bg-slate-50/60 ${!cat.isActive ? 'opacity-60' : ''}`}
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{cat.name}</div>
                    {cat.betrkvParagraph && (
                      <div className="text-xs text-slate-500">{cat.betrkvParagraph}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <AllocatableBadge isAllocatable={cat.isAllocatable} />
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {ALLOCATION_KEY_LABELS[cat.defaultAllocationKey]}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {cat.anlageVCategory ? ANLAGE_V_CATEGORY_LABELS[cat.anlageVCategory] : '—'}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {cat.expenseCount}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(cat)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        title="Bearbeiten"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(cat)}
                        disabled={cat.expenseCount > 0}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30"
                        title={
                          cat.expenseCount > 0
                            ? 'Wird in Ausgaben verwendet'
                            : 'Löschen'
                        }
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCat ? 'Kostenart bearbeiten' : 'Neue Kostenart anlegen'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="z. B. Rauchmelderwartung"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                BetrKV-Paragraph (optional)
              </label>
              <input
                type="text"
                value={betrkvParagraph}
                onChange={(e) => setBetrkvParagraph(e.target.value)}
                placeholder="z. B. § 2 Nr. 17 BetrKV"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Standard-Verteilerschlüssel
              </label>
              <select
                value={defaultAllocationKey}
                onChange={(e) => setDefaultAllocationKey(e.target.value as AllocationKey)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(ALLOCATION_KEY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Anlage-V-Kategorie
              </label>
              <select
                value={anlageVCategory}
                onChange={(e) => setAnlageVCategory(e.target.value as AnlageVCategory | '')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">— Keine —</option>
                {Object.entries(ANLAGE_V_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Sortierreihenfolge</label>
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isAllocatable}
                onChange={(e) => setIsAllocatable(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              Umlagefähig auf Mieter (§ 2 BetrKV)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              Aktiv (in Auswahllisten anzeigen)
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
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
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        title="Kostenart löschen"
        message={`Möchten Sie die Kostenart "${deleteTarget?.name ?? ''}" wirklich löschen?`}
        confirmLabel="Löschen"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
