import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { DashboardSummary, HistoryEvent, LedgerData } from '../types/finance';
import { buildHistoryEvents, diffDays, roundMoney } from '../lib/finance';
import {
  EXPENSE_CATEGORY_LABELS,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from '../lib/malagasy';
import { downloadHistoryCsv, downloadSummaryPdf } from '../lib/export';

interface ReportsViewProps {
  ledger: LedgerData;
  summary: DashboardSummary;
}

const KIND_LABELS: Record<HistoryEvent['kind'], string> = {
  income: 'Vola miditra',
  expense: 'Vola mivoaka',
  receivable_repayment: 'Vola tafaverina',
  other_receivable_receipt: 'Vola raisina tsotra voaray',
  debt_repayment: 'Trosa naloa',
  savings_deposit: 'Tahiry nampidirina',
  savings_withdraw: 'Tahiry nalaina',
  transfer: 'Famindrana kaonty',
};

export const ReportsView: React.FC<ReportsViewProps> = ({ ledger, summary }) => {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | HistoryEvent['kind']>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [search, setSearch] = useState('');
  const [summaryRange, setSummaryRange] = useState<'daily' | 'weekly' | 'monthly' | 'quarterly'>('monthly');

  const allEvents = useMemo(() => buildHistoryEvents(ledger), [ledger]);
  const accountMap = useMemo(
    () => new Map(ledger.accounts.map((a) => [a.id, a.name])),
    [ledger.accounts]
  );

  const uniqueCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...Object.values(EXPENSE_CATEGORY_LABELS),
          ...allEvents.map((e) => e.categoryLabel),
        ])
      ),
    [allEvents]
  );

  const uniqueStatuses = useMemo(
    () => Array.from(new Set(allEvents.map((e) => e.statusLabel))),
    [allEvents]
  );

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const min = minAmount ? Number(minAmount) : null;
    const max = maxAmount ? Number(maxAmount) : null;

    return allEvents.filter((ev) => {
      if (dateFrom && ev.date < dateFrom) return false;
      if (dateTo && ev.date > dateTo) return false;
      if (kindFilter !== 'all' && ev.kind !== kindFilter) return false;
      if (categoryFilter !== 'all' && ev.categoryLabel !== categoryFilter) return false;
      if (statusFilter !== 'all' && ev.statusLabel !== statusFilter) return false;
      if (min !== null && Number.isFinite(min) && ev.amount < min) return false;
      if (max !== null && Number.isFinite(max) && ev.amount > max) return false;
      if (
        q &&
        !ev.title.toLowerCase().includes(q) &&
        !ev.categoryLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    allEvents,
    dateFrom,
    dateTo,
    kindFilter,
    categoryFilter,
    statusFilter,
    minAmount,
    maxAmount,
    search,
  ]);

  const periodTotals = useMemo(() => {
    const today = todayIsoDate();
    const daysWindow =
      summaryRange === 'daily'
        ? 0
        : summaryRange === 'weekly'
        ? 6
        : summaryRange === 'monthly'
        ? 30
        : 90;

    let income = 0;
    let expense = 0;
    let savings = 0;

    for (const ev of allEvents) {
      const delta = diffDays(ev.date, today);
      if (delta < 0 || delta > daysWindow) continue;
      if (ev.kind === 'income' && ev.statusLabel === 'Efa azo') {
        income = roundMoney(income + ev.amount);
      } else if (ev.kind === 'expense' && ev.statusLabel !== 'Efa nomanina') {
        expense = roundMoney(expense + ev.amount);
      } else if (ev.kind === 'savings_deposit') {
        savings = roundMoney(savings + ev.amount);
      }
    }
    return { income, expense, savings };
  }, [allEvents, summaryRange]);

  return (
    <div className="space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Tantara sy tatitra ara-bola
          </h2>
          <p className="mt-1 tv-page-desc">
            Fikarohana amin’ny antsipiriany ny fikirakirana vola rehetra ary fanondranana tatitra ho PDF sy tabilao CSV.
          </p>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:items-center gap-2 sm:shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => downloadHistoryCsv(filteredEvents, ledger)}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
            <span>Avoaka ho CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadSummaryPdf(ledger, summary, filteredEvents)}
            className="tv-btn-primary w-full sm:w-auto"
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>Avoaka ho PDF</span>
          </button>
        </div>
      </div>

      {/* Period Summary Selector */}
      <div className="tv-card space-y-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between min-w-0">
          <h3 className="tv-card-title text-sm sm:text-base min-w-0">
            Famintinana araka ny elanelam-potoana
          </h3>
          <div className="grid w-full grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-4 lg:inline-flex lg:w-auto items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 min-w-0">
            {(
              [
                ['daily', 'Isan’andro'],
                ['weekly', 'Isan-kerinandro'],
                ['monthly', 'Isam-bolana'],
                ['quarterly', 'Isan-telo volana'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSummaryRange(k)}
                className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2 sm:px-2.5 py-1 text-center text-[11px] sm:text-xs font-medium leading-tight transition-colors ${
                  summaryRange === k
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4">
          <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-3 sm:p-4 flex flex-wrap items-center justify-between gap-2 sm:block">
            <p className="text-xs text-slate-600">Vola niditra</p>
            <p className="sm:mt-1 tv-kpi-sub text-teal-800">
              {formatAriary(periodTotals.income)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-3 sm:p-4 flex flex-wrap items-center justify-between gap-2 sm:block">
            <p className="text-xs text-slate-600">Vola nivoaka</p>
            <p className="sm:mt-1 tv-kpi-sub text-slate-900">
              {formatAriary(periodTotals.expense)}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-3 sm:p-4 flex flex-wrap items-center justify-between gap-2 sm:block">
            <p className="text-xs text-slate-600">Tahiry nampidirina</p>
            <p className="sm:mt-1 tv-kpi-sub text-sky-800">
              {formatAriary(periodTotals.savings)}
            </p>
          </div>
        </div>
      </div>

      {/* Filters + Searchable Ledger */}
      <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-100 p-3.5 sm:p-5 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <label htmlFor="rep-search" className="block text-xs font-medium text-slate-600">
                Fikarohana
              </label>
              <input
                id="rep-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Lohateny na sokajy..."
                className="tv-input text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-kind" className="block text-xs font-medium text-slate-600">
                Karazan’asa
              </label>
              <select
                id="rep-kind"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | HistoryEvent['kind'])}
                className="tv-select text-xs sm:text-sm"
              >
                <option value="all">Rehetra</option>
                {Object.entries(KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-cat" className="block text-xs font-medium text-slate-600">
                Sokajy
              </label>
              <select
                id="rep-cat"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="tv-select text-xs sm:text-sm"
              >
                <option value="all">Sokajy rehetra</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-status" className="block text-xs font-medium text-slate-600">
                Sata
              </label>
              <select
                id="rep-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="tv-select text-xs sm:text-sm"
              >
                <option value="all">Sata rehetra</option>
                {uniqueStatuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="min-w-0">
              <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600">
                Nanomboka daty
              </label>
              <input
                id="rep-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="tv-input text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600">
                Hatrany amin’ny daty
              </label>
              <input
                id="rep-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="tv-input text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-min" className="block text-xs font-medium text-slate-600">
                Vola kely indrindra (Ar)
              </label>
              <input
                id="rep-min"
                type="number"
                min="0"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className="tv-input font-mono text-xs sm:text-sm"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="rep-max" className="block text-xs font-medium text-slate-600">
                Vola be indrindra (Ar)
              </label>
              <input
                id="rep-max"
                type="number"
                min="0"
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className="tv-input font-mono text-xs sm:text-sm"
              />
            </div>
          </div>
        </div>

        <div className="px-3.5 sm:px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Fikirakirana vola hita: {filteredEvents.length}</span>
          <span className="inline-flex items-center gap-1">
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Azo alaina ho CSV na PDF</span>
          </span>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
            Tsy misy tantara mifanaraka amin’ny sivana nofidianao.
          </div>
        ) : (
          <>
            {/* Mobile Compact Card Ledger */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredEvents.map((ev) => (
                <div key={ev.id} className="px-3.5 py-3.5 space-y-1 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 min-w-0 break-words flex-1">
                      {ev.title}
                    </p>
                    <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                      {formatAriary(ev.amount)}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 break-words">
                    {formatDateMg(ev.date)} · {ev.categoryLabel} · {KIND_LABELS[ev.kind]} ·{' '}
                    {accountMap.get(ev.accountId) ?? 'Kaonty'} · {ev.statusLabel}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop & Tablet Table Ledger (horizontally scrollable within table container only) */}
            <div className="hidden md:block w-full max-w-full overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Daty</th>
                    <th className="px-4 py-3 font-medium">Lohateny</th>
                    <th className="px-4 py-3 font-medium">Sokajy</th>
                    <th className="px-4 py-3 font-medium">Kaonty</th>
                    <th className="px-4 py-3 font-medium">Sata</th>
                    <th className="px-4 py-3 text-right font-medium">Vola</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {formatDateMg(ev.date)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{ev.title}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {ev.categoryLabel} · {KIND_LABELS[ev.kind]}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {accountMap.get(ev.accountId) ?? 'Kaonty'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{ev.statusLabel}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatAriary(ev.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
