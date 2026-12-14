import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDashboardSummary,
  calculateSavingsGoalStats,
  computeNextDueDate,
  computeReminders,
  evaluateThreeMonthPlan,
  generateFinancialAdvice,
  resolveDebtStatus,
  resolveExpenseStatus,
} from './finance';
import {
  checkPinRateLimit,
  decodeCustomerLinkPayload,
  encodeCustomerLinkPayload,
  generateSalt,
  hashPin,
  isCustomerIdValid,
  isWebAppUrlValid,
  nextRateLimitState,
  sha256Hex,
  sha256PureJs,
  verifyPinHash,
} from './security';
import { createEmptyLedger, stripLegacyDemoRecords } from './seed';
import { buildHistoryCsv } from './export';
import type { LedgerData } from '../types/finance';

function buildUnitTestLedger(referenceDate = '2026-12-13'): LedgerData {
  const base = createEmptyLedger('Unit Test');
  return {
    ...base,
    incomes: [
      {
        id: 'i1',
        title: 'Karama',
        source: 'salary',
        amount: 1000000,
        status: 'received',
        date: referenceDate,
        accountId: 'acc-cash-default',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    expenses: [
      {
        id: 'e1',
        name: 'Hofa-trano',
        category: 'housing',
        subcategory: 'Hofa-trano',
        plannedAmount: 300000,
        actualPaidAmount: 300000,
        dueDate: '2026-12-05',
        paymentDate: '2026-12-05',
        priority: 'urgent',
        obligation: 'mandatory',
        frequency: 'monthly',
        status: 'paid',
        accountId: 'acc-cash-default',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z',
      },
      {
        id: 'e2',
        name: 'Faktiora jiro',
        category: 'housing',
        subcategory: 'Jiro',
        plannedAmount: 80000,
        actualPaidAmount: 0,
        dueDate: '2026-12-16',
        priority: 'urgent',
        obligation: 'mandatory',
        frequency: 'monthly',
        status: 'planned',
        accountId: 'acc-cash-default',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z',
      },
    ],
    debts: [
      {
        id: 'd1',
        creditorName: 'Mpandray trosa',
        originalAmount: 100000,
        paidAmount: 20000,
        reason: 'Fitsapana',
        createdDate: '2026-12-01',
        dueDate: '2026-12-15',
        status: 'partial',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    savingsGoals: [
      {
        id: 'g1',
        title: 'Tahiry vonjy taitra',
        category: 'emergency',
        targetAmount: 1000000,
        targetDate: '2027-04-13',
        accountId: 'acc-cash-default',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    savingsTransactions: [
      {
        id: 'st1',
        goalId: 'g1',
        type: 'deposit',
        amount: 220000,
        date: '2026-12-01',
        accountId: 'acc-cash-default',
        reason: 'Tahiry voalohany',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    plan: {
      startDate: '2026-12-01',
      baselineAvailable: 500000,
      baselineMonthlyExpense: 400000,
      baselineSavingsRate: 10,
      baselineNonEssentialShare: 15,
      completedChecklistIds: [],
    },
  };
}

test('available money uses initial balance + actual income received - actual expenses paid (ignores expected income & planned unpaid expenses)', () => {
  const ledger = createEmptyLedger('Test User');
  ledger.accounts = [
    {
      id: 'a1',
      name: 'Vola an-tanana',
      type: 'cash',
      initialBalance: 100000,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'a2',
      name: 'Banky',
      type: 'bank',
      initialBalance: 50000,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  ledger.incomes = [
    {
      id: 'i1',
      title: 'Karama',
      source: 'salary',
      amount: 500000,
      status: 'received',
      date: '2026-12-05',
      accountId: 'a2',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'i2',
      title: 'Vola andrasana',
      source: 'freelance',
      amount: 300000,
      status: 'expected',
      date: '2026-12-20',
      accountId: 'a1',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];
  ledger.expenses = [
    {
      id: 'e1',
      name: 'Hofa-trano',
      category: 'housing',
      subcategory: 'Hofa-trano',
      plannedAmount: 200000,
      actualPaidAmount: 200000,
      dueDate: '2026-12-05',
      paymentDate: '2026-12-05',
      priority: 'urgent',
      obligation: 'mandatory',
      frequency: 'monthly',
      status: 'paid',
      accountId: 'a2',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'e2',
      name: 'Jiro nomanina',
      category: 'housing',
      subcategory: 'Jiro',
      plannedAmount: 60000,
      actualPaidAmount: 0,
      dueDate: '2026-12-18',
      priority: 'urgent',
      obligation: 'mandatory',
      frequency: 'monthly',
      status: 'planned',
      accountId: 'a1',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ];

  // Transfer 40000 from Bank to Cash — must NOT change availableMoney
  ledger.transfers = [
    {
      id: 't1',
      fromAccountId: 'a2',
      toAccountId: 'a1',
      amount: 40000,
      date: '2026-12-06',
      createdAt: '2026-12-06T00:00:00Z',
    },
  ];

  const summary = calculateDashboardSummary(ledger, 'monthly', '2026-12-13');
  // 150000 + 500000 - 200000 = 450000
  assert.equal(summary.availableMoney, 450000);
  assert.equal(summary.totalIncomeReceived, 500000);
  assert.equal(summary.totalIncomeExpected, 300000);
  assert.equal(summary.totalExpensesPaid, 200000);
  assert.equal(summary.totalUpcomingExpenses, 60000);
  assert.equal(summary.reservedMandatory, 60000);
  // Safely spendable = 450000 - 0 savings - 60000 mandatory = 390000
  assert.equal(summary.safelySpendable, 390000);
  assert.equal(summary.accountBalances['a1'], 140000);
  assert.equal(summary.accountBalances['a2'], 310000);
});

test('receivables, partial repayments, overdue status, and savings calculations are accurate', () => {
  assert.equal(resolveDebtStatus(100000, 0, '2026-12-20', '2026-12-13'), 'unpaid');
  assert.equal(resolveDebtStatus(100000, 40000, '2026-12-20', '2026-12-13'), 'partial');
  assert.equal(resolveDebtStatus(100000, 100000, '2026-12-20', '2026-12-13'), 'paid');
  assert.equal(resolveDebtStatus(100000, 20000, '2026-12-10', '2026-12-13'), 'overdue');

  assert.equal(resolveExpenseStatus(80000, 0, '2026-12-10', '2026-12-13'), 'overdue');
  assert.equal(resolveExpenseStatus(80000, 30000, '2026-12-20', '2026-12-13'), 'partial');
  assert.equal(resolveExpenseStatus(80000, 80000, '2026-12-20', '2026-12-13'), 'paid');

  const fixture = buildUnitTestLedger('2026-12-13');
  const goal = fixture.savingsGoals[0];
  const stats = calculateSavingsGoalStats(goal, fixture, '2026-12-13');
  assert.equal(stats.saved, 220000);
  assert.equal(stats.remaining, 780000);
  assert.equal(stats.percent, 22);
  assert.ok(stats.estimatedCompletionDate !== null);
});

test('recurring expense computes next due dates and reminders/advice work from actual records', () => {
  const fixture = buildUnitTestLedger('2026-12-13');
  const nextMonthly = computeNextDueDate(fixture.expenses[0]);
  assert.equal(nextMonthly, '2027-01-05');

  const summary = calculateDashboardSummary(fixture, 'monthly', '2026-12-13');
  const reminders = computeReminders(fixture, '2026-12-13');
  assert.ok(reminders.length >= 2);

  const advice = generateFinancialAdvice(fixture, summary, '2026-12-13');
  assert.ok(advice.length >= 2);

  const planEval = evaluateThreeMonthPlan(fixture, summary);
  assert.ok(planEval.organizationScore > 0);
});

test('security: salted PIN hashing, verification, rate limiting, URL validation, and customer link isolation', async () => {
  for (const sample of ['', '1234', 'TantanaVola — vola an-tanana sy ’tahiry']) {
    const expected = await sha256Hex(sample);
    const pure = sha256PureJs(new TextEncoder().encode(sample));
    assert.equal(pure, expected);
  }
  const salt = generateSalt();
  const hash = await hashPin('1234', salt);
  assert.equal(await verifyPinHash('1234', salt, hash), true);
  assert.equal(await verifyPinHash('9999', salt, hash), false);

  let rl: { failedAttempts: number; lockedUntil?: number } = { failedAttempts: 0 };
  for (let i = 0; i < 4; i++) {
    rl = nextRateLimitState(rl.failedAttempts, rl.lockedUntil, 1000);
    assert.equal(checkPinRateLimit(rl.failedAttempts, rl.lockedUntil, 1000).allowed, true);
  }
  rl = nextRateLimitState(rl.failedAttempts, rl.lockedUntil, 1000);
  assert.equal(checkPinRateLimit(rl.failedAttempts, rl.lockedUntil, 1000).allowed, false);
  // Unlocked after lockout duration
  assert.equal(checkPinRateLimit(rl.failedAttempts, rl.lockedUntil, 1000 + 6 * 60 * 1000).allowed, true);

  assert.equal(isCustomerIdValid('mpanjifa_A1'), true);
  assert.equal(isCustomerIdValid('a'), false);
  assert.equal(isWebAppUrlValid('https://script.google.com/macros/s/AKfycb123/exec'), true);
  assert.equal(isWebAppUrlValid('http://localhost:3000/exec'), false);
  assert.equal(isWebAppUrlValid('javascript:alert(1)'), false);

  // Customer links never include secret PINs and enforce customerId separation
  const encoded = encodeCustomerLinkPayload({
    v: 1,
    cid: 'mpanjifa_A',
    name: 'Mpanjifa A',
    mode: 'gas',
    url: 'https://script.google.com/macros/s/AKfycbTestA/exec',
  });
  const decoded = decodeCustomerLinkPayload(encoded);
  assert.deepEqual(decoded, {
    v: 1,
    cid: 'mpanjifa_A',
    name: 'Mpanjifa A',
    mode: 'gas',
    url: 'https://script.google.com/macros/s/AKfycbTestA/exec',
  });
});

test('CSV export prevents spreadsheet formula injection and uses UTF-8 BOM', () => {
  const ledger = createEmptyLedger('Test');
  const csv = buildHistoryCsv(
    [
      {
        id: 'h1',
        timestamp: '2026-12-13T00:00:00Z',
        date: '2026-12-13',
        kind: 'expense',
        title: '=CMD("calc")',
        amount: 5000,
        accountId: 'acc-cash-default',
        categoryLabel: 'Sakafo',
        statusLabel: 'Efa naloa',
        refId: 'e1',
      },
    ],
    ledger
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=CMD"));
});

test('stripLegacyDemoRecords removes legacy demo IDs while preserving user records', () => {
  const dirty = createEmptyLedger('Rabe Andriamanalina');
  dirty.profile.householdLabel = 'Tokantrano Antananarivo';
  dirty.accounts = [
    {
      id: 'acc-cash',
      name: 'Vola an-tanana',
      type: 'cash',
      initialBalance: 250000,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'tv-user-acc-1',
      name: 'Kaonty tena izy',
      type: 'bank',
      initialBalance: 90000,
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    },
  ];
  dirty.incomes = [
    {
      id: 'inc-1',
      title: 'Karama demo',
      source: 'salary',
      amount: 1200000,
      status: 'received',
      date: '2026-12-02',
      accountId: 'acc-cash',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'tv-user-inc-1',
      title: 'Karama tena izy',
      source: 'salary',
      amount: 500000,
      status: 'received',
      date: '2026-12-13',
      accountId: 'tv-user-acc-1',
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    },
  ];
  const { cleaned, changed } = stripLegacyDemoRecords(dirty);
  assert.equal(changed, true);
  assert.equal(cleaned.accounts.length, 1);
  assert.equal(cleaned.accounts[0].id, 'tv-user-acc-1');
  assert.equal(cleaned.incomes.length, 1);
  assert.equal(cleaned.incomes[0].id, 'tv-user-inc-1');
  assert.equal(cleaned.profile.fullName, 'Mpandrindra vola');
});
