import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  KeyRound,
  PauseCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Wrench,
} from 'lucide-react';
import type { AccountLicenseStatus, AdminCustomerItem } from '../types/finance';
import {
  createAdminCustomer,
  deleteAdminCustomer,
  generateCustomerResetToken,
  initCustomerGasDatabase,
  listAdminCustomers,
  testCustomerGasConnection,
  updateAdminCustomer,
} from '../lib/authClient';
import { APPS_SCRIPT_CODE_GS } from '../lib/appsScriptTemplate';

interface AdminViewProps {
  currentAdminId: string;
}

const STATUS_LABELS: Record<AccountLicenseStatus, string> = {
  active: 'Miasa (Nahazo alalana)',
  pending: 'Miandry fankatoavana',
  suspended: 'Naato vetivety',
  revoked: 'Voasakana / Nesorina',
};

const STATUS_STYLES: Record<AccountLicenseStatus, string> = {
  active: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  pending: 'border-amber-200 bg-amber-50 text-amber-900',
  suspended: 'border-orange-200 bg-orange-50 text-orange-900',
  revoked: 'border-red-200 bg-red-50 text-red-800',
};

export const AdminView: React.FC<AdminViewProps> = ({ currentAdminId }) => {
  const [customers, setCustomers] = useState<AdminCustomerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | AccountLicenseStatus>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add customer form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newStatus, setNewStatus] = useState<AccountLicenseStatus>('active');
  const [newWebAppUrl, setNewWebAppUrl] = useState('');
  const [newSpreadsheetId, setNewSpreadsheetId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  // Edit customer modal/inline state
  const [editingCustomer, setEditingCustomer] = useState<AdminCustomerItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editWebAppUrl, setEditWebAppUrl] = useState('');
  const [editSpreadsheetId, setEditSpreadsheetId] = useState('');
  const [editGasCustomerId, setEditGasCustomerId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');

  // Issued password reset link display
  const [issuedResetInfo, setIssuedResetInfo] = useState<{
    email: string;
    resetUrl: string;
    resetToken: string;
  } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);

  // Code.gs viewer & inline delete confirmation
  const [showCodeGs, setShowCodeGs] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    const res = await listAdminCustomers();
    setLoading(false);
    if (res.ok && res.data?.customers) {
      setCustomers(res.data.customers);
    } else {
      setFeedback({
        ok: false,
        msg: res.messageMg || 'Tsy afaka naka ny lisitry ny mpanjifa.',
      });
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const counts = useMemo(() => {
    const onlyCustomers = customers.filter((c) => c.role === 'customer');
    return {
      total: onlyCustomers.length,
      active: onlyCustomers.filter((c) => c.status === 'active').length,
      pending: onlyCustomers.filter((c) => c.status === 'pending').length,
      suspended: onlyCustomers.filter((c) => c.status === 'suspended').length,
      revoked: onlyCustomers.filter((c) => c.status === 'revoked').length,
    };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (
        q &&
        !c.fullName.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !c.gasCustomerId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [customers, statusFilter, search]);

  const copySafely = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreateBusy(true);
    const res = await createAdminCustomer({
      fullName: newName.trim(),
      email: newEmail.trim(),
      password: newPassword,
      status: newStatus,
      webAppUrl: newWebAppUrl.trim(),
      spreadsheetId: newSpreadsheetId.trim(),
      notes: newNotes.trim(),
    });
    setCreateBusy(false);
    if (!res.ok || !res.data?.customer) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famoronana.' });
      return;
    }
    setCustomers((prev) => [res.data!.customer, ...prev]);
    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setNewWebAppUrl('');
    setNewSpreadsheetId('');
    setNewNotes('');
    setShowCreateForm(false);
    setFeedback({ ok: true, msg: 'Voaforona ny kaontin’ny mpanjifa vaovao.' });
  };

  const handleChangeStatus = async (c: AdminCustomerItem, status: AccountLicenseStatus) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await updateAdminCustomer(c.id, { status });
    setBusyId(null);
    if (!res.ok || !res.data?.customer) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanovana sata.' });
      return;
    }
    setCustomers((prev) => prev.map((x) => (x.id === c.id ? res.data!.customer : x)));
    setConfirmDeleteId(null);
    setFeedback({
      ok: true,
      msg:
        status === 'active'
          ? `Nahazo alalana i ${c.fullName}.`
          : status === 'suspended'
          ? `Naato vetivety ny fidirana ho an’i ${c.fullName}.`
          : `Nosakanana ny fidirana ho an’i ${c.fullName}.`,
    });
  };

  const handleDeleteCustomer = async (c: AdminCustomerItem) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await deleteAdminCustomer(c.id);
    setBusyId(null);
    setConfirmDeleteId(null);
    if (!res.ok) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famafana.' });
      return;
    }
    setCustomers((prev) => prev.filter((x) => x.id !== c.id));
    setFeedback({ ok: true, msg: `Voafafa ny kaontin’i ${c.fullName}.` });
  };

  const startEdit = (c: AdminCustomerItem) => {
    setEditingCustomer(c);
    setEditName(c.fullName);
    setEditWebAppUrl(c.webAppUrl);
    setEditSpreadsheetId(c.spreadsheetId);
    setEditGasCustomerId(c.gasCustomerId);
    setEditNotes(c.notes || '');
    setEditNewPassword('');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setBusyId(editingCustomer.id);
    setFeedback(null);

    const res = await updateAdminCustomer(editingCustomer.id, {
      fullName: editName.trim(),
      webAppUrl: editWebAppUrl.trim(),
      spreadsheetId: editSpreadsheetId.trim(),
      gasCustomerId: editGasCustomerId.trim(),
      notes: editNotes.trim(),
      newPassword: editNewPassword.trim() ? editNewPassword : undefined,
    });
    setBusyId(null);

    if (!res.ok || !res.data?.customer) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanavaozana.' });
      return;
    }
    setCustomers((prev) =>
      prev.map((x) => (x.id === editingCustomer.id ? res.data!.customer : x))
    );
    setEditingCustomer(null);
    setFeedback({ ok: true, msg: 'Voatahiry ny fanovana ho an’ny mpanjifa.' });
  };

  const handleIssueReset = async (c: AdminCustomerItem) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await generateCustomerResetToken(c.id);
    setBusyId(null);
    if (!res.ok || !res.data) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy afaka namorona rohy.' });
      return;
    }
    setIssuedResetInfo({
      email: c.email,
      resetUrl: res.data.resetUrl,
      resetToken: res.data.resetToken,
    });
    setCopiedReset(false);
    await loadCustomers();
    setFeedback({ ok: true, msg: res.messageMg || 'Voaforona ny rohy fanavaozana.' });
  };

  const handleTestGas = async (c: AdminCustomerItem) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await testCustomerGasConnection(c.id);
    setBusyId(null);
    setFeedback({
      ok: res.ok,
      msg: res.ok
        ? `Nifandray tsara ny Google Apps Script an’i ${c.fullName}.`
        : res.messageMg || 'Tsy nahomby ny fifandraisana Google Sheets.',
    });
  };

  const handleInitGas = async (c: AdminCustomerItem) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await initCustomerGasDatabase(c.id);
    setBusyId(null);
    setFeedback({
      ok: res.ok,
      msg: res.ok
        ? `Voaforona ny takelaka Google Sheets ho an’i ${c.fullName}.`
        : res.messageMg || 'Tsy tontosa ny fanomanana Google Sheets.',
    });
  };

  const handleDownloadCodeGs = () => {
    const blob = new Blob([APPS_SCRIPT_CODE_GS], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Code.gs';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">Fitantanana mpanjifa sy fahazoan-dalana</h2>
          <p className="mt-1 tv-page-desc">
            Fanamarinana ny fividianana indray mandeha, fankatoavana kaonty, ary famatorana ny Google Sheets manokana ho an’ny mpanjifa tsirairay.
          </p>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:items-center gap-2 sm:shrink-0 min-w-0">
          <button
            type="button"
            onClick={loadCustomers}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            <RefreshCw className="h-4 w-4 shrink-0" />
            <span>Havaozy</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="tv-btn-primary w-full sm:w-auto"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Hanampy mpanjifa</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 sm:gap-4">
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Mpanjifa rehetra</p>
          <p className="mt-1.5 tv-kpi-value text-slate-900">{counts.total}</p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Nahazo alalana</p>
          <p className="mt-1.5 tv-kpi-value text-teal-800">{counts.active}</p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Miandry</p>
          <p className="mt-1.5 tv-kpi-value text-amber-800">{counts.pending}</p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Naato</p>
          <p className="mt-1.5 tv-kpi-value text-orange-800">{counts.suspended}</p>
        </div>
        <div className="tv-kpi-card col-span-2 sm:col-span-1">
          <p className="tv-kpi-label">Voasakana</p>
          <p className="mt-1.5 tv-kpi-value text-red-700">{counts.revoked}</p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium break-words ${
            feedback.ok
              ? 'border-teal-200 bg-teal-50 text-teal-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {issuedResetInfo && (
        <div className="tv-card border-sky-200 bg-sky-50/70 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-sky-950">
              Rohy fanavaozana teny miafina ho an’i {issuedResetInfo.email} (15 minitra):
            </p>
            <button
              type="button"
              onClick={() => setIssuedResetInfo(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Akatony
            </button>
          </div>
          <input
            type="text"
            readOnly
            value={issuedResetInfo.resetUrl}
            aria-label="Rohy fanavaozana teny miafina"
            className="tv-input mt-0 bg-white font-mono text-xs"
          />
          <button
            type="button"
            onClick={async () => {
              const ok = await copySafely(issuedResetInfo.resetUrl);
              if (ok) {
                setCopiedReset(true);
                setTimeout(() => setCopiedReset(false), 2000);
              }
            }}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            {copiedReset ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedReset ? 'Voakopy ny rohy' : 'Adikao ny rohy fanavaozana'}</span>
          </button>
        </div>
      )}

      {/* Create Customer Form */}
      {showCreateForm && (
        <form onSubmit={handleCreateSubmit} className="tv-card border-teal-200 space-y-4">
          <h3 className="tv-card-title">Mamorona kaonty mpanjifa vaovao</h3>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="adm-new-name" className="block text-xs font-medium text-slate-700">
                Anarana feno
              </label>
              <input
                id="adm-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Anaran’ny mpanjifa"
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="adm-new-email" className="block text-xs font-medium text-slate-700">
                Mailaka
              </label>
              <input
                id="adm-new-email"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="mpanjifa@ohatra.mg"
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="adm-new-pass" className="block text-xs font-medium text-slate-700">
                Teny miafina voalohany (8+ tarehin-tsoratra)
              </label>
              <input
                id="adm-new-pass"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="tv-input"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="adm-new-status" className="block text-xs font-medium text-slate-700">
                Sata fividianana
              </label>
              <select
                id="adm-new-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as AccountLicenseStatus)}
                className="tv-select"
              >
                <option value="active">Miasa (Nahazo alalana)</option>
                <option value="pending">Miandry fankatoavana</option>
                <option value="suspended">Naato vetivety</option>
                <option value="revoked">Voasakana</option>
              </select>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="adm-new-gas" className="block text-xs font-medium text-slate-700">
                Adiresy Google Apps Script manokana (Web App URL)
              </label>
              <input
                id="adm-new-gas"
                type="url"
                value={newWebAppUrl}
                onChange={(e) => setNewWebAppUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="tv-input font-mono text-xs"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="adm-new-sheet" className="block text-xs font-medium text-slate-700">
                ID Google Sheet (tsy voatery)
              </label>
              <input
                id="adm-new-sheet"
                type="text"
                value={newSpreadsheetId}
                onChange={(e) => setNewSpreadsheetId(e.target.value)}
                placeholder="1AbCdEf..."
                className="tv-input font-mono text-xs"
              />
            </div>
            <div className="min-w-0 sm:col-span-2">
              <label htmlFor="adm-new-notes" className="block text-xs font-medium text-slate-700">
                Fanamarihana (tsy voatery)
              </label>
              <input
                id="adm-new-notes"
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Ohatra: Fividianana raikitra (Mobile Money)"
                className="tv-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="tv-btn-secondary w-full sm:w-auto"
            >
              Ajanony
            </button>
            <button
              type="submit"
              disabled={createBusy}
              className="tv-btn-primary w-full sm:w-auto"
            >
              <span>{createBusy ? 'Mitahiry...' : 'Tehirizo ny mpanjifa'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Search & Status Filter */}
      <div className="tv-card space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Hitady anarana na mailaka..."
            aria-label="Hitady mpanjifa"
            className="tv-input mt-0 lg:max-w-xs"
          />

          <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-300 bg-slate-100 p-1 min-w-0">
            {(
              [
                ['all', 'Rehetra'],
                ['pending', 'Miandry'],
                ['active', 'Miasa'],
                ['suspended', 'Naato'],
                ['revoked', 'Voasakana'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`min-h-[36px] flex-1 min-w-fit rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === k
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-slate-500">Maka ny lisitry ny mpanjifa...</p>
        ) : filteredCustomers.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            Tsy misy mpanjifa mifanaraka amin’ny sivana.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredCustomers.map((c) => {
              const isSelf = c.id === currentAdminId;
              const isBusy = busyId === c.id;
              const isEditing = editingCustomer?.id === c.id;

              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3 min-w-0"
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900 break-words">
                          {c.fullName}
                        </p>
                        {c.role === 'admin' && (
                          <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white">
                            Mpitantana
                          </span>
                        )}
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[c.status]}`}
                        >
                          {STATUS_LABELS[c.status]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 break-all">{c.email}</p>
                      <p className="text-[11px] text-slate-500 break-words">
                        Famantarana Sheets: <span className="font-mono">{c.gasCustomerId}</span> ·{' '}
                        {c.hasGasConfigured ? (
                          <span className="text-teal-800 font-medium">
                            Mifandray amin’ny Google Sheets manokana
                          </span>
                        ) : (
                          <span>Tsy mbola misy adiresy Apps Script</span>
                        )}
                      </p>
                      {c.notes && (
                        <p className="text-[11px] text-slate-500 break-words">
                          Fanamarihana: {c.notes}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap gap-1.5 shrink-0">
                      {!isSelf && c.status !== 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleChangeStatus(c, 'active')}
                          className="tv-btn-primary min-h-[38px] px-3 text-xs"
                        >
                          <UserCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Hanome alalana</span>
                        </button>
                      )}
                      {!isSelf && c.status === 'active' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeStatus(c, 'suspended')}
                            className="tv-btn-secondary min-h-[38px] px-3 text-xs border-orange-300 text-orange-800 hover:bg-orange-50"
                          >
                            <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Hampiato</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleChangeStatus(c, 'revoked')}
                            className="tv-btn-danger min-h-[38px] px-3 text-xs"
                          >
                            <UserX className="h-3.5 w-3.5 shrink-0" />
                            <span>Hanafoana</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => (isEditing ? setEditingCustomer(null) : startEdit(c))}
                        className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                      >
                        <Wrench className="h-3.5 w-3.5 shrink-0" />
                        <span>{isEditing ? 'Akatony' : 'Hametraka Sheets'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleIssueReset(c)}
                        className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                      >
                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                        <span>Hanavao teny miafina</span>
                      </button>
                      {!isSelf && c.role !== 'admin' && c.status !== 'active' && (
                        confirmDeleteId === c.id ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteCustomer(c)}
                            className="tv-btn-danger min-h-[38px] px-3 text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Hamafa tanteraka?</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(c.id)}
                            className="tv-btn-secondary min-h-[38px] px-3 text-xs text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Fafao</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {c.hasGasConfigured && (
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTestGas(c)}
                        className="tv-btn-secondary min-h-[36px] px-3 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                        <span>Andramo ny Sheets</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleInitGas(c)}
                        className="tv-btn-secondary min-h-[36px] px-3 text-xs"
                      >
                        <Cloud className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                        <span>Amboary ny takelaka 12</span>
                      </button>
                    </div>
                  )}

                  {isEditing && (
                    <form
                      onSubmit={handleEditSubmit}
                      className="border-t border-slate-200 pt-3.5 space-y-3 bg-slate-50/70 rounded-lg p-3"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            Anarana feno
                          </label>
                          <input
                            type="text"
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="tv-input"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            Famantarana Google Sheets (ID)
                          </label>
                          <input
                            type="text"
                            required
                            value={editGasCustomerId}
                            onChange={(e) => setEditGasCustomerId(e.target.value)}
                            className="tv-input font-mono text-xs"
                          />
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700">
                            Adiresy Google Apps Script (Web App URL)
                          </label>
                          <input
                            type="url"
                            value={editWebAppUrl}
                            onChange={(e) => setEditWebAppUrl(e.target.value)}
                            placeholder="https://script.google.com/macros/s/.../exec"
                            className="tv-input font-mono text-xs"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            ID Spreadsheet (tsy voatery)
                          </label>
                          <input
                            type="text"
                            value={editSpreadsheetId}
                            onChange={(e) => setEditSpreadsheetId(e.target.value)}
                            className="tv-input font-mono text-xs"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            Teny miafina vaovao (avelao ho foana raha tsy ovaina)
                          </label>
                          <input
                            type="password"
                            minLength={8}
                            value={editNewPassword}
                            onChange={(e) => setEditNewPassword(e.target.value)}
                            className="tv-input"
                          />
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700">
                            Fanamarihana
                          </label>
                          <input
                            type="text"
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            className="tv-input"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingCustomer(null)}
                          className="tv-btn-secondary w-full sm:w-auto"
                        >
                          Ajanony
                        </button>
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="tv-btn-primary w-full sm:w-auto"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Tehirizo</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Code.gs Template Helper */}
      <div className="tv-card space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between min-w-0">
          <div className="flex items-start gap-2 min-w-0">
            <ShieldAlert className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="tv-card-title">Kaody Google Apps Script (Code.gs) ho an’ny mpanjifa</h3>
              <p className="text-xs text-slate-500">
                Ampiasaina rehefa mametraka ny Google Sheets manokana ao amin’ny kaonty Google-n’ny mpanjifa vaovao.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 min-[420px]:grid-cols-3 sm:flex sm:flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const ok = await copySafely(APPS_SCRIPT_CODE_GS);
                if (ok) {
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }
              }}
              className="tv-btn-secondary min-h-[38px] px-3 text-xs"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCode ? 'Voakopy' : 'Adikao ny Code.gs'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCodeGs}
              className="tv-btn-secondary min-h-[38px] px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Alaivo</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCodeGs((v) => !v)}
              className="tv-btn-secondary min-h-[38px] px-3 text-xs"
            >
              {showCodeGs ? 'Afeno' : 'Jereo ny kaody'}
            </button>
          </div>
        </div>

        {showCodeGs && (
          <div className="w-full max-w-full min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
            <pre className="max-h-64 w-full max-w-full overflow-auto p-3.5 font-mono text-xs text-slate-100">
              {APPS_SCRIPT_CODE_GS}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
