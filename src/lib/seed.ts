import type { CustomerConfig, LedgerData } from '../types/finance';
import { todayIsoDate } from './malagasy';

const LEGACY_DEMO_ACCOUNT_IDS = new Set(['acc-cash', 'acc-mobile', 'acc-bank']);
const LEGACY_DEMO_INCOME_IDS = new Set(['inc-1', 'inc-2', 'inc-3']);
const LEGACY_DEMO_EXPENSE_IDS = new Set([
  'exp-1',
  'exp-2',
  'exp-3',
  'exp-4',
  'exp-5',
  'exp-6',
]);
const LEGACY_DEMO_RECEIVABLE_IDS = new Set(['rec-1', 'rec-2']);
const LEGACY_DEMO_DEBT_IDS = new Set(['debt-1']);
const LEGACY_DEMO_REPAYMENT_IDS = new Set(['rep-1', 'rep-2']);
const LEGACY_DEMO_SAVINGS_GOAL_IDS = new Set(['sav-goal-1', 'sav-goal-2']);
const LEGACY_DEMO_SAVINGS_TX_IDS = new Set(['sav-tx-1', 'sav-tx-2']);

export function createEmptyLedger(fullName = 'Mpandrindra vola'): LedgerData {
  const nowIso = new Date().toISOString();
  const today = todayIsoDate();
  return {
    profile: {
      fullName,
      householdLabel: 'Tokantrano sy tetikasa',
      monthlyIncomeTarget: 0,
      monthlySavingsTarget: 0,
    },
    accounts: [
      {
        id: 'acc-cash-default',
        name: 'Vola an-tanana',
        type: 'cash',
        initialBalance: 0,
        notes: 'Tahirim-bola fampiasa andavanandro',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    incomes: [],
    expenses: [],
    receivables: [],
    ordinaryReceivables: [],
    debts: [],
    repayments: [],
    savingsGoals: [],
    savingsTransactions: [],
    transfers: [],
    readNotificationIds: [],
    notificationsSettings: {
      enabled: true,
      leadDays: 5,
      pushEnabled: false,
      remindExpenses: true,
      remindDebts: true,
      remindReceivables: true,
      remindSavings: true,
    },
    plan: {
      startDate: today,
      baselineAvailable: 0,
      baselineMonthlyExpense: 0,
      baselineSavingsRate: 0,
      baselineNonEssentialShare: 0,
      completedChecklistIds: [],
    },
    lastUpdatedAt: nowIso,
  };
}

/**
 * Strips any previously seeded sample records from local storage/IndexedDB while
 * strictly preserving any user-created records.
 */
export function stripLegacyDemoRecords(ledger: LedgerData): {
  cleaned: LedgerData;
  changed: boolean;
} {
  let changed = false;

  const accounts = (ledger.accounts ?? []).filter((a) => {
    if (LEGACY_DEMO_ACCOUNT_IDS.has(a.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const incomes = (ledger.incomes ?? []).filter((i) => {
    if (LEGACY_DEMO_INCOME_IDS.has(i.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const expenses = (ledger.expenses ?? []).filter((e) => {
    if (LEGACY_DEMO_EXPENSE_IDS.has(e.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const receivables = (ledger.receivables ?? []).filter((r) => {
    if (LEGACY_DEMO_RECEIVABLE_IDS.has(r.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const debts = (ledger.debts ?? []).filter((d) => {
    if (LEGACY_DEMO_DEBT_IDS.has(d.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const repayments = (ledger.repayments ?? []).filter((r) => {
    if (LEGACY_DEMO_REPAYMENT_IDS.has(r.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const savingsGoals = (ledger.savingsGoals ?? []).filter((g) => {
    if (LEGACY_DEMO_SAVINGS_GOAL_IDS.has(g.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const savingsTransactions = (ledger.savingsTransactions ?? []).filter((t) => {
    if (LEGACY_DEMO_SAVINGS_TX_IDS.has(t.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  let profile = ledger.profile;
  if (
    profile?.fullName === 'Rabe Andriamanalina' ||
    profile?.householdLabel === 'Tokantrano Antananarivo'
  ) {
    changed = true;
    profile = {
      fullName: 'Mpandrindra vola',
      householdLabel: 'Tokantrano sy tetikasa',
      monthlyIncomeTarget: 0,
      monthlySavingsTarget: 0,
    };
  }

  let plan = ledger.plan;
  if (
    plan?.baselineAvailable === 880000 &&
    plan?.baselineMonthlyExpense === 780000 &&
    plan?.baselineSavingsRate === 12
  ) {
    changed = true;
    plan = {
      startDate: todayIsoDate(),
      baselineAvailable: 0,
      baselineMonthlyExpense: 0,
      baselineSavingsRate: 0,
      baselineNonEssentialShare: 0,
      completedChecklistIds: [],
    };
  }

  if (!changed) {
    return { cleaned: ledger, changed: false };
  }

  const nowIso = new Date().toISOString();
  const safeAccounts =
    accounts.length > 0
      ? accounts
      : [
          {
            id: 'acc-cash-default',
            name: 'Vola an-tanana',
            type: 'cash' as const,
            initialBalance: 0,
            notes: 'Tahirim-bola fampiasa andavanandro',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];

  return {
    changed: true,
    cleaned: {
      ...ledger,
      profile,
      accounts: safeAccounts,
      incomes,
      expenses,
      receivables,
      debts,
      repayments,
      savingsGoals,
      savingsTransactions,
      plan,
      lastUpdatedAt: nowIso,
    },
  };
}

export function createDefaultCustomerConfig(): CustomerConfig {
  const nowIso = new Date().toISOString();
  return {
    customerId: 'mpanjifa-voalohany',
    customerName: 'Kaonty Manokana',
    mode: 'local',
    backendVersion: '2.0.0-central',
    pinEnabled: false,
    failedAttempts: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
