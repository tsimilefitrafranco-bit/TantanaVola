import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  HandCoins,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  Account,
  OtherReceivableRecord,
  OtherReceivableSource,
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
  calculateOtherReceivablesSummary,
  OTHER_RECEIVABLE_SOURCE_LABELS,
  OTHER_RECEIVABLE_STATUS_LABELS,
  resolveOtherReceivableStatus,
} from '../lib/receivablesHelpers';
import { generateUuid } from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';
import { useFormAutoScrollFocus } from '../hooks/useFormAutoScrollFocus';

interface ReceivablesViewProps {
  receivables: ReceivableRecord[];
  otherReceivables?: OtherReceivableRecord[];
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
  onSaveOtherReceivable?: (item: OtherReceivableRecord) => void;
  onDeleteOtherReceivable?: (id: string) => void;
  onRecordOtherReceipt?: (
    otherReceivableId: string,
    amount: number,
    date: string,
    accountId: string,
    creditAsIncome: boolean,
    notes?: string
  ) => void;
}

const OTHER_SOURCE_OPTIONS: OtherReceivableSource[] = [
  'salary',
  'business',
  'service',
  'bonus',
  'sales',
  'other',
];

export const ReceivablesView: React.FC<ReceivablesViewProps> = ({
  receivables,
  otherReceivables = [],
  repayments,
  accounts,
  onSaveReceivable,
  onDeleteReceivable,
  onRecordRepayment,
  onSaveOtherReceivable,
  onDeleteOtherReceivable,
  onRecordOtherReceipt,
}) => {
  const [activeTab, setActiveTab] = useState<'debts_owed' | 'other'>('debts_owed');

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

  // Trosa repayment panel state
  const [repayTarget, setRepayTarget] = useState<ReceivableRecord | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(todayIsoDate());
  const [repayAccountId, setRepayAccountId] = useState(accounts[0]?.id ?? '');
  const [creditAsIncome, setCreditAsIncome] = useState(true);
  const [repayNotes, setRepayNotes] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);

  // === VOLA RAISINA TSOTRA (Other expected non-debt income) ===
  const [otherFilterStatus, setOtherFilterStatus] = useState<
    'all' | 'open' | 'overdue' | 'received'
  >('all');
  const [showOtherForm, setShowOtherForm] = useState(false);
  const [editingOther, setEditingOther] = useState<OtherReceivableRecord | null>(null);
  const [otherSource, setOtherSource] = useState<OtherReceivableSource>('salary');
  const [otherTitle, setOtherTitle] = useState('');
  const [otherPayer, setOtherPayer] = useState('');
  const [otherExpectedAmount, setOtherExpectedAmount] = useState('');
  const [otherExpectedDate, setOtherExpectedDate] = useState(todayIsoDate());
  const [otherNotes, setOtherNotes] = useState('');
  const [otherError, setOtherError] = useState<string | null>(null);

  // Vola raisina tsotra receipt panel state
  const [otherReceiptTarget, setOtherReceiptTarget] = useState<OtherReceivableRecord | null>(null);
  const [otherReceiptAmount, setOtherReceiptAmount] = useState('');
  const [otherReceiptDate, setOtherReceiptDate] = useState(todayIsoDate());
  const [otherReceiptAccountId, setOtherReceiptAccountId] = useState(accounts[0]?.id ?? '');
  const [otherCreditAsIncome, setOtherCreditAsIncome] = useState(true);
  const [otherReceiptNotes, setOtherReceiptNotes] = useState('');
  const [otherReceiptError, setOtherReceiptError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'receivable' | 'other';
    id: string;
    label: string;
  } | null>(null);

  const [debtTrigger, setDebtTrigger] = useState(0);
  const [repayTrigger, setRepayTrigger] = useState(0);
  const [otherTrigger, setOtherTrigger] = useState(0);
  const [otherReceiptTrigger, setOtherReceiptTrigger] = useState(0);

  const debtFormRef = useFormAutoScrollFocus(
    activeTab === 'debts_owed' && showForm,
    debtTrigger
  );
  const repayFormRef = useFormAutoScrollFocus(
    activeTab === 'debts_owed' && !!repayTarget,
    repayTrigger
  );
  const otherFormRef = useFormAutoScrollFocus(
    activeTab === 'other' && showOtherForm,
    otherTrigger
  );
  const otherReceiptFormRef = useFormAutoScrollFocus(
    activeTab === 'other' && !!otherReceiptTarget,
    otherReceiptTrigger
  );

  const today = todayIsoDate();

  const debtSummary = useMemo(
    () => calculateDebtReceivablesSummary(receivables, repayments, today),
    [receivables, repayments, today]
  );

  const otherSummary = useMemo(
    () => calculateOtherReceivablesSummary(otherReceivables, repayments, today),
    [otherReceivables, repayments, today]
  );

  const filteredDebts = useMemo(() => {
    return debtSummary.items.filter((item) => {
      if (filterStatus === 'open') return item.remaining > 0;
      if (filterStatus === 'overdue') return item.status === 'overdue';
      if (filterStatus === 'paid') return item.remaining === 0;
      return true;
    });
  }, [debtSummary.items, filterStatus]);

  const filteredOther = useMemo(() => {
    return otherSummary.items
      .filter((item) => {
        if (otherFilterStatus === 'open') return item.remaining > 0;
        if (otherFilterStatus === 'overdue') return item.status === 'overdue';
        if (otherFilterStatus === 'received') return item.remaining === 0;
        return true;
      })
      .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate));
  }, [otherSummary.items, otherFilterStatus]);

  // === Trosa Handlers ===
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
    setDebtTrigger((n) => n + 1);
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
    setDebtTrigger((n) => n + 1);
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

  // === Vola raisina tsotra Handlers ===
  const openNewOther = () => {
    setEditingOther(null);
    setOtherSource('salary');
    setOtherTitle('');
    setOtherPayer('');
    setOtherExpectedAmount('');
    setOtherExpectedDate(todayIsoDate());
    setOtherNotes('');
    setOtherError(null);
    setShowOtherForm(true);
    setOtherTrigger((n) => n + 1);
  };

  const openEditOther = (item: OtherReceivableRecord) => {
    setEditingOther(item);
    setOtherSource(item.source);
    setOtherTitle(item.title);
    setOtherPayer(item.payer);
    setOtherExpectedAmount(String(item.expectedAmount));
    setOtherExpectedDate(item.expectedDate);
    setOtherNotes(item.notes || '');
    setOtherError(null);
    setShowOtherForm(true);
    setOtherTrigger((n) => n + 1);
  };

  const handleSaveOther = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(otherExpectedAmount);
    if (!otherTitle.trim()) {
      setOtherError('Soraty ny anarana na famaritana ny vola andrasana.');
      return;
    }
    if (!otherPayer.trim()) {
      setOtherError('Soraty ny anaran’ny olona na orinasa handoa ny vola.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setOtherError('Tsy maintsy mihoatra ny aotra ny vola andrasana.');
      return;
    }
    if (!otherExpectedDate) {
      setOtherError('Safidio ny daty andrasana fandraisana.');
      return;
    }

    const nowIso = new Date().toISOString();
    const expected = roundMoney(amt);
    const received = Math.min(expected, editingOther?.receivedAmount ?? 0);

    onSaveOtherReceivable?.({
      id: editingOther?.id || generateUuid(),
      title: otherTitle.trim(),
      source: otherSource,
      payer: otherPayer.trim(),
      expectedAmount: expected,
      receivedAmount: received,
      expectedDate: otherExpectedDate,
      status: resolveOtherReceivableStatus(expected, received, otherExpectedDate),
      notes: otherNotes.trim() || undefined,
      createdAt: editingOther?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowOtherForm(false);
  };

  const handleOtherReceiptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!otherReceiptTarget) return;
    const amt = Number(otherReceiptAmount);
    const maxRem = Math.max(
      0,
      roundMoney(otherReceiptTarget.expectedAmount - otherReceiptTarget.receivedAmount)
    );
    if (!Number.isFinite(amt) || amt <= 0) {
      setOtherReceiptError('Tsy maintsy mihoatra ny aotra ny vola voaray.');
      return;
    }
    if (amt > maxRem) {
      setOtherReceiptError(`Mihoatra ny ambiny tokony horaisina (${formatAriary(maxRem)}).`);
      return;
    }
    onRecordOtherReceipt?.(
      otherReceiptTarget.id,
      amt,
      otherReceiptDate,
      otherReceiptAccountId || accounts[0]?.id || '',
      otherCreditAsIncome,
      otherReceiptNotes.trim() || undefined
    );
    setOtherReceiptTarget(null);
    setOtherReceiptAmount('');
    setOtherReceiptNotes('');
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
              : 'Fanaraha-maso ireo vola hafa andrasana horaisina (karama, fidiram-bola avy amin’ny asa na fandraharahana, tambiny, varotra...).'}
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
              onClick={openNewOther}
              className="tv-btn-primary w-full sm:w-auto shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Hanampy vola raisina tsotra</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Navigation Panels (Two large, unmistakable clickable buttons) */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-slate-600">
          Sokajy roa azo sokafana — tsindrio ny iray:
        </p>
        <div
          role="tablist"
          aria-label="Sokajy vola horaisina"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'debts_owed'}
            onClick={() => setActiveTab('debts_owed')}
            className={`group flex min-h-[78px] sm:min-h-[84px] w-full items-center justify-between gap-3.5 rounded-2xl border-2 px-4 py-3.5 sm:px-5 sm:py-4 text-left transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
              activeTab === 'debts_owed'
                ? 'border-teal-800 bg-teal-700 text-white shadow-md'
                : 'border-slate-300 bg-white text-slate-900 shadow-sm hover:border-teal-600 hover:bg-teal-50/40'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3.5">
              <span
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  activeTab === 'debts_owed'
                    ? 'bg-white/15 text-white'
                    : 'bg-teal-50 text-teal-800 border border-teal-200 group-hover:bg-teal-100'
                }`}
              >
                <HandCoins className="h-6 w-6 shrink-0" />
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span
                    className={`text-base sm:text-lg font-bold leading-tight ${
                      activeTab === 'debts_owed' ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    Trosa
                  </span>
                  <span
                    className={`font-mono text-sm sm:text-base font-bold tabular-nums whitespace-nowrap ${
                      activeTab === 'debts_owed' ? 'text-teal-50' : 'text-teal-800'
                    }`}
                  >
                    ({receivables.length})
                  </span>
                </span>
                <span
                  className={`mt-1 block text-xs leading-snug ${
                    activeTab === 'debts_owed' ? 'text-teal-50/90' : 'text-slate-600'
                  }`}
                >
                  Vola tokony haverin’ny olona aminao
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                activeTab === 'debts_owed'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'border border-slate-300 bg-slate-100 text-slate-800 group-hover:border-teal-600 group-hover:bg-teal-700 group-hover:text-white'
              }`}
            >
              {activeTab === 'debts_owed' ? (
                <ChevronDown className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" />
              ) : (
                <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5] transition-transform group-hover:translate-x-0.5" />
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'other'}
            onClick={() => setActiveTab('other')}
            className={`group flex min-h-[78px] sm:min-h-[84px] w-full items-center justify-between gap-3.5 rounded-2xl border-2 px-4 py-3.5 sm:px-5 sm:py-4 text-left transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
              activeTab === 'other'
                ? 'border-teal-800 bg-teal-700 text-white shadow-md'
                : 'border-slate-300 bg-white text-slate-900 shadow-sm hover:border-teal-600 hover:bg-teal-50/40'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3.5">
              <span
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  activeTab === 'other'
                    ? 'bg-white/15 text-white'
                    : 'bg-sky-50 text-sky-800 border border-sky-200 group-hover:bg-sky-100'
                }`}
              >
                <Banknote className="h-6 w-6 shrink-0" />
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span
                    className={`text-base sm:text-lg font-bold leading-tight ${
                      activeTab === 'other' ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    Vola raisina tsotra
                  </span>
                  <span
                    className={`font-mono text-sm sm:text-base font-bold tabular-nums whitespace-nowrap ${
                      activeTab === 'other' ? 'text-teal-50' : 'text-teal-800'
                    }`}
                  >
                    ({otherReceivables.length})
                  </span>
                </span>
                <span
                  className={`mt-1 block text-xs leading-snug ${
                    activeTab === 'other' ? 'text-teal-50/90' : 'text-slate-600'
                  }`}
                >
                  Karama, fandraharahana, tolotra, tambiny andrasana
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                activeTab === 'other'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'border border-slate-300 bg-slate-100 text-slate-800 group-hover:border-teal-600 group-hover:bg-teal-700 group-hover:text-white'
              }`}
            >
              {activeTab === 'other' ? (
                <ChevronDown className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" />
              ) : (
                <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5] transition-transform group-hover:translate-x-0.5" />
              )}
            </span>
          </button>
        </div>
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
              ref={debtFormRef}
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
              ref={repayFormRef}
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
                                setRepayTrigger((n) => n + 1);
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
          {/* Vola raisina tsotra Summary Strip (Strictly Other Expected Income, Separate from Trosa) */}
          <div className="grid grid-cols-1 gap-2.5 sm:gap-4 sm:grid-cols-3">
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">
                Mbola tokony horaisina
              </p>
              <p className="sm:mt-1.5 tv-kpi-sub text-teal-800">
                {formatAriary(otherSummary.totalRemaining)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Efa voaray hatreto</p>
              <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
                {formatAriary(otherSummary.totalReceived)}
              </p>
            </div>
            <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
              <p className="text-xs text-slate-500">Tara fe-potoana</p>
              <p
                className={`sm:mt-1.5 tv-kpi-sub ${
                  otherSummary.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {otherSummary.overdueCount}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <Banknote className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Ity sokajy ity dia natokana ho an’ny vola andrasana horaisina tsy avy amin’ny trosa (karama, fidiram-bola avy amin’ny fandraharahana, tolotra, tambiny, varotra). Tsy mbola miditra amin’ny vola ananana izy raha tsy efa voarakitra hoe voaray.
            </p>
          </div>

          {showOtherForm && (
            <form
              ref={otherFormRef}
              onSubmit={handleSaveOther}
              className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
            >
              <h3 className="tv-card-title">
                {editingOther
                  ? 'Hanova vola raisina tsotra'
                  : 'Vola raisina tsotra vaovao'}
              </h3>
              {otherError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {otherError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="other-source" className="block text-xs font-medium text-slate-700">
                    Loharanom-bola
                  </label>
                  <select
                    id="other-source"
                    value={otherSource}
                    onChange={(e) => setOtherSource(e.target.value as OtherReceivableSource)}
                    className="tv-select"
                  >
                    {OTHER_SOURCE_OPTIONS.map((src) => (
                      <option key={src} value={src}>
                        {OTHER_RECEIVABLE_SOURCE_LABELS[src]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label htmlFor="other-title" className="block text-xs font-medium text-slate-700">
                    Famaritana ny vola andrasana
                  </label>
                  <input
                    id="other-title"
                    type="text"
                    value={otherTitle}
                    onChange={(e) => setOtherTitle(e.target.value)}
                    placeholder="Ohatra: Karama Desambra, Tolotra fanamboarana..."
                    className="tv-input"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="other-payer" className="block text-xs font-medium text-slate-700">
                    Avy amin’iza (Olona / Orinasa)
                  </label>
                  <input
                    id="other-payer"
                    type="text"
                    value={otherPayer}
                    onChange={(e) => setOtherPayer(e.target.value)}
                    placeholder="Ohatra: Orinasa ABC na Mpanjifa..."
                    className="tv-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="other-amount" className="block text-xs font-medium text-slate-700">
                    Vola andrasana (Ar)
                  </label>
                  <input
                    id="other-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={otherExpectedAmount}
                    onChange={(e) => setOtherExpectedAmount(e.target.value)}
                    placeholder="500000"
                    className="tv-input font-mono"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="other-date" className="block text-xs font-medium text-slate-700">
                    Daty andrasana fandraisana
                  </label>
                  <input
                    id="other-date"
                    type="date"
                    value={otherExpectedDate}
                    onChange={(e) => setOtherExpectedDate(e.target.value)}
                    className="tv-input"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="other-notes" className="block text-xs font-medium text-slate-700">
                    Fanamarihana (tsy voatery)
                  </label>
                  <input
                    id="other-notes"
                    type="text"
                    value={otherNotes}
                    onChange={(e) => setOtherNotes(e.target.value)}
                    placeholder="Ohatra: Fandoavana amin’ny Banky na Finday..."
                    className="tv-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowOtherForm(false)}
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

          {/* Receipt Inline Panel for Vola raisina tsotra */}
          {otherReceiptTarget && (
            <form
              ref={otherReceiptFormRef}
              onSubmit={handleOtherReceiptSubmit}
              className="rounded-xl border border-teal-300 bg-teal-50/40 p-4 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="tv-card-title">
                    Handray vola: {otherReceiptTarget.title}
                  </h3>
                  <p className="text-xs text-slate-600">
                    Avy amin’ny {otherReceiptTarget.payer} · Ambiny mbola horaisina:{' '}
                    <span className="font-mono font-semibold">
                      {formatAriary(
                        Math.max(
                          0,
                          otherReceiptTarget.expectedAmount - otherReceiptTarget.receivedAmount
                        )
                      )}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOtherReceiptAmount(
                      String(
                        roundMoney(
                          Math.max(
                            0,
                            otherReceiptTarget.expectedAmount -
                              otherReceiptTarget.receivedAmount
                          )
                        )
                      )
                    )
                  }
                  className="tv-btn-secondary min-h-[38px] text-teal-800 border-teal-700/40"
                >
                  Voaray manontolo
                </button>
              </div>
              {otherReceiptError && (
                <p role="alert" className="text-xs font-medium text-red-700">
                  {otherReceiptError}
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="min-w-0">
                  <label htmlFor="other-rec-amt" className="block text-xs font-medium text-slate-700">
                    Vola voaray izao (Ar)
                  </label>
                  <input
                    id="other-rec-amt"
                    type="number"
                    min="1"
                    step="any"
                    value={otherReceiptAmount}
                    onChange={(e) => setOtherReceiptAmount(e.target.value)}
                    className="tv-input font-mono"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="other-rec-date" className="block text-xs font-medium text-slate-700">
                    Daty nandraisana
                  </label>
                  <input
                    id="other-rec-date"
                    type="date"
                    value={otherReceiptDate}
                    onChange={(e) => setOtherReceiptDate(e.target.value)}
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="other-rec-acc" className="block text-xs font-medium text-slate-700">
                    Kaonty nidirany
                  </label>
                  <select
                    id="other-rec-acc"
                    value={otherReceiptAccountId}
                    onChange={(e) => setOtherReceiptAccountId(e.target.value)}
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
                  <label htmlFor="other-rec-notes" className="block text-xs font-medium text-slate-700">
                    Fanamarihana (tsy voatery)
                  </label>
                  <input
                    id="other-rec-notes"
                    type="text"
                    value={otherReceiptNotes}
                    onChange={(e) => setOtherReceiptNotes(e.target.value)}
                    placeholder="Ohatra: Ampahany voalohany..."
                    className="tv-input"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <label className="inline-flex min-h-[36px] items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={otherCreditAsIncome}
                    onChange={(e) => setOtherCreditAsIncome(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                  />
                  <span className="leading-snug">
                    Ampidiro avy hatrany amin’ny vola ananana ao amin’ilay kaonty
                  </span>
                </label>
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex">
                  <button
                    type="button"
                    onClick={() => setOtherReceiptTarget(null)}
                    className="tv-btn-secondary w-full sm:w-auto"
                  >
                    Ajanony
                  </button>
                  <button type="submit" className="tv-btn-primary w-full sm:w-auto">
                    Raketo ny fandraisana vola
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Vola raisina tsotra List */}
          <div className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-100 p-3.5 sm:p-4">
              <div className="grid w-full grid-cols-1 min-[340px]:grid-cols-2 sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 min-w-0">
                {(
                  [
                    ['all', 'Rehetra'],
                    ['open', 'Mbola misy ambiny'],
                    ['overdue', 'Tara fe-potoana'],
                    ['received', 'Voaray tanteraka'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setOtherFilterStatus(k)}
                    className={`min-h-[38px] sm:min-h-[34px] rounded-md px-2 sm:px-3 py-1 text-center text-[11px] sm:text-xs font-semibold leading-tight transition-all sm:whitespace-nowrap ${
                      otherFilterStatus === k
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOther.length === 0 ? (
              <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
                Tsy misy vola raisina tsotra voarakitra amin’ity sivana ity.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredOther.map((item) => (
                  <div key={item.id} className="p-3.5 sm:p-5 space-y-2.5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {item.status === 'received' ? (
                            <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                          ) : item.status === 'overdue' ? (
                            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                          )}
                          <h4 className="tv-card-title truncate">{item.title}</h4>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {OTHER_RECEIVABLE_SOURCE_LABELS[item.source]} · Avy amin’ny:{' '}
                          {item.payer} · Fe-potoana: {formatDateMg(item.expectedDate)} ·{' '}
                          {OTHER_RECEIVABLE_STATUS_LABELS[item.status]}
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
                            Ambiny mbola horaisina
                          </p>
                          <p className="tv-kpi-sub text-slate-900">
                            {formatAriary(item.remaining)}
                          </p>
                          <p className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                            Efa voaray {formatAriary(item.receivedAmount)} /{' '}
                            {formatAriary(item.expectedAmount)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {item.remaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setOtherReceiptTarget(item);
                                setOtherReceiptAmount(String(item.remaining));
                                setOtherReceiptDate(todayIsoDate());
                                setOtherReceiptAccountId(accounts[0]?.id ?? '');
                                setOtherCreditAsIncome(true);
                                setOtherReceiptNotes('');
                                setOtherReceiptError(null);
                                setOtherReceiptTrigger((n) => n + 1);
                              }}
                              className="tv-btn-primary min-h-[40px] sm:min-h-[36px] px-3 whitespace-nowrap"
                            >
                              Handray vola
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditOther(item)}
                            aria-label={`Hanova ny ${item.title}`}
                            className="tv-btn-icon"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                kind: 'other',
                                id: item.id,
                                label: item.title,
                              })
                            }
                            aria-label={`Hamafa ny ${item.title}`}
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
                          Tantaran’ny fandraisana vola:{' '}
                        </span>
                        {item.history.map((rep, idx) => (
                          <span key={rep.id}>
                            {idx > 0 ? ' · ' : ''}
                            {formatDateMg(rep.date)} ({formatAriary(rep.amount)})
                            {rep.notes ? ` — ${rep.notes}` : ''}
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
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={
          pendingDelete?.kind === 'other'
            ? 'Hamafa ity vola raisina tsotra ity?'
            : 'Hamafa ity trosa horaisina ity?'
        }
        message={
          pendingDelete?.kind === 'other'
            ? `Ho voafafa ny firaketana momba ny ${pendingDelete?.label ?? ''}.`
            : `Ho voafafa ny firaketana momba an’i ${pendingDelete?.label ?? ''}.`
        }
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            if (pendingDelete.kind === 'other') {
              onDeleteOtherReceivable?.(pendingDelete.id);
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
