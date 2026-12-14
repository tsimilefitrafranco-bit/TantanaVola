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
    <div className="space-y-5 sm:space-y-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">
            Vola mbola tokony horaisina
          </h2>
          <p className="mt-1 tv-page-desc">
            Fanaraha-maso ireo olona manan-trosa aminao, famerenana ampahany na manontolo, ary ny tara fandoavana.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="tv-btn-primary w-full sm:w-auto shrink-0"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Hanoratra trosa horaisina</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:gap-4 sm:grid-cols-3">
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Totalin’ny mbola horaisina</p>
          <p className="sm:mt-1.5 tv-kpi-sub text-teal-800">
            {formatAriary(totals.totalRemaining)}
          </p>
        </div>
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Efa tafaverina hatreto</p>
          <p className="sm:mt-1.5 tv-kpi-sub text-slate-900">
            {formatAriary(totals.totalRepaid)}
          </p>
        </div>
        <div className="tv-kpi-card flex flex-wrap items-center justify-between gap-2 sm:block">
          <p className="text-xs text-slate-500">Tara fiverenana</p>
          <p
            className={`sm:mt-1.5 tv-kpi-sub ${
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
          className="rounded-xl border border-teal-200 bg-white p-4 sm:p-6 space-y-4"
        >
          <h3 className="tv-card-title">
            {editing ? 'Hanova vola horaisina' : 'Olona manan-trosa vaovao'}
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
            <button
              type="submit"
              className="tv-btn-primary w-full sm:w-auto"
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
              <span className="leading-snug">Ampidiro avy hatrany amin’ny vola ananana ao amin’ilay kaonty</span>
            </label>
            <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 sm:flex">
              <button
                type="button"
                onClick={() => setRepayTarget(null)}
                className="tv-btn-secondary w-full sm:w-auto"
              >
                Ajanony
              </button>
              <button
                type="submit"
                className="tv-btn-primary w-full sm:w-auto"
              >
                Raketo ny famerenana
              </button>
            </div>
          </div>
        </form>
      )}

      {/* List */}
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

        {filtered.length === 0 ? (
          <div className="p-6 sm:p-8 text-center text-sm text-slate-500">
            Tsy misy olona manan-trosa voarakitra amin’ity sivana ity.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((item) => (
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
                      <h4 className="tv-card-title truncate">
                        {item.debtorName}
                      </h4>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.reason}
                      {item.phone ? ` · ${item.phone}` : ''} · Fe-potoana:{' '}
                      {formatDateMg(item.expectedDate)} · {DEBT_STATUS_LABELS[item.status]}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-[11px] sm:text-xs text-slate-500">Ambiny mbola horaisina</p>
                      <p className="tv-kpi-sub text-slate-900">
                        {formatAriary(item.remaining)}
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-500 tabular-nums">
                        Efa voaray {formatAriary(item.repaidAmount)} / {formatAriary(item.originalAmount)}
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
                        onClick={() => openEdit(item)}
                        aria-label={`Hanova ny trosan’i ${item.debtorName}`}
                        className="tv-btn-icon"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(item)}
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
