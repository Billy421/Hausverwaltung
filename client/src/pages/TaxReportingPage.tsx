import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Save,
} from 'lucide-react';
import {
  ANLAGE_V_CATEGORY_LABELS,
  type AnlageVCategory,
  formatCents,
  formatDateDe,
  formatDateTimeDe,
} from '@hausverwaltung/shared';
import { EuroInput } from '../components/ui/EuroInput';
import { useToast } from '../components/ui/ToastProvider';
import { api, ApiError } from '../lib/api';

type ActiveTab = 'anlage-v' | 'reporting';

export function TaxReportingPage() {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const currentYear = new Date().getFullYear();

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [activeTab, setActiveTab] = useState<ActiveTab>('anlage-v');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>('all');

  const [afaCents, setAfaCents] = useState(0);
  const [otherIncomeCents, setOtherIncomeCents] = useState(0);
  const [otherIncomeNote, setOtherIncomeNote] = useState('');
  const [utilityRefundsCents, setUtilityRefundsCents] = useState(0);
  const [notes, setNotes] = useState('');

  const { data: years = [currentYear, currentYear - 1] } = useQuery({
    queryKey: ['tax-years'],
    queryFn: api.listTaxYears,
  });

  const { data: report, isLoading } = useQuery({
    queryKey: ['anlage-v', selectedYear],
    queryFn: () => api.getAnlageVReport(selectedYear),
  });

  useEffect(() => {
    if (report?.settings) {
      setAfaCents(report.settings.afaCents);
      setOtherIncomeCents(report.settings.otherIncomeCents);
      setOtherIncomeNote(report.settings.otherIncomeNote ?? '');
      setUtilityRefundsCents(report.settings.utilityRefundsCents);
      setNotes(report.settings.notes ?? '');
    }
  }, [report]);

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      api.updateTaxYearSettings(selectedYear, {
        afaCents,
        otherIncomeCents,
        otherIncomeNote: otherIncomeNote.trim() || null,
        utilityRefundsCents,
        notes: notes.trim() || null,
      }),
    onSuccess: async () => {
      showSuccess('Steuerjahr-Angaben gespeichert.');
      await queryClient.invalidateQueries({ queryKey: ['anlage-v', selectedYear] });
      await queryClient.invalidateQueries({ queryKey: ['tax-years'] });
    },
    onError: (err) => {
      showError(err instanceof ApiError ? err.message : 'Fehler beim Speichern.');
    },
  });

  const archivePdfMutation = useMutation({
    mutationFn: () => api.archiveAnlageVPdf(selectedYear),
    onSuccess: (doc) => {
      showSuccess(`PDF „${doc.title}“ in der Belegablage archiviert.`);
      queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => {
      showError(err instanceof ApiError ? err.message : 'Archivierung fehlgeschlagen.');
    },
  });

  const filteredExpenses = useMemo(() => {
    if (!report) return [];
    const q = expenseSearch.trim().toLowerCase();
    return report.expenseItems.filter((item) => {
      if (expenseCategoryFilter !== 'all' && item.anlageVCategory !== expenseCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.vendorName ?? '').toLowerCase().includes(q) ||
        item.costCategoryName.toLowerCase().includes(q) ||
        (item.invoiceNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [report, expenseSearch, expenseCategoryFilter]);

  const maxMonthlyBarCents = useMemo(() => {
    if (!report) return 100;
    const maxVal = report.monthlyCashflow.reduce(
      (acc, m) => Math.max(acc, m.incomeCents, m.expenseCents),
      0
    );
    return maxVal > 0 ? maxVal : 100;
  }, [report]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Steuer (Anlage V) & Reporting</h1>
          <p className="mt-1 text-sm text-slate-500">
            Zufluss-/Abflussprinzip nach § 11 EStG, Jahres-Cashflow & Export für Steuerberater / ELSTER
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Steuerjahr auswählen"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-emerald-600 focus:outline-none"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                Steuerjahr {y}
              </option>
            ))}
          </select>

          <a
            href={api.getAnlageVPdfUrl(selectedYear, true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-rose-600" />
            PDF
          </a>

          <button
            type="button"
            onClick={() => archivePdfMutation.mutate()}
            disabled={archivePdfMutation.isPending}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Archive className="h-4 w-4 text-emerald-700" />
            {archivePdfMutation.isPending ? 'Archiviert…' : 'Archivieren'}
          </button>

          <a
            href={api.getAnlageVCsvUrl(selectedYear)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Download className="h-4 w-4" />
            CSV-Export
          </a>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200">
        <nav className="-mb-px flex gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('anlage-v')}
            className={`inline-flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
              activeTab === 'anlage-v'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Anlage V (§ 11 EStG)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reporting')}
            className={`inline-flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
              activeTab === 'reporting'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Jahres-Reporting & Cashflow
          </button>
        </nav>
      </div>

      {isLoading || !report ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Lade Auswertung für {selectedYear}…
        </div>
      ) : (
        <>
          {/* KPI Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Einnahmen (Zufluss)
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {formatCents(report.income.totalIncomeCents)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {report.income.paymentCount} zugeordnete Mieteingänge
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Werbungskosten (Abfluss + AfA)
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {formatCents(report.expenses.totalExpensesCents)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {report.expenses.expenseCount} Ausgaben · inkl. {formatCents(report.expenses.afaCents)} AfA
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Einkünfte (Überschuss / Verlust)
              </p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  report.netResultCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatCents(report.netResultCents)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Anlage V · Steuernummer: {report.property.taxNumber ?? 'fehlt'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Kautionen (durchlaufend)
              </p>
              <p className="mt-1 text-lg font-semibold text-slate-800">
                +{formatCents(report.plausibility.depositInflowCents)} / -
                {formatCents(report.plausibility.depositPayoutCents)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Nicht in Anlage V enthalten
              </p>
            </div>
          </div>

          {/* Plausibility warnings */}
          {(report.plausibility.unassignedIncomeCount > 0 || report.plausibility.missingTaxNumber) && (
            <div className="space-y-2">
              {report.plausibility.unassignedIncomeCount > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-medium">
                      {report.plausibility.unassignedIncomeCount} positive Bankumsätze im Jahr {selectedYear} sind noch nicht vollständig zugeordnet ({formatCents(report.plausibility.unassignedIncomeCents)}).
                    </p>
                    <p className="mt-0.5 text-xs text-amber-800">
                      Nur zugeordnete Mietzahlungen fließen nach § 11 EStG in die Einnahmen der Anlage V ein.
                    </p>
                  </div>
                </div>
              )}
              {report.plausibility.missingTaxNumber && (
                <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <p>
                    In den Objektdaten ist noch keine Steuernummer hinterlegt. Sie können diese unter „Objektdaten“ ergänzen.
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'anlage-v' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Einnahmen */}
                <div className="rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-3.5">
                    <h2 className="text-base font-semibold text-slate-900">
                      Einnahmen (§ 11 EStG Zufluss)
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium text-slate-800">Kaltmieten Wohnungen</p>
                        <p className="text-xs text-slate-500">Zeile 9</p>
                      </div>
                      <span className="font-medium text-slate-900">
                        {formatCents(report.income.coldRentApartmentsCents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium text-slate-800">
                          Kaltmieten Stellplätze / Garagen / Gewerbe
                        </p>
                        <p className="text-xs text-slate-500">Zeile 10</p>
                      </div>
                      <span className="font-medium text-slate-900">
                        {formatCents(report.income.coldRentOtherUnitsCents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium text-slate-800">
                          Vereinnahmte Umlagen / NK-Vorauszahlungen
                        </p>
                        <p className="text-xs text-slate-500">Zeile 13</p>
                      </div>
                      <span className="font-medium text-slate-900">
                        {formatCents(report.income.utilityAdvancesReceivedCents)}
                      </span>
                    </div>
                    {report.income.utilityRefundsCents > 0 && (
                      <div className="flex items-center justify-between px-5 py-3 text-rose-700">
                        <div>
                          <p className="font-medium">Abzgl. erstattete NK-Guthaben</p>
                          <p className="text-xs text-rose-500">Zeile 13 (Minderung)</p>
                        </div>
                        <span className="font-medium">
                          -{formatCents(report.income.utilityRefundsCents)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium text-slate-800">
                          Sonstige Einnahmen
                          {report.income.otherIncomeNote ? ` (${report.income.otherIncomeNote})` : ''}
                        </p>
                        <p className="text-xs text-slate-500">Zeile 14 / 15</p>
                      </div>
                      <span className="font-medium text-slate-900">
                        {formatCents(report.income.otherIncomeCents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between bg-emerald-50/70 px-5 py-3.5 font-semibold text-emerald-900">
                      <span>Summe Einnahmen (Zeile 21)</span>
                      <span>{formatCents(report.income.totalIncomeCents)}</span>
                    </div>
                  </div>
                </div>

                {/* Werbungskosten */}
                <div className="rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-3.5">
                    <h2 className="text-base font-semibold text-slate-900">
                      Werbungskosten (§ 11 EStG Abfluss)
                    </h2>
                  </div>
                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="font-medium text-slate-800">Gebäude-AfA (Abschreibung)</p>
                        <p className="text-xs text-slate-500">Zeile 33</p>
                      </div>
                      <span className="font-medium text-slate-900">
                        {formatCents(report.expenses.afaCents)}
                      </span>
                    </div>
                    {report.expenses.categories.map((cat) => (
                      <div key={cat.category} className="flex items-center justify-between px-5 py-3">
                        <div>
                          <p className="font-medium text-slate-800">
                            {cat.label}
                            <span className="ml-2 text-xs font-normal text-slate-400">
                              ({cat.expenseCount})
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">{cat.anlageVLine}</p>
                        </div>
                        <span className="font-medium text-slate-900">
                          {formatCents(cat.totalCents)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between bg-slate-100 px-5 py-3.5 font-semibold text-slate-900">
                      <span>Summe Werbungskosten (Zeile 51)</span>
                      <span>{formatCents(report.expenses.totalExpensesCents)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Steuerjahr-Zusatzangaben (AfA, Sonstiges) */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Steuerjahr-Zusatzangaben ({selectedYear})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Ergänzende Positionen für Anlage V, die nicht aus einzelnen Kontobuchungen stammen
                    </p>
                  </div>
                  {report.settings.updatedAt && (
                    <span className="text-xs text-slate-400">
                      Zuletzt gespeichert: {formatDateTimeDe(report.settings.updatedAt)}
                    </span>
                  )}
                </div>

                <form
                  className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveSettingsMutation.mutate();
                  }}
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Gebäude-AfA (Zeile 33)
                    </label>
                    <div className="mt-1">
                      <EuroInput valueCents={afaCents} onChangeCents={setAfaCents} />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Erstattete NK-Guthaben
                    </label>
                    <div className="mt-1">
                      <EuroInput
                        valueCents={utilityRefundsCents}
                        onChangeCents={setUtilityRefundsCents}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Sonstige Einnahmen (z. B. NK-Nachzahlung)
                    </label>
                    <div className="mt-1">
                      <EuroInput
                        valueCents={otherIncomeCents}
                        onChangeCents={setOtherIncomeCents}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Bezeichnung sonstige Einnahmen
                    </label>
                    <input
                      type="text"
                      value={otherIncomeNote}
                      onChange={(e) => setOtherIncomeNote(e.target.value)}
                      placeholder="z. B. NK-Nachzahlung 2025"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-700">
                      Notizen für Steuerberater / Unterlagen
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optionale Hinweise zum Steuerjahr"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={saveSettingsMutation.isPending}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Save className="h-4 w-4" />
                      {saveSettingsMutation.isPending ? 'Speichert…' : 'Angaben speichern'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Ausgaben Einzelaufstellung */}
              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Einzelaufstellung Ausgaben ({filteredExpenses.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Maßgeblich ist das Zahlungsdatum (Abflussprinzip § 11 EStG)
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={expenseSearch}
                      onChange={(e) => setExpenseSearch(e.target.value)}
                      placeholder="Suchen…"
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                    />
                    <select
                      value={expenseCategoryFilter}
                      onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="all">Alle Anlage-V-Kategorien</option>
                      {(Object.keys(ANLAGE_V_CATEGORY_LABELS) as AnlageVCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {ANLAGE_V_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredExpenses.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    Keine Ausgaben im Zahlungsjahr {selectedYear} gefunden.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Zahlung</th>
                          <th className="px-4 py-3">Bezeichnung</th>
                          <th className="px-4 py-3">Anlage V</th>
                          <th className="px-4 py-3">Einheit</th>
                          <th className="px-4 py-3 text-right">Betrag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredExpenses.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                              {formatDateDe(item.paymentDate)}
                            </td>
                            <td className="px-4 py-2.5">
                              <p className="font-medium text-slate-900">{item.title}</p>
                              <p className="text-xs text-slate-500">
                                {item.costCategoryName}
                                {item.vendorName ? ` · ${item.vendorName}` : ''}
                                {item.invoiceNumber ? ` · Rg. ${item.invoiceNumber}` : ''}
                              </p>
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-600">
                              {ANLAGE_V_CATEGORY_LABELS[item.anlageVCategory]}
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-600">
                              {item.unitCode ?? 'Gesamtobjekt'}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium text-slate-900">
                              {formatCents(item.amountCents)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Bar chart */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Monatlicher Cashflow {selectedYear}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Gegenüberstellung von zugeordneten Einnahmen (Zufluss) und bezahlten Ausgaben (Abfluss)
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
                      Einnahmen
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                      Ausgaben
                    </span>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-12 items-end gap-2 border-b border-slate-200 pb-2 pt-4">
                  {report.monthlyCashflow.map((m) => {
                    const incomeHeight = Math.round((m.incomeCents / maxMonthlyBarCents) * 140);
                    const expenseHeight = Math.round((m.expenseCents / maxMonthlyBarCents) * 140);
                    return (
                      <div key={m.month} className="flex flex-col items-center gap-1">
                        <div className="flex h-36 items-end gap-1">
                          <div
                            title={`Einnahmen ${m.monthLabel}: ${formatCents(m.incomeCents)}`}
                            style={{ height: `${Math.max(incomeHeight, m.incomeCents > 0 ? 4 : 0)}px` }}
                            className="w-2.5 rounded-t bg-emerald-600 sm:w-3.5"
                          />
                          <div
                            title={`Ausgaben ${m.monthLabel}: ${formatCents(m.expenseCents)}`}
                            style={{ height: `${Math.max(expenseHeight, m.expenseCents > 0 ? 4 : 0)}px` }}
                            className="w-2.5 rounded-t bg-rose-500 sm:w-3.5"
                          />
                        </div>
                        <span className="text-[11px] font-medium text-slate-500">
                          {m.monthLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Monthly table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Monat</th>
                      <th className="px-4 py-3 text-right">Soll-Miete</th>
                      <th className="px-4 py-3 text-right">Einnahmen (Zufluss)</th>
                      <th className="px-4 py-3 text-right">Inkassoquote</th>
                      <th className="px-4 py-3 text-right">Ausgaben (Abfluss)</th>
                      <th className="px-4 py-3 text-right">Netto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.monthlyCashflow.map((m) => (
                      <tr key={m.month} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {m.monthLabel} {selectedYear}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-600">
                          {formatCents(m.billedRentCents)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-emerald-700">
                          {formatCents(m.incomeCents)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-600">
                          {m.collectionRatePercent}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-rose-700">
                          {formatCents(m.expenseCents)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold ${
                            m.netCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatCents(m.netCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Category breakdown */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-semibold text-slate-900">
                  Ausgabenverteilung nach Anlage-V-Kategorie
                </h2>
                <div className="mt-4 space-y-3">
                  {report.expenses.categories.map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-700">
                          {cat.label} ({cat.anlageVLine})
                        </span>
                        <span className="text-slate-900">
                          {formatCents(cat.totalCents)} ({cat.sharePercent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-600"
                          style={{ width: `${Math.min(100, cat.sharePercent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
