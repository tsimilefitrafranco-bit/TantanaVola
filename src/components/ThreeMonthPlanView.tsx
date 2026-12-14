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
    <div className="space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Drafitra fanatsarana ara-bola mandritra ny 3 volana
          </h2>
          <p className="mt-1 tv-page-desc">
            Tanjona katsahina ny fanatsarana hatramin’ny 50% ny fandaminana ara-bola; ireto ambany ireto dia fandrefesana mifototra amin’ny angonao tena izy.
          </p>
        </div>
        <button
          type="button"
          onClick={onCaptureBaseline}
          className="tv-btn-secondary w-full sm:w-auto sm:self-start shrink-0"
        >
          <Target className="h-4 w-4 text-teal-700 shrink-0" />
          <span>Raiketo ho fototra fanombohana izao</span>
        </button>
      </div>

      {/* Measured Progress Comparison */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="tv-kpi-card">
          <p className="text-xs text-slate-500">Fahavitan’ny fandaminana</p>
          <p className="mt-1.5 tv-kpi-value text-teal-800">
            {evaluation.organizationScore}%
          </p>
          <p className="mt-1 text-xs text-slate-500 break-words">
            Dingana vita {evaluation.mergedCompleted.length} / 13
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="text-xs text-slate-500">Tahan’ny tahiry ankehitriny</p>
          <p className="mt-1.5 tv-kpi-value text-slate-900">
            {evaluation.currentSavingsRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 break-words">
            Fototra fanombohana: {ledger.plan.baselineSavingsRate}%
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="text-xs text-slate-500">Fandaniana tsy maika</p>
          <p className="mt-1.5 tv-kpi-value text-slate-900">
            {evaluation.currentNonEssentialShare}%
          </p>
          <p className="mt-1 text-xs text-slate-500 break-words">
            Fototra fanombohana: {ledger.plan.baselineNonEssentialShare}%
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="text-xs text-slate-500">Fivoaran’ny vola ananana</p>
          <p className="mt-1.5 tv-kpi-value text-slate-900">
            {formatAriary(summary.availableMoney - ledger.plan.baselineAvailable)}
          </p>
          <p className="mt-1 text-xs text-slate-500 break-words">
            Raha oharina amin’ny {formatAriary(ledger.plan.baselineAvailable)}
          </p>
        </div>
      </div>

      {/* 3-Month Checklist Cards */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        {PLAN_MONTHS.map((block) => {
          const doneCount = block.items.filter((i) =>
            evaluation.mergedCompleted.includes(i.id)
          ).length;
          return (
            <div
              key={block.month}
              className="tv-card flex flex-col justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <TrendingUp className="h-4 w-4 text-teal-700 shrink-0" />
                  <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                    {doneCount}/{block.items.length}
                  </span>
                </div>
                <h3 className="mt-2 tv-card-title">
                  {block.month}
                </h3>
                <p className="mt-1 text-xs text-slate-500">{block.subtitle}</p>

                <ul className="mt-4 space-y-2">
                  {block.items.map((item) => {
                    const checked = evaluation.mergedCompleted.includes(item.id);
                    return (
                      <li key={item.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onToggleChecklist(item.id)}
                          className={`flex w-full min-h-[44px] min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors active:scale-[0.99] ${
                            checked
                              ? 'border-teal-200 bg-teal-50/50 hover:bg-teal-50'
                              : 'border-slate-200/80 bg-slate-50/60 hover:border-teal-300 hover:bg-teal-50/30'
                          }`}
                        >
                          {checked ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 text-teal-700 shrink-0" />
                          ) : (
                            <Circle className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <span
                            className={`min-w-0 break-words text-xs sm:text-sm leading-snug ${
                              checked ? 'text-slate-900 font-medium' : 'text-slate-700'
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
