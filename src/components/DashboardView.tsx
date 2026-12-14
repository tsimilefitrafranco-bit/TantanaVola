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
    <div className="space-y-5 sm:space-y-7">
      {/* Hero Summary Row + Period Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Topi-maso ny toe-bolanao
          </h2>
          <p className="mt-1 tv-page-desc">
            Fanavahana mazava ny vola tena eo am-pelatanana, ny vola andrasana, ary ny adidy tsy maintsy atao.
          </p>
        </div>

        <div
          role="group"
          aria-label="Safidy vanim-potoana"
          className="grid w-full grid-cols-[0.76fr_1.38fr_0.86fr] sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 shrink-0 min-w-0"
        >
          {(['daily', 'weekly', 'monthly'] as OverviewPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChangePeriod(p)}
              className={`min-h-[40px] sm:min-h-[36px] min-w-0 rounded-md px-1 min-[360px]:px-1.5 sm:px-3 py-1.5 text-center text-[10.5px] min-[360px]:text-[11px] sm:text-xs font-semibold leading-tight transition-all active:scale-[0.98] sm:whitespace-nowrap ${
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
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        {primaryKpis.map((kpi) => (
          <div
            key={kpi.label}
            className="tv-kpi-card flex flex-col justify-between"
          >
            <p className="text-[11px] sm:text-xs font-medium text-slate-500 leading-snug">{kpi.label}</p>
            <p
              className={`mt-1.5 sm:mt-2 tv-kpi-value ${
                kpi.emphasis === 'danger'
                  ? 'text-red-700'
                  : kpi.emphasis === 'positive'
                  ? 'text-teal-800'
                  : 'text-slate-900'
              }`}
            >
              {kpi.value}
            </p>
            <p className="mt-1 sm:mt-1.5 text-[11px] sm:text-xs text-slate-500 leading-snug break-words">{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* Remaining 5 Core Metrics in Clean Ledger Grid */}
      <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-100 px-3.5 py-3 sm:px-5 sm:py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-sm font-semibold text-slate-900 min-w-0">
            Tondro ara-bola feno ({PERIOD_LABELS[period]})
          </h3>
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 sm:flex sm:items-center min-w-0">
            <button
              type="button"
              onClick={onQuickAddIncome}
              className="inline-flex min-h-[40px] sm:min-h-[36px] max-w-full items-center justify-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 px-2.5 sm:px-3 py-1.5 text-center text-xs font-semibold leading-tight text-teal-800 transition-all hover:bg-teal-100 active:scale-[0.98]"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Hampiditra vola</span>
            </button>
            <button
              type="button"
              onClick={onQuickAddExpense}
              className="inline-flex min-h-[40px] sm:min-h-[36px] max-w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 sm:px-3 py-1.5 text-center text-xs font-semibold leading-tight text-slate-800 shadow-2xs transition-all hover:bg-slate-50 active:scale-[0.98]"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              <span>Hanoratra fandaniana</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-5 md:divide-x md:divide-y-0">
          {secondaryMetrics.map((m) => (
            <div key={m.label} className="min-w-0 p-3.5 sm:p-4 flex flex-col items-start justify-between gap-2.5 min-[400px]:flex-row min-[400px]:items-center md:flex-col md:items-stretch">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">{m.label}</p>
                <p className="mt-0.5 sm:mt-1 tv-kpi-sub text-slate-900">
                  {m.value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(m.section)}
                className="inline-flex min-h-[38px] md:min-h-[34px] max-w-full shrink-0 md:self-start items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] sm:text-xs font-semibold leading-tight text-teal-800 transition-colors hover:border-teal-300 hover:bg-teal-50 active:scale-[0.98]"
              >
                {m.actionLabel} →
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Charts + Upcoming Payment Reminders */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        {/* Income vs Expense & Category SVG Charts */}
        <div className="tv-card lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="tv-card-title">
                Fampitahana vola miditra sy mivoaka
              </h3>
              <p className="text-xs text-slate-500">
                Fifandanjan’ny vola voaray, fandaniana naloa, ary tahiry voaangona
              </p>
            </div>
            <TrendingUp className="h-5 w-5 text-teal-700 shrink-0" />
          </div>

          <div className="mt-4 sm:mt-5 space-y-3.5 sm:space-y-4">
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
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700 truncate">{bar.label}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                      {formatAriary(bar.amount)}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 400 14"
                    className="h-3 w-full overflow-hidden rounded-full bg-slate-100"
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

          <div className="mt-5 sm:mt-7 border-t border-slate-100 pt-4 sm:pt-5">
            <h4 className="text-sm font-semibold text-slate-900">
              Fizaran’ny fandaniana araka ny sokajy
            </h4>
            {categoryBreakdown.entries.length === 0 ? (
              <p className="mt-2.5 text-xs sm:text-sm text-slate-500">
                Tsy mbola misy fandaniana voarakitra. Soraty ny fandaniana voalohany ahitana ny sary famintinana.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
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
        <div className="tv-card lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="tv-card-title">
                  Fampahatsiahivana fandoavana maika
                </h3>
                <p className="text-xs text-slate-500">
                  Fe-potoana mananontanona sy tara fandoavana
                </p>
              </div>
              <Bell className="h-5 w-5 text-slate-500 shrink-0" />
            </div>

            {urgentReminders.length === 0 ? (
              <div className="mt-4 sm:mt-6 rounded-lg border border-slate-100 bg-slate-50 p-3.5 sm:p-4 text-xs sm:text-sm text-slate-600">
                Tsy misy fandoavana na fe-potoana maika amin’izao fotoana izao.
              </div>
            ) : (
              <ul className="mt-3 sm:mt-4 divide-y divide-slate-100">
                {urgentReminders.map((rem) => (
                  <li key={rem.id} className="py-2.5 sm:py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start gap-2.5">
                      {rem.severity === 'danger' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 text-red-700 shrink-0" />
                      ) : rem.severity === 'warning' ? (
                        <Bell className="mt-0.5 h-4 w-4 text-amber-700 shrink-0" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 text-teal-700 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-slate-900">{rem.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{rem.message}</p>
                        <p className="mt-1 text-[11px] sm:text-xs text-slate-400">
                          Daty farany: {formatDateMg(rem.dueDate)}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 sm:mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 sm:pt-4 text-xs">
            <span className="text-slate-500">
              Kaonty voarakitra: {ledger.accounts.length} · Tanjona tahiry:{' '}
              {ledger.savingsGoals.length}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="tv-btn-secondary min-h-[38px] px-3 py-1.5 text-teal-800"
            >
              Handrindra fampahatsiahivana →
            </button>
          </div>
        </div>
      </div>

      {/* Intelligent Financial Assistance */}
      <div className="tv-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h3 className="tv-card-title">
              Mpanolotsaina ara-bola mifototra amin’ny angonao
            </h3>
            <p className="text-xs text-slate-500">
              Famakafakana mivantana avy amin’ny vola voasoratra — tsy misy vinavina tsy marim-pototra
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('plan')}
            className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] w-full sm:w-auto self-start sm:self-auto text-teal-800"
          >
            <PiggyBank className="h-4 w-4 shrink-0" />
            <span>Hijery ny drafitra 3 volana →</span>
          </button>
        </div>

        <div className="mt-3.5 sm:mt-4 grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2">
          {advice.map((item) => (
            <div
              key={item.id}
              className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {item.severity === 'danger' ? (
                    <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  ) : item.severity === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  ) : item.severity === 'positive' ? (
                    <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
                  )}
                  <h4 className="text-xs sm:text-sm font-semibold text-slate-900 break-words">{item.title}</h4>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                  {item.metricText}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 break-words">
                {item.explanation}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
