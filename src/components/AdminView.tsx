import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  DatabaseBackup,
  Download,
  History,
  KeyRound,
  PauseCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  UserX,
} from 'lucide-react';
import type {
  AccountLicenseStatus,
  AdminCustomerItem,
  AuditLogItem,
} from '../types/finance';
import {
  createAdminCustomer,
  deleteAdminCustomer,
  exportAdminBackup,
  generateCustomerResetToken,
  issueCustomerTemporaryPassword,
  listAdminAuditLogs,
  listAdminCustomers,
  restoreAdminBackup,
  updateAdminCustomer,
} from '../lib/authClient';
import { ConfirmDialog } from './ConfirmDialog';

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

function formatDateTimeShort(iso?: string): string {
  if (!iso) return 'Mbola tsy nisy';
  return iso.slice(0, 16).replace('T', ' ');
}

export const AdminView: React.FC<AdminViewProps> = ({ currentAdminId }) => {
  const [customers, setCustomers] = useState<AdminCustomerItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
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
  const [generateTempOnCreate, setGenerateTempOnCreate] = useState(true);
  const [requireChangeOnCreate, setRequireChangeOnCreate] = useState(true);
  const [newStatus, setNewStatus] = useState<AccountLicenseStatus>('active');
  const [newNotes, setNewNotes] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  // Edit customer inline state
  const [editingCustomer, setEditingCustomer] = useState<AdminCustomerItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editNewPassword, setEditNewPassword] = useState('');

  // Issued one-time temporary password display
  const [issuedTempInfo, setIssuedTempInfo] = useState<{
    fullName: string;
    email: string;
    temporaryPassword: string;
    expiresAt: string;
  } | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  // Issued one-time reset link display
  const [issuedResetInfo, setIssuedResetInfo] = useState<{
    email: string;
    resetUrl: string;
    resetToken: string;
  } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);

  // Delete confirmation & Backup restore confirmation
  const [deleteTarget, setDeleteTarget] = useState<AdminCustomerItem | null>(null);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<unknown | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [custRes, logsRes] = await Promise.all([
      listAdminCustomers(),
      listAdminAuditLogs(),
    ]);
    setLoading(false);
    if (custRes.ok && custRes.data?.customers) {
      setCustomers(custRes.data.customers);
    } else {
      setFeedback({
        ok: false,
        msg: custRes.messageMg || 'Tsy afaka naka ny lisitry ny mpanjifa.',
      });
    }
    if (logsRes.ok && logsRes.data?.logs) {
      setAuditLogs(logsRes.data.logs);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
        !(c.notes || '').toLowerCase().includes(q)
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
      password: generateTempOnCreate ? undefined : newPassword,
      generateTemporaryPassword: generateTempOnCreate,
      requirePasswordChange: generateTempOnCreate || requireChangeOnCreate,
      status: newStatus,
      notes: newNotes.trim(),
    });
    setCreateBusy(false);

    if (!res.ok || !res.data?.customer) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famoronana.' });
      return;
    }

    const created = res.data.customer;
    setCustomers((prev) => [created, ...prev]);
    if (res.data.temporaryPassword) {
      setIssuedTempInfo({
        fullName: created.fullName,
        email: created.email,
        temporaryPassword: res.data.temporaryPassword,
        expiresAt: res.data.tempPasswordExpiresAt || new Date().toISOString(),
      });
      setCopiedTemp(false);
    }

    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setNewNotes('');
    setShowCreateForm(false);
    setFeedback({
      ok: true,
      msg: res.messageMg || 'Voaforona ny kaontin’ny mpanjifa vaovao.',
    });
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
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
    setFeedback({
      ok: true,
      msg:
        status === 'active'
          ? `Nahazo alalana i ${c.fullName}.`
          : status === 'suspended'
          ? `Naato vetivety ny fidirana ho an’i ${c.fullName}.`
          : `Nosakanana ny fidirana ho an’i ${c.fullName}.`,
    });
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!deleteTarget) return;
    const c = deleteTarget;
    setDeleteTarget(null);
    setBusyId(c.id);
    setFeedback(null);
    const res = await deleteAdminCustomer(c.id);
    setBusyId(null);
    if (!res.ok) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famafana.' });
      return;
    }
    setCustomers((prev) => prev.filter((x) => x.id !== c.id));
    setFeedback({ ok: true, msg: `Voafafa ny kaonty sy ny tahirim-bolan’i ${c.fullName}.` });
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
  };

  const startEdit = (c: AdminCustomerItem) => {
    setEditingCustomer(c);
    setEditName(c.fullName);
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
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
  };

  const handleIssueTempPassword = async (c: AdminCustomerItem) => {
    setBusyId(c.id);
    setFeedback(null);
    const res = await issueCustomerTemporaryPassword(c.id);
    setBusyId(null);
    if (!res.ok || !res.data?.temporaryPassword) {
      setFeedback({
        ok: false,
        msg: res.messageMg || 'Tsy afaka namorona teny miafina vonjimaika.',
      });
      return;
    }
    setIssuedTempInfo({
      fullName: c.fullName,
      email: c.email,
      temporaryPassword: res.data.temporaryPassword,
      expiresAt: res.data.expiresAt,
    });
    setCopiedTemp(false);
    setCustomers((prev) => prev.map((x) => (x.id === c.id ? res.data!.customer : x)));
    setFeedback({ ok: true, msg: res.messageMg || 'Voaforona ny teny miafina vonjimaika.' });
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
  };

  const handleIssueResetLink = async (c: AdminCustomerItem) => {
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
    await loadData();
    setFeedback({ ok: true, msg: res.messageMg || 'Voaforona ny rohy fanavaozana.' });
  };

  const handleDownloadCentralBackup = async () => {
    setBackupBusy(true);
    setFeedback(null);
    const res = await exportAdminBackup();
    setBackupBusy(false);
    if (!res.ok || !res.data?.backup) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy afaka namoaka ny tahiry foibe.' });
      return;
    }
    const payload = JSON.stringify(res.data.backup, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tantanavola-tahiry-foibe-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setFeedback({ ok: true, msg: 'Voasintona ny rakitra tahiry fiarovana foibe.' });
    void listAdminAuditLogs().then((r) => {
      if (r.ok && r.data?.logs) setAuditLogs(r.data.logs);
    });
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as Record<string, unknown>;
        if (!parsed || parsed.version !== 1 || !parsed.ledgers) {
          setFeedback({ ok: false, msg: 'Tsy ara-dalàna ity rakitra tahiry foibe ity.' });
          return;
        }
        setPendingRestorePayload(parsed);
      } catch {
        setFeedback({ ok: false, msg: 'Tsy afaka namaky ny rakitra tahiry JSON.' });
      }
    };
    reader.onerror = () => {
      setFeedback({ ok: false, msg: 'Tsy afaka namaky ny rakitra tahiry.' });
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestorePayload) return;
    const payload = pendingRestorePayload;
    setPendingRestorePayload(null);
    setBackupBusy(true);
    setFeedback(null);
    const res = await restoreAdminBackup(payload);
    setBackupBusy(false);
    if (!res.ok) {
      setFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famerenana tahiry.' });
      return;
    }
    setFeedback({
      ok: true,
      msg:
        res.messageMg ||
        `Voaverina soa aman-tsara ny tahirim-bolan’ny mpanjifa ${res.data?.restoredLedgersCount ?? 0}.`,
    });
    await loadData();
  };

  return (
    <div className="space-y-5 sm:space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="tv-page-title">Fitantanana mpanjifa sy fahazoan-dalana</h2>
          <p className="mt-1 tv-page-desc">
            Fankatoavana ny kaontin’ny mpanjifa, fanaraha-maso ny fahazoan-dalana raikitra, fanavaozana teny miafina, ary fitahirizana foibe TantanaVola.
          </p>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:items-center gap-2 sm:shrink-0 min-w-0">
          <button
            type="button"
            onClick={loadData}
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

      {/* One-time Issued Temporary Password Panel */}
      {issuedTempInfo && (
        <div
          data-testid="temp-password-panel"
          className="tv-card border-amber-300 bg-amber-50/80 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-950">
              Teny miafina vonjimaika ho an’i {issuedTempInfo.fullName} ({issuedTempInfo.email}):
            </p>
            <button
              type="button"
              onClick={() => setIssuedTempInfo(null)}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900"
            >
              Akatony
            </button>
          </div>
          <p className="text-xs text-amber-900 leading-relaxed">
            Manan-kery mandritra ny 24 ora (hatramin’ny {formatDateTimeShort(issuedTempInfo.expiresAt)}) ary tsy hiseho intsony rehefa akatona ity takelaka ity. Tsy maintsy manova teny miafina ilay mpanjifa vao tafiditra.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              readOnly
              value={issuedTempInfo.temporaryPassword}
              aria-label="Teny miafina vonjimaika"
              className="tv-input mt-0 bg-white font-mono text-sm font-bold text-slate-900"
            />
            <button
              type="button"
              onClick={async () => {
                const ok = await copySafely(issuedTempInfo.temporaryPassword);
                if (ok) {
                  setCopiedTemp(true);
                  setTimeout(() => setCopiedTemp(false), 2000);
                }
              }}
              className="tv-btn-secondary w-full sm:w-auto shrink-0"
            >
              {copiedTemp ? (
                <Check className="h-3.5 w-3.5 text-teal-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedTemp ? 'Voakopy' : 'Adikao ny teny miafina'}</span>
            </button>
          </div>
        </div>
      )}

      {/* One-time Issued Reset Link Panel */}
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
            {copiedReset ? (
              <Check className="h-3.5 w-3.5 text-teal-700" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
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

            <div className="min-w-0 sm:col-span-2 lg:col-span-3 space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateTempOnCreate}
                  onChange={(e) => setGenerateTempOnCreate(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                />
                <span>
                  Hamorona teny miafina vonjimaika avy hatrany (manan-kery 24 ora ary asaina manova ny mpanjifa rehefa miditra)
                </span>
              </label>

              {!generateTempOnCreate && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                  <div className="min-w-0">
                    <label
                      htmlFor="adm-new-pass"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Teny miafina voalohany (8+ tarehin-tsoratra)
                    </label>
                    <input
                      id="adm-new-pass"
                      type="password"
                      required={!generateTempOnCreate}
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="tv-input"
                    />
                  </div>
                  <div className="flex items-end pb-1.5">
                    <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={requireChangeOnCreate}
                        onChange={(e) => setRequireChangeOnCreate(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 shrink-0"
                      />
                      <span>Asaina manova teny miafina amin’ny fidirana voalohany</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="min-w-0 sm:col-span-2 lg:col-span-3">
              <label htmlFor="adm-new-notes" className="block text-xs font-medium text-slate-700">
                Fanamarihana momba ny fividianana (tsy voatery)
              </label>
              <input
                id="adm-new-notes"
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Ohatra: Fividianana raikitra (MVola / Orange Money)"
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

      {/* Search, Filter & Customer Directory */}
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
                  data-testid={`customer-row-${c.email}`}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3 min-w-0"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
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
                        {c.hasPendingResetRequest && (
                          <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                            Nangataka fanavaozana teny miafina
                          </span>
                        )}
                        {c.mustChangePassword && (
                          <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Teny miafina vonjimaika
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 font-mono break-all">{c.email}</p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 shrink-0" />
                          Noforonina: <span className="font-mono">{formatDateTimeShort(c.createdAt)}</span>
                        </span>
                        <span>
                          Tafiditra farany:{' '}
                          <span className="font-mono">{formatDateTimeShort(c.lastLoginAt)}</span>
                        </span>
                        {c.lastSyncedAt && (
                          <span>
                            Nifandrindra:{' '}
                            <span className="font-mono">{formatDateTimeShort(c.lastSyncedAt)}</span>
                          </span>
                        )}
                      </div>

                      {c.notes && (
                        <p className="text-[11px] text-slate-600 break-words">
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
                          <span>
                            {c.status === 'pending' ? 'Hanome alalana' : 'Hamerina hiasa'}
                          </span>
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
                        <UserCog className="h-3.5 w-3.5 shrink-0" />
                        <span>{isEditing ? 'Akatony' : 'Hanova'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleIssueTempPassword(c)}
                        className="tv-btn-secondary min-h-[38px] px-3 text-xs border-amber-300 text-amber-900 hover:bg-amber-50"
                      >
                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                        <span>Hanavao teny miafina</span>
                      </button>
                      {!isSelf && c.role !== 'admin' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(c)}
                          className="tv-btn-secondary min-h-[38px] px-3 text-xs text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Fafao</span>
                        </button>
                      )}
                    </div>
                  </div>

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
                            Teny miafina vaovao vonjimaika (avelao ho foana raha tsy ovaina)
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
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleIssueResetLink(c)}
                          className="tv-btn-secondary w-full sm:w-auto text-xs"
                        >
                          <KeyRound className="h-3.5 w-3.5 shrink-0" />
                          <span>Hamorona rohy fanavaozana (15 minitra)</span>
                        </button>
                        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex gap-2">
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
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Centralized Backup & Restore */}
      <div className="tv-card space-y-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <DatabaseBackup className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="tv-card-title">Tahiry fiarovana foibe (Mpanjifa rehetra)</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Misintona ny tahirim-bolan’ny mpanjifa rehetra voatahiry eo amin’ny lohamilina (tsy ahitana teny miafina mihitsy) na mamerina izany soa aman-tsara.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2">
          <button
            type="button"
            disabled={backupBusy}
            onClick={handleDownloadCentralBackup}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Alaivo ny tahiry foibe (.json)</span>
          </button>

          <label className="tv-btn-secondary w-full sm:w-auto cursor-pointer">
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>Avereno avy amin’ny rakitra</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleSelectRestoreFile}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Audit Log Panel */}
      <div className="tv-card space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-teal-700 shrink-0" />
          <h3 className="tv-card-title">Tatitra ara-piarovana sy hetsika mpitantana</h3>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            Mbola tsy misy hetsika voarakitra ao amin’ny tatitra.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {auditLogs.slice(0, 30).map((log) => (
              <div
                key={log.id}
                className="py-2.5 flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 break-words">{log.summaryMg}</p>
                  <p className="text-[11px] text-slate-500 break-all">
                    Mpanatanteraka: {log.actorEmail}
                    {log.targetEmail ? ` · Mpanjifa: ${log.targetEmail}` : ''}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {formatDateTimeShort(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hamafa tanteraka ity mpanjifa ity?"
        message={
          deleteTarget
            ? `Hamafa ny kaonty sy ny tahirim-bolan’i ${deleteTarget.fullName} (${deleteTarget.email}). Tsy azo averina intsony ity hetsika ity.`
            : ''
        }
        confirmLabel="Eny, fafao tanteraka"
        danger={true}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteCustomer()}
      />

      <ConfirmDialog
        open={pendingRestorePayload !== null}
        title="Hamerina tahiry foibe ve ianao?"
        message="Hamerina ny tahirim-bolan’ireo mpanjifa tafiditra ao anatin’ity rakitra ity ao amin’ny tahiry foibe TantanaVola."
        confirmLabel="Eny, avereno izao"
        danger={false}
        onCancel={() => setPendingRestorePayload(null)}
        onConfirm={() => void handleConfirmRestore()}
      />
    </div>
  );
};
