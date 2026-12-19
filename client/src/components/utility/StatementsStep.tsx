import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Archive, CheckCircle2, Eye, FileDown } from 'lucide-react';
import {
  ALLOCATION_KEY_LABELS,
  formatCents,
  formatCentsInput,
  formatDateDe,
  parseEuroToCents,
  type UtilitySettlementDetail,
  type UtilityStatementDetail,
} from '@hausverwaltung/shared';
import { api } from '../../lib/api';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/ToastProvider';

interface StatementsStepProps {
  settlement: UtilitySettlementDetail;
  onPrev: () => void;
}

export function StatementsStep({ settlement, onPrev }: StatementsStepProps) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const isLocked = settlement.status === 'finalized';

  const [selectedStmt, setSelectedStmt] = useState<UtilityStatementDetail | null>(null);
  const [adjText, setAdjText] = useState('0,00');
  const [adjSign, setAdjSign] = useState<1 | -1>(1);
  const [notesText, setNotesText] = useState('');

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['utility-settlement', settlement.id] });
    queryClient.invalidateQueries({ queryKey: ['utility-settlements'] });
  };

  const updateStmtMut = useMutation({
    mutationFn: (stmtId: number) => {
      const parsedAbs = parseEuroToCents(adjText) ?? 0;
      return api.updateUtilityStatement(settlement.id, stmtId, {
        advanceAdjustmentCents: adjSign * parsedAbs,
        notes: notesText.trim() || null,
      });
    },
    onSuccess: (updated) => {
      invalidate();
      if (selectedStmt) {
        const refreshed = updated.statements.find((s) => s.id === selectedStmt.id) ?? null;
        setSelectedStmt(refreshed);
      }
      showSuccess('Vorauszahlungskorrektur gespeichert.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const archiveMut = useMutation({
    mutationFn: (statementId: number) =>
      api.archiveUtilityStatementPdf(settlement.id, statementId),
    onSuccess: (updated, statementId) => {
      invalidate();
      if (selectedStmt && selectedStmt.id === statementId) {
        const refreshed = updated.statements.find((s) => s.id === statementId) ?? null;
        setSelectedStmt(refreshed);
      }
      showSuccess('PDF wurde im Dokumentenarchiv gespeichert.');
    },
    onError: (err: Error) => showError(err.message),
  });

  const openDetail = (stmt: UtilityStatementDetail) => {
    setSelectedStmt(stmt);
    setAdjSign(stmt.advanceAdjustmentCents < 0 ? -1 : 1);
    setAdjText(formatCentsInput(Math.abs(stmt.advanceAdjustmentCents)));
    setNotesText(stmt.notes ?? '');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Schritt 4: Einzelabrechnungen & Mieter-PDFs
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Prüfen Sie die Ergebnisse je Mieter und Leerstandszeitraum, laden Sie DIN-5008-PDFs
            herunter oder archivieren Sie diese direkt im Belegarchiv.
          </p>
        </div>
        <button
          type="button"
          onClick={onPrev}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Zurück
        </button>
      </div>

      {/* KPI-Leiste */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Gesamtkosten
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatCents(settlement.totalCostCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Mieteranteil ({settlement.tenantStatementCount})
          </p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatCents(settlement.tenantShareCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Leerstand Vermieter ({settlement.vacancyStatementCount})
          </p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {formatCents(settlement.vacancyShareCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Saldo Mieter gesamt
          </p>
          <p
            className={`mt-1 text-xl font-bold ${
              settlement.totalBalanceCents > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {settlement.totalBalanceCents > 0 ? '+' : ''}
            {formatCents(settlement.totalBalanceCents)}
          </p>
        </div>
      </div>

      {/* Tabelle */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {settlement.statements.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Noch keine Einzelabrechnungen berechnet. Gehen Sie zu Schritt 3 und klicken Sie auf
            „Abrechnung jetzt berechnen“.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Einheit</th>
                  <th className="px-4 py-3">Empfänger</th>
                  <th className="px-4 py-3">Zeitraum</th>
                  <th className="px-4 py-3 text-right">Betriebsk.</th>
                  <th className="px-4 py-3 text-right">Heizung/WW</th>
                  <th className="px-4 py-3 text-right">Gesamt</th>
                  <th className="px-4 py-3 text-right">Vorauszahl.</th>
                  <th className="px-4 py-3 text-right">Saldo</th>
                  <th className="px-4 py-3 text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlement.statements.map((stmt) => (
                  <tr
                    key={stmt.id}
                    className={stmt.isVacancy ? 'bg-amber-50/40' : 'bg-white'}
                  >
                    <td className="px-4 py-3 font-medium text-slate-900">{stmt.unitCode}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{stmt.recipientName}</p>
                      {stmt.documentId && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Archiviert
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatDateDe(stmt.periodStart)} – {formatDateDe(stmt.periodEnd)}
                      <br />
                      {stmt.occupancyDays} / {stmt.totalPeriodDays} Tage
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatCents(stmt.operatingCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatCents(stmt.heatingCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">
                      {formatCents(stmt.totalCostCents)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {stmt.isVacancy ? '—' : formatCents(stmt.totalAdvanceCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">
                      {stmt.isVacancy ? (
                        <span className="text-amber-700">Vermieter</span>
                      ) : stmt.balanceCents > 0 ? (
                        <span className="text-rose-700">
                          +{formatCents(stmt.balanceCents)} (Nachz.)
                        </span>
                      ) : stmt.balanceCents < 0 ? (
                        <span className="text-emerald-700">
                          {formatCents(stmt.balanceCents)} (Guth.)
                        </span>
                      ) : (
                        <span className="text-slate-600">0,00 €</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(stmt)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title="Details & Korrektur"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={api.getUtilityStatementPdfUrl(settlement.id, stmt.id)}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title="Mieter-PDF öffnen"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => archiveMut.mutate(stmt.id)}
                          disabled={archiveMut.isPending}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          title="Im Belegarchiv speichern"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail-Modal */}
      <Modal
        open={selectedStmt !== null}
        onClose={() => setSelectedStmt(null)}
        title={
          selectedStmt
            ? `${selectedStmt.unitCode} – ${selectedStmt.recipientName}`
            : ''
        }
        subtitle={
          selectedStmt
            ? `Nutzungszeitraum: ${formatDateDe(selectedStmt.periodStart)} – ${formatDateDe(selectedStmt.periodEnd)} (${selectedStmt.occupancyDays}/${selectedStmt.totalPeriodDays} Tage)`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {selectedStmt && (
          <div className="space-y-4">
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Position</th>
                    <th className="px-3 py-2 text-right">Gesamt</th>
                    <th className="px-3 py-2">Schlüssel / Basis</th>
                    <th className="px-3 py-2">Anteil</th>
                    <th className="px-3 py-2 text-right">Betrag</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedStmt.lines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {line.label}
                        {line.betrkvParagraph && (
                          <span className="ml-1 text-slate-400">({line.betrkvParagraph})</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600">
                        {formatCents(line.totalCostCents)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {ALLOCATION_KEY_LABELS[line.allocationKey]} · {line.totalBasisLabel}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{line.unitShareLabel}</td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-900">
                        {formatCents(line.allocatedCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!selectedStmt.isVacancy && !isLocked && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Manuelle Vorauszahlungskorrektur (optional)
                </p>
                <div className="mt-2 flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs text-slate-600">Richtung</label>
                    <select
                      value={adjSign}
                      onChange={(e) => setAdjSign(Number(e.target.value) as 1 | -1)}
                      className="mt-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    >
                      <option value={1}>+ zusätzliche Vorauszahlung</option>
                      <option value={-1}>− Abzug Vorauszahlung</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600">Betrag (€)</label>
                    <input
                      type="text"
                      value={adjText}
                      onChange={(e) => setAdjText(e.target.value)}
                      className="mt-1 w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-xs text-slate-600">Notiz</label>
                    <input
                      type="text"
                      value={notesText}
                      onChange={(e) => setNotesText(e.target.value)}
                      placeholder="Grund der Korrektur"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => updateStmtMut.mutate(selectedStmt.id)}
                    disabled={updateStmtMut.isPending}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
                  >
                    Speichern
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <div className="text-sm">
                <span className="text-slate-600">Gesamtkosten: </span>
                <span className="font-semibold text-slate-900">
                  {formatCents(selectedStmt.totalCostCents)}
                </span>
                {!selectedStmt.isVacancy && (
                  <>
                    <span className="mx-2 text-slate-300">|</span>
                    <span className="text-slate-600">Vorauszahlungen: </span>
                    <span className="font-semibold text-slate-900">
                      {formatCents(selectedStmt.totalAdvanceCents)}
                    </span>
                    <span className="mx-2 text-slate-300">|</span>
                    <span className="text-slate-600">Saldo: </span>
                    <span
                      className={`font-bold ${
                        selectedStmt.balanceCents > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {selectedStmt.balanceCents > 0 ? '+' : ''}
                      {formatCents(selectedStmt.balanceCents)}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={api.getUtilityStatementPdfUrl(settlement.id, selectedStmt.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                >
                  <FileDown className="h-4 w-4" />
                  Mieter-PDF öffnen
                </a>
                <button
                  type="button"
                  onClick={() => archiveMut.mutate(selectedStmt.id)}
                  disabled={archiveMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Archive className="h-4 w-4" />
                  Im Belegarchiv speichern
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
