import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  Account,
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
import { generateUuid } from '../lib/security';
import { ConfirmDialog } from './ConfirmDialog';

interface ReceivablesViewProps {
  receivables: ReceivableRecord[];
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
}

export const ReceivablesView: React.FC<ReceivablesViewProps> = ({
  receivables,
  repayments,
  accounts,
  onSaveReceivable,
  onDeleteReceivable,
  onRecordRepayment,
}) => {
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

  const [pendingDelete, setPendingDelete] = useState<ReceivableRecord | null>(null);

  const enriched = useMemo(() => {
    const today = todayIsoDate();
    return receivables.map((r) => {
      const remaining = Math.max(0, roundMoney(r.originalAmount - r.repaidAmount));
      const status = resolveDebtStatus(r.originalAmount, r.repaidAmount, r.expectedDate, today);
      const history = repayments
        .filter((rep) => rep.targetType === 'receivable' && rep.targetId === r.id)
        .sort((a, b) => b.date.localeCompare(a.date));
      return { ...r, remaining, status, history };
    });
  }, [receivables, repayments]);

  const totals = useMemo(() => {
    let totalOwed = 0;
    let totalRepaid = 0;
    let totalRemaining = 0;
    let overdueCount = 0;
    for (const item of enriched) {
      totalOwed = roundMoney(totalOwed + item.originalAmount);
      totalRepaid = roundMoney(totalRepaid + item.repaidAmount);
      totalRemaining = roundMoney(totalRemaining + item.remaining);
      if (item.status === 'overdue') overdueCount++;
    }
    return { totalOwed, totalRepaid, totalRemaining, overdueCount };
  }, [enriched]);

  const filtered = useMemo(() => {
    return enriched.filter((item) => {
      if (filterStatus === 'open') return item.remaining > 0;
      if (filterStatus === 'overdue') return item.status === 'overdue';
      if (filterStatus === 'paid') return item.remaining === 0;
      return true;
    });
  }, [enriched, filterStatus]);

  const openNew = () => {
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

  const openEdit = (rec: ReceivableRecord) => {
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

  const handleSave = (e: React.FormEvent) => {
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
    const maxRem = Math.max(0, roundMoney(repayTarget.originalAmount - repayTarget.repaidAmount));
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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Vola mbola tokony horaisina
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Fanaraha-maso ireo olona manan-trosa aminao, famerenana ampahany na manontolo, ary ny tara fandoavana.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 self-start"
        >
          <Plus className="h-4 w-4" />
          <span>Hanoratra trosa horaisina</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Totalin’ny mbola horaisina</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-teal-800 tabular-nums">
            {formatAriary(totals.totalRemaining)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Efa tafaverina hatreto</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatAriary(totals.totalRepaid)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Tara fiverenana</p>
          <p
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              totals.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {totals.overdueCount}
          </p>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-teal-200 bg-white p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">
            {editing ? 'Hanova vola horaisina' : 'Olona manan-trosa vaovao'}
          </h3>
          {formError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {formError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="rec-name" className="block text-xs font-medium text-slate-700">
                Anarana feno
              </label>
              <input
                id="rec-name"
                type="text"
                value={debtorName}
                onChange={(e) => setDebtorName(e.target.value)}
                placeholder="Ohatra: Rakoto Jean"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rec-phone" className="block text-xs font-medium text-slate-700">
                Laharan-tariby (tsy voatery)
              </label>
              <input
                id="rec-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="034 00 000 00"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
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
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="rec-reason" className="block text-xs font-medium text-slate-700">
                Antony
              </label>
              <input
                id="rec-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Nindramina na vidin’entana"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rec-created" className="block text-xs font-medium text-slate-700">
                Daty nanomezana
              </label>
              <input
                id="rec-created"
                type="date"
                value={createdDate}
                onChange={(e) => setCreatedDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rec-expected" className="block text-xs font-medium text-slate-700">
                Daty andrasana famerenana
              </label>
              <input
                id="rec-expected"
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Ajanony
            </button>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Tehirizo
            </button>
          </div>
        </form>
      )}

      {/* Repayment Inline Panel */}
      {repayTarget && (
        <form
          onSubmit={handleRepaySubmit}
          className="rounded-xl border border-teal-300 bg-teal-50/40 p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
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
              className="text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap"
            >
              Aloa manontolo
            </button>
          </div>
          {repayError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {repayError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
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
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="rep-date" className="block text-xs font-medium text-slate-700">
                Daty nandraisana
              </label>
              <input
                id="rep-date"
                type="date"
                value={repayDate}
                onChange={(e) => setRepayDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="rep-acc" className="block text-xs font-medium text-slate-700">
                Kaonty nidirany
              </label>
              <select
                id="rep-acc"
                value={repayAccountId}
                onChange={(e) => setRepayAccountId(e.target.value)}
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
                checked={creditAsIncome}
                onChange={(e) => setCreditAsIncome(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>Ampidiro avy hatrany amin’ny vola ananana ao amin’ilay kaonty</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRepayTarget(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700"
              >
                Ajanony
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Raketo ny famerenana
              </button>
            </div>
          </div>
        </form>
      )}

      {/* List */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4">
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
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
                className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Tsy misy olona manan-trosa voarakitra amin’ity sivana ity.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((item) => (
              <div key={item.id} className="p-5 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      {item.status === 'paid' ? (
                        <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                      ) : item.status === 'overdue' ? (
                        <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                      ) : (
                        <Clock className="h-4 w-4 text-amber-700 shrink-0" />
                      )}
                      <h4 className="text-base font-semibold text-slate-900">
                        {item.debtorName}
                      </h4>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.reason}
                      {item.phone ? ` · ${item.phone}` : ''} · Fe-potoana:{' '}
                      {formatDateMg(item.expectedDate)} · {DEBT_STATUS_LABELS[item.status]}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-xs text-slate-500">Ambiny mbola horaisina</p>
                      <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                        {formatAriary(item.remaining)}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        Efa voaray {formatAriary(item.repaidAmount)} / {formatAriary(item.originalAmount)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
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
                          className="min-h-[36px] rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                        >
                          Handray vola
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        aria-label={`Hanova ny trosan’i ${item.debtorName}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(item)}
                        aria-label={`Hamafa ny trosan’i ${item.debtorName}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {item.history.length > 0 && (
                  <div className="border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                    <span className="font-medium text-slate-700">Tantaran’ny famerenana: </span>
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

      <ConfirmDialog
        open={!!pendingDelete}
        title="Hamafa ity trosa horaisina ity?"
        message={`Ho voafafa ny firaketana momba an’i ${pendingDelete?.debtorName ?? ''}.`}
        confirmLabel="Eny, fafao"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteReceivable(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
