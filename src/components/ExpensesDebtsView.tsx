import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import type {
  Account,
  DebtRecord,
  ExpenseCategory,
  ExpenseFrequency,
  ExpenseObligation,
  ExpensePriority,
  ExpenseRecord,
  RepaymentRecord,
} from '../types/finance';
import {
  DEBT_STATUS_LABELS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_FREQUENCY_LABELS,
  EXPENSE_OBLIGATION_LABELS,
  EXPENSE_PRIORITY_LABELS,
  EXPENSE_STATUS_LABELS,
  EXPENSE_SUBCATEGORIES,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from '../lib/malagasy';
import { resolveDebtStatus, resolveExpenseStatus, roundMoney } from '../lib/finance';
import { generateUuid } from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';
import { useFormAutoScrollFocus } from '../hooks/useFormAutoScrollFocus';

interface ExpensesDebtsViewProps {
  expenses: ExpenseRecord[];
  debts: DebtRecord[];
  repayments: RepaymentRecord[];
  accounts: Account[];
  openExpenseTrigger?: number;
  onSaveExpense: (exp: ExpenseRecord) => void;
  onPayExpense: (exp: ExpenseRecord, payAmount: number, payDate: string, accountId: string) => void;
  onDeleteExpense: (id: string) => void;
  onSaveDebt: (debt: DebtRecord) => void;
  onDeleteDebt: (id: string) => void;
  onRecordDebtRepayment: (
    debtId: string,
    amount: number,
    date: string,
    accountId: string,
    recordAsExpense: boolean,
    notes?: string
  ) => void;
}

export const ExpensesDebtsView: React.FC<ExpensesDebtsViewProps> = ({
  expenses,
  debts,
  repayments,
  accounts,
  openExpenseTrigger = 0,
  onSaveExpense,
  onPayExpense,
  onDeleteExpense,
  onSaveDebt,
  onDeleteDebt,
  onRecordDebtRepayment,
}) => {
  const [activeTab, setActiveTab] = useState<'expenses' | 'debts'>('expenses');
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');

  // Expense Form State
  const [showExpForm, setShowExpForm] = useState(false);
  const [editingExp, setEditingExp] = useState<ExpenseRecord | null>(null);
  const [expName, setExpName] = useState('');
  const CUSTOM_SUBCAT_VALUE = '__custom__';
  const [expCat, setExpCat] = useState<ExpenseCategory>('housing');
  const [expSubcat, setExpSubcat] = useState(EXPENSE_SUBCATEGORIES.housing[0]);
  const [expCustomSubcat, setExpCustomSubcat] = useState('');
  const [expPlanned, setExpPlanned] = useState('');
  const [expPaid, setExpPaid] = useState('0');
  const [expDueDate, setExpDueDate] = useState(todayIsoDate());
  const [expPriority, setExpPriority] = useState<ExpensePriority>('essential');
  const [expObligation, setExpObligation] = useState<ExpenseObligation>('mandatory');
  const [expFrequency, setExpFrequency] = useState<ExpenseFrequency>('once');
  const [expCustomDays, setExpCustomDays] = useState('14');
  const [expAccountId, setExpAccountId] = useState(accounts[0]?.id ?? '');
  const [expNotes, setExpNotes] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  // Pay Expense inline state
  const [payingExp, setPayingExp] = useState<ExpenseRecord | null>(null);
  const [payExpAmount, setPayExpAmount] = useState('');
  const [payExpDate, setPayExpDate] = useState(todayIsoDate());
  const [payExpAccId, setPayExpAccId] = useState(accounts[0]?.id ?? '');

  // Debt Form State
  const [showDebtForm, setShowDebtForm] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtRecord | null>(null);
  const [creditorName, setCreditorName] = useState('');
  const [creditorPhone, setCreditorPhone] = useState('');
  const [debtAmount, setDebtAmount] = useState('');
  const [debtReason, setDebtReason] = useState('');
  const [debtCreated, setDebtCreated] = useState(todayIsoDate());
  const [debtDue, setDebtDue] = useState(todayIsoDate());
  const [debtError, setDebtError] = useState<string | null>(null);

  // Debt Repayment inline state
  const [repayingDebt, setRepayingDebt] = useState<DebtRecord | null>(null);
  const [debtPayAmount, setDebtPayAmount] = useState('');
  const [debtPayDate, setDebtPayDate] = useState(todayIsoDate());
  const [debtPayAccId, setDebtPayAccId] = useState(accounts[0]?.id ?? '');
  const [recordAsExpense, setRecordAsExpense] = useState(true);
  const [debtPayError, setDebtPayError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'expense' | 'debt';
    id: string;
    label: string;
  } | null>(null);

  const [expTrigger, setExpTrigger] = useState(0);
  const [payExpTrigger, setPayExpTrigger] = useState(0);
  const [debtTrigger, setDebtTrigger] = useState(0);
  const [debtRepayTrigger, setDebtRepayTrigger] = useState(0);
  const lastExternalTriggerRef = useRef(0);

  const expFormRef = useFormAutoScrollFocus(
    activeTab === 'expenses' && showExpForm,
    expTrigger
  );
  const payExpFormRef = useFormAutoScrollFocus(
    activeTab === 'expenses' && !!payingExp,
    payExpTrigger
  );
  const debtFormRef = useFormAutoScrollFocus(
    activeTab === 'debts' && showDebtForm,
    debtTrigger
  );
  const debtRepayFormRef = useFormAutoScrollFocus(
    activeTab === 'debts' && !!repayingDebt,
    debtRepayTrigger
  );

  const today = todayIsoDate();

  const filteredExpenses = useMemo(() => {
    return expenses
      .map((e) => ({
        ...e,
        effectiveStatus: resolveExpenseStatus(
          e.plannedAmount,
          e.actualPaidAmount,
          e.dueDate,
          today
        ),
        remaining: Math.max(0, roundMoney(e.plannedAmount - e.actualPaidAmount)),
      }))
      .filter((e) => (catFilter === 'all' ? true : e.category === catFilter))
      .filter((e) =>
        statusFilter === 'all'
          ? true
          : statusFilter === 'paid'
          ? e.effectiveStatus === 'paid'
          : e.effectiveStatus !== 'paid'
      )
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  }, [expenses, catFilter, statusFilter, today]);

  const enrichedDebts = useMemo(() => {
    return debts.map((d) => ({
      ...d,
      remaining: Math.max(0, roundMoney(d.originalAmount - d.paidAmount)),
      effectiveStatus: resolveDebtStatus(d.originalAmount, d.paidAmount, d.dueDate, today),
      history: repayments
        .filter((r) => r.targetType === 'debt' && r.targetId === d.id)
        .sort((a, b) => b.date.localeCompare(a.date)),
    }));
  }, [debts, repayments, today]);

  const openNewExpense = () => {
    setEditingExp(null);
    setExpName('');
    setExpCat('housing');
    setExpSubcat(EXPENSE_SUBCATEGORIES.housing[0]);
    setExpCustomSubcat('');
    setExpPlanned('');
    setExpPaid('0');
    setExpDueDate(todayIsoDate());
    setExpPriority('essential');
    setExpObligation('mandatory');
    setExpFrequency('once');
    setExpCustomDays('14');
    setExpAccountId(accounts[0]?.id ?? '');
    setExpNotes('');
    setExpError(null);
    setShowExpForm(true);
    setExpTrigger((n) => n + 1);
  };

  useEffect(() => {
    if (openExpenseTrigger > 0 && openExpenseTrigger !== lastExternalTriggerRef.current) {
      lastExternalTriggerRef.current = openExpenseTrigger;
      setActiveTab('expenses');
      openNewExpense();
    }
  }, [openExpenseTrigger]);

  const openEditExpense = (exp: ExpenseRecord) => {
    setEditingExp(exp);
    setExpName(exp.name);
    setExpCat(exp.category);
    const list = EXPENSE_SUBCATEGORIES[exp.category] ?? [];
    const isPreset = list.includes(exp.subcategory);
    if (isPreset) {
      setExpSubcat(exp.subcategory);
      setExpCustomSubcat('');
    } else {
      setExpSubcat(CUSTOM_SUBCAT_VALUE);
      setExpCustomSubcat(exp.subcategory);
    }
    setExpPlanned(String(exp.plannedAmount));
    setExpPaid(String(exp.actualPaidAmount));
    setExpDueDate(exp.dueDate);
    setExpPriority(exp.priority);
    setExpObligation(exp.obligation);
    setExpFrequency(exp.frequency);
    setExpCustomDays(String(exp.customIntervalDays || 14));
    setExpAccountId(
      accounts.some((a) => a.id === exp.accountId) ? exp.accountId : accounts[0]?.id ?? ''
    );
    setExpNotes(exp.notes || '');
    setExpError(null);
    setShowExpForm(true);
    setExpTrigger((n) => n + 1);
  };

  const handleExpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const planned = Number(expPlanned);
    const paid = Number(expPaid || 0);
    const resolvedSubcategory =
      expSubcat === CUSTOM_SUBCAT_VALUE ? expCustomSubcat.trim() : expSubcat;
    if (!expName.trim()) {
      setExpError('Soraty ny anaran’ny fandaniana.');
      return;
    }
    if (!resolvedSubcategory) {
      setExpError('Soraty ny anaran’ny zana-tsokajy.');
      return;
    }
    if (!Number.isFinite(planned) || planned <= 0) {
      setExpError('Tsy maintsy mihoatra ny aotra ny vola nomanina.');
      return;
    }
    if (!Number.isFinite(paid) || paid < 0) {
      setExpError('Tsy mahazo latsaky ny aotra ny vola efa naloa.');
      return;
    }
    const nowIso = new Date().toISOString();
    const status = resolveExpenseStatus(planned, paid, expDueDate);
    onSaveExpense({
      id: editingExp?.id || generateUuid(),
      name: expName.trim(),
      category: expCat,
      subcategory: resolvedSubcategory,
      plannedAmount: planned,
      actualPaidAmount: paid,
      dueDate: expDueDate,
      paymentDate: paid > 0 ? editingExp?.paymentDate || todayIsoDate() : undefined,
      priority: expPriority,
      obligation: expObligation,
      frequency: expFrequency,
      customIntervalDays:
        expFrequency === 'custom' ? Math.max(1, Number(expCustomDays) || 14) : undefined,
      status,
      accountId: expAccountId || accounts[0]?.id || '',
      notes: expNotes.trim() || undefined,
      linkedRepaymentId: editingExp?.linkedRepaymentId,
      createdAt: editingExp?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowExpForm(false);
  };

  const handlePayExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingExp) return;
    const amt = Number(payExpAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    onPayExpense(payingExp, amt, payExpDate, payExpAccId || payingExp.accountId);
    setPayingExp(null);
  };

  const openNewDebt = () => {
    setEditingDebt(null);
    setCreditorName('');
    setCreditorPhone('');
    setDebtAmount('');
    setDebtReason('');
    setDebtCreated(todayIsoDate());
    setDebtDue(todayIsoDate());
    setDebtError(null);
    setShowDebtForm(true);
    setDebtTrigger((n) => n + 1);
  };

  const handleDebtSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(debtAmount);
    if (!creditorName.trim()) {
      setDebtError('Soraty ny anaran’ny tompon-trosa.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setDebtError('Tsy maintsy mihoatra ny aotra ny trosa.');
      return;
    }
    if (!debtReason.trim()) {
      setDebtError('Soraty ny anton’ny trosa.');
      return;
    }
    const paid = editingDebt?.paidAmount ?? 0;
    onSaveDebt({
      id: editingDebt?.id || generateUuid(),
      creditorName: creditorName.trim(),
      phone: creditorPhone.trim() || undefined,
      originalAmount: amt,
      paidAmount: Math.min(amt, paid),
      reason: debtReason.trim(),
      createdDate: debtCreated,
      dueDate: debtDue,
      status: resolveDebtStatus(amt, Math.min(amt, paid), debtDue),
      updatedAt: new Date().toISOString(),
    });
    setShowDebtForm(false);
  };

  const handleDebtRepaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayingDebt) return;
    const amt = Number(debtPayAmount);
    const maxRem = Math.max(0, roundMoney(repayingDebt.originalAmount - repayingDebt.paidAmount));
    if (!Number.isFinite(amt) || amt <= 0 || amt > maxRem) {
      setDebtPayError(`Ampidiro vola eo anelanelan’ny 1 sy ${formatAriary(maxRem)}.`);
      return;
    }
    onRecordDebtRepayment(
      repayingDebt.id,
      amt,
      debtPayDate,
      debtPayAccId || accounts[0]?.id || '',
      recordAsExpense
    );
    setRepayingDebt(null);
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Vola haloavana: Fandaniana sy trosa
          </h2>
          <p className="mt-1 tv-page-desc">
            Fandaminana ny fandaniana nomanina sy efa naloa, adidy miverimberina, ary ny trosa tokony haverina.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:shrink-0 min-w-0">
          <div className="grid w-full grid-cols-1 min-[340px]:grid-cols-2 sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('expenses')}
              className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2.5 py-1.5 text-center text-xs font-medium leading-tight transition-colors ${
                activeTab === 'expenses'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Fandaniana ({expenses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('debts')}
              className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2.5 py-1.5 text-center text-xs font-medium leading-tight transition-colors ${
                activeTab === 'debts'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Trosa haloaviko ({debts.length})
            </button>
          </div>
          {activeTab === 'expenses' ? (
            <button
              type="button"
              onClick={openNewExpense}
              className="tv-btn-primary w-full sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Hanoratra fandaniana</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openNewDebt}
              className="tv-btn-primary w-full sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Hanoratra trosa</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'expenses' ? (
        <>
          {showExpForm && (
            <form
              ref={expFormRef}
              onSubmit={handleExpSubmit}
              className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title">
                {editingExp ? 'Hanova fandaniana' : 'Fandaniana na adidy vaovao'}
              </h3>
              {expError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {expError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="exp-name" className="block text-xs font-medium text-slate-700">
                    Anaran’ny fandaniana
                  </label>
                  <input
                    id="exp-name"
                    type="text"
                    value={expName}
                    onChange={(e) => setExpName(e.target.value)}
                    placeholder="Ohatra: Faktiora jiro"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-cat" className="block text-xs font-medium text-slate-700">
                    Sokajy lehibe
                  </label>
                  <select
                    id="exp-cat"
                    value={expCat}
                    onChange={(e) => {
                      const nextCat = e.target.value as ExpenseCategory;
                      setExpCat(nextCat);
                      setExpSubcat(EXPENSE_SUBCATEGORIES[nextCat][0]);
                      setExpCustomSubcat('');
                    }}
                    className="tv-select"
                  >
                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-subcat" className="block text-xs font-medium text-slate-700">
                    Zana-tsokajy
                  </label>
                  <select
                    id="exp-subcat"
                    value={expSubcat}
                    onChange={(e) => setExpSubcat(e.target.value)}
                    className="tv-select"
                  >
                    {EXPENSE_SUBCATEGORIES[expCat].map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                    <option value={CUSTOM_SUBCAT_VALUE}>Hafa (soraty manokana)</option>
                  </select>
                  {expSubcat === CUSTOM_SUBCAT_VALUE && (
                    <input
                      id="exp-subcat-custom"
                      type="text"
                      value={expCustomSubcat}
                      onChange={(e) => setExpCustomSubcat(e.target.value)}
                      placeholder="Soraty eto ny zana-tsokajy..."
                      aria-label="Zana-tsokajy manokana"
                      className="tv-input mt-2 border-teal-400"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="exp-planned" className="block text-xs font-medium text-slate-700">
                    Vola nomanina (Ar)
                  </label>
                  <input
                    id="exp-planned"
                    type="number"
                    min="1"
                    step="any"
                    value={expPlanned}
                    onChange={(e) => setExpPlanned(e.target.value)}
                    placeholder="100000"
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-paid" className="block text-xs font-medium text-slate-700">
                    Vola efa tena naloa (Ar)
                  </label>
                  <input
                    id="exp-paid"
                    type="number"
                    min="0"
                    step="any"
                    value={expPaid}
                    onChange={(e) => setExpPaid(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-due" className="block text-xs font-medium text-slate-700">
                    Daty farany tokony handoavana
                  </label>
                  <input
                    id="exp-due"
                    type="date"
                    value={expDueDate}
                    onChange={(e) => setExpDueDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty handoavana
                  </label>
                  <select
                    id="exp-acc"
                    value={expAccountId}
                    onChange={(e) => setExpAccountId(e.target.value)}
                    className="tv-select"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="exp-prio" className="block text-xs font-medium text-slate-700">
                    Laharam-pahamehana
                  </label>
                  <select
                    id="exp-prio"
                    value={expPriority}
                    onChange={(e) => setExpPriority(e.target.value as ExpensePriority)}
                    className="tv-select"
                  >
                    {Object.entries(EXPENSE_PRIORITY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-obl" className="block text-xs font-medium text-slate-700">
                    Karazan’adidy
                  </label>
                  <select
                    id="exp-obl"
                    value={expObligation}
                    onChange={(e) => setExpObligation(e.target.value as ExpenseObligation)}
                    className="tv-select"
                  >
                    {Object.entries(EXPENSE_OBLIGATION_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="exp-freq" className="block text-xs font-medium text-slate-700">
                    Fiverimberenana
                  </label>
                  <select
                    id="exp-freq"
                    value={expFrequency}
                    onChange={(e) => setExpFrequency(e.target.value as ExpenseFrequency)}
                    className="tv-select"
                  >
                    {Object.entries(EXPENSE_FREQUENCY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                {expFrequency === 'custom' && (
                  <div className="min-w-0">
                    <label
                      htmlFor="exp-custom-days"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Isaky ny firy andro
                    </label>
                    <input
                      id="exp-custom-days"
                      type="number"
                      min="1"
                      value={expCustomDays}
                      onChange={(e) => setExpCustomDays(e.target.value)}
                      className="tv-input font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <label htmlFor="exp-notes" className="block text-xs font-medium text-slate-700">
                  Fanamarihana (tsy voatery)
                </label>
                <input
                  id="exp-notes"
                  type="text"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="tv-input"
                />
              </div>

              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowExpForm(false)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="tv-btn-primary w-full sm:w-auto"
                >
                  Tehirizo ny fandaniana
                </button>
              </div>
            </form>
          )}

          {payingExp && (
            <form
              ref={payExpFormRef}
              onSubmit={handlePayExpenseSubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-4 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="tv-card-title break-words">
                    Handoa fandaniana: {payingExp.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Ambiny mbola tokony haloavana:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {formatAriary(
                        Math.max(0, payingExp.plannedAmount - payingExp.actualPaidAmount)
                      )}
                    </span>
                    {payingExp.frequency !== 'once'
                      ? ' · Hamorona ny fe-potoana manaraka ho azy rehefa voaloa tanteraka.'
                      : ''}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="pay-exp-amt" className="block text-xs font-medium text-slate-700">
                    Vola aloa izao (Ar)
                  </label>
                  <input
                    id="pay-exp-amt"
                    type="number"
                    min="1"
                    step="any"
                    value={payExpAmount}
                    onChange={(e) => setPayExpAmount(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="pay-exp-date" className="block text-xs font-medium text-slate-700">
                    Daty nandoavana
                  </label>
                  <input
                    id="pay-exp-date"
                    type="date"
                    value={payExpDate}
                    onChange={(e) => setPayExpDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="pay-exp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nandoavana
                  </label>
                  <select
                    id="pay-exp-acc"
                    value={payExpAccId}
                    onChange={(e) => setPayExpAccId(e.target.value)}
                    className="tv-select"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPayingExp(null)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="tv-btn-primary w-full sm:w-auto"
                >
                  Hanatanteraka fandoavana
                </button>
              </div>
            </form>
          )}

          {/* Expense Filters & List */}
          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-col gap-2.5 border-b border-slate-100 p-3.5 sm:p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-2.5 w-full min-w-0 sm:flex-row sm:items-center sm:w-auto">
                <label htmlFor="exp-cat-filter" className="sr-only">
                  Sivana sokajy
                </label>
                <select
                  id="exp-cat-filter"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as 'all' | ExpenseCategory)}
                  className="w-full min-w-0 max-w-full sm:w-auto min-h-[42px] sm:min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15"
                >
                  <option value="all">Sokajy rehetra</option>
                  {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>

                <div className="flex flex-wrap sm:inline-flex w-full sm:w-auto items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 min-w-0">
                  {(
                    [
                      ['all', 'Rehetra'],
                      ['unpaid', 'Mbola haloavana'],
                      ['paid', 'Efa naloa'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setStatusFilter(k)}
                      className={`min-h-[36px] sm:min-h-[32px] flex-1 sm:flex-initial min-w-fit rounded-md px-2.5 py-1 text-center text-[11px] sm:text-xs font-medium leading-tight transition-colors ${
                        statusFilter === k
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
                Tsy misy fandaniana mifanaraka amin’ny sivana.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 sm:py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {exp.effectiveStatus === 'paid' ? (
                          <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                        ) : exp.effectiveStatus === 'overdue' ? (
                          <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                        ) : (
                          <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                        )}
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {exp.name}
                        </p>
                        {exp.frequency !== 'once' && (
                          <Repeat
                            className="h-3.5 w-3.5 text-slate-400 shrink-0"
                            aria-label={EXPENSE_FREQUENCY_LABELS[exp.frequency]}
                          />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {EXPENSE_CATEGORY_LABELS[exp.category]} · {exp.subcategory} ·{' '}
                        {EXPENSE_OBLIGATION_LABELS[exp.obligation]} · Fe-potoana:{' '}
                        {formatDateMg(exp.dueDate)} · {EXPENSE_STATUS_LABELS[exp.effectiveStatus]}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          Naloa {formatAriary(exp.actualPaidAmount)} /{' '}
                          {formatAriary(exp.plannedAmount)}
                        </p>
                        {exp.remaining > 0 && (
                          <p className="text-xs text-amber-800 tabular-nums">
                            Sisa: {formatAriary(exp.remaining)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {exp.remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingExp(exp);
                              setPayExpAmount(String(exp.remaining));
                              setPayExpDate(todayIsoDate());
                              setPayExpAccId(exp.accountId || accounts[0]?.id || '');
                              setPayExpTrigger((n) => n + 1);
                            }}
                            className="tv-btn-primary min-h-[40px] sm:min-h-[36px] px-3 text-xs whitespace-nowrap"
                          >
                            Handoa
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditExpense(exp)}
                          aria-label={`Hanova ny ${exp.name}`}
                          className="tv-btn-icon"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              kind: 'expense',
                              id: exp.id,
                              label: exp.name,
                            })
                          }
                          aria-label={`Hamafa ny ${exp.name}`}
                          className="tv-btn-icon-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Debts I Owe Tab */}
          {showDebtForm && (
            <form
              ref={debtFormRef}
              onSubmit={handleDebtSubmit}
              className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title">
                {editingDebt ? 'Hanova trosa' : 'Trosa haloavana vaovao'}
              </h3>
              {debtError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {debtError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="debt-name" className="block text-xs font-medium text-slate-700">
                    Anaran’ny tompon-trosa
                  </label>
                  <input
                    id="debt-name"
                    type="text"
                    value={creditorName}
                    onChange={(e) => setCreditorName(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="debt-phone" className="block text-xs font-medium text-slate-700">
                    Laharan-tariby (tsy voatery)
                  </label>
                  <input
                    id="debt-phone"
                    type="tel"
                    value={creditorPhone}
                    onChange={(e) => setCreditorPhone(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="debt-amt" className="block text-xs font-medium text-slate-700">
                    Trosa voalohany (Ar)
                  </label>
                  <input
                    id="debt-amt"
                    type="number"
                    min="1"
                    step="any"
                    value={debtAmount}
                    onChange={(e) => setDebtAmount(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="debt-reason" className="block text-xs font-medium text-slate-700">
                    Antony
                  </label>
                  <input
                    id="debt-reason"
                    type="text"
                    value={debtReason}
                    onChange={(e) => setDebtReason(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="debt-created" className="block text-xs font-medium text-slate-700">
                    Daty nisian’ny trosa
                  </label>
                  <input
                    id="debt-created"
                    type="date"
                    value={debtCreated}
                    onChange={(e) => setDebtCreated(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="debt-due" className="block text-xs font-medium text-slate-700">
                    Daty farany famerenana
                  </label>
                  <input
                    id="debt-due"
                    type="date"
                    value={debtDue}
                    onChange={(e) => setDebtDue(e.target.value)}
                    className="tv-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDebtForm(false)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="tv-btn-primary w-full sm:w-auto"
                >
                  Tehirizo ny trosa
                </button>
              </div>
            </form>
          )}

          {repayingDebt && (
            <form
              ref={debtRepayFormRef}
              onSubmit={handleDebtRepaySubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title break-words">
                Handoa trosa amin’i {repayingDebt.creditorName}
              </h3>
              {debtPayError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {debtPayError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0">
                  <label htmlFor="dp-amt" className="block text-xs font-medium text-slate-700">
                    Vola aloa (Ar)
                  </label>
                  <input
                    id="dp-amt"
                    type="number"
                    min="1"
                    step="any"
                    value={debtPayAmount}
                    onChange={(e) => setDebtPayAmount(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="dp-date" className="block text-xs font-medium text-slate-700">
                    Daty
                  </label>
                  <input
                    id="dp-date"
                    type="date"
                    value={debtPayDate}
                    onChange={(e) => setDebtPayDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="dp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nandoavana
                  </label>
                  <select
                    id="dp-acc"
                    value={debtPayAccId}
                    onChange={(e) => setDebtPayAccId(e.target.value)}
                    className="tv-select"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="inline-flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordAsExpense}
                    onChange={(e) => setRecordAsExpense(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                  />
                  <span className="leading-snug">Esory avy hatrany amin’ny vola ananana ao amin’ny kaonty</span>
                </label>
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRepayingDebt(null)}
                    className="tv-btn-secondary w-full sm:w-auto"
                  >
                    Ajanony
                  </button>
                  <button
                    type="submit"
                    className="tv-btn-primary w-full sm:w-auto"
                  >
                    Hanatanteraka fandoavana
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {enrichedDebts.length === 0 ? (
              <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
                Tsy misy trosa haloavina voarakitra amin’izao fotoana izao.
              </div>
            ) : (
              enrichedDebts.map((debt) => (
                <div key={debt.id} className="p-4 sm:p-5 space-y-2.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h4 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                        {debt.creditorName}
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {debt.reason}
                        {debt.phone ? ` · ${debt.phone}` : ''} · Fe-potoana:{' '}
                        {formatDateMg(debt.dueDate)} ·{' '}
                        {DEBT_STATUS_LABELS[debt.effectiveStatus]}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="font-mono text-sm sm:text-base font-semibold text-slate-900 tabular-nums">
                          Sisa: {formatAriary(debt.remaining)}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Naloa {formatAriary(debt.paidAmount)} /{' '}
                          {formatAriary(debt.originalAmount)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {debt.remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setRepayingDebt(debt);
                              setDebtPayAmount(String(debt.remaining));
                              setDebtPayDate(todayIsoDate());
                              setDebtPayAccId(accounts[0]?.id ?? '');
                              setDebtPayError(null);
                              setDebtRepayTrigger((n) => n + 1);
                            }}
                            className="tv-btn-primary min-h-[40px] sm:min-h-[36px] px-3 text-xs whitespace-nowrap"
                          >
                            Handoa trosa
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDelete({
                              kind: 'debt',
                              id: debt.id,
                              label: debt.creditorName,
                            })
                          }
                          aria-label={`Hamafa ny trosa amin’i ${debt.creditorName}`}
                          className="tv-btn-icon-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                  {debt.history.length > 0 && (
                    <p className="text-xs text-slate-500">
                      Fandoavana vita:{' '}
                      {debt.history
                        .map((h) => `${formatDateMg(h.date)} (${formatAriary(h.amount)})`)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Hamafa ity firaketana ity?"
        message={`Ho voafafa ny « ${pendingDelete?.label ?? ''} ».`}
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete?.kind === 'expense') {
            onDeleteExpense(pendingDelete.id);
          } else if (pendingDelete?.kind === 'debt') {
            onDeleteDebt(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
