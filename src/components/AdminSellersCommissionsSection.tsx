import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  History,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Settings2,
  Store,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  AuditLogItem,
  CommissionConfig,
  CommissionItem,
  CommissionMode,
  CommissionStatus,
  SellerItem,
} from '../types/finance';
import {
  createAdminSeller,
  updateAdminCommission,
  updateAdminCommissionConfig,
  updateAdminSeller,
} from '../lib/authClient';
import { formatAriary } from '../lib/malagasy';
import { useFormAutoScrollFocus } from '../hooks/useFormAutoScrollFocus';

interface AdminSellersCommissionsSectionProps {
  activeSection: 'sellers' | 'commissions';
  sellers: SellerItem[];
  commissions: CommissionItem[];
  commissionConfig: CommissionConfig;
  auditLogs: AuditLogItem[];
  onFeedback: (fb: { ok: boolean; msg: string } | null) => void;
  onRefreshAll: () => Promise<void>;
  copySafely: (text: string) => Promise<boolean>;
}

const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  pending: 'Miandry fankatoavana',
  approved: 'Ekena (Tsy mbola voaloa)',
  paid: 'Efa voaloa',
  cancelled: 'Nofoanana',
};

const COMMISSION_STATUS_STYLES: Record<CommissionStatus, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-900',
  approved: 'border-sky-200 bg-sky-50 text-sky-900',
  paid: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  cancelled: 'border-red-200 bg-red-50 text-red-800',
};

function formatDateShort(iso?: string): string {
  if (!iso) return '—';
  return iso.slice(0, 16).replace('T', ' ');
}

function escapeCsvCell(raw: string | number | boolean | undefined): string {
  const s = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const AdminSellersCommissionsSection: React.FC<AdminSellersCommissionsSectionProps> = ({
  activeSection,
  sellers,
  commissions,
  commissionConfig,
  auditLogs,
  onFeedback,
  onRefreshAll,
  copySafely,
}) => {
  const [sellerSearch, setSellerSearch] = useState('');
  const [showCreateSeller, setShowCreateSeller] = useState(false);
  const [newSellerName, setNewSellerName] = useState('');
  const [newSellerEmail, setNewSellerEmail] = useState('');
  const [newSellerPhone, setNewSellerPhone] = useState('');
  const [newSellerCode, setNewSellerCode] = useState('');
  const [newSellerNotes, setNewSellerNotes] = useState('');
  const [sellerBusy, setSellerBusy] = useState(false);

  const [editingSeller, setEditingSeller] = useState<SellerItem | null>(null);
  const [editSellerName, setEditSellerName] = useState('');
  const [editSellerEmail, setEditSellerEmail] = useState('');
  const [editSellerPhone, setEditSellerPhone] = useState('');
  const [editSellerNotes, setEditSellerNotes] = useState('');
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  // Commission config form state
  const [cfgMode, setCfgMode] = useState<CommissionMode>(commissionConfig.mode);
  const [cfgFixedAmount, setCfgFixedAmount] = useState(String(commissionConfig.fixedAmount));
  const [cfgPercentage, setCfgPercentage] = useState(String(commissionConfig.percentage));
  const [cfgDefaultPurchase, setCfgDefaultPurchase] = useState(
    String(commissionConfig.defaultPurchaseAmount)
  );
  const [cfgBusy, setCfgBusy] = useState(false);

  // Commission filtering & editing
  const [commFilter, setCommFilter] = useState<'all' | CommissionStatus>('all');
  const [commSellerFilter, setCommSellerFilter] = useState<string>('all');
  const [commSearch, setCommSearch] = useState('');
  const [commBusyId, setCommBusyId] = useState<string | null>(null);
  const [editingComm, setEditingComm] = useState<CommissionItem | null>(null);
  const [editCommAmount, setEditCommAmount] = useState('');
  const [editCommNotes, setEditCommNotes] = useState('');

  const [createSellerTrigger, setCreateSellerTrigger] = useState(0);
  const [editSellerTrigger, setEditSellerTrigger] = useState(0);
  const [editCommTrigger, setEditCommTrigger] = useState(0);

  const createSellerFormRef = useFormAutoScrollFocus(
    activeSection === 'sellers' && showCreateSeller,
    createSellerTrigger
  );
  const editSellerFormRef = useFormAutoScrollFocus(
    activeSection === 'sellers' && !!editingSeller,
    `${editingSeller?.id ?? ''}-${editSellerTrigger}`
  );
  const editCommFormRef = useFormAutoScrollFocus(
    activeSection === 'commissions' && !!editingComm,
    `${editingComm?.id ?? ''}-${editCommTrigger}`
  );

  useEffect(() => {
    setCfgMode(commissionConfig.mode);
    setCfgFixedAmount(String(commissionConfig.fixedAmount));
    setCfgPercentage(String(commissionConfig.percentage));
    setCfgDefaultPurchase(String(commissionConfig.defaultPurchaseAmount));
  }, [commissionConfig]);

  const sellerTotals = useMemo(() => {
    const activeCount = sellers.filter((s) => s.active).length;
    const referredTotal = sellers.reduce((acc, s) => acc + s.totalReferredCustomers, 0);
    const unpaidTotal = sellers.reduce((acc, s) => acc + s.unpaidCommissionTotal, 0);
    return {
      total: sellers.length,
      active: activeCount,
      referredTotal,
      unpaidTotal,
    };
  }, [sellers]);

  const filteredSellers = useMemo(() => {
    const q = sellerSearch.trim().toLowerCase();
    return sellers.filter((s) => {
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q)
      );
    });
  }, [sellers, sellerSearch]);

  const commissionSummary = useMemo(() => {
    const nonCancelled = commissions.filter((c) => c.status !== 'cancelled');
    return {
      totalEligible: nonCancelled.reduce((s, c) => s + c.amount, 0),
      pendingAmount: nonCancelled
        .filter((c) => c.status === 'pending')
        .reduce((s, c) => s + c.amount, 0),
      approvedAmount: nonCancelled
        .filter((c) => c.status === 'approved')
        .reduce((s, c) => s + c.amount, 0),
      paidAmount: nonCancelled
        .filter((c) => c.status === 'paid')
        .reduce((s, c) => s + c.amount, 0),
    };
  }, [commissions]);

  const filteredCommissions = useMemo(() => {
    const q = commSearch.trim().toLowerCase();
    return commissions.filter((c) => {
      if (commFilter !== 'all' && c.status !== commFilter) return false;
      if (commSellerFilter !== 'all' && c.sellerId !== commSellerFilter) return false;
      if (
        q &&
        !c.sellerName.toLowerCase().includes(q) &&
        !c.sellerCode.toLowerCase().includes(q) &&
        !c.customerName.toLowerCase().includes(q) &&
        !c.customerEmail.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [commissions, commFilter, commSellerFilter, commSearch]);

  const sellerCommissionLogs = useMemo(() => {
    return auditLogs.filter(
      (l) => l.action.startsWith('seller_') || l.action.startsWith('commission_')
    );
  }, [auditLogs]);

  const handleCreateSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    setSellerBusy(true);
    const res = await createAdminSeller({
      fullName: newSellerName.trim(),
      email: newSellerEmail.trim() || undefined,
      phone: newSellerPhone.trim() || undefined,
      code: newSellerCode.trim() || undefined,
      active: true,
      notes: newSellerNotes.trim() || undefined,
    });
    setSellerBusy(false);

    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny famoronana mpivarotra.' });
      return;
    }
    setNewSellerName('');
    setNewSellerEmail('');
    setNewSellerPhone('');
    setNewSellerCode('');
    setNewSellerNotes('');
    setShowCreateSeller(false);
    onFeedback({ ok: true, msg: res.messageMg || 'Voaforona ny mpivarotra vaovao.' });
    await onRefreshAll();
  };

  const handleToggleSellerActive = async (seller: SellerItem) => {
    onFeedback(null);
    setSellerBusy(true);
    const res = await updateAdminSeller(seller.id, { active: !seller.active });
    setSellerBusy(false);
    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanovana sata.' });
      return;
    }
    onFeedback({
      ok: true,
      msg: !seller.active
        ? `Naverina miasa ny mpivarotra ${seller.fullName}.`
        : `Naato ny mpivarotra ${seller.fullName}.`,
    });
    await onRefreshAll();
  };

  const handleRegenerateSellerCode = async (seller: SellerItem) => {
    onFeedback(null);
    setSellerBusy(true);
    const res = await updateAdminSeller(seller.id, { regenerateCode: true });
    setSellerBusy(false);
    if (!res.ok || !res.data?.seller) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy afaka nanavao ny kaody.' });
      return;
    }
    onFeedback({
      ok: true,
      msg: `Kaody vaovao ho an’i ${seller.fullName}: ${res.data.seller.code}`,
    });
    await onRefreshAll();
  };

  const handleSaveSellerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSeller) return;
    onFeedback(null);
    setSellerBusy(true);
    const res = await updateAdminSeller(editingSeller.id, {
      fullName: editSellerName.trim(),
      email: editSellerEmail.trim(),
      phone: editSellerPhone.trim(),
      notes: editSellerNotes.trim(),
    });
    setSellerBusy(false);
    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanavaozana mpivarotra.' });
      return;
    }
    setEditingSeller(null);
    onFeedback({ ok: true, msg: 'Voavao soa aman-tsara ny mombamomba ny mpivarotra.' });
    await onRefreshAll();
  };

  const handleSaveCommissionConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    setCfgBusy(true);
    const res = await updateAdminCommissionConfig({
      mode: cfgMode,
      fixedAmount: Number(cfgFixedAmount) || 0,
      percentage: Number(cfgPercentage) || 0,
      defaultPurchaseAmount: Number(cfgDefaultPurchase) || 0,
    });
    setCfgBusy(false);
    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fitahirizana ny fandrindrana.' });
      return;
    }
    onFeedback({ ok: true, msg: res.messageMg || 'Voatahiry ny fitsipiky ny kaomisiona.' });
    await onRefreshAll();
  };

  const handleCommissionTransition = async (id: string, status: CommissionStatus) => {
    onFeedback(null);
    setCommBusyId(id);
    const res = await updateAdminCommission(id, { status });
    setCommBusyId(null);
    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanavaozana ny kaomisiona.' });
      return;
    }
    onFeedback({ ok: true, msg: res.messageMg || 'Voavao ny kaomisiona.' });
    await onRefreshAll();
  };

  const handleSaveCommissionEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingComm) return;
    onFeedback(null);
    setCommBusyId(editingComm.id);
    const res = await updateAdminCommission(editingComm.id, {
      amount: editingComm.status === 'paid' || editingComm.status === 'cancelled'
        ? undefined
        : Number(editCommAmount),
      notes: editCommNotes.trim(),
    });
    setCommBusyId(null);
    if (!res.ok) {
      onFeedback({ ok: false, msg: res.messageMg || 'Tsy tontosa ny fanovana.' });
      return;
    }
    setEditingComm(null);
    onFeedback({ ok: true, msg: 'Voatahiry ny fanovana kaomisiona.' });
    await onRefreshAll();
  };

  const handleExportCommissionsCsv = () => {
    const header = [
      'ID Kaomisiona',
      'Mpivarotra',
      'Kaody Mpivarotra',
      'Mpanjifa',
      'Mailaka Mpanjifa',
      'Daty Fisoratana',
      'Daty Fankatoavana',
      'Fividianana Voamarina',
      'Vidin’ny Fividianana (Ar)',
      'Sanda Kaomisiona (Ar)',
      'Sata',
      'Daty Fankatoavana Kaomisiona',
      'Daty Fandoavana',
      'Fanamarihana',
    ].map(escapeCsvCell);

    const rows = filteredCommissions.map((c) =>
      [
        c.id,
        c.sellerName,
        c.sellerCode,
        c.customerName,
        c.customerEmail,
        formatDateShort(c.customerRegisteredAt),
        formatDateShort(c.customerApprovedAt),
        c.purchaseConfirmed ? 'Eny' : 'Tsia',
        c.purchaseAmount,
        c.amount,
        COMMISSION_STATUS_LABELS[c.status],
        formatDateShort(c.approvedAt),
        formatDateShort(c.paidAt),
        c.notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csvContent = `\uFEFF${[header.join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tantanavola-kaomisiona-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onFeedback({ ok: true, msg: 'Voasintona ny tatitra kaomisiona (.csv).' });
  };

  if (activeSection === 'sellers') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
          <div className="tv-kpi-card">
            <p className="tv-kpi-label">Mpivarotra rehetra</p>
            <p className="mt-1.5 tv-kpi-value text-slate-900">{sellerTotals.total}</p>
          </div>
          <div className="tv-kpi-card">
            <p className="tv-kpi-label">Mpivarotra miasa</p>
            <p className="mt-1.5 tv-kpi-value text-teal-800">{sellerTotals.active}</p>
          </div>
          <div className="tv-kpi-card">
            <p className="tv-kpi-label">Mpanjifa avy amin’izy ireo</p>
            <p className="mt-1.5 tv-kpi-value text-slate-900">{sellerTotals.referredTotal}</p>
          </div>
          <div className="tv-kpi-card">
            <p className="tv-kpi-label">Kaomisiona mbola tsy voaloa</p>
            <p className="mt-1.5 tv-kpi-value text-amber-800">
              {formatAriary(sellerTotals.unpaidTotal)}
            </p>
          </div>
        </div>

        <div className="tv-card space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Store className="h-4 w-4 text-teal-700 shrink-0" />
              <h3 className="tv-card-title">Lisitry ny mpivarotra sy kaody fanondroana</h3>
            </div>
            <button
              type="button"
              onClick={() =>
                setShowCreateSeller((v) => {
                  const next = !v;
                  if (next) setCreateSellerTrigger((n) => n + 1);
                  return next;
                })
              }
              className="tv-btn-primary w-full sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{showCreateSeller ? 'Akatony ny takelaka' : 'Hanampy mpivarotra'}</span>
            </button>
          </div>

          {showCreateSeller && (
            <form
              ref={createSellerFormRef}
              onSubmit={handleCreateSeller}
              className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3.5"
            >
              <h4 className="text-xs font-bold text-slate-900">
                Mamorona mpivarotra vaovao (tsy manana alalana mpitantana)
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="sel-name" className="block text-xs font-medium text-slate-700">
                    Anarana feno
                  </label>
                  <input
                    id="sel-name"
                    type="text"
                    required
                    value={newSellerName}
                    onChange={(e) => setNewSellerName(e.target.value)}
                    placeholder="Ohatra: Hery Rakoto"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sel-email" className="block text-xs font-medium text-slate-700">
                    Mailaka (tsy voatery)
                  </label>
                  <input
                    id="sel-email"
                    type="email"
                    value={newSellerEmail}
                    onChange={(e) => setNewSellerEmail(e.target.value)}
                    placeholder="mpivarotra@ohatra.mg"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sel-phone" className="block text-xs font-medium text-slate-700">
                    Finday (tsy voatery)
                  </label>
                  <input
                    id="sel-phone"
                    type="text"
                    value={newSellerPhone}
                    onChange={(e) => setNewSellerPhone(e.target.value)}
                    placeholder="034 00 000 00"
                    className="tv-input"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sel-code" className="block text-xs font-medium text-slate-700">
                    Kaody manokana (avelao ho foana raha hamorona ho azy)
                  </label>
                  <input
                    id="sel-code"
                    type="text"
                    value={newSellerCode}
                    onChange={(e) => setNewSellerCode(e.target.value)}
                    placeholder="Ohatra: TV-HERY-2026"
                    className="tv-input font-mono uppercase"
                  />
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <label htmlFor="sel-notes" className="block text-xs font-medium text-slate-700">
                    Fanamarihana (tsy voatery)
                  </label>
                  <input
                    id="sel-notes"
                    type="text"
                    value={newSellerNotes}
                    onChange={(e) => setNewSellerNotes(e.target.value)}
                    placeholder="Faritra na antsipiriany momba ny mpivarotra"
                    className="tv-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:flex sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateSeller(false)}
                  className="tv-btn-secondary w-full sm:w-auto"
                >
                  Ajanony
                </button>
                <button
                  type="submit"
                  disabled={sellerBusy}
                  className="tv-btn-primary w-full sm:w-auto"
                >
                  <span>{sellerBusy ? 'Mitahiry...' : 'Tehirizo ny mpivarotra'}</span>
                </button>
              </div>
            </form>
          )}

          <input
            type="search"
            value={sellerSearch}
            onChange={(e) => setSellerSearch(e.target.value)}
            placeholder="Hitady mpivarotra na kaody..."
            aria-label="Hitady mpivarotra"
            className="tv-input mt-0 sm:max-w-xs"
          />

          {filteredSellers.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Mbola tsy misy mpivarotra voasoratra na mifanaraka amin’ny fikarohana.
            </p>
          ) : (
            <div className="space-y-3">
              {filteredSellers.map((seller) => {
                const isEditing = editingSeller?.id === seller.id;
                return (
                  <div
                    key={seller.id}
                    data-testid={`seller-row-${seller.code}`}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3 min-w-0"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-slate-900 break-words">
                            {seller.fullName}
                          </p>
                          <span className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-xs font-bold text-teal-900">
                            {seller.code}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                              seller.active
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                : 'border-slate-300 bg-slate-100 text-slate-700'
                            }`}
                          >
                            {seller.active ? 'Miasa' : 'Naato'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                          {seller.email && <span className="font-mono break-all">{seller.email}</span>}
                          {seller.phone && <span>Finday: {seller.phone}</span>}
                          <span>Noforonina: {formatDateShort(seller.createdAt)}</span>
                        </div>
                        {seller.notes && (
                          <p className="text-[11px] text-slate-600 break-words">
                            Fanamarihana: {seller.notes}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copySafely(seller.code);
                            if (ok) {
                              setCopiedCodeId(seller.id);
                              setTimeout(() => setCopiedCodeId(null), 2000);
                            }
                          }}
                          className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                        >
                          {copiedCodeId === seller.id ? (
                            <Check className="h-3.5 w-3.5 text-teal-700" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {copiedCodeId === seller.id ? 'Voakopy' : 'Adikao ny kaody'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={sellerBusy}
                          onClick={() => handleRegenerateSellerCode(seller)}
                          className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                        >
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                          <span>Kaody vaovao</span>
                        </button>
                        <button
                          type="button"
                          disabled={sellerBusy}
                          onClick={() => handleToggleSellerActive(seller)}
                          className={`tv-btn-secondary min-h-[38px] px-3 text-xs ${
                            seller.active
                              ? 'border-orange-300 text-orange-800 hover:bg-orange-50'
                              : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                          }`}
                        >
                          {seller.active ? (
                            <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{seller.active ? 'Hampiato' : 'Hamerina hiasa'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingSeller(null);
                            } else {
                              setEditingSeller(seller);
                              setEditSellerName(seller.fullName);
                              setEditSellerEmail(seller.email || '');
                              setEditSellerPhone(seller.phone || '');
                              setEditSellerNotes(seller.notes || '');
                              setEditSellerTrigger((n) => n + 1);
                            }
                          }}
                          className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5 shrink-0" />
                          <span>{isEditing ? 'Akatony' : 'Hanova'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Per-seller Performance Strip */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Mpanjifa nentina</span>
                        <span className="font-bold text-slate-900">
                          {seller.totalReferredCustomers}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Nankatoavina</span>
                        <span className="font-bold text-teal-800">
                          {seller.approvedCustomersCount}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Mendrika rehetra</span>
                        <span className="font-bold text-slate-900">
                          {formatAriary(seller.eligibleCommissionTotal)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Efa voaloa</span>
                        <span className="font-bold text-emerald-800">
                          {formatAriary(seller.paidCommissionTotal)}
                        </span>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-[11px] text-slate-500 block">Tsy mbola voaloa</span>
                        <span className="font-bold text-amber-800">
                          {formatAriary(seller.unpaidCommissionTotal)}
                        </span>
                      </div>
                    </div>

                    {isEditing && (
                      <form
                        ref={editSellerFormRef}
                        onSubmit={handleSaveSellerEdit}
                        className="border-t border-slate-200 pt-3 space-y-3 bg-slate-50/70 rounded-lg p-3"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-700">
                              Anarana feno
                            </label>
                            <input
                              type="text"
                              required
                              value={editSellerName}
                              onChange={(e) => setEditSellerName(e.target.value)}
                              className="tv-input"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-700">
                              Mailaka
                            </label>
                            <input
                              type="email"
                              value={editSellerEmail}
                              onChange={(e) => setEditSellerEmail(e.target.value)}
                              className="tv-input"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-xs font-medium text-slate-700">
                              Finday
                            </label>
                            <input
                              type="text"
                              value={editSellerPhone}
                              onChange={(e) => setEditSellerPhone(e.target.value)}
                              className="tv-input"
                            />
                          </div>
                          <div className="min-w-0 sm:col-span-3">
                            <label className="block text-xs font-medium text-slate-700">
                              Fanamarihana
                            </label>
                            <input
                              type="text"
                              value={editSellerNotes}
                              onChange={(e) => setEditSellerNotes(e.target.value)}
                              className="tv-input"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingSeller(null)}
                            className="tv-btn-secondary"
                          >
                            Ajanony
                          </button>
                          <button type="submit" disabled={sellerBusy} className="tv-btn-primary">
                            Tehirizo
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
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Commission Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Kaomisiona mendrika</p>
          <p className="mt-1.5 tv-kpi-value text-slate-900">
            {formatAriary(commissionSummary.totalEligible)}
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Miandry fankatoavana</p>
          <p className="mt-1.5 tv-kpi-value text-amber-800">
            {formatAriary(commissionSummary.pendingAmount)}
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Ekena (Handoavana)</p>
          <p className="mt-1.5 tv-kpi-value text-sky-900">
            {formatAriary(commissionSummary.approvedAmount)}
          </p>
        </div>
        <div className="tv-kpi-card">
          <p className="tv-kpi-label">Efa voaloa</p>
          <p className="mt-1.5 tv-kpi-value text-emerald-800">
            {formatAriary(commissionSummary.paidAmount)}
          </p>
        </div>
      </div>

      {/* Commission Configuration Panel */}
      <form onSubmit={handleSaveCommissionConfig} className="tv-card space-y-4">
        <div className="flex items-start gap-2.5 min-w-0">
          <Settings2 className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h3 className="tv-card-title">Fandrindrana ny sandan’ny kaomisiona</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Safidio ny fomba kajy kaomisiona ho an’ny mpivarotra. Raha mbola 0 ny sanda dia aoka hofaritana eto alohan’ny hankatoavana mpanjifa vaovao.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="min-w-0">
            <label htmlFor="cfg-mode" className="block text-xs font-medium text-slate-700">
              Karazana kajy
            </label>
            <select
              id="cfg-mode"
              value={cfgMode}
              onChange={(e) => setCfgMode(e.target.value as CommissionMode)}
              className="tv-select"
            >
              <option value="fixed">Vola raikitra isaky ny fividianana (Ar)</option>
              <option value="percent">Isan-jato amin’ny vidy fividianana (%)</option>
            </select>
          </div>

          {cfgMode === 'fixed' ? (
            <div className="min-w-0">
              <label htmlFor="cfg-fixed" className="block text-xs font-medium text-slate-700">
                Kaomisiona raikitra (Ar)
              </label>
              <input
                id="cfg-fixed"
                type="number"
                min={0}
                step={100}
                value={cfgFixedAmount}
                onChange={(e) => setCfgFixedAmount(e.target.value)}
                className="tv-input"
              />
            </div>
          ) : (
            <div className="min-w-0">
              <label htmlFor="cfg-pct" className="block text-xs font-medium text-slate-700">
                Isan-jato (%)
              </label>
              <input
                id="cfg-pct"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={cfgPercentage}
                onChange={(e) => setCfgPercentage(e.target.value)}
                className="tv-input"
              />
            </div>
          )}

          <div className="min-w-0">
            <label htmlFor="cfg-purchase" className="block text-xs font-medium text-slate-700">
              Vidin’ny fampiharana fototra (Ar, raha tsy voafaritra)
            </label>
            <input
              id="cfg-purchase"
              type="number"
              min={0}
              step={500}
              value={cfgDefaultPurchase}
              onChange={(e) => setCfgDefaultPurchase(e.target.value)}
              className="tv-input"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={cfgBusy} className="tv-btn-primary w-full sm:w-auto">
            <span>{cfgBusy ? 'Mitahiry...' : 'Tehirizo ny fitsipiky ny kaomisiona'}</span>
          </button>
        </div>
      </form>

      {/* Commission Records List & CSV Report Export */}
      <div className="tv-card space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Wallet className="h-4 w-4 text-teal-700 shrink-0" />
            <h3 className="tv-card-title">Fanaraha-maso sy fandoavana kaomisiona</h3>
          </div>
          <button
            type="button"
            onClick={handleExportCommissionsCsv}
            className="tv-btn-secondary w-full sm:w-auto"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Alaivo ny tatitra kaomisiona (.csv)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <input
            type="search"
            value={commSearch}
            onChange={(e) => setCommSearch(e.target.value)}
            placeholder="Hitady mpivarotra, kaody, na mpanjifa..."
            aria-label="Hitady kaomisiona"
            className="tv-input mt-0"
          />

          <select
            aria-label="Sivana araka ny mpivarotra"
            value={commSellerFilter}
            onChange={(e) => setCommSellerFilter(e.target.value)}
            className="tv-select mt-0"
          >
            <option value="all">Mpivarotra rehetra</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.code})
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1 rounded-lg border border-slate-300 bg-slate-100 p-1 min-w-0">
            {(
              [
                ['all', 'Rehetra'],
                ['pending', 'Miandry'],
                ['approved', 'Ekena'],
                ['paid', 'Voaloa'],
                ['cancelled', 'Nofoanana'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCommFilter(k)}
                className={`min-h-[34px] flex-1 min-w-fit rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  commFilter === k
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'bg-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredCommissions.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            Tsy misy kaomisiona voarakitra amin’ity sivana ity. Ny kaomisiona dia miforona ho azy rehefa voamarina ny fividianana sy ankatoavina ny mpanjifa nentin’ny mpivarotra.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredCommissions.map((comm) => {
              const isBusy = commBusyId === comm.id;
              const isEditing = editingComm?.id === comm.id;

              return (
                <div
                  key={comm.id}
                  data-testid={`commission-row-${comm.customerEmail}`}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3 min-w-0"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {comm.sellerName}{' '}
                          <span className="font-mono text-xs text-teal-800">
                            ({comm.sellerCode})
                          </span>
                        </p>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${COMMISSION_STATUS_STYLES[comm.status]}`}
                        >
                          {COMMISSION_STATUS_LABELS[comm.status]}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-900">
                          {formatAriary(comm.amount)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 break-words">
                        Mpanjifa: <span className="font-semibold">{comm.customerName}</span> (
                        <span className="font-mono break-all">{comm.customerEmail}</span>)
                      </p>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        <span>Nisoratra anarana: {formatDateShort(comm.customerRegisteredAt)}</span>
                        <span>Nankatoavina: {formatDateShort(comm.customerApprovedAt)}</span>
                        {comm.purchaseAmount > 0 && (
                          <span>Vidin’ny fividianana: {formatAriary(comm.purchaseAmount)}</span>
                        )}
                        {comm.paidAt && <span>Voaloa ny: {formatDateShort(comm.paidAt)}</span>}
                      </div>

                      {comm.notes && (
                        <p className="text-[11px] text-slate-600 break-words">
                          Fanamarihana: {comm.notes}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap gap-1.5 shrink-0">
                      {comm.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCommissionTransition(comm.id, 'approved')}
                          className="tv-btn-primary min-h-[38px] px-3 text-xs"
                        >
                          <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>Ekeo</span>
                        </button>
                      )}
                      {comm.status === 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleCommissionTransition(comm.id, 'paid')}
                          className="tv-btn-primary min-h-[38px] px-3 text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Marika ho voaloa</span>
                        </button>
                      )}
                      {(comm.status === 'pending' || comm.status === 'approved') && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (isEditing) {
                                setEditingComm(null);
                              } else {
                                setEditingComm(comm);
                                setEditCommAmount(String(comm.amount));
                                setEditCommNotes(comm.notes || '');
                                setEditCommTrigger((n) => n + 1);
                              }
                            }}
                            className="tv-btn-secondary min-h-[38px] px-3 text-xs"
                          >
                            <Edit3 className="h-3.5 w-3.5 shrink-0" />
                            <span>{isEditing ? 'Akatony' : 'Ovay'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCommissionTransition(comm.id, 'cancelled')}
                            className="tv-btn-danger min-h-[38px] px-3 text-xs"
                          >
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>Fonafo</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      ref={editCommFormRef}
                      onSubmit={handleSaveCommissionEdit}
                      className="border-t border-slate-200 pt-3 space-y-3 bg-slate-50/70 rounded-lg p-3"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            Sanda kaomisiona (Ar)
                          </label>
                          <input
                            type="number"
                            min={0}
                            required
                            value={editCommAmount}
                            onChange={(e) => setEditCommAmount(e.target.value)}
                            className="tv-input"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-xs font-medium text-slate-700">
                            Fanamarihana (ohatra: MVola / laharana fandoavana)
                          </label>
                          <input
                            type="text"
                            value={editCommNotes}
                            onChange={(e) => setEditCommNotes(e.target.value)}
                            className="tv-input"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingComm(null)}
                          className="tv-btn-secondary"
                        >
                          Ajanony
                        </button>
                        <button type="submit" disabled={isBusy} className="tv-btn-primary">
                          Tehirizo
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

      {/* Commission & Seller Audit History */}
      <div className="tv-card space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-teal-700 shrink-0" />
          <h3 className="tv-card-title">Tantaran’ny mpivarotra sy kaomisiona</h3>
        </div>
        {sellerCommissionLogs.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            Mbola tsy misy tantara voarakitra momba ny mpivarotra na kaomisiona.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {sellerCommissionLogs.slice(0, 40).map((log) => (
              <div
                key={log.id}
                className="py-2 flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between text-xs"
              >
                <p className="font-medium text-slate-800 break-words">{log.summaryMg}</p>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {formatDateShort(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
