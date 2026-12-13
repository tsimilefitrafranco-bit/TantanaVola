import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  Account,
  AccountTransfer,
  AccountType,
  DashboardSummary,
  IncomeRecord,
  IncomeSource,
  IncomeStatus,
} from '../types/finance';
import {
  ACCOUNT_TYPE_LABELS,
  INCOME_SOURCE_LABELS,
  INCOME_STATUS_LABELS,
  formatAriary,
  formatDateMg,
  todayIsoDate,
} from '../lib/malagasy';
import { generateUuid } from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';

interface IncomeAccountsViewProps {
  accounts: Account[];
  incomes: IncomeRecord[];
  transfers: AccountTransfer[];
  summary: DashboardSummary;
  onSaveAccount: (acc: Account) => void;
  onDeleteAccount: (id: string) => void;
  onSaveIncome: (inc: IncomeRecord) => void;
  onDeleteIncome: (id: string) => void;
  onSaveTransfer: (tr: AccountTransfer) => void;
}

export const IncomeAccountsView: React.FC<IncomeAccountsViewProps> = ({
  accounts,
  incomes,
  transfers,
  summary,
  onSaveAccount,
  onDeleteAccount,
  onSaveIncome,
  onDeleteIncome,
  onSaveTransfer,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | IncomeStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Account form state
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [accInitial, setAccInitial] = useState('0');
  const [accNotes, setAccNotes] = useState('');
  const [accError, setAccError] = useState<string | null>(null);

  // Income form state
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [editingIncome, setEditingIncome] = useState<IncomeRecord | null>(null);
  const [incTitle, setIncTitle] = useState('');
  const [incSource, setIncSource] = useState<IncomeSource>('salary');
  const [incAmount, setIncAmount] = useState('');
  const [incStatus, setIncStatus] = useState<IncomeStatus>('received');
  const [incDate, setIncDate] = useState(todayIsoDate());
  const [incAccountId, setIncAccountId] = useState(accounts[0]?.id ?? '');
  const [incNotes, setIncNotes] = useState('');
  const [incError, setIncError] = useState<string | null>(null);

  // Transfer form state
  const [showTransferForm, setShowTransferForm] = useState(false);
  const [fromAccId, setFromAccId] = useState(accounts[0]?.id ?? '');
  const [toAccId, setToAccId] = useState(accounts[1]?.id ?? accounts[0]?.id ?? '');
  const [trAmount, setTrAmount] = useState('');
  const [trDate, setTrDate] = useState(todayIsoDate());
  const [trNotes, setTrNotes] = useState('');
  const [trError, setTrError] = useState<string | null>(null);

  // Delete confirmation
  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'income' | 'account';
    id: string;
    label: string;
  } | null>(null);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const filteredIncomes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incomes
      .filter((i) => (statusFilter === 'all' ? true : i.status === statusFilter))
      .filter((i) =>
        !q
          ? true
          : i.title.toLowerCase().includes(q) ||
            INCOME_SOURCE_LABELS[i.source].toLowerCase().includes(q) ||
            (i.notes || '').toLowerCase().includes(q)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [incomes, statusFilter, searchQuery]);

  const openNewAccount = () => {
    setEditingAccount(null);
    setAccName('');
    setAccType('cash');
    setAccInitial('0');
    setAccNotes('');
    setAccError(null);
    setShowAccountForm(true);
  };

  const openEditAccount = (acc: Account) => {
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccInitial(String(acc.initialBalance));
    setAccNotes(acc.notes || '');
    setAccError(null);
    setShowAccountForm(true);
  };

  const handleAccountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const initVal = Number(accInitial);
    if (!accName.trim()) {
      setAccError('Soraty ny anaran’ny kaonty.');
      return;
    }
    if (!Number.isFinite(initVal) || initVal < 0) {
      setAccError('Tsy mahazo latsaky ny aotra ny vola fototra.');
      return;
    }
    const nowIso = new Date().toISOString();
    onSaveAccount({
      id: editingAccount?.id || generateUuid(),
      name: accName.trim(),
      type: accType,
      initialBalance: initVal,
      notes: accNotes.trim() || undefined,
      createdAt: editingAccount?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowAccountForm(false);
  };

  const openNewIncome = () => {
    setEditingIncome(null);
    setIncTitle('');
    setIncSource('salary');
    setIncAmount('');
    setIncStatus('received');
    setIncDate(todayIsoDate());
    setIncAccountId(accounts[0]?.id ?? '');
    setIncNotes('');
    setIncError(null);
    setShowIncomeForm(true);
  };

  const openEditIncome = (inc: IncomeRecord) => {
    setEditingIncome(inc);
    setIncTitle(inc.title);
    setIncSource(inc.source);
    setIncAmount(String(inc.amount));
    setIncStatus(inc.status);
    setIncDate(inc.date);
    setIncAccountId(inc.accountId);
    setIncNotes(inc.notes || '');
    setIncError(null);
    setShowIncomeForm(true);
  };

  const handleIncomeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(incAmount);
    if (!incTitle.trim()) {
      setIncError('Soraty ny fanazavana na lohatenin’ny vola miditra.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setIncError('Tsy maintsy mihoatra ny aotra ny vola miditra.');
      return;
    }
    if (!incAccountId) {
      setIncError('Misafidiana kaonty handraisana ny vola.');
      return;
    }
    const nowIso = new Date().toISOString();
    onSaveIncome({
      id: editingIncome?.id || generateUuid(),
      title: incTitle.trim(),
      source: incSource,
      amount: amt,
      status: incStatus,
      date: incDate,
      accountId: incAccountId,
      notes: incNotes.trim() || undefined,
      linkedRepaymentId: editingIncome?.linkedRepaymentId,
      createdAt: editingIncome?.createdAt || nowIso,
      updatedAt: nowIso,
    });
    setShowIncomeForm(false);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(trAmount);
    if (!fromAccId || !toAccId || fromAccId === toAccId) {
      setTrError('Misafidiana kaonty roa samy hafa.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setTrError('Tsy maintsy mihoatra ny aotra ny vola afindra.');
      return;
    }
    onSaveTransfer({
      id: generateUuid(),
      fromAccountId: fromAccId,
      toAccountId: toAccId,
      amount: amt,
      date: trDate,
      notes: trNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
    });
    setShowTransferForm(false);
    setTrAmount('');
    setTrNotes('');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Vola ananana sy vola miditra
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Kaonty manokana, vola fototra nanombohana, famindrana anaty kaonty, ary ny loharanom-bola rehetra.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFromAccId(accounts[0]?.id ?? '');
              setToAccId(accounts[1]?.id ?? accounts[0]?.id ?? '');
              setTrError(null);
              setShowTransferForm((v) => !v);
            }}
            disabled={accounts.length < 2}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="h-4 w-4" />
            <span>Famindrana kaonty</span>
          </button>
          <button
            type="button"
            onClick={openNewAccount}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Wallet className="h-4 w-4" />
            <span>Hanampy kaonty</span>
          </button>
          <button
            type="button"
            onClick={openNewIncome}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Hampiditra vola</span>
          </button>
        </div>
      </div>

      {/* Accounts Summary Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {accounts.map((acc) => {
          const currentBalance = summary.accountBalances[acc.id] ?? acc.initialBalance;
          return (
            <div
              key={acc.id}
              className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">
                      {ACCOUNT_TYPE_LABELS[acc.type]}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                      {acc.name}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditAccount(acc)}
                      aria-label={`Hanova ny kaonty ${acc.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    {accounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({
                            kind: 'account',
                            id: acc.id,
                            label: acc.name,
                          })
                        }
                        aria-label={`Hamafa ny kaonty ${acc.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-3 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  {formatAriary(currentBalance)}
                </p>
              </div>
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                Vola fototra nanombohana: {formatAriary(acc.initialBalance)}
              </p>
            </div>
          );
        })}
      </div>

      {/* Inline Account Form */}
      {showAccountForm && (
        <form
          onSubmit={handleAccountSubmit}
          className="rounded-xl border border-teal-200 bg-white p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            {editingAccount ? 'Hanova kaonty' : 'Kaonty vaovao'}
          </h3>
          {accError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {accError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="acc-name" className="block text-xs font-medium text-slate-700">
                Anaran’ny kaonty
              </label>
              <input
                id="acc-name"
                type="text"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Ohatra: Kaonty tahiry"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="acc-type" className="block text-xs font-medium text-slate-700">
                Karazana kaonty
              </label>
              <select
                id="acc-type"
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="acc-init" className="block text-xs font-medium text-slate-700">
                Vola fototra nanombohana (Ar)
              </label>
              <input
                id="acc-init"
                type="number"
                min="0"
                step="any"
                value={accInitial}
                onChange={(e) => setAccInitial(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="acc-notes" className="block text-xs font-medium text-slate-700">
              Fanamarihana (tsy voatery)
            </label>
            <input
              id="acc-notes"
              type="text"
              value={accNotes}
              onChange={(e) => setAccNotes(e.target.value)}
              placeholder="Fampiasana mahazatra ity kaonty ity"
              className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAccountForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Tehirizo ny kaonty
            </button>
          </div>
        </form>
      )}

      {/* Inline Transfer Form */}
      {showTransferForm && (
        <form
          onSubmit={handleTransferSubmit}
          className="rounded-xl border border-slate-300 bg-white p-6 space-y-4"
        >
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Famindrana vola anaty kaonty manokana
            </h3>
            <p className="text-xs text-slate-500">
              Tsy isaina ho vola miditra vaovao na fandaniana ny famindrana eo amin’ny kaontinao ihany.
            </p>
          </div>
          {trError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {trError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label htmlFor="tr-from" className="block text-xs font-medium text-slate-700">
                Avy ao amin’ny kaonty
              </label>
              <select
                id="tr-from"
                value={fromAccId}
                onChange={(e) => setFromAccId(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tr-to" className="block text-xs font-medium text-slate-700">
                Mankany amin’ny kaonty
              </label>
              <select
                id="tr-to"
                value={toAccId}
                onChange={(e) => setToAccId(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tr-amount" className="block text-xs font-medium text-slate-700">
                Vola afindra (Ar)
              </label>
              <input
                id="tr-amount"
                type="number"
                min="1"
                step="any"
                value={trAmount}
                onChange={(e) => setTrAmount(e.target.value)}
                placeholder="50000"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="tr-date" className="block text-xs font-medium text-slate-700">
                Daty
              </label>
              <input
                id="tr-date"
                type="date"
                value={trDate}
                onChange={(e) => setTrDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowTransferForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Tanateraho ny famindrana
            </button>
          </div>
        </form>
      )}

      {/* Inline Income Form */}
      {showIncomeForm && (
        <form
          onSubmit={handleIncomeSubmit}
          className="rounded-xl border border-teal-200 bg-white p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            {editingIncome ? 'Hanova vola miditra' : 'Hampiditra vola vaovao'}
          </h3>
          {incError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {incError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="inc-title" className="block text-xs font-medium text-slate-700">
                Antony na lohateny
              </label>
              <input
                id="inc-title"
                type="text"
                value={incTitle}
                onChange={(e) => setIncTitle(e.target.value)}
                placeholder="Ohatra: Karama volana Desambra"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="inc-source" className="block text-xs font-medium text-slate-700">
                Loharanom-bola
              </label>
              <select
                id="inc-source"
                value={incSource}
                onChange={(e) => setIncSource(e.target.value as IncomeSource)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {Object.entries(INCOME_SOURCE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inc-amount" className="block text-xs font-medium text-slate-700">
                Vola (Ar)
              </label>
              <input
                id="inc-amount"
                type="number"
                min="1"
                step="any"
                value={incAmount}
                onChange={(e) => setIncAmount(e.target.value)}
                placeholder="250000"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="inc-status" className="block text-xs font-medium text-slate-700">
                Sata fandraisana
              </label>
              <select
                id="inc-status"
                value={incStatus}
                onChange={(e) => setIncStatus(e.target.value as IncomeStatus)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="received">Efa azo (miditra amin’ny vola ananana)</option>
                <option value="expected">Mbola andrasana (tsy mbola azo)</option>
              </select>
            </div>
            <div>
              <label htmlFor="inc-date" className="block text-xs font-medium text-slate-700">
                Daty nahazoana na andrasana
              </label>
              <input
                id="inc-date"
                type="date"
                value={incDate}
                onChange={(e) => setIncDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="inc-account" className="block text-xs font-medium text-slate-700">
                Fomba na kaonty nandraisana
              </label>
              <select
                id="inc-account"
                value={incAccountId}
                onChange={(e) => setIncAccountId(e.target.value)}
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

          <div>
            <label htmlFor="inc-notes" className="block text-xs font-medium text-slate-700">
              Fanamarihana fanampiny (tsy voatery)
            </label>
            <input
              id="inc-notes"
              type="text"
              value={incNotes}
              onChange={(e) => setIncNotes(e.target.value)}
              placeholder="Antsipiriany momba ny fidiram-bola"
              className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowIncomeForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Tehirizo ny vola miditra
            </button>
          </div>
        </form>
      )}

      {/* Income History Table & Filters */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start">
            {(
              [
                ['all', 'Rehetra'],
                ['received', 'Efa azo'],
                ['expected', 'Mbola andrasana'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === k
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-64">
            <label htmlFor="income-search" className="sr-only">
              Hikaroka vola miditra
            </label>
            <input
              id="income-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hikaroka loharanom-bola..."
              className="w-full min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
            />
          </div>
        </div>

        {filteredIncomes.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-800">
              Tsy misy vola miditra mifanaraka amin’ny sivana.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tsindrio ny « Hampiditra vola » hanombohana ny firaketana.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredIncomes.map((inc) => {
              const accName = accountMap.get(inc.accountId)?.name ?? 'Kaonty';
              return (
                <div
                  key={inc.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {inc.status === 'received' ? (
                        <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                      ) : (
                        <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                      )}
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {inc.title}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {INCOME_SOURCE_LABELS[inc.source]} · {accName} ·{' '}
                      {formatDateMg(inc.date)} · {INCOME_STATUS_LABELS[inc.status]}
                    </p>
                    {inc.notes && (
                      <p className="mt-1 text-xs text-slate-500">{inc.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4 sm:justify-end">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                        inc.status === 'received' ? 'text-teal-800' : 'text-amber-800'
                      }`}
                    >
                      +{formatAriary(inc.amount)}
                    </span>
                    <div className="flex items-center gap-1">
                      {inc.status === 'expected' && (
                        <button
                          type="button"
                          onClick={() =>
                            onSaveIncome({
                              ...inc,
                              status: 'received',
                              date: todayIsoDate(),
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className="min-h-[34px] rounded-md border border-teal-700 px-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap"
                        >
                          Voaray izao
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditIncome(inc)}
                        aria-label={`Hanova ny ${inc.title}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({
                            kind: 'income',
                            id: inc.id,
                            label: inc.title,
                          })
                        }
                        aria-label={`Hamafa ny ${inc.title}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {transfers.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-4">
            <h4 className="text-xs font-semibold text-slate-700">
              Famindrana anaty kaonty farany
            </h4>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
              {transfers.slice(0, 5).map((tr) => (
                <li key={tr.id} className="flex items-center justify-between gap-2">
                  <span>
                    {accountMap.get(tr.fromAccountId)?.name ?? 'Kaonty'} →{' '}
                    {accountMap.get(tr.toAccountId)?.name ?? 'Kaonty'} ({formatDateMg(tr.date)})
                  </span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatAriary(tr.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        title="Hamafa ity firaketana ity?"
        message={`Ho voafafa tanteraka ny « ${pendingDelete?.label ?? ''} ». Tsy azo averina izany rehefa vita.`}
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete?.kind === 'income') {
            onDeleteIncome(pendingDelete.id);
          } else if (pendingDelete?.kind === 'account') {
            onDeleteAccount(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
