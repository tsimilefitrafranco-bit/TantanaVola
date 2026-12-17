import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Plus,
  Receipt,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  Account,
  OrdinaryExpenseCategory,
  OrdinaryExpenseStatus,
  OrdinaryReceivableRecord,
  ReceivableRecord,
  RepaymentRecord,
} from '../types/finance';
import {
  DEBT_STATUS_LABELS,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from '../lib/malagasy';
import { resolveDebtStatus, roundMoney } from '../lib/finance';
import {
  calculateDebtReceivablesSummary,
  calculateOrdinaryExpensesSummary,
  ORDINARY_EXPENSE_CATEGORY_LABELS,
  ORDINARY_EXPENSE_STATUS_LABELS,
} from '../lib/receivablesHelpers';
import { generateUuid } from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';

interface ReceivablesViewProps {
  receivables: ReceivableRecord[];
  ordinaryReceivables?: OrdinaryReceivableRecord[];
  repayments: RepaymentRecord[];
  accounts: Account[];
  onSaveReceivable: (rec: ReceivableRecord) => void;
  onDeleteReceivable: (id: string) => void;
  onRecordRepayment: (
    receivableId: string,
    amount: number,
    date: string,
    accountId: string,
    creditAsIncome: boolean,
    notes?: string
  ) => void;
  onSaveOrdinaryReceivable?: (item: OrdinaryReceivableRecord) => void;
  onDeleteOrdinaryReceivable?: (id: string) => void;
}

const ORDINARY_CATEGORY_OPTIONS: OrdinaryExpenseCategory[] = [
  'rent',
  'electricity',
  'water',
  'internet',
  'school',
  'other',
];

export const ReceivablesView: React.FC<ReceivablesViewProps> = ({
  receivables,
  ordinaryReceivables = [],
  repayments,
  accounts,
  onSaveReceivable,
  onDeleteReceivable,
  onRecordRepayment,
  onSaveOrdinaryReceivable,
  onDeleteOrdinaryReceivable,
}) => {
  const [activeTab, setActiveTab] = useState<'debts_owed' | 'ordinary'>('debts_owed');

  // === TROSA (Money owed to user) ===
  const [filterStatus, setFilterStatus] = useState<'all' | 'open' | 'overdue' | 'paid'>('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ReceivableRecord | null>(null);
  const [debtorName, setDebtorName] = useState('');
  const [phone, setPhone] = useState('');
  const [originalAmount, setOriginalAmount] = useState('');
  const [reason, setReason] = useState('');
  const [createdDate, setCreatedDate] = useState(todayIsoDate());
  const [expectedDate, setExpectedDate] = useState(todayIsoDate());
  const [formError, setFormError] = useState<string | null>(null);

  // Repayment modal/panel state
  const [repayTarget, setRepayTarget] = useState<ReceivableRecord | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(todayIsoDate());
  const [repayAccountId, setRepayAccountId] = useState(accounts[0]?.id ?? '');
  const [creditAsIncome, setCreditAsIncome] = useState(true);
  const [repayNotes, setRepayNotes] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);

  // === FANDANIANA TSOTRA (Ordinary upcoming bills / collections) ===
  const [ordFilterStatus, setOrdFilterStatus] = useState<
    'all' | 'unpaid' | 'overdue' | 'done'
  >('all');
  const [showOrdForm, setShowOrdForm] = useState(false);
  const [editingOrd, setEditingOrd] = useState<OrdinaryReceivableRecord | null>(null);
  const [ordCategory, setOrdCategory] = useState<OrdinaryExpenseCategory>('rent');
  const [ordTitle, setOrdTitle] = useState(ORDINARY_EXPENSE_CATEGORY_LABELS.rent);
  const [ordAmount, setOrdAmount] = useState('');
  const [ordDueDate, setOrdDueDate] = useState(todayIsoDate());
  const [ordStatus, setOrdStatus] = useState<OrdinaryExpenseStatus>('unpaid');
  const [ordNotes, setOrdNotes] = useState('');
  const [ordError, setOrdError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'receivable' | 'ordinary';
    id: string;
    label: string;
  } | null>(null);

  const today = todayIsoDate();

  const debtSummary = useMemo(
    () => calculateDebtReceivablesSummary(receivables, repayments, today),
    [receivables, repayments, today]
  );

  const ordinarySummary = useMemo(
    () => calculateOrdinaryExpensesSummary(ordinaryReceivables, today),
    [ordinaryReceivables, today]
  );

  const filteredDebts = useMemo(() => {
    return debtSummary.items.filter((item) => {
      if (filterStatus === 'open') return item.remaining > 0;
      if (filterStatus === 'overdue') return item.status === 'overdue';
      if (filterStatus === 'paid') return item.remaining === 0;
      return true;
    });
  }, [debtSummary.items, filterStatus]);

  const filteredOrdinary = useMemo(() => {
    return ordinarySummary.items
      .filter((item) => {
        if (ordFilterStatus === 'unpaid') return item.status === 'unpaid';
        if (ordFilterStatus === 'overdue') return item.isOverdue;
        if (ordFilterStatus === 'done') return item.status !== 'unpaid';
        return true;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [ordinarySummary.items, ordFilterStatus]);

  const openNewDebt = () => {
    setEditing(null);
    setDebtorName('');
    setPhone('');
    setOriginalAmount('');
    setReason('');
    setCreatedDate(todayIsoDate());
    setExpectedDate(todayIsoDate());
    setFormError(null);
    setShowForm(true);
  };

  const openEditDebt = (rec: ReceivableRecord) => {
    setEditing(rec);
    setDebtorName(rec.debtorName);
    setPhone(rec.phone || '');
    setOriginalAmount(String(rec.originalAmount));
    setReason(rec.reason);
    setCreatedDate(rec.createdDate);
    setExpectedDate(rec.expectedDate);
    setFormError(null);
    setShowForm(true);
  };

  const handleSaveDebt = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(originalAmount);
    if (!debtorName.trim()) {
      setFormError('Soraty ny anaran’ny olona manan-trosa aminao.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Tsy maintsy mihoatra ny aotra ny vola nampindramina.');
      return;
    }
    if (!reason.trim()) {
      setFormError('Soraty ny anton’ilay trosa.');
      return;
    }
    const repaid = editing?.repaidAmount ?? 0;
    onSaveReceivable({
      id: editing?.id || generateUuid(),
      debtorName: debtorName.trim(),
      phone: phone.trim() || undefined,
      originalAmount: amt,
      repaidAmount: Math.min(amt, repaid),
      reason: reason.trim(),
      createdDate,
      expectedDate,
      status: resolveDebtStatus(amt, Math.min(amt, repaid), expectedDate),
      updatedAt: new Date().toISOString(),
    });
    setShowForm(false);
  };

  const handleRepaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    const amt = Number(repayAmount);
    const maxRem = Math.max(
      0,
      roundMoney(repayTarget.originalAmount - repayTarget.repaidAmount)
    );
    if (!Number.isFinite(amt) || amt <= 0) {
      setRepayError('Tsy maintsy mihoatra ny aotra ny vola voaray.');
      return;
    }
    if (amt > maxRem) {
      setRepayError(`Mihoatra ny ambiny tokony horaisina (${formatAriary(maxRem)}).`);
      return;
    }
    onRecordRepayment(
      repayTarget.id,
      amt,
      repayDate,
      repayAccountId || accounts[0]?.id || '',
      creditAsIncome,
      repayNotes.trim() || undefined
    );
    setRepayTarget(null);
    setRepayAmount('');
    setRepayNotes('');
  };

  const openNewOrdinary = () => {
    setEditingOrd(null);
    setOrdCategory('rent');
    setOrdTitle(ORDINARY_EXPENSE_CATEGORY_LABELS.rent);
    setOrdAmount('');
    setOrdDueDate(todayIsoDate());
    setOrdStatus('unpaid');
    setOrdNotes('');
    setOrdError(null);
    setShowOrdForm(true);
  };

  const openEditOrdinary = (item: OrdinaryReceivableRecord) => {
    setEditingOrd(item);
    setOrdCategory(item.category);
    setOrdTitle(item.title);
    setOrdAmount(String(item.amount));
    setOrdDueDate(item.dueDate);
    setOrdStatus(item.status);
    setOrdNotes(item.notes || '');
    setOrdError(null);
    setShowOrdForm(true);
  };

  const handleCategoryChange = (nextCat: OrdinaryExpenseCategory) => {
    const prevPresetLabel = ORDINARY_EXPENSE_CATEGORY_LABELS[ordCategory];
    setOrdCategory(nextCat);
    if (!ordTitle.trim() || ordTitle.trim() === prevPresetLabel) {
      setOrdTitle(
        nextCat === 'other' ? '' : ORDINARY_EXPENSE_CATEGORY_LABELS[nextCat]
      );
    }
  };

  const handleSaveOrdinary = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(ordAmount);
    const cleanTitle =
      ordTitle.trim() ||
      (ordCategory !== 'other' ? ORDINARY_EXPENSE_CATEGORY_LABELS[ordCategory] : '');

    if (!cleanTitle) {
      setOrdError('Soraty ny anaran’ny fandaniana na safidio ny sokajy.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setOrdError('Tsy maintsy mihoatra ny aotra ny vola homanina.');
      return;
    }
    if (!ordDueDate) {
      setOrdError('Safidio ny daty farany na daty fandoavana.');
      return;
    }

    const nowIso = new Date().toISOString();
    onSaveOrdinaryReceivable?.({
      id: editingOrd?.id || generateUuid(),
      title: cleanTitle,
      category: ordCategory,
      amount: roundMoney(amt),
      dueDate: ordDueDate,
      status: ordStatus,
      notes: ordNotes.trim() || undefined,
      createdAt: editingOrd?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowOrdForm(false);
  };

  const handleUpdateOrdinaryStatus = (
    item: OrdinaryReceivableRecord,
    nextStatus: OrdinaryExpenseStatus
  ) => {
    onSaveOrdinaryReceivable?.({
      ...item,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">Vola horaisina</h2>
          <p className="mt-1 tv-page-desc">
            {activeTab === 'debts_owed'
              ? 'Fanaraha-maso ireo olona na fikambanana manan-trosa aminao, famerenana ampahany na manontolo, ary ny tara fandoavana.'
              : 'Fanaraha-maso ireo fandaniana mahazatra mbola tokony horaisina na homanina (hofan-trano, jiro, rano, internet, écolage...).'}
          </p>
        </div>

        <div className="shrink-0">
          {activeTab === 'debts_owed' ? (
            <button
              type="button"
              onClick={openNewDebt}
              className="tv-btn-primary w-full sm:w-auto shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Hanoratra trosa horaisina</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openNewOrdinary}
              className="tv-btn-primary w-full sm:w-auto shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Hanampy fandaniana tsotra</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Navigation Buttons (Clearly separated, icon + count + chevron indicator) */}
      <div
        role="tablist"
        aria-label="Sokajy vola horaisina"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'debts_owed'}
          onClick={() => setActiveTab('debts_owed')}
          className={`group flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
            activeTab === 'debts_owed'
              ? 'border-teal-700 ring-1 ring-teal-700 bg-teal-50/70 text-slate-900 shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/80'
          }`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
                activeTab === 'debts_owed'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/80 group-hover:text-slate-800'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
            </span>
            <span className="min-w-0">
              <span className="flex items-baseline gap-1.5">
                <span className="text-sm font-semibold leading-snug text-slate-900 whitespace-nowrap">
                  Trosa
                </span>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                    activeTab === 'debts_owed' ? 'text-teal-800' : 'text-slate-500'
                  }`}
                >
                  ({receivables.length})
                </span>
              </span>
              <span className="mt-0.5 block truncate text-xs text-slate-500">
                Vola tokony haverin’ny olona aminao
              </span>
            </span>
          </span>
          {activeTab === 'debts_owed' ? (
            <ChevronDown
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-teal-700 transition-transform"
            />
          ) : (
            <ChevronRight
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700"
            />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ordinary'}
          onClick={() => setActiveTab('ordinary')}
          className={`group flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
            activeTab === 'ordinary'
              ? 'border-teal-700 ring-1 ring-teal-700 bg-teal-50/70 text-slate-900 shadow-xs'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50/80'
          }`}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
                activeTab === 'ordinary'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/80 group-hover:text-slate-800'
              }`}
            >
              <Receipt className="h-4 w-4 shrink-0" />
            </span>
            <span className="min-w-0">
              <span className="flex items-baseline gap-1.5">
                <span className="text-sm font-semibold leading-snug text-slate-900 whitespace-nowrap">
                  Fandaniana tsotra
                </span>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                    activeTab === 'ordinary' ? 'text-teal-800' : 'text-slate-500'
                  }`}
                >
                  ({ordinaryReceivables.length})
                </span>
              </span>
              <span className="mt-0.5 block truncate text-xs text-slate-500">
                Hofan-trano, jiro, rano, internet, écolage
              </span>
            </span>
          </span>
          {activeTab === 'ordinary' ? (
            <ChevronDown
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-teal-700 transition-transform"
            />
          ) : (
            <ChevronRight
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700"
            />
          )}
        </button>
      </div>

      {activeTab === 'debts_owed' ? (
        <>
          {/* Trosa Summary Strip (Strictly Debt Receivables) */}
          <div className="grid grid-cols-1 gap-2.5 sm:gap-4 sm:grid-cols-3">
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Totalin’ny trosa mbola horaisina</p>
              <p className="sm:mt-1.5 tv-kpi-sub text-teal-800">
                {formatAriary(debtSummary.totalRemaining)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Efa tafaverina hatreto</p>
              <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
                {formatAriary(debtSummary.totalRepaid)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Tara fiverenana</p>
              <p
                className={`sm:mt-1.5 tv-kpi-sub ${
                  debtSummary.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {debtSummary.overdueCount}
              </p>
            </div>
          </div>

          {showForm && (
            <form
              onSubmit={handleSaveDebt}
              className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title">
                {editing ? 'Hanova trosa horaisina' : 'Olona manan-trosa vaovao'}
              </h3>
              {formError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {formError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="rec-name" className="block text-xs font-medium text-slate-700">
                    Anarana feno
                  </label>
                  <input
                    id="rec-name"
                    type="text"
                    value={debtorName}
                    onChange={(e) => setDebtorName(e.target.value)}
                    placeholder="Ohatra: Rakoto Jean"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rec-phone" className="block text-xs font-medium text-slate-700">
                    Laharan-tariby (tsy voatery)
                  </label>
                  <input
                    id="rec-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="034 00 000 00"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rec-amount" className="block text-xs font-medium text-slate-700">
                    Vola tokony haverina (Ar)
                  </label>
                  <input
                    id="rec-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={originalAmount}
                    onChange={(e) => setOriginalAmount(e.target.value)}
                    placeholder="100000"
                    className="tv-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="rec-reason" className="block text-xs font-medium text-slate-700">
                    Antony
                  </label>
                  <input
                    id="rec-reason"
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Nindramina na vidin’entana"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rec-created" className="block text-xs font-medium text-slate-700">
                    Daty nanomezana
                  </label>
                  <input
                    id="rec-created"
                    type="date"
                    value={createdDate}
                    onChange={(e) => setCreatedDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rec-expected" className="block text-xs font-medium text-slate-700">
                    Daty andrasana famerenana
                  </label>
                  <input
                    id="rec-expected"
                    type="date"
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button type="submit" className="tv-btn-primary w-full sm:w-auto">
                  Tehirizo
                </button>
              </div>
            </form>
          )}

          {/* Repayment Inline Panel */}
          {repayTarget && (
            <form
              onSubmit={handleRepaySubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-4 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="tv-card-title">
                    Handray famerenana avy amin’i {repayTarget.debtorName}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Ambiny mbola horaisina:{' '}
                    <span className="font-mono font-semibold">
                      {formatAriary(repayTarget.originalAmount - repayTarget.repaidAmount)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRepayAmount(
                      String(roundMoney(repayTarget.originalAmount - repayTarget.repaidAmount))
                    )
                  }
                  className="tv-btn-secondary min-h-[38px] text-teal-800 border-teal-700/40"
                >
                  Aloa manontolo
                </button>
              </div>
              {repayError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {repayError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="rep-amt" className="block text-xs font-medium text-slate-700">
                    Vola voaray izao (Ar)
                  </label>
                  <input
                    id="rep-amt"
                    type="number"
                    min="1"
                    step="any"
                    value={repayAmount}
                    onChange={(e) => setRepayAmount(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rep-date" className="block text-xs font-medium text-slate-700">
                    Daty nandraisana
                  </label>
                  <input
                    id="rep-date"
                    type="date"
                    value={repayDate}
                    onChange={(e) => setRepayDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="rep-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nidirany
                  </label>
                  <select
                    id="rep-acc"
                    value={repayAccountId}
                    onChange={(e) => setRepayAccountId(e.target.value)}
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
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <label className="inline-flex min-h-[36px] items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={creditAsIncome}
                    onChange={(e) => setCreditAsIncome(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                  />
                  <span className="leading-snug">
                    Ampidiro avy hatrany amin’ny vola ananana ao amin’ilay kaonty
                  </span>
                </label>
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex">
                  <button
                    type="button"
                    onClick={() => setRepayTarget(null)}
                    className="tv-btn-secondary w-full sm:w-auto"
                  >
                    Ajanony
                  </button>
                  <button type="submit" className="tv-btn-primary w-full sm:w-auto">
                    Raketo ny famerenana
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Trosa List */}
          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-100 p-3.5 sm:p-4">
              <div className="grid w-full grid-cols-1 min-[340px]:grid-cols-2 sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 min-w-0">
                {(
                  [
                    ['all', 'Rehetra'],
                    ['open', 'Mbola misy ambiny'],
                    ['overdue', 'Tara fandoavana'],
                    ['paid', 'Voaloa tanteraka'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilterStatus(k)}
                    className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2 sm:px-3 py-1 text-center text-[11px] sm:text-xs font-semibold leading-tight transition-all sm:whitespace-nowrap ${
                      filterStatus === k
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDebts.length === 0 ? (
              <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
                Tsy misy olona manan-trosa voarakitra amin’ity sivana ity.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredDebts.map((item) => (
                  <div key={item.id} className="p-3.5 sm:p-5 space-y-2.5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {item.status === 'paid' ? (
                            <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                          ) : item.status === 'overdue' ? (
                            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                          )}
                          <h4 className="tv-card-title truncate">{item.debtorName}</h4>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {item.reason}
                          {item.phone ? ` · ${item.phone}` : ''} · Fe-potoana:{' '}
                          {formatDateMg(item.expectedDate)} · {DEBT_STATUS_LABELS[item.status]}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] sm:text-xs text-slate-500">
                            Ambiny mbola horaisina
                          </p>
                          <p className="tv-kpi-sub text-slate-900">
                            {formatAriary(item.remaining)}
                          </p>
                          <p className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                            Efa voaray {formatAriary(item.repaidAmount)} /{' '}
                            {formatAriary(item.originalAmount)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {item.remaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setRepayTarget(item);
                                setRepayAmount(String(item.remaining));
                                setRepayDate(todayIsoDate());
                                setRepayAccountId(accounts[0]?.id ?? '');
                                setRepayError(null);
                              }}
                              className="tv-btn-primary min-h-[40px] sm:min-h-[36px] px-3 whitespace-nowrap"
                            >
                              Handray vola
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditDebt(item)}
                            aria-label={`Hanova ny trosan’i ${item.debtorName}`}
                            className="tv-btn-icon"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                kind: 'receivable',
                                id: item.id,
                                label: item.debtorName,
                              })
                            }
                            aria-label={`Hamafa ny trosan’i ${item.debtorName}`}
                            className="tv-btn-icon-danger"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {item.history.length > 0 && (
                      <div className="border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                        <span className="font-medium text-slate-700">
                          Tantaran’ny famerenana:{' '}
                        </span>
                        {item.history.map((rep, idx) => (
                          <span key={rep.id}>
                            {idx > 0 ? ' · ' : ''}
                            {formatDateMg(rep.date)} ({formatAriary(rep.amount)})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Fandaniana tsotra Summary Strip (Strictly Ordinary Expenses, Separate from Trosa & Revenue) */}
          <div className="grid grid-cols-1 gap-2.5 sm:gap-4 sm:grid-cols-3">
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">
                Totalin’ny fandaniana tsotra homanina
              </p>
              <p className="sm:mt-1.5 tv-kpi-sub text-amber-800">
                {formatAriary(ordinarySummary.totalToPrepare)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Efa voaomana / voaloa</p>
              <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
                {formatAriary(ordinarySummary.totalCompleted)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Tara fe-potoana</p>
              <p
                className={`sm:mt-1.5 tv-kpi-sub ${
                  ordinarySummary.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {ordinarySummary.overdueCount}
              </p>
            </div>
          </div>

          {/* Info separation note */}
          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <Receipt className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Ity sokajy ity dia natokana ho an’ny faktiora sy fandaniana andavanandro mbola homanina na horaisina (toy ny hofan-trano, jiro, rano, internet, écolage). Tsy mitambatra amin’ny totalin’ny trosa izy ary tsy ovaina ho fidiram-bola na fandaniana raikitra.
            </p>
          </div>

          {showOrdForm && (
            <form
              onSubmit={handleSaveOrdinary}
              className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title">
                {editingOrd
                  ? 'Hanova fandaniana tsotra'
                  : 'Fandaniana tsotra vaovao'}
              </h3>
              {ordError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {ordError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="ord-category" className="block text-xs font-medium text-slate-700">
                    Sokajy fandaniana
                  </label>
                  <select
                    id="ord-category"
                    value={ordCategory}
                    onChange={(e) =>
                      handleCategoryChange(e.target.value as OrdinaryExpenseCategory)
                    }
                    className="tv-select"
                  >
                    {ORDINARY_CATEGORY_OPTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {ORDINARY_EXPENSE_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label htmlFor="ord-title" className="block text-xs font-medium text-slate-700">
                    Anaran’ny fandaniana
                  </label>
                  <input
                    id="ord-title"
                    type="text"
                    value={ordTitle}
                    onChange={(e) => setOrdTitle(e.target.value)}
                    placeholder="Ohatra: Hofan-trano, Jiro, Écolage..."
                    className="tv-input"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="ord-amount" className="block text-xs font-medium text-slate-700">
                    Vola homanina / horaisina (Ar)
                  </label>
                  <input
                    id="ord-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={ordAmount}
                    onChange={(e) => setOrdAmount(e.target.value)}
                    placeholder="150000"
                    className="tv-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="ord-due" className="block text-xs font-medium text-slate-700">
                    Daty farany / fandoavana
                  </label>
                  <input
                    id="ord-due"
                    type="date"
                    value={ordDueDate}
                    onChange={(e) => setOrdDueDate(e.target.value)}
                    className="tv-input"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="ord-status" className="block text-xs font-medium text-slate-700">
                    Sata fandoavana
                  </label>
                  <select
                    id="ord-status"
                    value={ordStatus}
                    onChange={(e) =>
                      setOrdStatus(e.target.value as OrdinaryExpenseStatus)
                    }
                    className="tv-select"
                  >
                    <option value="unpaid">
                      {ORDINARY_EXPENSE_STATUS_LABELS.unpaid}
                    </option>
                    <option value="collected">
                      {ORDINARY_EXPENSE_STATUS_LABELS.collected}
                    </option>
                    <option value="paid">
                      {ORDINARY_EXPENSE_STATUS_LABELS.paid}
                    </option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label htmlFor="ord-notes" className="block text-xs font-medium text-slate-700">
                    Fanamarihana (tsy voatery)
                  </label>
                  <input
                    id="ord-notes"
                    type="text"
                    value={ordNotes}
                    onChange={(e) => setOrdNotes(e.target.value)}
                    placeholder="Ohatra: Faktiora JIRAMA volana..."
                    className="tv-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowOrdForm(false)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button type="submit" className="tv-btn-primary w-full sm:w-auto">
                  Tehirizo
                </button>
              </div>
            </form>
          )}

          {/* Ordinary Expenses List */}
          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-100 p-3.5 sm:p-4">
              <div className="grid w-full grid-cols-1 min-[340px]:grid-cols-2 sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 min-w-0">
                {(
                  [
                    ['all', 'Rehetra'],
                    ['unpaid', 'Mbola tsy voaomana'],
                    ['overdue', 'Tara fe-potoana'],
                    ['done', 'Efa voaomana / naloa'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setOrdFilterStatus(k)}
                    className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2 sm:px-3 py-1 text-center text-[11px] sm:text-xs font-semibold leading-tight transition-all sm:whitespace-nowrap ${
                      ordFilterStatus === k
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOrdinary.length === 0 ? (
              <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
                Tsy misy fandaniana tsotra voarakitra amin’ity sivana ity.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredOrdinary.map((item) => (
                  <div key={item.id} className="p-3.5 sm:p-5 space-y-2.5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {item.status !== 'unpaid' ? (
                            <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                          ) : item.isOverdue ? (
                            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                          )}
                          <h4 className="tv-card-title truncate">{item.title}</h4>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {ORDINARY_EXPENSE_CATEGORY_LABELS[item.category]} · Fe-potoana:{' '}
                          {formatDateMg(item.dueDate)} ·{' '}
                          {ORDINARY_EXPENSE_STATUS_LABELS[item.status]}
                          {item.isOverdue ? ' (Tara)' : ''}
                        </p>
                        {item.notes && (
                          <p className="mt-1 text-xs text-slate-600 break-words">
                            {item.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] sm:text-xs text-slate-500">
                            {item.status === 'unpaid'
                              ? 'Vola tokony homanina'
                              : ORDINARY_EXPENSE_STATUS_LABELS[item.status]}
                          </p>
                          <p className="tv-kpi-sub text-slate-900">
                            {formatAriary(item.amount)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {item.status === 'unpaid' ? (
                            <button
                              type="button"
                              onClick={() => handleUpdateOrdinaryStatus(item, 'paid')}
                              className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3 text-teal-800 whitespace-nowrap"
                            >
                              Efa naloa
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpdateOrdinaryStatus(item, 'unpaid')}
                              className="tv-btn-secondary min-h-[40px] sm:min-h-[36px] px-3 whitespace-nowrap"
                            >
                              Averina tsy naloa
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditOrdinary(item)}
                            aria-label={`Hanova ny fandaniana ${item.title}`}
                            className="tv-btn-icon"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                kind: 'ordinary',
                                id: item.id,
                                label: item.title,
                              })
                            }
                            aria-label={`Hamafa ny fandaniana ${item.title}`}
                            className="tv-btn-icon-danger"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={
          pendingDelete?.kind === 'ordinary'
            ? 'Hamafa ity fandaniana tsotra ity?'
            : 'Hamafa ity trosa horaisina ity?'
        }
        message={
          pendingDelete?.kind === 'ordinary'
            ? `Ho voafafa ny firaketana momba ny ${pendingDelete?.label ?? ''}.`
            : `Ho voafafa ny firaketana momba an’i ${pendingDelete?.label ?? ''}.`
        }
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            if (pendingDelete.kind === 'ordinary') {
              onDeleteOrdinaryReceivable?.(pendingDelete.id);
            } else {
              onDeleteReceivable(pendingDelete.id);
            }
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
