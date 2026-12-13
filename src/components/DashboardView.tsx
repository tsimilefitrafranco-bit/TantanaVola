import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Info,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  AppNotification,
  AppSection,
  DashboardSummary,
  FinancialAdviceItem,
  LedgerData,
  OverviewPeriod,
} from '../types/finance';
import {
  EXPENSE_CATEGORY_LABELS,
  formatAriary,
  formatDateMg,
} from '../lib/malagasy';
import { roundMoney } from '../lib/finance';

interface DashboardViewProps {
  ledger: LedgerData;
  summary: DashboardSummary;
  period: OverviewPeriod;
  onChangePeriod: (p: OverviewPeriod) => void;
  reminders: AppNotification[];
  advice: FinancialAdviceItem[];
  onNavigate: (section: AppSection) => void;
  onQuickAddIncome: () => void;
  onQuickAddExpense: () => void;
}

const PERIOD_LABELS: Record<OverviewPeriod, string> = {
  daily: 'Androany',
  weekly: 'Ity herinandro ity',
  monthly: 'Ity volana ity',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  ledger,
  summary,
  period,
  onChangePeriod,
  reminders,
  advice,
  onNavigate,
  onQuickAddIncome,
  onQuickAddExpense,
}) => {
  const categoryBreakdown = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const exp of ledger.expenses) {
      if (exp.actualPaidAmount <= 0) continue;
      totals[exp.category] = roundMoney(
        (totals[exp.category] ?? 0) + exp.actualPaidAmount
      );
    }
    const entries = Object.entries(totals)
      .map(([cat, amount]) => ({
        cat,
        label:
          EXPENSE_CATEGORY_LABELS[cat as keyof typeof EXPENSE_CATEGORY_LABELS] ?? cat,
        amount,
      }))
      .sort((a, b) => b.amount - a.amount);
    const maxVal = Math.max(1, ...entries.map((e) => e.amount));
    return { entries, maxVal };
  }, [ledger.expenses]);

  const incomeVsExpenseMax = Math.max(
    1,
    summary.totalIncomeReceived,
    summary.totalExpensesPaid,
    summary.totalSavings
  );

  const urgentReminders = reminders.slice(0, 5);

  const primaryKpis = [
    {
      label: 'Vola ananana ankehitriny',
      value: formatAriary(summary.availableMoney),
      note: 'Vola fototra + vola efa niditra − vola efa nivoaka',
      emphasis: 'primary' as const,
    },
    {
      label: 'Vola azo ampiasaina am-pilaminana',
      value: formatAriary(summary.safelySpendable),
      note: 'Rehefa nesorina ny tahiry sy adidy maika',
      emphasis: summary.safelySpendable < 0 ? ('danger' as const) : ('positive' as const),
    },
    {
      label: 'Vola efa niditra',
      value: formatAriary(summary.totalIncomeReceived),
      note: `Tamin’ity vanim-potoana ity: ${formatAriary(summary.periodIncome)}`,
      emphasis: 'positive' as const,
    },
    {
      label: 'Vola efa nivoaka',
      value: formatAriary(summary.totalExpensesPaid),
      note: `Tamin’ity vanim-potoana ity: ${formatAriary(summary.periodExpenses)}`,
      emphasis: 'neutral' as const,
    },
  ];

  const secondaryMetrics = [
    {
      label: 'Vola mbola andrasana hiditra',
      value: formatAriary(summary.totalIncomeExpected),
      actionLabel: 'Hijery vola miditra',
      section: 'income' as AppSection,
    },
    {
      label: 'Vola mbola tokony horaisina',
      value: formatAriary(summary.totalReceivablesOutstanding),
      actionLabel: 'Hijery olona manan-trosa',
      section: 'receivables' as AppSection,
    },
    {
      label: 'Trosa mbola tokony haloavina',
      value: formatAriary(summary.totalDebtsOutstanding),
      actionLabel: 'Hijery trosa haloavana',
      section: 'expenses' as AppSection,
    },
    {
      label: 'Fandaniana mbola nomanina',
      value: formatAriary(summary.totalUpcomingExpenses),
      actionLabel: 'Hijery fandaniana',
      section: 'expenses' as AppSection,
    },
    {
      label: 'Tahiry voaangona',
      value: formatAriary(summary.totalSavings),
      actionLabel: 'Hijery tahiry',
      section: 'savings' as AppSection,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Summary Row + Period Filter */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            Topi-maso ny toe-bolanao
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Fanavahana mazava ny vola tena eo am-pelatanana, ny vola andrasana, ary ny adidy tsy maintsy atao.
          </p>
        </div>

        <div
          role="group"
          aria-label="Safidy vanim-potoana"
          className="inline-flex items-center gap-1 self-start rounded-lg border border-slate-200 bg-slate-100 p-1"
        >
          {(['daily', 'weekly', 'monthly'] as OverviewPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChangePeriod(p)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                period === p
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      {/* Primary 4 Financial Indicators */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {primaryKpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
          >
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p
              className={`mt-2 font-mono text-base sm:text-2xl font-semibold tabular-nums tracking-tight ${
                kpi.emphasis === 'danger'
                  ? 'text-red-700'
                  : kpi.emphasis === 'positive'
                  ? 'text-teal-800'
                  : 'text-slate-900'
              }`}
            >
              {kpi.value}
            </p>
            <p className="mt-1.5 text-[11px] sm:text-xs text-slate-500">{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* Remaining 5 Core Metrics in Clean Ledger Grid */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Tondro ara-bola feno ({PERIOD_LABELS[period]})
          </h3>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onQuickAddIncome}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap shrink-0"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              <span>Hampiditra vola</span>
            </button>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <button
              type="button"
              onClick={onQuickAddExpense}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:underline whitespace-nowrap shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>Hanoratra fandaniana</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-5 md:divide-x md:divide-y-0">
          {secondaryMetrics.map((m) => (
            <div key={m.label} className="p-4 flex flex-col justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500">{m.label}</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {m.value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(m.section)}
                className="self-start text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap"
              >
                {m.actionLabel} →
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Charts + Upcoming Payment Reminders */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Income vs Expense & Category SVG Charts */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Fampitahana vola miditra sy mivoaka
              </h3>
              <p className="text-xs text-slate-500">
                Fifandanjan’ny vola voaray, fandaniana naloa, ary tahiry voaangona
              </p>
            </div>
            <TrendingUp className="h-5 w-5 text-teal-700 shrink-0" />
          </div>

          <div className="mt-5 space-y-4">
            {[
              {
                label: 'Vola efa niditra',
                amount: summary.totalIncomeReceived,
                color: '#0F766E',
              },
              {
                label: 'Vola efa nivoaka',
                amount: summary.totalExpensesPaid,
                color: '#B45309',
              },
              {
                label: 'Tahiry voaangona',
                amount: summary.totalSavings,
                color: '#0369A1',
              },
            ].map((bar) => {
              const pct = Math.max(
                4,
                Math.round((bar.amount / incomeVsExpenseMax) * 100)
              );
              return (
                <div key={bar.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{bar.label}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatAriary(bar.amount)}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 400 14"
                    className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100"
                    role="img"
                    aria-label={`${bar.label}: ${formatAriary(bar.amount)}`}
                  >
                    <rect
                      x="0"
                      y="0"
                      width={(pct / 100) * 400}
                      height="14"
                      rx="7"
                      fill={bar.color}
                    />
                  </svg>
                </div>
              );
            })}
          </div>

          <div className="mt-7 border-t border-slate-100 pt-5">
            <h4 className="text-sm font-semibold text-slate-900">
              Fizaran’ny fandaniana araka ny sokajy
            </h4>
            {categoryBreakdown.entries.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                Tsy mbola misy fandaniana voarakitra. Soraty ny fandaniana voalohany ahitana ny sary famintinana.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {categoryBreakdown.entries.map((item) => {
                  const pct = Math.max(
                    5,
                    Math.round((item.amount / categoryBreakdown.maxVal) * 100)
                  );
                  return (
                    <div key={item.cat} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 truncate pr-3">{item.label}</span>
                        <span className="font-mono font-medium text-slate-900 tabular-nums shrink-0">
                          {formatAriary(item.amount)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100">
                        <div
                          className="h-2 rounded-full bg-slate-700"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Reminders Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Fampahatsiahivana fandoavana maika
                </h3>
                <p className="text-xs text-slate-500">
                  Fe-potoana mananontanona sy tara fandoavana
                </p>
              </div>
              <Bell className="h-5 w-5 text-slate-500 shrink-0" />
            </div>

            {urgentReminders.length === 0 ? (
              <div className="mt-6 rounded-lg border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
                Tsy misy fandoavana na fe-potoana maika amin’izao fotoana izao.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {urgentReminders.map((rem) => (
                  <li key={rem.id} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start gap-2.5">
                      {rem.severity === 'danger' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 text-red-700 shrink-0" />
                      ) : rem.severity === 'warning' ? (
                        <Bell className="mt-0.5 h-4 w-4 text-amber-700 shrink-0" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 text-teal-700 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900">{rem.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{rem.message}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          Daty farany: {formatDateMg(rem.dueDate)}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
            <span className="text-slate-500">
              Kaonty voarakitra: {ledger.accounts.length} · Tanjona tahiry:{' '}
              {ledger.savingsGoals.length}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Handrindra fampahatsiahivana →
            </button>
          </div>
        </div>
      </div>

      {/* Intelligent Financial Assistance */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Mpanolotsaina ara-bola mifototra amin’ny angonao
            </h3>
            <p className="text-xs text-slate-500">
              Famakafakana mivantana avy amin’ny vola voasoratra — tsy misy vinavina tsy marim-pototra
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('plan')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
          >
            <PiggyBank className="h-4 w-4" />
            <span>Hijery ny drafitra 3 volana →</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {advice.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  {item.severity === 'danger' ? (
                    <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  ) : item.severity === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  ) : item.severity === 'positive' ? (
                    <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
                  )}
                  <h4 className="text-sm font-semibold text-slate-900">{item.title}</h4>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                  {item.metricText}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                {item.explanation}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
