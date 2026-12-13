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
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Tantara sy tatitra ara-bola
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Fikarohana amin’ny antsipiriany ny fikirakirana vola rehetra ary fanondranana tatitra ho PDF sy tabilao CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadHistoryCsv(filteredEvents, ledger)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-4 w-4 text-teal-700" />
            <span>Avoaka ho tabilao CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadSummaryPdf(ledger, summary, filteredEvents)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <FileText className="h-4 w-4" />
            <span>Avoaka ho rakitra PDF</span>
          </button>
        </div>
      </div>

      {/* Period Summary Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Famintinana araka ny elanelam-potoana
          </h3>
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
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
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  summaryRange === k
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Vola niditra</p>
            <p className="mt-1 font-mono text-xl font-semibold text-teal-800 tabular-nums">
              {formatAriary(periodTotals.income)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Vola nivoaka</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {formatAriary(periodTotals.expense)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs text-slate-500">Tahiry nampidirina</p>
            <p className="mt-1 font-mono text-xl font-semibold text-sky-800 tabular-nums">
              {formatAriary(periodTotals.savings)}
            </p>
          </div>
        </div>
      </div>

      {/* Filters + Searchable Ledger */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-5 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="rep-search" className="block text-xs font-medium text-slate-600">
                Fikarohana
              </label>
              <input
                id="rep-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Lohateny na sokajy..."
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label htmlFor="rep-kind" className="block text-xs font-medium text-slate-600">
                Karazan’asa
              </label>
              <select
                id="rep-kind"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | HistoryEvent['kind'])}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="all">Rehetra</option>
                {Object.entries(KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rep-cat" className="block text-xs font-medium text-slate-600">
                Sokajy
              </label>
              <select
                id="rep-cat"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="all">Sokajy rehetra</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rep-status" className="block text-xs font-medium text-slate-600">
                Sata
              </label>
              <select
                id="rep-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600">
                Nanomboka daty
              </label>
              <input
                id="rep-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600">
                Hatrany amin’ny daty
              </label>
              <input
                id="rep-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label htmlFor="rep-min" className="block text-xs font-medium text-slate-600">
                Vola kely indrindra (Ar)
              </label>
              <input
                id="rep-min"
                type="number"
                min="0"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="rep-max" className="block text-xs font-medium text-slate-600">
                Vola be indrindra (Ar)
              </label>
              <input
                id="rep-max"
                type="number"
                min="0"
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>Fikirakirana vola hita: {filteredEvents.length}</span>
          <span className="inline-flex items-center gap-1">
            <Download className="h-3.5 w-3.5" />
            <span>Azo alaina ho CSV na PDF</span>
          </span>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Tsy misy tantara mifanaraka amin’ny sivana nofidianao.
          </div>
        ) : (
          <div className="overflow-x-auto">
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
        )}
      </div>
    </div>
  );
};
