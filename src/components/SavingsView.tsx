import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Edit3,
  PiggyBank,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  Account,
  SavingsCategory,
  SavingsGoal,
  SavingsTransaction,
} from '../types/finance';
import {
  SAVINGS_CATEGORY_LABELS,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from '../lib/malagasy';
import { calculateSavingsGoalStats, roundMoney } from '../lib/finance';
import { generateUuid } from '../lib/security';
import type { LedgerData } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { useFormAutoScrollFocus } from '../hooks/useFormAutoScrollFocus';

interface SavingsViewProps {
  ledger: LedgerData;
  accounts: Account[];
  onSaveGoal: (goal: SavingsGoal) => void;
  onDeleteGoal: (id: string) => void;
  onAddSavingsTransaction: (tx: SavingsTransaction) => void;
}

export const SavingsView: React.FC<SavingsViewProps> = ({
  ledger,
  accounts,
  onSaveGoal,
  onDeleteGoal,
  onAddSavingsTransaction,
}) => {
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SavingsCategory>('emergency');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState(todayIsoDate());
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [notes, setNotes] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);

  const [txTarget, setTxTarget] = useState<{
    goal: SavingsGoal;
    type: 'deposit' | 'withdraw';
  } | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(todayIsoDate());
  const [txAccountId, setTxAccountId] = useState(accounts[0]?.id ?? '');
  const [txReason, setTxReason] = useState('');
  const [txError, setTxError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<SavingsGoal | null>(null);
  const [goalTrigger, setGoalTrigger] = useState(0);
  const [txTrigger, setTxTrigger] = useState(0);

  const goalFormRef = useFormAutoScrollFocus(showGoalForm, goalTrigger);
  const txFormRef = useFormAutoScrollFocus(!!txTarget, txTrigger);

  const goalStats = useMemo(() => {
    const today = todayIsoDate();
    return ledger.savingsGoals.map((g) => ({
      goal: g,
      stats: calculateSavingsGoalStats(g, ledger, today),
    }));
  }, [ledger]);

  const totals = useMemo(() => {
    let saved = 0;
    let target = 0;
    for (const item of goalStats) {
      saved = roundMoney(saved + item.stats.saved);
      target = roundMoney(target + item.goal.targetAmount);
    }
    return {
      saved,
      target,
      remaining: Math.max(0, roundMoney(target - saved)),
    };
  }, [goalStats]);

  const openNewGoal = () => {
    setEditingGoal(null);
    setTitle('');
    setCategory('emergency');
    setTargetAmount('');
    setTargetDate(todayIsoDate());
    setAccountId(accounts[0]?.id ?? '');
    setNotes('');
    setGoalError(null);
    setShowGoalForm(true);
    setGoalTrigger((n) => n + 1);
  };

  const openEditGoal = (g: SavingsGoal) => {
    setEditingGoal(g);
    setTitle(g.title);
    setCategory(g.category);
    setTargetAmount(String(g.targetAmount));
    setTargetDate(g.targetDate);
    setAccountId(
      accounts.some((a) => a.id === g.accountId) ? g.accountId : accounts[0]?.id ?? ''
    );
    setNotes(g.notes || '');
    setGoalError(null);
    setShowGoalForm(true);
    setGoalTrigger((n) => n + 1);
  };

  const handleGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    if (!title.trim()) {
      setGoalError('Soraty ny anaran’ny tanjona tahiry.');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setGoalError('Tsy maintsy mihoatra ny aotra ny tanjona vola.');
      return;
    }
    const nowIso = new Date().toISOString();
    onSaveGoal({
      id: editingGoal?.id || generateUuid(),
      title: title.trim(),
      category,
      targetAmount: target,
      targetDate,
      accountId: accountId || accounts[0]?.id || '',
      notes: notes.trim() || undefined,
      createdAt: editingGoal?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowGoalForm(false);
  };

  const handleTxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!txTarget) return;
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTxError('Tsy maintsy mihoatra ny aotra ny vola.');
      return;
    }
    const currentStats = calculateSavingsGoalStats(txTarget.goal, ledger);
    if (txTarget.type === 'withdraw' && amt > currentStats.saved) {
      setTxError(`Mihoatra ny tahiry voaangona (${formatAriary(currentStats.saved)}).`);
      return;
    }
    if (txTarget.type === 'withdraw' && !txReason.trim()) {
      setTxError('Soraty ny antony hakana tahiry.');
      return;
    }
    onAddSavingsTransaction({
      id: generateUuid(),
      goalId: txTarget.goal.id,
      type: txTarget.type,
      amount: amt,
      date: txDate,
      accountId: txAccountId || txTarget.goal.accountId,
      reason: txReason.trim() || undefined,
      createdAt: new Date().toISOString(),
    });
    setTxTarget(null);
    setTxAmount('');
    setTxReason('');
  };

  const recentTx = useMemo(() => {
    const goalMap = new Map(ledger.savingsGoals.map((g) => [g.id, g.title]));
    return [...ledger.savingsTransactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12)
      .map((t) => ({ ...t, goalTitle: goalMap.get(t.goalId) ?? 'Tahiry' }));
  }, [ledger.savingsTransactions, ledger.savingsGoals]);

  return (
    <div className="space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Fitantanana ny tahiry
          </h2>
          <p className="mt-1 tv-page-desc">
            Mametraha tanjona tahiry mazava, manangona tsikelikely, ary araho ny fivoarana isaky ny tanjona.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewGoal}
          className="tv-btn-primary w-full sm:w-auto shrink-0"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Hamorona tanjona tahiry</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:gap-4 sm:grid-cols-3">
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Totalin’ny tahiry voaangona</p>
          <p className="sm:mt-1.5 tv-kpi-sub text-teal-800">
            {formatAriary(totals.saved)}
          </p>
        </div>
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Fitambaran’ny tanjona rehetra</p>
          <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
            {formatAriary(totals.target)}
          </p>
        </div>
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Vola mbola tsy feno</p>
          <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
            {formatAriary(totals.remaining)}
          </p>
        </div>
      </div>

      {showGoalForm && (
        <form
          ref={goalFormRef}
          onSubmit={handleGoalSubmit}
          className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
        >
          <h3 className="tv-card-title">
            {editingGoal ? 'Hanova tanjona tahiry' : 'Tanjona tahiry vaovao'}
          </h3>
          {goalError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {goalError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="sav-title" className="block text-xs font-medium text-slate-700">
                Lohateny
              </label>
              <input
                id="sav-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ohatra: Tahiry ho an’ny trano"
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="sav-cat" className="block text-xs font-medium text-slate-700">
                Sokajy tahiry
              </label>
              <select
                id="sav-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SavingsCategory)}
                className="tv-select"
              >
                {Object.entries(SAVINGS_CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="sav-target" className="block text-xs font-medium text-slate-700">
                Vola kendrena (Ar)
              </label>
              <input
                id="sav-target"
                type="number"
                min="1"
                step="any"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className="tv-input font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="sav-date" className="block text-xs font-medium text-slate-700">
                Daty kendrena hahavitana
              </label>
              <input
                id="sav-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="sav-acc" className="block text-xs font-medium text-slate-700">
                Kaonty iavian’ny vola mahazatra
              </label>
              <select
                id="sav-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="tv-select"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="sav-notes" className="block text-xs font-medium text-slate-700">
                Fanamarihana (tsy voatery)
              </label>
              <input
                id="sav-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="tv-input"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button
              type="button"
              onClick={() => setShowGoalForm(false)}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="tv-btn-primary w-full sm:w-auto"
            >
              Tehirizo ny tanjona
            </button>
          </div>
        </form>
      )}

      {txTarget && (
        <form
          ref={txFormRef}
          onSubmit={handleTxSubmit}
          className="rounded-xl border border-teal-300 bg-teal-50/40 p-4 sm:p-6 space-y-4"
        >
          <h3 className="tv-card-title">
            {txTarget.type === 'deposit' ? 'Hanangona vola ao amin’ny' : 'Haka tahiry avy amin’ny'}:{' '}
            {txTarget.goal.title}
          </h3>
          {txError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {txError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-4">
            <div className="min-w-0">
              <label htmlFor="stx-amt" className="block text-xs font-medium text-slate-700">
                Vola (Ar)
              </label>
              <input
                id="stx-amt"
                type="number"
                min="1"
                step="any"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                className="tv-input font-mono"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="stx-date" className="block text-xs font-medium text-slate-700">
                Daty
              </label>
              <input
                id="stx-date"
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="stx-acc" className="block text-xs font-medium text-slate-700">
                Kaonty mifandraika
              </label>
              <select
                id="stx-acc"
                value={txAccountId}
                onChange={(e) => setTxAccountId(e.target.value)}
                className="tv-select"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="stx-reason" className="block text-xs font-medium text-slate-700">
                Antony {txTarget.type === 'withdraw' ? '(tsy maintsy)' : '(tsy voatery)'}
              </label>
              <input
                id="stx-reason"
                type="text"
                value={txReason}
                onChange={(e) => setTxReason(e.target.value)}
                className="tv-input"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button
              type="button"
              onClick={() => setTxTarget(null)}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="tv-btn-primary w-full sm:w-auto"
            >
              Raketo
            </button>
          </div>
        </form>
      )}

      {/* Savings Goal Cards */}
      {goalStats.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 text-center">
          <PiggyBank className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-800">
            Tsy mbola misy tanjona tahiry voasoratra.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tsindrio ny « Hamorona tanjona tahiry » hanombohana manangona vola.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2">
          {goalStats.map(({ goal, stats }) => (
            <div
              key={goal.id}
              className="tv-card space-y-3.5 sm:space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    {SAVINGS_CATEGORY_LABELS[goal.category]} · Daty kendrena:{' '}
                    {formatDateMg(goal.targetDate)}
                  </p>
                  <h3 className="mt-0.5 tv-card-title truncate">
                    {goal.title}
                  </h3>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditGoal(goal)}
                    aria-label={`Hanova ny ${goal.title}`}
                    className="tv-btn-icon"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(goal)}
                    aria-label={`Hamafa ny ${goal.title}`}
                    className="tv-btn-icon-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-mono font-semibold text-teal-800 tabular-nums">
                    {formatAriary(stats.saved)}
                  </span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {stats.percent}% amin’ny {formatAriary(goal.targetAmount)}
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-2.5 rounded-full bg-teal-700 transition-all"
                    style={{ width: `${stats.percent}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>Sisa ilaina: {formatAriary(stats.remaining)}</span>
                  {stats.estimatedCompletionDate && (
                    <span>
                      Tombanana ho vita: {formatDateMg(stats.estimatedCompletionDate)}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 sm:flex sm:items-center border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setTxTarget({ goal, type: 'deposit' });
                    setTxAmount('');
                    setTxDate(todayIsoDate());
                    setTxAccountId(goal.accountId || accounts[0]?.id || '');
                    setTxReason('');
                    setTxError(null);
                    setTxTrigger((n) => n + 1);
                  }}
                  className="tv-btn-primary min-h-[40px] sm:min-h-[36px] px-3"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                  <span>Hanangona vola</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxTarget({ goal, type: 'withdraw' });
                    setTxAmount('');
                    setTxDate(todayIsoDate());
                    setTxAccountId(goal.accountId || accounts[0]?.id || '');
                    setTxReason('');
                    setTxError(null);
                    setTxTrigger((n) => n + 1);
                  }}
                  disabled={stats.saved <= 0}
                  className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                  <span>Haka tahiry</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Savings History */}
      {recentTx.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-3.5 py-3 sm:px-5 sm:py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Tantaran’ny tahiry farany
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {recentTx.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 px-3.5 py-3 sm:px-5 sm:py-3.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 truncate">{t.goalTitle}</p>
                  <p className="text-xs text-slate-500">
                    {t.type === 'deposit' ? 'Fanangonana' : 'Fandraisana'} ·{' '}
                    {formatDateMg(t.date)}
                    {t.reason ? ` · ${t.reason}` : ''}
                  </p>
                </div>
                <span
                  className={`font-mono font-semibold tabular-nums shrink-0 ${
                    t.type === 'deposit' ? 'text-teal-800' : 'text-amber-800'
                  }`}
                >
                  {t.type === 'deposit' ? '+' : '-'}
                  {formatAriary(t.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Hamafa ity tanjona tahiry ity?"
        message={`Ho voafafa ny tanjona « ${pendingDelete?.title ?? ''} » sy ny firaketana mifandraika aminy.`}
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteGoal(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
