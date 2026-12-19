import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Check,
  Download,
  FileUp,
  Landmark,
  Link2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BANK_TX_STATUS_LABELS,
  DEPOSIT_TX_TYPE_LABELS,
  currentBillingMonth,
  formatBillingMonthDe,
  formatCents,
  formatDateDe,
  type BankTransactionDetail,
  type BankTransactionStatus,
  type BankTransactionSuggestion,
  type DepositTransactionType,
} from '@hausverwaltung/shared';
import { EmptyState } from '../ui/EmptyState';
import { EuroInput } from '../ui/EuroInput';
import { Modal } from '../ui/Modal';
import { BankTxStatusBadge } from '../ui/StatusBadge';
import { useToast } from '../ui/ToastProvider';
import { api } from '../../lib/api';

export function BankTransactionsTab() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();

  const [statusFilter, setStatusFilter] = useState<BankTransactionStatus | ''>('');
  const [search, setSearch] = useState('');
  const [csvText, setCsvText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  // Manual Allocation Modal
  const [allocTarget, setAllocTarget] = useState<BankTransactionDetail | null>(null);
  const [allocMode, setAllocMode] = useState<'rent' | 'deposit'>('rent');
  const [allocMonth, setAllocMonth] = useState(currentBillingMonth());
  const [selectedChargeId, setSelectedChargeId] = useState<number>(0);
  const [selectedDepositLeaseId, setSelectedDepositLeaseId] = useState<number>(0);
  const [depositType, setDepositType] = useState<DepositTransactionType>('payment_in');
  const [allocAmountCents, setAllocAmountCents] = useState(0);
  const [allocNotes, setAllocNotes] = useState('');

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ['bank-transactions', statusFilter, search],
    queryFn: () =>
      api.listBankTransactions({
        status: statusFilter || undefined,
        search: search || undefined,
      }),
  });

  const { data: allocMonthOverview } = useQuery({
    queryKey: ['rent-charges', allocMonth],
    queryFn: () => api.getRentCharges({ month: allocMonth }),
    enabled: Boolean(allocTarget) && allocMode === 'rent',
  });

  const { data: depositLeases = [] } = useQuery({
    queryKey: ['deposits'],
    queryFn: api.listDepositOverview,
    enabled: Boolean(allocTarget) && allocMode === 'deposit',
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['bank-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['rent-charges'] });
    queryClient.invalidateQueries({ queryKey: ['deposits'] });
    queryClient.invalidateQueries({ queryKey: ['leases'] });
    queryClient.invalidateQueries({ queryKey: ['dunning'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const importMutation = useMutation({
    mutationFn: (text: string) => api.importBankCsv(text),
    onSuccess: (res) => {
      invalidateAll();
      setCsvText('');
      setShowImportBox(false);
      showSuccess(
        `CSV importiert: ${res.importedCount} neu, ${res.duplicateCount} Duplikate, ${res.skippedCount} übersprungen.`
      );
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'CSV-Import fehlgeschlagen.');
    },
  });

  const quickAcceptMutation = useMutation({
    mutationFn: ({
      tx,
      suggestion,
    }: {
      tx: BankTransactionDetail;
      suggestion: BankTransactionSuggestion;
    }) => {
      const amount = Math.min(tx.remainingCents, suggestion.openCents);
      if (suggestion.type === 'rent_charge' && suggestion.rentChargeId) {
        return api.allocateBankTransaction(tx.id, {
          allocations: [{ rentChargeId: suggestion.rentChargeId, amountCents: amount }],
        });
      }
      return api.allocateBankTransactionDeposit(tx.id, {
        leaseId: suggestion.leaseId,
        transactionType: 'payment_in',
        amountCents: amount,
      });
    },
    onSuccess: () => {
      invalidateAll();
      showSuccess('Zuordnungsvorschlag übernommen.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Zuordnung fehlgeschlagen.');
    },
  });

  const manualAllocMutation = useMutation({
    mutationFn: () => {
      if (!allocTarget) throw new Error('Kein Bankumsatz ausgewählt.');
      if (allocMode === 'rent') {
        if (!selectedChargeId) throw new Error('Bitte eine Sollstellung auswählen.');
        return api.allocateBankTransaction(allocTarget.id, {
          allocations: [
            {
              rentChargeId: selectedChargeId,
              amountCents: allocAmountCents,
              notes: allocNotes.trim() || null,
            },
          ],
        });
      }
      if (!selectedDepositLeaseId) throw new Error('Bitte einen Mietvertrag auswählen.');
      return api.allocateBankTransactionDeposit(allocTarget.id, {
        leaseId: selectedDepositLeaseId,
        transactionType: depositType,
        amountCents: allocAmountCents,
        notes: allocNotes.trim() || null,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setAllocTarget(null);
      showSuccess('Bankumsatz zugeordnet.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Zuordnung fehlgeschlagen.');
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'ignored' | 'unassigned' }) =>
      api.updateBankTransaction(id, { status }),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Status aktualisiert.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.');
    },
  });

  const deleteTxMutation = useMutation({
    mutationFn: (id: number) => api.deleteBankTransaction(id),
    onSuccess: () => {
      invalidateAll();
      showSuccess('Bankumsatz gelöscht.');
    },
    onError: (err) => {
      showError(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    },
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buffer);
    if (text.includes('\uFFFD')) {
      text = new TextDecoder('windows-1252').decode(buffer);
    }
    setCsvText(text);
    setShowImportBox(true);
    e.target.value = '';
  };

  const downloadSampleCsv = () => {
    const month = currentBillingMonth();
    const [y, m] = month.split('-');
    const sample = [
      'Buchungstag;Valutadatum;Auftraggeber/Empfänger;IBAN;Verwendungszweck;Betrag',
      `03.${m}.${y};03.${m}.${y};Sabine Krämer;DE89370400440532013001;Miete WE 01 ${m}/${y};915,00`,
      `04.${m}.${y};04.${m}.${y};Lukas Weber;DE12500105170648489890;Miete WE 02 ${month};675,00`,
      `05.${m}.${y};05.${m}.${y};Stadtwerke Münster;DE99400501500000123456;Abschlag Allgemeinstrom;-145,80`,
    ].join('\r\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beispiel-kontoauszug-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openAllocModal = (tx: BankTransactionDetail) => {
    setAllocTarget(tx);
    setAllocMode('rent');
    setAllocMonth(tx.bookingDate.slice(0, 7));
    setSelectedChargeId(tx.suggestions[0]?.rentChargeId ?? 0);
    setSelectedDepositLeaseId(tx.suggestions[0]?.leaseId ?? 0);
    setDepositType('payment_in');
    setAllocAmountCents(tx.remainingCents);
    setAllocNotes('');
  };

  return (
    <div className="space-y-5">
      {/* Import Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              CSV-Kontoauszugsimport & Zahlungsabgleich
            </h2>
            <p className="text-xs text-slate-500">
              Unterstützt gängige deutsche Bank-CSV-Exporte (Sparkasse, VR-Bank, DKB, ING) mit automatischer Duplikat-Erkennung.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Beispiel-CSV
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800">
              <FileUp className="h-3.5 w-3.5" />
              CSV-Datei wählen
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowImportBox((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {showImportBox ? 'Textfeld schließen' : 'CSV einfügen'}
            </button>
          </div>
        </div>

        {showImportBox && (
          <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="CSV-Inhalt hier einfügen (z. B. Buchungstag;Auftraggeber;IBAN;Verwendungszweck;Betrag)…"
              className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => importMutation.mutate(csvText)}
                disabled={importMutation.isPending || !csvText.trim()}
                className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {importMutation.isPending ? 'Importiere…' : 'CSV jetzt importieren'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['', 'Alle'],
              ['unassigned', BANK_TX_STATUS_LABELS.unassigned],
              ['partial', BANK_TX_STATUS_LABELS.partial],
              ['assigned', BANK_TX_STATUS_LABELS.assigned],
              ['ignored', BANK_TX_STATUS_LABELS.ignored],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val || 'all'}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === val
                  ? 'bg-emerald-700 text-white'
                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, IBAN, Zweck suchen…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      {/* Transactions List */}
      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : transactions.length === 0 ? (
        <EmptyState
          icon={<Landmark className="h-6 w-6" />}
          title="Keine Bankumsätze vorhanden"
          description="Laden Sie einen CSV-Kontoauszug hoch, um Mietzahlungen automatisch erkennen und zuordnen zu lassen."
        />
      ) : (
        <div className="space-y-3">
          {transactions.map((tx) => (
            <div
              key={tx.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      {formatDateDe(tx.bookingDate)}
                    </span>
                    <BankTxStatusBadge status={tx.status} />
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {tx.source === 'csv_import' ? 'CSV-Import' : 'Manuell'}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    {tx.counterpartyName || 'Unbekannter Auftraggeber'}
                    {tx.counterpartyIban && (
                      <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                        {tx.counterpartyIban}
                      </span>
                    )}
                  </p>
                  {tx.purpose && <p className="text-xs text-slate-600">{tx.purpose}</p>}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`text-base font-bold tabular-nums ${
                      tx.amountCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {tx.amountCents >= 0 ? '+' : ''}
                    {formatCents(tx.amountCents)}
                  </span>
                  {tx.remainingCents > 0 && tx.allocatedCents > 0 && (
                    <span className="text-xs tabular-nums text-slate-500">
                      Noch offen: {formatCents(tx.remainingCents)}
                    </span>
                  )}
                </div>
              </div>

              {/* Existing allocations */}
              {tx.allocations.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                  {tx.allocations.map((al) => (
                    <span
                      key={`${al.kind}-${al.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
                    >
                      <Check className="h-3 w-3" />
                      {al.kind === 'rent'
                        ? `Miete ${al.unitCode} (${formatBillingMonthDe(al.billingMonth)})`
                        : al.kind === 'expense'
                          ? `Ausgabe ${al.expenseTitle ?? `#${al.expenseId ?? al.id}`}${al.unitCode ? ` (${al.unitCode})` : ''}`
                          : `Kaution ${al.unitCode} (${DEPOSIT_TX_TYPE_LABELS[al.depositTransactionType ?? 'payment_in']})`}
                      : {formatCents(al.amountCents)}
                    </span>
                  ))}
                </div>
              )}

              {/* Suggestions */}
              {tx.suggestions.length > 0 && tx.remainingCents > 0 && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                  <p className="flex items-center gap-1 text-xs font-medium text-slate-600">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Zuordnungsvorschläge:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {tx.suggestions.map((s, idx) => (
                      <div
                        key={`${s.type}-${s.leaseId}-${s.rentChargeId ?? idx}`}
                        className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-1.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">
                            {s.type === 'rent_charge'
                              ? `${s.unitCode} · ${formatBillingMonthDe(s.billingMonth)}`
                              : `Kaution ${s.unitCode}`}
                          </span>
                          <span className="ml-1.5 text-slate-600">
                            ({s.tenantNames.join(', ')}) · Offen {formatCents(s.openCents)}
                          </span>
                          <p className="text-[11px] text-slate-500">{s.reasons.join(' · ')}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => quickAcceptMutation.mutate({ tx, suggestion: s })}
                          disabled={quickAcceptMutation.isPending}
                          className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          Übernehmen
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-2.5">
                {tx.amountCents > 0 && tx.remainingCents > 0 && tx.status !== 'ignored' && (
                  <button
                    type="button"
                    onClick={() => openAllocModal(tx)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Manuell zuordnen
                  </button>
                )}
                {tx.status === 'unassigned' && tx.allocatedCents === 0 && (
                  <button
                    type="button"
                    onClick={() => statusMutation.mutate({ id: tx.id, status: 'ignored' })}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Ignorieren
                  </button>
                )}
                {tx.status === 'ignored' && (
                  <button
                    type="button"
                    onClick={() => statusMutation.mutate({ id: tx.id, status: 'unassigned' })}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reaktivieren
                  </button>
                )}
                {tx.allocatedCents === 0 && (
                  <button
                    type="button"
                    onClick={() => deleteTxMutation.mutate(tx.id)}
                    className="inline-flex items-center gap-1 rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                    title="Umsatz löschen"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Manual Allocation Modal */}
      <Modal
        open={Boolean(allocTarget)}
        onClose={() => setAllocTarget(null)}
        title="Bankumsatz zuordnen"
      >
        {allocTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              manualAllocMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <p className="font-semibold">
                {allocTarget.counterpartyName || 'Unbekannt'} ·{' '}
                {formatCents(allocTarget.amountCents)}
              </p>
              <p className="mt-0.5 text-slate-500">
                Verfügbar zur Zuordnung: {formatCents(allocTarget.remainingCents)}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAllocMode('rent')}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium ${
                  allocMode === 'rent'
                    ? 'bg-emerald-700 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                Miet-Sollstellung
              </button>
              <button
                type="button"
                onClick={() => setAllocMode('deposit')}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium ${
                  allocMode === 'deposit'
                    ? 'bg-emerald-700 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                Kautionsbuchung
              </button>
            </div>

            {allocMode === 'rent' ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Monat</label>
                  <input
                    type="month"
                    value={allocMonth}
                    onChange={(e) => setAllocMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Sollstellung *
                  </label>
                  <select
                    required
                    value={selectedChargeId || ''}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setSelectedChargeId(id);
                      const ch = allocMonthOverview?.charges.find((c) => c.id === id);
                      if (ch && ch.openCents > 0) {
                        setAllocAmountCents(Math.min(allocTarget.remainingCents, ch.openCents));
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Bitte wählen…</option>
                    {(allocMonthOverview?.charges ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.unitCode} ({c.tenantNames.join(', ')}) – Offen: {formatCents(c.openCents)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Mietvertrag *
                  </label>
                  <select
                    required
                    value={selectedDepositLeaseId || ''}
                    onChange={(e) => setSelectedDepositLeaseId(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Bitte wählen…</option>
                    {depositLeases.map((d) => (
                      <option key={d.leaseId} value={d.leaseId}>
                        {d.unitCode} ({d.tenantNames.join(', ')}) – Offen Kaution:{' '}
                        {formatCents(d.openCents)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Buchungsart
                  </label>
                  <select
                    value={depositType}
                    onChange={(e) => setDepositType(e.target.value as DepositTransactionType)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="payment_in">Einzahlung</option>
                    <option value="interest">Zinsen</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Zuzuordnender Betrag (€) *
              </label>
              <EuroInput
                valueCents={allocAmountCents}
                onChangeCents={setAllocAmountCents}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Notiz</label>
              <input
                type="text"
                value={allocNotes}
                onChange={(e) => setAllocNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAllocTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={manualAllocMutation.isPending || allocAmountCents <= 0}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Zuordnen
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
