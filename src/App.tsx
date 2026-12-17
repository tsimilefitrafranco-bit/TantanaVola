import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  Home,
  Lock,
  LogOut,
  Menu,
  PiggyBank,
  Plus,
  Settings,
  ShieldCheck,
  Target,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Account,
  AccountTransfer,
  AppSection,
  AuthenticatedUser,
  CustomerConfig,
  DebtRecord,
  ExpenseRecord,
  IncomeRecord,
  LedgerData,
  NotificationSettings,
  OtherReceivableRecord,
  OverviewPeriod,
  ReceivableRecord,
  RepaymentRecord,
  SavingsGoal,
  SavingsTransaction,
  SyncOperation,
  SyncStatusState,
  UserProfile,
} from './types/finance';
import {
  calculateDashboardSummary,
  computeNextDueDate,
  computeReminders,
  evaluateThreeMonthPlan,
  generateFinancialAdvice,
  resolveDebtStatus,
  resolveExpenseStatus,
  roundMoney,
} from './lib/finance';
import { todayIsoDate } from './lib/malagasy';
import {
  checkPinRateLimit,
  generateSalt,
  generateUuid,
  hashPin,
  nextRateLimitState,
  verifyPinHash,
} from './lib/security';
import { createEmptyLedger, stripLegacyDemoRecords } from './lib/seed';
import { migrateOrdinaryReceivablesToExpenses } from './lib/legacyMigration';
import {
  mapOtherReceivableSourceToIncomeSource,
  resolveOtherReceivableStatus,
} from './lib/receivablesHelpers';
import {
  clearOfflineAuthSession,
  enqueueSyncOperations,
  getCustomerConfig,
  loadCustomerLedger,
  loadOfflineAuthSession,
  loadSyncQueue,
  saveCustomerConfig,
  saveCustomerLedger,
  saveOfflineAuthSession,
  saveSyncQueue,
} from './lib/storage';
import {
  buildSyncOp,
  markConfirmedOperations,
  markFailedOperations,
  mergeLedgers,
} from './lib/syncEngine';
import {
  pingCentralSync,
  pullCentralLedger,
  pushSyncBatchToServer,
} from './lib/gasClient';
import {
  fetchBootstrapStatus,
  fetchCurrentSession,
  logoutSession,
} from './lib/authClient';
import { useOnlineStatus } from './hooks/usePWA';
import { DashboardView } from './components/DashboardView';
import { IncomeAccountsView } from './components/IncomeAccountsView';
import { ReceivablesView } from './components/ReceivablesView';
import { ExpensesDebtsView } from './components/ExpensesDebtsView';
import { SavingsView } from './components/SavingsView';
import { ThreeMonthPlanView } from './components/ThreeMonthPlanView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { AdminView } from './components/AdminView';
import { AuthGate } from './components/AuthGate';
import { LandingPage } from './components/LandingPage';
import { ForcedPasswordChangeGate } from './components/ForcedPasswordChangeGate';
import { PinGate } from './components/PinGate';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAUpdateBanner,
  SyncStatusBadge,
} from './components/PWAControls';

type UnauthenticatedView = 'landing' | 'login' | 'register';

function readUnauthenticatedViewFromUrl(): UnauthenticatedView {
  if (typeof window === 'undefined') return 'landing';
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'login') return 'login';
  if (view === 'register') return 'register';
  return 'landing';
}

const NAV_ITEMS: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Fandraisana', icon: Home },
  { id: 'income', label: 'Vola ananana', icon: Wallet },
  { id: 'receivables', label: 'Vola horaisina', icon: Users },
  { id: 'expenses', label: 'Vola haloavana', icon: ArrowUpRight },
  { id: 'savings', label: 'Tahiry', icon: PiggyBank },
  { id: 'plan', label: 'Tanjona 3 volana', icon: Target },
  { id: 'reports', label: 'Tatitra', icon: BarChart3 },
  { id: 'settings', label: 'Fandrindrana', icon: Settings },
];

export default function App() {
  const isOnline = useOnlineStatus();
  const [booting, setBooting] = useState(true);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [initialResetToken, setInitialResetToken] = useState('');
  const [unauthView, setUnauthView] = useState<UnauthenticatedView>(
    readUnauthenticatedViewFromUrl
  );

  const navigateUnauthView = useCallback((nextView: UnauthenticatedView, replace = false) => {
    setUnauthView(nextView);
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (nextView === 'landing') {
      params.delete('view');
    } else {
      params.set('view', nextView);
    }
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    if (replace) {
      window.history.replaceState({}, '', nextUrl);
    } else {
      window.history.pushState({}, '', nextUrl);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setUnauthView(readUnauthenticatedViewFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [section, setSection] = useState<AppSection>('dashboard');
  const [quickIncomeTrigger, setQuickIncomeTrigger] = useState(0);
  const [quickExpenseTrigger, setQuickExpenseTrigger] = useState(0);
  const [period, setPeriod] = useState<OverviewPeriod>('monthly');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const navigateSection = useCallback((next: AppSection) => {
    setQuickIncomeTrigger(0);
    setQuickExpenseTrigger(0);
    setSection(next);
  }, []);

  const triggerQuickAddIncome = useCallback(() => {
    setQuickExpenseTrigger(0);
    setSection('income');
    setQuickIncomeTrigger((n) => n + 1);
  }, []);

  const triggerQuickAddExpense = useCallback(() => {
    setQuickIncomeTrigger(0);
    setSection('expenses');
    setQuickExpenseTrigger((n) => n + 1);
  }, []);

  const [activeConfig, setActiveConfig] = useState<CustomerConfig | null>(null);
  const [ledger, setLedger] = useState<LedgerData | null>(null);
  const [pendingOps, setPendingOps] = useState<SyncOperation[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showNotifPanel, setShowNotifPanel] = useState(false);

  const authUserRef = useRef<AuthenticatedUser | null>(null);
  const ledgerRef = useRef<LedgerData | null>(null);
  const pendingOpsRef = useRef<SyncOperation[]>([]);
  const syncInFlightRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    ledgerRef.current = ledger;
  }, [ledger]);

  useEffect(() => {
    pendingOpsRef.current = pendingOps;
  }, [pendingOps]);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const activateAuthenticatedUser = useCallback(async (user: AuthenticatedUser) => {
    const nowIso = new Date().toISOString();
    await saveOfflineAuthSession(user);

    const existing = await getCustomerConfig(user.id);
    const mergedCfg: CustomerConfig = existing
      ? {
          ...existing,
          customerName: user.fullName,
          mode: user.hasCentralSync ? 'cloud' : 'local',
          backendVersion: '2.0.0-central',
          updatedAt: nowIso,
        }
      : {
          customerId: user.id,
          customerName: user.fullName,
          mode: user.hasCentralSync ? 'cloud' : 'local',
          backendVersion: '2.0.0-central',
          pinEnabled: false,
          failedAttempts: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
    await saveCustomerConfig(mergedCfg);

    let loadedLedger = await loadCustomerLedger(user.id);
    if (!loadedLedger) {
      loadedLedger = createEmptyLedger(user.fullName);
      await saveCustomerLedger(user.id, loadedLedger);
    }

    const ops = await loadSyncQueue(user.id);
    authUserRef.current = user;
    ledgerRef.current = loadedLedger;
    pendingOpsRef.current = ops;
    setAuthUser(user);
    setActiveConfig(mergedCfg);
    setLedger(loadedLedger);
    setPendingOps(ops);
    setSyncError(null);
    setSessionNotice(null);
    setUnauthView('landing');
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('view')) {
        params.delete('view');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }
    setSection('dashboard');
    setUnlocked(!mergedCfg.pinEnabled);

    const canSyncOnline =
      (typeof navigator === 'undefined' || navigator.onLine) &&
      user.hasCentralSync &&
      !user.mustChangePassword;

    if (canSyncOnline) {
      const pullRes = await pullCentralLedger();
      if (pullRes.ok) {
        if (pullRes.data?.ledger) {
          const reconciled = mergeLedgers(pullRes.data.ledger, loadedLedger, ops);
          await saveCustomerLedger(user.id, reconciled);
          ledgerRef.current = reconciled;
          setLedger(reconciled);
        } else {
          const hasLocalRecords =
            loadedLedger.accounts.length > 1 ||
            loadedLedger.incomes.length > 0 ||
            loadedLedger.expenses.length > 0 ||
            loadedLedger.receivables.length > 0 ||
            (loadedLedger.otherReceivables?.length ?? 0) > 0 ||
            loadedLedger.debts.length > 0 ||
            loadedLedger.repayments.length > 0 ||
            loadedLedger.savingsGoals.length > 0 ||
            loadedLedger.savingsTransactions.length > 0 ||
            loadedLedger.transfers.length > 0 ||
            ops.length > 0;
          if (hasLocalRecords) {
            const pushRes = await pushSyncBatchToServer(ops, loadedLedger);
            if (pushRes.ok) {
              const confirmed = [
                ...(pushRes.data?.appliedOpIds ?? []),
                ...(pushRes.data?.skippedOpIds ?? []),
              ];
              const remaining = markConfirmedOperations(ops, confirmed);
              await saveSyncQueue(user.id, remaining);
              pendingOpsRef.current = remaining;
              setPendingOps(remaining);
            }
          }
        }
      }
    }
  }, []);

  const terminateSession = useCallback(async (notice?: string) => {
    await clearOfflineAuthSession();
    authUserRef.current = null;
    ledgerRef.current = null;
    pendingOpsRef.current = [];
    setAuthUser(null);
    setActiveConfig(null);
    setLedger(null);
    setPendingOps([]);
    setUnlocked(false);
    setSyncError(null);
    setMobileDrawerOpen(false);
    setShowNotifPanel(false);
    setSection('dashboard');
    setSessionNotice(notice ?? null);
  }, []);

  const revalidateOnlineSession = useCallback(async (): Promise<{
    ok: boolean;
    offline?: boolean;
  }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: true, offline: true };
    }
    const res = await fetchCurrentSession();
    if (res.statusCode === 0) {
      return { ok: true, offline: true };
    }
    if (res.statusCode === 401 || res.statusCode === 403 || !res.ok || !res.data?.user) {
      await terminateSession(
        res.messageMg || 'Tapitra na nesorina ny fahazoan-dalana amin’ny kaontinao.'
      );
      return { ok: false };
    }
    const freshUser = res.data.user;
    if (freshUser.status !== 'active') {
      await terminateSession('Voasakana na miandry fankatoavana ity kaonty ity.');
      return { ok: false };
    }
    await saveOfflineAuthSession(freshUser);
    authUserRef.current = freshUser;
    setAuthUser(freshUser);
    setActiveConfig((prev) =>
      prev && prev.customerId === freshUser.id
        ? {
            ...prev,
            customerName: freshUser.fullName,
            mode: freshUser.hasCentralSync ? 'cloud' : 'local',
          }
        : prev
    );
    return { ok: true };
  }, [terminateSession]);

  const bootstrap = useCallback(async () => {
    setBooting(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const tokenParam = params.get('resetToken') || '';
      if (tokenParam) {
        setInitialResetToken(tokenParam);
        params.delete('resetToken');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }

      const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (browserOnline) {
        const [statusRes, sessionRes] = await Promise.all([
          fetchBootstrapStatus(),
          fetchCurrentSession(),
        ]);
        if (statusRes.ok && statusRes.data) {
          setNeedsAdminSetup(Boolean(statusRes.data.needsAdminSetup));
        }

        if (sessionRes.ok && sessionRes.data?.user && sessionRes.data.user.status === 'active') {
          await activateAuthenticatedUser(sessionRes.data.user);
          return;
        }

        if (sessionRes.statusCode !== 0) {
          const configErrNotice = statusRes.data?.envAdminConfigError
            ? 'Fanamarihana: Tsy ara-dalàna ny ADMIN_EMAIL na ADMIN_PASSWORD ao amin’ny lohamilina (ilaina mailaka marina sy teny miafina 8+ tarehin-tsoratra).'
            : undefined;
          await terminateSession(
            sessionRes.statusCode === 403
              ? sessionRes.messageMg || 'Voasakana na miandry fankatoavana ity kaonty ity.'
              : sessionRes.statusCode >= 500 ||
                  sessionRes.statusCode === 404 ||
                  sessionRes.errorCode === 'INVALID_API_RESPONSE'
              ? sessionRes.detail
                ? `Tsy afaka nanamarina ny kaonty tamin’ny lohamilina (${sessionRes.detail}).`
                : 'Tsy afaka nanamarina ny kaonty tamin’ny lohamilina. Hamarino ny fiasan’ny lohamilina.'
              : configErrNotice
          );
          return;
        }
        // True network unreachable (statusCode === 0) falls through to offline verification
      }

      const offlineSession = await loadOfflineAuthSession();
      if (offlineSession && offlineSession.user.status === 'active') {
        await activateAuthenticatedUser(offlineSession.user);
      } else {
        await terminateSession();
      }
    } catch {
      await terminateSession();
    } finally {
      setBooting(false);
    }
  }, [activateAuthenticatedUser, terminateSession]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!authUser || !isOnline) return;
    void revalidateOnlineSession();
  }, [isOnline, authUser?.id, revalidateOnlineSession]);

  useEffect(() => {
    if (!authUser) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void revalidateOnlineSession();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authUser, revalidateOnlineSession]);

  const summary = useMemo(() => {
    if (!ledger) return null;
    return calculateDashboardSummary(ledger, period);
  }, [ledger, period]);

  const reminders = useMemo(() => {
    if (!ledger) return [];
    return computeReminders(ledger);
  }, [ledger]);

  const advice = useMemo(() => {
    if (!ledger || !summary) return [];
    return generateFinancialAdvice(ledger, summary);
  }, [ledger, summary]);

  const unreadRemindersCount = useMemo(
    () => reminders.filter((r) => !r.read).length,
    [reminders]
  );

  const syncStatus: SyncStatusState = useMemo(() => {
    if (!isOnline) return 'offline';
    if (isSyncing) return 'syncing';
    if (activeConfig?.mode === 'cloud') {
      if (pendingOps.length > 0 && syncError) return 'error';
      if (pendingOps.length > 0) return 'pending';
      return 'synced';
    }
    return 'online_local';
  }, [isOnline, isSyncing, activeConfig?.mode, pendingOps.length, syncError]);

  // Persist mutation immediately to IndexedDB & enqueue all affected sync ops
  const commitLedgerMutation = useCallback(
    async (
      updater: (prev: LedgerData) => LedgerData,
      opsOrBuilder?: SyncOperation[] | ((next: LedgerData) => SyncOperation[])
    ) => {
      if (!activeConfig || !ledgerRef.current) return;
      const nowIso = new Date().toISOString();
      const next: LedgerData = {
        ...updater(ledgerRef.current),
        lastUpdatedAt: nowIso,
      };
      ledgerRef.current = next;
      setLedger(next);
      await saveCustomerLedger(activeConfig.customerId, next);

      const ops =
        typeof opsOrBuilder === 'function' ? opsOrBuilder(next) : opsOrBuilder ?? [];
      if (ops.length > 0) {
        const nextQueue = await enqueueSyncOperations(activeConfig.customerId, ops);
        pendingOpsRef.current = nextQueue;
        setPendingOps(nextQueue);
        setSyncError(null);
      }
    },
    [activeConfig]
  );

  // Conflict-safe automatic & manual sync with centralized TantanaVola storage
  const syncPendingNow = useCallback(async (): Promise<{ ok: boolean; msg: string }> => {
    const currentLedger = ledgerRef.current;
    const opsToSync = pendingOpsRef.current;
    const currentUser = authUserRef.current;
    if (!activeConfig || !currentLedger || !currentUser) {
      return { ok: false, msg: 'Tsy mbola voamarina ny kaonty.' };
    }
    if (!currentUser.hasCentralSync || activeConfig.mode !== 'cloud') {
      return { ok: true, msg: 'Miasa amin’ny tahiry eto an-toerana ity kaonty ity.' };
    }
    if (currentUser.mustChangePassword) {
      return {
        ok: false,
        msg: 'Mila manova ny teny miafina vonjimaika aloha ianao vao afaka mampifanaraka angona.',
      };
    }
    if (!isOnline) {
      return {
        ok: false,
        msg: 'Tsy misy aterineto — Voatahiry eto an-toerana aloha ny fanovana.',
      };
    }

    const sessionCheck = await revalidateOnlineSession();
    if (!sessionCheck.ok) {
      return {
        ok: false,
        msg: 'Tapitra na voasakana ny fahazoan-dalana amin’ny kaontinao.',
      };
    }
    if (sessionCheck.offline) {
      return {
        ok: false,
        msg: 'Tsy misy aterineto — Voatahiry eto an-toerana aloha ny fanovana.',
      };
    }

    if (syncInFlightRef.current) {
      return { ok: true, msg: 'Efa eo am-pampifanarahana...' };
    }

    syncInFlightRef.current = true;
    setIsSyncing(true);
    setSyncError(null);

    try {
      const res = await pushSyncBatchToServer(opsToSync, currentLedger);

      if (res.passwordChangeRequired) {
        const nextUser = { ...currentUser, mustChangePassword: true };
        authUserRef.current = nextUser;
        setAuthUser(nextUser);
        return {
          ok: false,
          msg: res.messageMg || 'Mila manova ny teny miafina vonjimaika aloha.',
        };
      }

      if (res.authRevoked) {
        await terminateSession(
          res.messageMg || 'Tapitra na voasakana ny fahazoan-dalana amin’ny kaontinao.'
        );
        return {
          ok: false,
          msg: res.messageMg || 'Tapitra na voasakana ny fahazoan-dalana.',
        };
      }

      if (!res.ok) {
        const errMsg =
          res.messageMg || 'Tsy nahomby ny fampifanarahana tamin’ny lohamilina TantanaVola.';
        // NEVER delete local transactions or pending ops on server error
        const failedQueue = markFailedOperations(pendingOpsRef.current, errMsg);
        await saveSyncQueue(activeConfig.customerId, failedQueue);
        pendingOpsRef.current = failedQueue;
        setPendingOps(failedQueue);
        setSyncError(errMsg);
        return { ok: false, msg: errMsg };
      }

      const confirmedIds = [
        ...(res.data?.appliedOpIds ?? []),
        ...(res.data?.skippedOpIds ?? []),
      ];
      // Only remove ops explicitly confirmed by the server
      const remaining = markConfirmedOperations(pendingOpsRef.current, confirmedIds);
      await saveSyncQueue(activeConfig.customerId, remaining);
      pendingOpsRef.current = remaining;
      setPendingOps(remaining);

      if (res.data?.mergedLedger && ledgerRef.current) {
        const reconciled = mergeLedgers(
          res.data.mergedLedger,
          ledgerRef.current,
          remaining
        );
        ledgerRef.current = reconciled;
        setLedger(reconciled);
        await saveCustomerLedger(activeConfig.customerId, reconciled);
      }

      const nowIso = new Date().toISOString();
      const updatedCfg: CustomerConfig = {
        ...activeConfig,
        lastSyncedAt: nowIso,
        updatedAt: nowIso,
      };
      await saveCustomerConfig(updatedCfg);
      setActiveConfig(updatedCfg);
      setSyncError(null);

      return {
        ok: true,
        msg: 'Tafiditra sy nifandrindra tsara tao amin’ny TantanaVola ny angona rehetra.',
      };
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, [activeConfig, isOnline, revalidateOnlineSession, terminateSession]);

  useEffect(() => {
    if (
      isOnline &&
      authUser?.hasCentralSync &&
      !authUser?.mustChangePassword &&
      unlocked &&
      activeConfig?.mode === 'cloud' &&
      pendingOps.length > 0 &&
      !syncInFlightRef.current
    ) {
      const maxAttempts = pendingOps.reduce((m, op) => Math.max(m, op.attempts), 0);
      const delayMs =
        maxAttempts === 0 ? 150 : Math.min(60000, 5000 * Math.pow(2, maxAttempts - 1));
      const timer = setTimeout(() => {
        void syncPendingNow();
      }, delayMs);
      return () => clearTimeout(timer);
    }
  }, [
    isOnline,
    authUser?.hasCentralSync,
    authUser?.mustChangePassword,
    unlocked,
    activeConfig,
    pendingOps,
    syncPendingNow,
  ]);

  // Secondary device PIN unlock handler
  const handleUnlock = async (
    pin: string
  ): Promise<{ ok: boolean; errorMg?: string }> => {
    if (!activeConfig) return { ok: false, errorMg: 'Tsy hita ny kaonty.' };
    const rl = checkPinRateLimit(activeConfig.failedAttempts, activeConfig.lockedUntil);
    if (!rl.allowed) {
      return {
        ok: false,
        errorMg: `Voahidy vetivety (${rl.lockedSecondsRemaining} segondra sisa).`,
      };
    }

    if (activeConfig.pinHash && activeConfig.pinSalt) {
      const valid = await verifyPinHash(pin, activeConfig.pinSalt, activeConfig.pinHash);
      if (!valid) {
        const nextRl = nextRateLimitState(
          activeConfig.failedAttempts,
          activeConfig.lockedUntil
        );
        const updatedCfg = { ...activeConfig, ...nextRl };
        await saveCustomerConfig(updatedCfg);
        setActiveConfig(updatedCfg);
        return { ok: false, errorMg: 'Diso ny teny miafina nampidirinao.' };
      }

      const resetCfg: CustomerConfig = {
        ...activeConfig,
        failedAttempts: 0,
        lockedUntil: undefined,
      };
      await saveCustomerConfig(resetCfg);
      setActiveConfig(resetCfg);
      setUnlocked(true);
      return { ok: true };
    }

    setUnlocked(true);
    return { ok: true };
  };

  // Account & Income Handlers
  const handleSaveAccount = (acc: Account) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.accounts.some((a) => a.id === acc.id);
        return {
          ...prev,
          accounts: exists
            ? prev.accounts.map((a) => (a.id === acc.id ? acc : a))
            : [...prev.accounts, acc],
        };
      },
      [buildSyncOp('accounts', 'upsert', acc.id, acc)]
    );
    showToast('Voatahiry ny kaonty.');
  };

  const handleDeleteAccount = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        accounts: prev.accounts.filter((a) => a.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`accounts:${id}`]: nowIso },
      }),
      [buildSyncOp('accounts', 'delete', id)]
    );
    showToast('Voafafa ny kaonty.');
  };

  const handleSaveIncome = (inc: IncomeRecord) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.incomes.some((i) => i.id === inc.id);
        return {
          ...prev,
          incomes: exists
            ? prev.incomes.map((i) => (i.id === inc.id ? inc : i))
            : [inc, ...prev.incomes],
        };
      },
      [buildSyncOp('incomes', 'upsert', inc.id, inc)]
    );
    showToast('Voatahiry ny vola miditra.');
  };

  const handleDeleteIncome = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        incomes: prev.incomes.filter((i) => i.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`incomes:${id}`]: nowIso },
      }),
      [buildSyncOp('incomes', 'delete', id)]
    );
    showToast('Voafafa ny vola miditra.');
  };

  const handleSaveTransfer = (tr: AccountTransfer) => {
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        transfers: [tr, ...prev.transfers],
      }),
      [buildSyncOp('transfers', 'upsert', tr.id, tr)]
    );
    showToast('Vita ny famindrana anaty kaonty.');
  };

  // Receivables Handlers
  const handleSaveReceivable = (rec: ReceivableRecord) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.receivables.some((r) => r.id === rec.id);
        return {
          ...prev,
          receivables: exists
            ? prev.receivables.map((r) => (r.id === rec.id ? rec : r))
            : [rec, ...prev.receivables],
        };
      },
      [buildSyncOp('receivables', 'upsert', rec.id, rec)]
    );
    showToast('Voatahiry ny vola horaisina.');
  };

  const handleDeleteReceivable = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        receivables: prev.receivables.filter((r) => r.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`receivables:${id}`]: nowIso },
      }),
      [buildSyncOp('receivables', 'delete', id)]
    );
    showToast('Voafafa ny firaketana.');
  };

  const handleRecordReceivableRepayment = (
    receivableId: string,
    amount: number,
    date: string,
    accountId: string,
    creditAsIncome: boolean,
    notes?: string
  ) => {
    const repId = generateUuid();
    const linkedIncomeId = creditAsIncome ? generateUuid() : null;
    const nowIso = new Date().toISOString();
    const repayment: RepaymentRecord = {
      id: repId,
      targetType: 'receivable',
      targetId: receivableId,
      amount,
      date,
      accountId,
      notes,
      createdAt: nowIso,
    };

    commitLedgerMutation(
      (prev) => {
        const target = prev.receivables.find((r) => r.id === receivableId);
        if (!target) return prev;
        const nextRepaid = Math.min(
          target.originalAmount,
          roundMoney(target.repaidAmount + amount)
        );
        const updatedRec: ReceivableRecord = {
          ...target,
          repaidAmount: nextRepaid,
          status: resolveDebtStatus(target.originalAmount, nextRepaid, target.expectedDate),
          updatedAt: nowIso,
        };
        const nextIncomes = linkedIncomeId
          ? [
              {
                id: linkedIncomeId,
                title: `Famerenana avy amin’i ${target.debtorName}`,
                source: 'from_person' as const,
                amount,
                status: 'received' as const,
                date,
                accountId,
                notes: notes || target.reason,
                linkedRepaymentId: repId,
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              ...prev.incomes,
            ]
          : prev.incomes;
        return {
          ...prev,
          receivables: prev.receivables.map((r) =>
            r.id === receivableId ? updatedRec : r
          ),
          repayments: [repayment, ...prev.repayments],
          incomes: nextIncomes,
        };
      },
      (next) => {
        const ops: SyncOperation[] = [
          buildSyncOp('repayments', 'upsert', repId, repayment),
        ];
        const updatedRec = next.receivables.find((r) => r.id === receivableId);
        if (updatedRec) {
          ops.push(buildSyncOp('receivables', 'upsert', updatedRec.id, updatedRec));
        }
        if (linkedIncomeId) {
          const linkedInc = next.incomes.find((i) => i.id === linkedIncomeId);
          if (linkedInc) {
            ops.push(buildSyncOp('incomes', 'upsert', linkedInc.id, linkedInc));
          }
        }
        return ops;
      }
    );
    showToast('Voarakitra ny famerenana vola.');
  };

  const handleSaveOtherReceivable = (item: OtherReceivableRecord) => {
    commitLedgerMutation(
      (prev) => {
        const list = prev.otherReceivables ?? [];
        const exists = list.some((o) => o.id === item.id);
        return {
          ...prev,
          otherReceivables: exists
            ? list.map((o) => (o.id === item.id ? item : o))
            : [item, ...list],
        };
      },
      [buildSyncOp('otherReceivables', 'upsert', item.id, item)]
    );
    showToast('Voatahiry ny vola raisina tsotra.');
  };

  const handleDeleteOtherReceivable = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        otherReceivables: (prev.otherReceivables ?? []).filter((o) => o.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`otherReceivables:${id}`]: nowIso },
      }),
      [buildSyncOp('otherReceivables', 'delete', id)]
    );
    showToast('Voafafa ny firaketana.');
  };

  const handleRecordOtherReceivableReceipt = (
    otherReceivableId: string,
    amount: number,
    date: string,
    accountId: string,
    creditAsIncome: boolean,
    notes?: string
  ) => {
    const repId = generateUuid();
    const linkedIncomeId = creditAsIncome ? generateUuid() : null;
    const nowIso = new Date().toISOString();
    const repayment: RepaymentRecord = {
      id: repId,
      targetType: 'other_receivable',
      targetId: otherReceivableId,
      amount,
      date,
      accountId,
      notes,
      createdAt: nowIso,
    };

    commitLedgerMutation(
      (prev) => {
        const list = prev.otherReceivables ?? [];
        const target = list.find((o) => o.id === otherReceivableId);
        if (!target) return prev;
        const nextReceived = Math.min(
          target.expectedAmount,
          roundMoney(target.receivedAmount + amount)
        );
        const updatedItem: OtherReceivableRecord = {
          ...target,
          receivedAmount: nextReceived,
          status: resolveOtherReceivableStatus(
            target.expectedAmount,
            nextReceived,
            target.expectedDate
          ),
          updatedAt: nowIso,
        };
        const nextIncomes = linkedIncomeId
          ? [
              {
                id: linkedIncomeId,
                title: `${target.title} (${target.payer})`,
                source: mapOtherReceivableSourceToIncomeSource(target.source),
                amount,
                status: 'received' as const,
                date,
                accountId,
                notes: notes || target.notes,
                linkedRepaymentId: repId,
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              ...prev.incomes,
            ]
          : prev.incomes;
        return {
          ...prev,
          otherReceivables: list.map((o) =>
            o.id === otherReceivableId ? updatedItem : o
          ),
          repayments: [repayment, ...prev.repayments],
          incomes: nextIncomes,
        };
      },
      (next) => {
        const ops: SyncOperation[] = [
          buildSyncOp('repayments', 'upsert', repId, repayment),
        ];
        const updatedItem = (next.otherReceivables ?? []).find(
          (o) => o.id === otherReceivableId
        );
        if (updatedItem) {
          ops.push(buildSyncOp('otherReceivables', 'upsert', updatedItem.id, updatedItem));
        }
        if (linkedIncomeId) {
          const linkedInc = next.incomes.find((i) => i.id === linkedIncomeId);
          if (linkedInc) {
            ops.push(buildSyncOp('incomes', 'upsert', linkedInc.id, linkedInc));
          }
        }
        return ops;
      }
    );
    showToast('Voarakitra ny fandraisana vola.');
  };

  // Expenses & Debts Handlers
  const handleSaveExpense = (exp: ExpenseRecord) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.expenses.some((e) => e.id === exp.id);
        return {
          ...prev,
          expenses: exists
            ? prev.expenses.map((e) => (e.id === exp.id ? exp : e))
            : [exp, ...prev.expenses],
        };
      },
      [buildSyncOp('expenses', 'upsert', exp.id, exp)]
    );
    showToast('Voatahiry ny fandaniana.');
  };

  const handlePayExpense = (
    exp: ExpenseRecord,
    payAmount: number,
    payDate: string,
    accountId: string
  ) => {
    const nowIso = new Date().toISOString();
    const nextRecurringId = generateUuid();
    let createdRecurringId: string | null = null;

    commitLedgerMutation(
      (prev) => {
        const nextPaid = roundMoney(exp.actualPaidAmount + payAmount);
        const nextStatus = resolveExpenseStatus(exp.plannedAmount, nextPaid, exp.dueDate);
        const updatedExp: ExpenseRecord = {
          ...exp,
          actualPaidAmount: nextPaid,
          paymentDate: payDate,
          accountId,
          status: nextStatus,
          updatedAt: nowIso,
        };

        let nextExpenses = prev.expenses.map((e) => (e.id === exp.id ? updatedExp : e));

        // If recurring expense just completed, schedule the next planned occurrence automatically
        if (nextStatus === 'paid' && exp.frequency !== 'once') {
          const nextDue = computeNextDueDate(exp);
          if (nextDue) {
            createdRecurringId = nextRecurringId;
            nextExpenses = [
              {
                ...exp,
                id: nextRecurringId,
                actualPaidAmount: 0,
                paymentDate: undefined,
                dueDate: nextDue,
                status: 'planned',
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              ...nextExpenses,
            ];
          }
        }
        return { ...prev, expenses: nextExpenses };
      },
      (next) => {
        const ops: SyncOperation[] = [];
        const updatedExp = next.expenses.find((e) => e.id === exp.id);
        if (updatedExp) {
          ops.push(buildSyncOp('expenses', 'upsert', updatedExp.id, updatedExp));
        }
        if (createdRecurringId) {
          const recExp = next.expenses.find((e) => e.id === createdRecurringId);
          if (recExp) {
            ops.push(buildSyncOp('expenses', 'upsert', recExp.id, recExp));
          }
        }
        return ops;
      }
    );
    showToast('Voarakitra ny fandoavana.');
  };

  const handleDeleteExpense = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`expenses:${id}`]: nowIso },
      }),
      [buildSyncOp('expenses', 'delete', id)]
    );
    showToast('Voafafa ny fandaniana.');
  };

  const handleSaveDebt = (debt: DebtRecord) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.debts.some((d) => d.id === debt.id);
        return {
          ...prev,
          debts: exists
            ? prev.debts.map((d) => (d.id === debt.id ? debt : d))
            : [debt, ...prev.debts],
        };
      },
      [buildSyncOp('debts', 'upsert', debt.id, debt)]
    );
    showToast('Voatahiry ny trosa.');
  };

  const handleDeleteDebt = (id: string) => {
    const nowIso = new Date().toISOString();
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        debts: prev.debts.filter((d) => d.id !== id),
        tombstones: { ...(prev.tombstones ?? {}), [`debts:${id}`]: nowIso },
      }),
      [buildSyncOp('debts', 'delete', id)]
    );
    showToast('Voafafa ny trosa.');
  };

  const handleRecordDebtRepayment = (
    debtId: string,
    amount: number,
    date: string,
    accountId: string,
    recordAsExpense: boolean,
    notes?: string
  ) => {
    const repId = generateUuid();
    const linkedExpId = recordAsExpense ? generateUuid() : null;
    const nowIso = new Date().toISOString();
    const repayment: RepaymentRecord = {
      id: repId,
      targetType: 'debt',
      targetId: debtId,
      amount,
      date,
      accountId,
      notes,
      createdAt: nowIso,
    };

    commitLedgerMutation(
      (prev) => {
        const target = prev.debts.find((d) => d.id === debtId);
        if (!target) return prev;
        const nextPaid = Math.min(
          target.originalAmount,
          roundMoney(target.paidAmount + amount)
        );
        const updatedDebt: DebtRecord = {
          ...target,
          paidAmount: nextPaid,
          status: resolveDebtStatus(target.originalAmount, nextPaid, target.dueDate),
          updatedAt: nowIso,
        };
        const nextExpenses = linkedExpId
          ? [
              {
                id: linkedExpId,
                name: `Famerenana trosa amin’i ${target.creditorName}`,
                category: 'debts_obligations' as const,
                subcategory: 'Famerenana trosa',
                plannedAmount: amount,
                actualPaidAmount: amount,
                dueDate: date,
                paymentDate: date,
                priority: 'urgent' as const,
                obligation: 'mandatory' as const,
                frequency: 'once' as const,
                status: 'paid' as const,
                accountId,
                notes: notes || target.reason,
                linkedRepaymentId: repId,
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              ...prev.expenses,
            ]
          : prev.expenses;

        return {
          ...prev,
          debts: prev.debts.map((d) => (d.id === debtId ? updatedDebt : d)),
          repayments: [repayment, ...prev.repayments],
          expenses: nextExpenses,
        };
      },
      (next) => {
        const ops: SyncOperation[] = [
          buildSyncOp('repayments', 'upsert', repId, repayment),
        ];
        const updatedDebt = next.debts.find((d) => d.id === debtId);
        if (updatedDebt) {
          ops.push(buildSyncOp('debts', 'upsert', updatedDebt.id, updatedDebt));
        }
        if (linkedExpId) {
          const linkedExp = next.expenses.find((e) => e.id === linkedExpId);
          if (linkedExp) {
            ops.push(buildSyncOp('expenses', 'upsert', linkedExp.id, linkedExp));
          }
        }
        return ops;
      }
    );
    showToast('Voarakitra ny famerenana trosa.');
  };

  // Savings Handlers
  const handleSaveGoal = (goal: SavingsGoal) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.savingsGoals.some((g) => g.id === goal.id);
        return {
          ...prev,
          savingsGoals: exists
            ? prev.savingsGoals.map((g) => (g.id === goal.id ? goal : g))
            : [goal, ...prev.savingsGoals],
        };
      },
      [buildSyncOp('savingsGoals', 'upsert', goal.id, goal)]
    );
    showToast('Voatahiry ny tanjona tahiry.');
  };

  const handleDeleteGoal = (id: string) => {
    const nowIso = new Date().toISOString();
    const removedTxIds =
      ledgerRef.current?.savingsTransactions
        .filter((t) => t.goalId === id)
        .map((t) => t.id) ?? [];
    commitLedgerMutation(
      (prev) => {
        const nextTombstones: Record<string, string> = {
          ...(prev.tombstones ?? {}),
          [`savingsGoals:${id}`]: nowIso,
        };
        for (const txId of removedTxIds) {
          nextTombstones[`savingsTransactions:${txId}`] = nowIso;
        }
        return {
          ...prev,
          savingsGoals: prev.savingsGoals.filter((g) => g.id !== id),
          savingsTransactions: prev.savingsTransactions.filter((t) => t.goalId !== id),
          tombstones: nextTombstones,
        };
      },
      [
        buildSyncOp('savingsGoals', 'delete', id),
        ...removedTxIds.map((txId) => buildSyncOp('savingsTransactions', 'delete', txId)),
      ]
    );
    showToast('Voafafa ny tanjona tahiry.');
  };

  const handleAddSavingsTx = (tx: SavingsTransaction) => {
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        savingsTransactions: [tx, ...prev.savingsTransactions],
      }),
      [buildSyncOp('savingsTransactions', 'upsert', tx.id, tx)]
    );
    showToast(
      tx.type === 'deposit'
        ? 'Voatahiry ny vola nangonina.'
        : 'Voarakitra ny fakana tahiry.'
    );
  };

  // Plan Handlers
  const handleTogglePlanItem = (itemId: string) => {
    commitLedgerMutation(
      (prev) => {
        const exists = prev.plan.completedChecklistIds.includes(itemId);
        return {
          ...prev,
          plan: {
            ...prev.plan,
            completedChecklistIds: exists
              ? prev.plan.completedChecklistIds.filter((i) => i !== itemId)
              : [...prev.plan.completedChecklistIds, itemId],
          },
        };
      },
      (next) => [buildSyncOp('plan', 'upsert', 'plan', next.plan)]
    );
  };

  const handleCaptureBaseline = () => {
    if (!summary || !ledger) return;
    const evalRes = evaluateThreeMonthPlan(ledger, summary);
    commitLedgerMutation(
      (prev) => ({
        ...prev,
        plan: {
          ...prev.plan,
          startDate: todayIsoDate(),
          baselineAvailable: summary.availableMoney,
          baselineMonthlyExpense: summary.totalExpensesPaid,
          baselineSavingsRate: evalRes.currentSavingsRate,
          baselineNonEssentialShare: evalRes.currentNonEssentialShare,
        },
      }),
      (next) => [buildSyncOp('plan', 'upsert', 'plan', next.plan)]
    );
    showToast('Voatahiry ny fototra fanombohana.');
  };

  // Settings & Customer Management
  const handleUpdateProfile = (profile: UserProfile) => {
    commitLedgerMutation(
      (prev) => ({ ...prev, profile }),
      [buildSyncOp('profile', 'upsert', 'profile', profile)]
    );
  };

  const handleUpdateNotifSettings = (notificationsSettings: NotificationSettings) => {
    commitLedgerMutation(
      (prev) => ({ ...prev, notificationsSettings }),
      [
        buildSyncOp(
          'notificationsSettings',
          'upsert',
          'notificationsSettings',
          notificationsSettings
        ),
      ]
    );
  };

  const handleSaveCustomerConfig = async (cfg: CustomerConfig) => {
    await saveCustomerConfig(cfg);
    setActiveConfig(cfg);
  };

  const handleSetPin = async (pin: string | null) => {
    if (!activeConfig) return;
    if (!pin) {
      const updated: CustomerConfig = {
        ...activeConfig,
        pinEnabled: false,
        pinHash: undefined,
        pinSalt: undefined,
        failedAttempts: 0,
        lockedUntil: undefined,
        updatedAt: new Date().toISOString(),
      };
      await handleSaveCustomerConfig(updated);
      return;
    }
    const salt = generateSalt();
    const hash = await hashPin(pin, salt);
    const updated: CustomerConfig = {
      ...activeConfig,
      pinEnabled: true,
      pinHash: hash,
      pinSalt: salt,
      failedAttempts: 0,
      lockedUntil: undefined,
      updatedAt: new Date().toISOString(),
    };
    await handleSaveCustomerConfig(updated);
  };

  const handleTestSyncPing = async () => {
    if (!authUser) return { ok: false, msg: 'Tsy mbola tafiditra ny kaonty.' };
    const res = await pingCentralSync();
    if (res.authRevoked) {
      await terminateSession(res.messageMg);
    }
    return {
      ok: res.ok,
      msg: res.ok
        ? `Mifandray tsara amin’ny lohamilina TantanaVola (dika ${res.data?.backendVersion ?? '2.0.0-central'}).`
        : res.messageMg || 'Tsy nahomby ny fifandraisana.',
    };
  };

  const handlePullFromServer = async () => {
    if (!isOnline) {
      return {
        ok: false,
        msg: 'Tsy misy aterineto — Mampiasa ny angona eto an-toerana ny fampiharana.',
      };
    }
    if (!activeConfig || !authUser) {
      return {
        ok: false,
        msg: 'Mila miditra kaonty aloha vao afaka misintona angona.',
      };
    }
    const res = await pullCentralLedger();
    if (res.authRevoked) {
      await terminateSession(res.messageMg);
      return { ok: false, msg: res.messageMg || 'Voasakana ny kaontinao.' };
    }
    if (!res.ok) {
      return { ok: false, msg: res.messageMg || 'Tsy nahomby ny fisintonana angona.' };
    }
    if (res.data?.ledger) {
      const reconciled = ledgerRef.current
        ? mergeLedgers(res.data.ledger, ledgerRef.current, pendingOpsRef.current)
        : res.data.ledger;
      await saveCustomerLedger(activeConfig.customerId, reconciled);
      ledgerRef.current = reconciled;
      setLedger(reconciled);
      return {
        ok: true,
        msg: 'Voasintona sy nampifandraisina avy any amin’ny tahiry foibe TantanaVola ny angona.',
      };
    }
    return { ok: true, msg: 'Mbola tsy misy tahirim-bola voatahiry any amin’ny lohamilina.' };
  };

  const handleLogout = async () => {
    await logoutSession();
    await terminateSession();
    navigateUnauthView('landing', true);
  };

  const handleResetEmptyData = async () => {
    if (!activeConfig) return;
    const clean = createEmptyLedger(activeConfig.customerName);
    ledgerRef.current = clean;
    pendingOpsRef.current = [];
    setPendingOps([]);
    setSyncError(null);
    setLedger(clean);
    await Promise.all([
      saveCustomerLedger(activeConfig.customerId, clean),
      saveSyncQueue(activeConfig.customerId, []),
    ]);
    showToast('Nodiovina ny kaonty.');
  };

  const handleImportBackupJson = (jsonText: string) => {
    if (!activeConfig) return { ok: false, msg: 'Tsy hita ny kaonty.' };
    try {
      const parsed = JSON.parse(jsonText) as { ledger?: Partial<LedgerData> };
      const raw = parsed.ledger;
      if (!raw || !Array.isArray(raw.accounts)) {
        return { ok: false, msg: 'Tsy ara-dalàna ity rakitra tahiry ity.' };
      }
      const base = createEmptyLedger(activeConfig.customerName);
      const normalized: LedgerData = {
        ...base,
        ...raw,
        profile: { ...base.profile, ...(raw.profile ?? {}) },
        accounts: raw.accounts.length > 0 ? raw.accounts : base.accounts,
        incomes: Array.isArray(raw.incomes) ? raw.incomes : [],
        expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
        receivables: Array.isArray(raw.receivables) ? raw.receivables : [],
        otherReceivables: Array.isArray(raw.otherReceivables) ? raw.otherReceivables : [],
        ordinaryReceivables: Array.isArray(raw.ordinaryReceivables)
          ? raw.ordinaryReceivables
          : [],
        debts: Array.isArray(raw.debts) ? raw.debts : [],
        repayments: Array.isArray(raw.repayments) ? raw.repayments : [],
        savingsGoals: Array.isArray(raw.savingsGoals) ? raw.savingsGoals : [],
        savingsTransactions: Array.isArray(raw.savingsTransactions) ? raw.savingsTransactions : [],
        transfers: Array.isArray(raw.transfers) ? raw.transfers : [],
        readNotificationIds: Array.isArray(raw.readNotificationIds) ? raw.readNotificationIds : [],
        notificationsSettings: {
          ...base.notificationsSettings,
          ...(raw.notificationsSettings ?? {}),
        },
        plan: {
          ...base.plan,
          ...(raw.plan ?? {}),
          completedChecklistIds: Array.isArray(raw.plan?.completedChecklistIds)
            ? raw.plan.completedChecklistIds
            : [],
        },
        lastUpdatedAt: new Date().toISOString(),
      };
      const { cleaned } = stripLegacyDemoRecords(normalized);
      const { migrated } = migrateOrdinaryReceivablesToExpenses(cleaned);
      ledgerRef.current = migrated;
      void saveCustomerLedger(activeConfig.customerId, migrated);
      setLedger(migrated);
      return { ok: true, msg: 'Voaverina soa aman-tsara ny tahiry avy amin’ny rakitra.' };
    } catch {
      return { ok: false, msg: 'Tsy afaka namaky ny rakitra tahiry.' };
    }
  };

  const handleMarkNotificationsRead = () => {
    if (!ledger) return;
    const allIds = reminders.map((r) => r.id);
    commitLedgerMutation((prev) => ({
      ...prev,
      readNotificationIds: Array.from(new Set([...prev.readNotificationIds, ...allIds])),
    }));
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
          <p className="text-sm font-medium text-slate-700">
            Manomana ny TantanaVola...
          </p>
        </div>
      </div>
    );
  }

  if (!authUser || authUser.status !== 'active') {
    const showAuthDirectly =
      Boolean(initialResetToken) || Boolean(sessionNotice) || unauthView !== 'landing';
    const resolvedAuthMode: 'login' | 'register' =
      unauthView === 'register' ? 'register' : 'login';

    return (
      <>
        {showAuthDirectly ? (
          <AuthGate
            isOnline={isOnline}
            needsAdminSetup={needsAdminSetup}
            initialResetToken={initialResetToken}
            initialMode={resolvedAuthMode}
            sessionNotice={sessionNotice}
            onBackToLanding={() => {
              setSessionNotice(null);
              navigateUnauthView('landing');
            }}
            onAuthenticated={async (user) => {
              await activateAuthenticatedUser(user);
            }}
            onAdminBootstrapped={async (user) => {
              setNeedsAdminSetup(false);
              await activateAuthenticatedUser(user);
            }}
          />
        ) : (
          <LandingPage
            onGoRegister={() => navigateUnauthView('register')}
            onGoLogin={() => navigateUnauthView('login')}
          />
        )}
        <OfflineIndicator />
        <PWAUpdateBanner />
      </>
    );
  }

  if (authUser.mustChangePassword) {
    return (
      <>
        <ForcedPasswordChangeGate
          user={authUser}
          onPasswordChanged={async (updatedUser) => {
            await activateAuthenticatedUser(updatedUser);
            showToast('Voaova soa aman-tsara ny teny miafinao.');
          }}
          onLogout={handleLogout}
        />
        <OfflineIndicator />
        <PWAUpdateBanner />
      </>
    );
  }

  if (!activeConfig || !ledger || !summary) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
          <p className="text-sm font-medium text-slate-700">
            Mamoaka ny tahiry manokana...
          </p>
        </div>
      </div>
    );
  }

  if (!unlocked && activeConfig.pinEnabled) {
    return (
      <PinGate
        config={activeConfig}
        onUnlock={handleUnlock}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const visibleNavItems =
    authUser.role === 'admin'
      ? [...NAV_ITEMS, { id: 'admin' as AppSection, label: 'Mpanjifa', icon: ShieldCheck }]
      : NAV_ITEMS;

  const currentNavLabel =
    visibleNavItems.find((n) => n.id === section)?.label ?? 'Fandraisana';

  return (
    <div className="min-h-screen w-full max-w-full bg-slate-50 text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white lg:fixed lg:inset-y-0">
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-6">
          <a
            href="#fandraisana"
            onClick={(e) => {
              e.preventDefault();
              navigateSection('dashboard');
            }}
            className="text-xl font-bold tracking-tight text-teal-800 whitespace-nowrap shrink-0"
          >
            TantanaVola
          </a>
        </div>

        <nav className="flex-1 space-y-1 p-4 overflow-y-auto" aria-label="Fitetezana fototra">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSection(item.id)}
                className={`flex w-full min-h-[42px] items-center gap-3 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-teal-700' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-4 space-y-2 text-xs text-slate-500">
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold text-slate-800 truncate">{authUser.fullName}</p>
            <p className="font-mono text-[11px] text-slate-500 truncate">{authUser.email}</p>
            <p className="truncate">
              {authUser.hasCentralSync
                ? 'Tahiry an-tambajotra TantanaVola'
                : 'Tahiry eto an-toerana'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Hivoaka</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen min-w-0 max-w-full">
        {/* Top Bar (3-zone contract: Title — Status/Utilities — 1 Primary Action) */}
        <header className="no-print sticky top-0 z-30 flex h-13 sm:h-14 lg:h-16 w-full max-w-full items-center justify-between gap-1.5 sm:gap-4 border-b border-slate-200 bg-white/95 px-2.5 sm:px-5 lg:px-8 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <h1 className="text-sm sm:text-base lg:text-lg font-bold tracking-tight text-slate-900 truncate">
              {currentNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2 shrink-0 max-w-full">
            <SyncStatusBadge
              status={syncStatus}
              pendingCount={pendingOps.length}
              mode={activeConfig.mode}
              onRetrySync={syncPendingNow}
            />
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifPanel((v) => !v);
                  handleMarkNotificationsRead();
                }}
                aria-label={`Fampahatsiahivana (${unreadRemindersCount} tsy mbola novakiana)`}
                className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 active:scale-[0.97]"
              >
                <Bell className="h-4 w-4" />
                {unreadRemindersCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-700 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadRemindersCount}
                  </span>
                )}
              </button>

              {showNotifPanel && (
                <div className="fixed left-2.5 right-2.5 top-14 max-h-[75dvh] overflow-y-auto sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl z-50">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Fampahatsiahivana ({reminders.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNotifPanel(false)}
                      aria-label="Hanakatona ny fampahatsiahivana"
                      className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {reminders.length === 0 ? (
                    <p className="py-4 text-xs text-slate-500">
                      Tsy misy fampahatsiahivana amin’izao fotoana izao.
                    </p>
                  ) : (
                    <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto text-xs">
                      {reminders.map((r) => (
                        <li key={r.id} className="border-b border-slate-100 pb-2 last:border-0 break-words">
                          <p className="font-semibold text-slate-900">{r.title}</p>
                          <p className="text-slate-600">{r.message}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {activeConfig.pinEnabled && (
              <button
                type="button"
                onClick={() => {
                  setUnlocked(false);
                }}
                aria-label="Hidio ny kaonty"
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 active:scale-[0.97]"
              >
                <Lock className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={triggerQuickAddIncome}
              aria-label="Hampiditra vola"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-2 sm:px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-teal-800 active:scale-[0.98] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Hampiditra vola</span>
              <span className="hidden min-[380px]:inline sm:hidden">Vola</span>
            </button>
          </div>
        </header>

        {/* Main View */}
        <main className="flex-1 px-2.5 py-3.5 pb-20 sm:px-5 sm:py-6 lg:px-8 lg:py-8 lg:pb-12 max-w-7xl w-full mx-auto min-w-0">
          {section === 'dashboard' && (
            <DashboardView
              ledger={ledger}
              summary={summary}
              period={period}
              onChangePeriod={setPeriod}
              reminders={reminders}
              advice={advice}
              onNavigate={navigateSection}
              onQuickAddIncome={triggerQuickAddIncome}
              onQuickAddExpense={triggerQuickAddExpense}
            />
          )}

          {section === 'income' && (
            <IncomeAccountsView
              accounts={ledger.accounts}
              incomes={ledger.incomes}
              transfers={ledger.transfers}
              summary={summary}
              openIncomeTrigger={quickIncomeTrigger}
              onSaveAccount={handleSaveAccount}
              onDeleteAccount={handleDeleteAccount}
              onSaveIncome={handleSaveIncome}
              onDeleteIncome={handleDeleteIncome}
              onSaveTransfer={handleSaveTransfer}
            />
          )}

          {section === 'receivables' && (
            <ReceivablesView
              receivables={ledger.receivables}
              otherReceivables={ledger.otherReceivables ?? []}
              repayments={ledger.repayments}
              accounts={ledger.accounts}
              onSaveReceivable={handleSaveReceivable}
              onDeleteReceivable={handleDeleteReceivable}
              onRecordRepayment={handleRecordReceivableRepayment}
              onSaveOtherReceivable={handleSaveOtherReceivable}
              onDeleteOtherReceivable={handleDeleteOtherReceivable}
              onRecordOtherReceipt={handleRecordOtherReceivableReceipt}
            />
          )}

          {section === 'expenses' && (
            <ExpensesDebtsView
              expenses={ledger.expenses}
              debts={ledger.debts}
              repayments={ledger.repayments}
              accounts={ledger.accounts}
              openExpenseTrigger={quickExpenseTrigger}
              onSaveExpense={handleSaveExpense}
              onPayExpense={handlePayExpense}
              onDeleteExpense={handleDeleteExpense}
              onSaveDebt={handleSaveDebt}
              onDeleteDebt={handleDeleteDebt}
              onRecordDebtRepayment={handleRecordDebtRepayment}
            />
          )}

          {section === 'savings' && (
            <SavingsView
              ledger={ledger}
              accounts={ledger.accounts}
              onSaveGoal={handleSaveGoal}
              onDeleteGoal={handleDeleteGoal}
              onAddSavingsTransaction={handleAddSavingsTx}
            />
          )}

          {section === 'plan' && (
            <ThreeMonthPlanView
              ledger={ledger}
              summary={summary}
              onToggleChecklist={handleTogglePlanItem}
              onCaptureBaseline={handleCaptureBaseline}
            />
          )}

          {section === 'reports' && <ReportsView ledger={ledger} summary={summary} />}

          {section === 'settings' && (
            <SettingsView
              authUser={authUser}
              activeConfig={activeConfig}
              ledger={ledger}
              pendingOps={pendingOps}
              onUpdateProfile={handleUpdateProfile}
              onUpdateNotificationSettings={handleUpdateNotifSettings}
              onSetPin={handleSetPin}
              onTestSyncPing={handleTestSyncPing}
              onSyncNow={syncPendingNow}
              onPullFromServer={handlePullFromServer}
              onUserUpdated={async (updatedUser) => {
                await saveOfflineAuthSession(updatedUser);
                authUserRef.current = updatedUser;
                setAuthUser(updatedUser);
              }}
              onResetEmptyData={handleResetEmptyData}
              onImportBackupJson={handleImportBackupJson}
              onLogout={handleLogout}
            />
          )}

          {section === 'admin' && authUser.role === 'admin' && (
            <AdminView currentAdminId={authUser.id} />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="Fitetezana finday"
        className="no-print fixed bottom-0 left-0 right-0 z-40 grid w-full max-w-full grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden pb-[env(safe-area-inset-bottom)]"
      >
        {(
          [
            { id: 'dashboard', label: 'Fandraisana', icon: Home },
            { id: 'income', label: 'Vola', icon: ArrowDownLeft },
            { id: 'expenses', label: 'Haloa', icon: ArrowUpRight },
            { id: 'savings', label: 'Tahiry', icon: PiggyBank },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                navigateSection(tab.id);
                setMobileDrawerOpen(false);
              }}
              className={`relative flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden px-0.5 text-[9.5px] min-[360px]:text-[11px] font-medium transition-colors active:bg-slate-100 ${
                active ? 'bg-teal-50/70 text-teal-800 font-semibold' : 'text-slate-600'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-2 right-2 h-0.5 rounded-b bg-teal-700"
                />
              )}
              <Icon className="h-4 w-4 shrink-0" />
              <span className="max-w-full truncate px-0.5 leading-tight">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileDrawerOpen((v) => !v)}
          className={`relative flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden px-0.5 text-[9.5px] min-[360px]:text-[11px] font-medium transition-colors active:bg-slate-100 ${
            mobileDrawerOpen || ['receivables', 'plan', 'reports', 'settings', 'admin'].includes(section)
              ? 'bg-teal-50/70 text-teal-800 font-semibold'
              : 'text-slate-600'
          }`}
        >
          {['receivables', 'plan', 'reports', 'settings', 'admin'].includes(section) && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-2 right-2 h-0.5 rounded-b bg-teal-700"
            />
          )}
          <Menu className="h-4 w-4 shrink-0" />
          <span className="max-w-full truncate px-0.5 leading-tight">Hafa</span>
        </button>
      </nav>

      {/* Mobile Secondary Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="absolute bottom-[52px] left-0 right-0 max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-t-2xl border-t border-slate-200 bg-white p-3.5 sm:p-5 shadow-xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="min-w-0">
                <span className="text-sm font-semibold text-slate-900 block truncate">
                  {authUser.fullName}
                </span>
                <span className="text-[11px] font-mono text-slate-500 block truncate">
                  {authUser.email}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Hanakatona ny lisitra"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
              {(
                [
                  { id: 'receivables' as AppSection, label: 'Vola horaisina', icon: Users },
                  { id: 'plan' as AppSection, label: 'Tanjona 3 volana', icon: Target },
                  { id: 'reports' as AppSection, label: 'Tatitra', icon: BarChart3 },
                  { id: 'settings' as AppSection, label: 'Fandrindrana', icon: Settings },
                  ...(authUser.role === 'admin'
                    ? [{ id: 'admin' as AppSection, label: 'Mpanjifa', icon: ShieldCheck }]
                    : []),
                ]
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      navigateSection(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={`flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-lg border px-3 text-xs font-semibold transition-colors active:scale-[0.98] ${
                      section === item.id
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:hidden">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="tv-btn-danger w-full"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Hivoaka</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-16 left-2.5 right-2.5 max-w-[calc(100vw-1.25rem)] sm:left-auto sm:right-4 z-50 rounded-lg bg-slate-900 px-4 py-2.5 text-center sm:text-left text-xs font-medium text-white shadow-lg break-words lg:bottom-6"
        >
          {toastMsg}
        </div>
      )}

      <OfflineIndicator />
      <PWAUpdateBanner />
    </div>
  );
}
