import React from 'react';
import { CheckCircle2, Circle, Target, TrendingUp } from 'lucide-react';
import type { DashboardSummary, LedgerData } from '../types/finance';
import { evaluateThreeMonthPlan } from '../lib/finance';
import { formatAriary } from '../lib/malagasy';

interface ThreeMonthPlanViewProps {
  ledger: LedgerData;
  summary: DashboardSummary;
  onToggleChecklist: (itemId: string) => void;
  onCaptureBaseline: () => void;
}

const PLAN_MONTHS = [
  {
    month: 'Volana 1: Fahatsiarovan-tena sy fifehezana',
    subtitle: 'Mahafantatra mazava ny vola miditra, vola mivoaka, trosa, ary vola andrasana',
    items: [
      { id: 'm1_income', label: 'Soraty avokoa ny loharanom-bola rehetra' },
      { id: 'm1_expenses', label: 'Soraty ny fandaniana isan’andro sy isam-bolana' },
      { id: 'm1_leisure_audit', label: 'Jereo ny fandaniana tsy tena ilaina' },
      { id: 'm1_debts', label: 'Tanao lisitra ny trosa haloavana sy ny vola horaisina' },
      { id: 'm1_baseline', label: 'Apetraho ny fototry ny toe-bola fanombohana' },
    ],
  },
  {
    month: 'Volana 2: Fanatsarana sy fitsitsiana',
    subtitle: 'Manapaka ny fandaniana tsy maika ary manamafy ny tahiry tsy tapaka',
    items: [
      { id: 'm2_cut_leisure', label: 'Ahena ny fandaniana fialamboly sy tsy maika' },
      { id: 'm2_planned_budget', label: 'Omano mialoha ny teti-bolan’ny fandaniana tsy maintsy atao' },
      { id: 'm2_recover_receivables', label: 'Araho sy alao ny vola mbola tokony horaisina' },
      { id: 'm2_pay_debts', label: 'Alamino ny famerenana trosa tsikelikely' },
      { id: 'm2_savings_consistency', label: 'Manangona tahiry tsy tapaka' },
    ],
  },
  {
    month: 'Volana 3: Fandrosoana sy fahamarinan-toerana',
    subtitle: 'Mandrefy ny tena fivoarana raha oharina tamin’ny fanombohana',
    items: [
      { id: 'm3_compare_baseline', label: 'Ampitahao ny toe-bola tamin’ny fanombohana sy ankehitriny' },
      { id: 'm3_savings_progress', label: 'Jereo ny fivoaran’ny tahiry sy ny fahazarana mandany' },
      { id: 'm3_new_goals', label: 'Mametraha tanjona ara-bola vaovao ho an’ny hoavy' },
    ],
  },
];

export const ThreeMonthPlanView: React.FC<ThreeMonthPlanViewProps> = ({
  ledger,
  summary,
  onToggleChecklist,
  onCaptureBaseline,
}) => {
  const evaluation = evaluateThreeMonthPlan(ledger, summary);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Drafitra fanatsarana ara-bola mandritra ny 3 volana
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Tanjona katsahina ny fanatsarana hatramin’ny 50% ny fandaminana ara-bola; ireto ambany ireto dia fandrefesana mifototra amin’ny angonao tena izy.
          </p>
        </div>
        <button
          type="button"
          onClick={onCaptureBaseline}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 self-start"
        >
          <Target className="h-4 w-4 text-teal-700" />
          <span>Raiketo ho fototra fanombohana izao</span>
        </button>
      </div>

      {/* Measured Progress Comparison */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Fahavitan’ny fandaminana</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-teal-800 tabular-nums">
            {evaluation.organizationScore}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Dingana vita {evaluation.mergedCompleted.length} / 13
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Tahan’ny tahiry ankehitriny</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {evaluation.currentSavingsRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Fototra fanombohana: {ledger.plan.baselineSavingsRate}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Fandaniana tsy maika</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {evaluation.currentNonEssentialShare}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Fototra fanombohana: {ledger.plan.baselineNonEssentialShare}%
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Fivoaran’ny vola ananana</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatAriary(summary.availableMoney - ledger.plan.baselineAvailable)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Raha oharina amin’ny {formatAriary(ledger.plan.baselineAvailable)}
          </p>
        </div>
      </div>

      {/* 3-Month Checklist Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {PLAN_MONTHS.map((block) => {
          const doneCount = block.items.filter((i) =>
            evaluation.mergedCompleted.includes(i.id)
          ).length;
          return (
            <div
              key={block.month}
              className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <TrendingUp className="h-4 w-4 text-teal-700 shrink-0" />
                  <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                    {doneCount}/{block.items.length}
                  </span>
                </div>
                <h3 className="mt-2 text-base font-semibold text-slate-900">
                  {block.month}
                </h3>
                <p className="mt-1 text-xs text-slate-500">{block.subtitle}</p>

                <ul className="mt-5 space-y-2.5">
                  {block.items.map((item) => {
                    const checked = evaluation.mergedCompleted.includes(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onToggleChecklist(item.id)}
                          className="flex w-full items-start gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-slate-50"
                        >
                          {checked ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 text-teal-700 shrink-0" />
                          ) : (
                            <Circle className="mt-0.5 h-4 w-4 text-slate-300 shrink-0" />
                          )}
                          <span
                            className={`text-sm ${
                              checked ? 'text-slate-900 font-medium' : 'text-slate-600'
                            }`}
                          >
                            {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
