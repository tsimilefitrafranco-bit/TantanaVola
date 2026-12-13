import React, { useMemo, useState } from 'react';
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

interface ExpensesDebtsViewProps {
  expenses: ExpenseRecord[];
  debts: DebtRecord[];
  repayments: RepaymentRecord[];
  accounts: Account[];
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
  };

  const openEditExpense = (exp: ExpenseRecord) => {
    setEditingExp(exp);
    setExpName(exp.name);
    setExpCat(exp.category);
    const isPreset = EXPENSE_SUBCATEGORIES[exp.category].includes(exp.subcategory);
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
    setExpAccountId(exp.accountId);
    setExpNotes(exp.notes || '');
    setExpError(null);
    setShowExpForm(true);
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
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Vola haloavana: Fandaniana sy trosa
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Fandaminana ny fandaniana nomanina sy efa naloa, adidy miverimberina, ary ny trosa tokony haverina.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('expenses')}
              className={`min-h-[36px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === 'expenses'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Fandaniana ({expenses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('debts')}
              className={`min-h-[36px] rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === 'debts'
                  ? 'bg-white text-slate-900 shadow-xs'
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
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Hanoratra fandaniana</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openNewDebt}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Hanoratra trosa</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'expenses' ? (
        <>
          {showExpForm && (
            <form
              onSubmit={handleExpSubmit}
              className="rounded-xl border border-teal-200 bg-white p-6 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                {editingExp ? 'Hanova fandaniana' : 'Fandaniana na adidy vaovao'}
              </h3>
              {expError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {expError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="exp-name" className="block text-xs font-medium text-slate-700">
                    Anaran’ny fandaniana
                  </label>
                  <input
                    id="exp-name"
                    type="text"
                    value={expName}
                    onChange={(e) => setExpName(e.target.value)}
                    placeholder="Ohatra: Faktiora jiro"
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-subcat" className="block text-xs font-medium text-slate-700">
                    Zana-tsokajy
                  </label>
                  <select
                    id="exp-subcat"
                    value={expSubcat}
                    onChange={(e) => setExpSubcat(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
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
                      className="mt-2 w-full min-h-[42px] rounded-lg border border-teal-300 px-3 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="exp-due" className="block text-xs font-medium text-slate-700">
                    Daty farany tokony handoavana
                  </label>
                  <input
                    id="exp-due"
                    type="date"
                    value={expDueDate}
                    onChange={(e) => setExpDueDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="exp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty handoavana
                  </label>
                  <select
                    id="exp-acc"
                    value={expAccountId}
                    onChange={(e) => setExpAccountId(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label htmlFor="exp-prio" className="block text-xs font-medium text-slate-700">
                    Laharam-pahamehana
                  </label>
                  <select
                    id="exp-prio"
                    value={expPriority}
                    onChange={(e) => setExpPriority(e.target.value as ExpensePriority)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(EXPENSE_PRIORITY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-obl" className="block text-xs font-medium text-slate-700">
                    Karazan’adidy
                  </label>
                  <select
                    id="exp-obl"
                    value={expObligation}
                    onChange={(e) => setExpObligation(e.target.value as ExpenseObligation)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(EXPENSE_OBLIGATION_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-freq" className="block text-xs font-medium text-slate-700">
                    Fiverimberenana
                  </label>
                  <select
                    id="exp-freq"
                    value={expFrequency}
                    onChange={(e) => setExpFrequency(e.target.value as ExpenseFrequency)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(EXPENSE_FREQUENCY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                {expFrequency === 'custom' && (
                  <div>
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
                      className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="exp-notes" className="block text-xs font-medium text-slate-700">
                  Fanamarihana (tsy voatery)
                </label>
                <input
                  id="exp-notes"
                  type="text"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpForm(false)}
                  className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Tehirizo ny fandaniana
                </button>
              </div>
            </form>
          )}

          {payingExp && (
            <form
              onSubmit={handlePayExpenseSubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Handoa fandaniana: {payingExp.name}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Ambiny mbola tokony haloavana:{' '}
                    <span className="font-mono font-semibold">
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
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pay-exp-date" className="block text-xs font-medium text-slate-700">
                    Daty nandoavana
                  </label>
                  <input
                    id="pay-exp-date"
                    type="date"
                    value={payExpDate}
                    onChange={(e) => setPayExpDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pay-exp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nandoavana
                  </label>
                  <select
                    id="pay-exp-acc"
                    value={payExpAccId}
                    onChange={(e) => setPayExpAccId(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayingExp(null)}
                  className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Hanatanteraka fandoavana
                </button>
              </div>
            </form>
          )}

          {/* Expense Filters & List */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="exp-cat-filter" className="sr-only">
                  Sivana sokajy
                </label>
                <select
                  id="exp-cat-filter"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as 'all' | ExpenseCategory)}
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
                >
                  <option value="all">Sokajy rehetra</option>
                  {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>

                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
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
                      className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                        statusFilter === k
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Tsy misy fandaniana mifanaraka amin’ny sivana.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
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

                    <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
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
                      <div className="flex items-center gap-1">
                        {exp.remaining > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingExp(exp);
                              setPayExpAmount(String(exp.remaining));
                              setPayExpDate(todayIsoDate());
                              setPayExpAccId(exp.accountId || accounts[0]?.id || '');
                            }}
                            className="min-h-[36px] rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                          >
                            Handoa
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditExpense(exp)}
                          aria-label={`Hanova ny ${exp.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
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
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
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
              onSubmit={handleDebtSubmit}
              className="rounded-xl border border-teal-200 bg-white p-6 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                {editingDebt ? 'Hanova trosa' : 'Trosa haloavana vaovao'}
              </h3>
              {debtError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {debtError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="debt-name" className="block text-xs font-medium text-slate-700">
                    Anaran’ny tompon-trosa
                  </label>
                  <input
                    id="debt-name"
                    type="text"
                    value={creditorName}
                    onChange={(e) => setCreditorName(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="debt-phone" className="block text-xs font-medium text-slate-700">
                    Laharan-tariby (tsy voatery)
                  </label>
                  <input
                    id="debt-phone"
                    type="tel"
                    value={creditorPhone}
                    onChange={(e) => setCreditorPhone(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="debt-reason" className="block text-xs font-medium text-slate-700">
                    Antony
                  </label>
                  <input
                    id="debt-reason"
                    type="text"
                    value={debtReason}
                    onChange={(e) => setDebtReason(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="debt-created" className="block text-xs font-medium text-slate-700">
                    Daty nisian’ny trosa
                  </label>
                  <input
                    id="debt-created"
                    type="date"
                    value={debtCreated}
                    onChange={(e) => setDebtCreated(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="debt-due" className="block text-xs font-medium text-slate-700">
                    Daty farany famerenana
                  </label>
                  <input
                    id="debt-due"
                    type="date"
                    value={debtDue}
                    onChange={(e) => setDebtDue(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDebtForm(false)}
                  className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Tehirizo ny trosa
                </button>
              </div>
            </form>
          )}

          {repayingDebt && (
            <form
              onSubmit={handleDebtRepaySubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-6 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Handoa trosa amin’i {repayingDebt.creditorName}
              </h3>
              {debtPayError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {debtPayError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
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
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="dp-date" className="block text-xs font-medium text-slate-700">
                    Daty
                  </label>
                  <input
                    id="dp-date"
                    type="date"
                    value={debtPayDate}
                    onChange={(e) => setDebtPayDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="dp-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nandoavana
                  </label>
                  <select
                    id="dp-acc"
                    value={debtPayAccId}
                    onChange={(e) => setDebtPayAccId(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={recordAsExpense}
                    onChange={(e) => setRecordAsExpense(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span>Esory avy hatrany amin’ny vola ananana ao amin’ny kaonty</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRepayingDebt(null)}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700"
                  >
                    Ajanony
                  </button>
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    Hanatanteraka fandoavana
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {enrichedDebts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Tsy misy trosa haloavina voarakitra amin’izao fotoana izao.
              </div>
            ) : (
              enrichedDebts.map((debt) => (
                <div key={debt.id} className="p-5 space-y-2.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 className="text-base font-semibold text-slate-900">
                        {debt.creditorName}
                      </h4>
                      <p className="text-xs text-slate-500">
                        {debt.reason}
                        {debt.phone ? ` · ${debt.phone}` : ''} · Fe-potoana:{' '}
                        {formatDateMg(debt.dueDate)} ·{' '}
                        {DEBT_STATUS_LABELS[debt.effectiveStatus]}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                          Sisa: {formatAriary(debt.remaining)}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Naloa {formatAriary(debt.paidAmount)} /{' '}
                          {formatAriary(debt.originalAmount)}
                        </p>
                      </div>
                      {debt.remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRepayingDebt(debt);
                            setDebtPayAmount(String(debt.remaining));
                            setDebtPayDate(todayIsoDate());
                            setDebtPayAccId(accounts[0]?.id ?? '');
                            setDebtPayError(null);
                          }}
                          className="min-h-[36px] rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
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
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
