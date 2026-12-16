import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDebtReceivablesSummary,
  calculateOrdinaryExpensesSummary,
  ORDINARY_EXPENSE_CATEGORY_LABELS,
} from './receivablesHelpers';
import { calculateDashboardSummary } from './finance';
import { createEmptyLedger } from './seed';
import { applyOperationsToLedger, buildSyncOp, mergeLedgers } from './syncEngine';
import { normalizeServerLedger } from '../../server/ledgerRepository';
import type { OrdinaryReceivableRecord, ReceivableRecord } from '../types/finance';

test('debt receivables (Trosa) and ordinary expenses (Fandaniana tsotra) keep strictly separate totals', () => {
  const debtsOwedToUser: ReceivableRecord[] = [
    {
      id: 'rec-legacy-1',
      debtorName: 'Rakoto',
      originalAmount: 200000,
      repaidAmount: 50000,
      reason: 'Nindramina',
      createdDate: '2026-12-01',
      expectedDate: '2026-12-10', // overdue relative to 2026-12-16
      status: 'partial',
      updatedAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'rec-legacy-2',
      debtorName: 'Rasoa',
      originalAmount: 100000,
      repaidAmount: 0,
      reason: 'Varotra trosa',
      createdDate: '2026-12-10',
      expectedDate: '2026-12-25',
      status: 'unpaid',
      updatedAt: '2026-12-10T00:00:00Z',
    },
  ];

  const ordinaryItems: OrdinaryReceivableRecord[] = [
    {
      id: 'ord-1',
      title: 'Hofan-trano',
      category: 'rent',
      amount: 250000,
      dueDate: '2026-12-20',
      status: 'unpaid',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-2',
      title: 'Jiro',
      category: 'electricity',
      amount: 45000,
      dueDate: '2026-12-12', // overdue
      status: 'unpaid',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-3',
      title: 'Rano',
      category: 'water',
      amount: 20000,
      dueDate: '2026-12-22',
      status: 'collected',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-4',
      title: 'Internet',
      category: 'internet',
      amount: 60000,
      dueDate: '2026-12-25',
      status: 'paid',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-5',
      title: 'Écolage',
      category: 'school',
      amount: 120000,
      dueDate: '2026-12-28',
      status: 'unpaid',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-6',
      title: 'Fikojakojana zaridaina',
      category: 'other',
      amount: 30000,
      dueDate: '2026-12-29',
      status: 'unpaid',
      notes: 'Safidy manokana',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  // Confirm all expected ordinary categories exist
  assert.equal(ORDINARY_EXPENSE_CATEGORY_LABELS.rent, 'Hofan-trano');
  assert.equal(ORDINARY_EXPENSE_CATEGORY_LABELS.electricity, 'Jiro');
  assert.equal(ORDINARY_EXPENSE_CATEGORY_LABELS.water, 'Rano');
  assert.equal(ORDINARY_EXPENSE_CATEGORY_LABELS.internet, 'Internet');
  assert.equal(ORDINARY_EXPENSE_CATEGORY_LABELS.school, 'Écolage');
  assert.ok(ORDINARY_EXPENSE_CATEGORY_LABELS.other.length > 0);

  const debtSum = calculateDebtReceivablesSummary(debtsOwedToUser, [], '2026-12-16');
  assert.equal(debtSum.totalRemaining, 250000); // 150k + 100k
  assert.equal(debtSum.totalRepaid, 50000);
  assert.equal(debtSum.overdueCount, 1);

  const ordSum = calculateOrdinaryExpensesSummary(ordinaryItems, '2026-12-16');
  // Unpaid only: 250k + 45k + 120k + 30k = 445k
  assert.equal(ordSum.totalToPrepare, 445000);
  // Collected + paid: 20k + 60k = 80k
  assert.equal(ordSum.totalCompleted, 80000);
  assert.equal(ordSum.overdueCount, 1);
  assert.equal(ordSum.activeCount, 4);
});

test('ordinary expenses never interfere with dashboard income, expenses, receivables, debts, savings, or balance', () => {
  const baseLedger = createEmptyLedger('Tester');
  baseLedger.accounts[0].initialBalance = 100000;
  baseLedger.receivables = [
    {
      id: 'rec-1',
      debtorName: 'Andry',
      originalAmount: 80000,
      repaidAmount: 0,
      reason: 'Nindramina',
      createdDate: '2026-12-01',
      expectedDate: '2026-12-30',
      status: 'unpaid',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const summaryBefore = calculateDashboardSummary(baseLedger, 'monthly', '2026-12-16');

  const ledgerWithOrdinary = {
    ...baseLedger,
    ordinaryReceivables: [
      {
        id: 'ord-1',
        title: 'Hofan-trano',
        category: 'rent' as const,
        amount: 350000,
        dueDate: '2026-12-20',
        status: 'unpaid' as const,
        createdAt: '2026-12-16T00:00:00Z',
        updatedAt: '2026-12-16T00:00:00Z',
      },
      {
        id: 'ord-2',
        title: 'Internet',
        category: 'internet' as const,
        amount: 75000,
        dueDate: '2026-12-15',
        status: 'paid' as const,
        createdAt: '2026-12-16T00:00:00Z',
        updatedAt: '2026-12-16T00:00:00Z',
      },
    ],
  };

  const summaryAfter = calculateDashboardSummary(ledgerWithOrdinary, 'monthly', '2026-12-16');

  assert.deepEqual(summaryAfter, summaryBefore);
  assert.equal(summaryAfter.totalReceivablesOutstanding, 80000);
  assert.equal(summaryAfter.totalIncomeReceived, 0);
  assert.equal(summaryAfter.totalIncomeExpected, 80000);
  assert.equal(summaryAfter.totalExpensesPaid, 0);
  assert.equal(summaryAfter.totalUpcomingExpenses, 0);
  assert.equal(summaryAfter.availableMoney, 100000);
});

test('backward compatibility: legacy ledgers missing ordinaryReceivables normalize, sync, and merge without losing debts', () => {
  const legacyRaw = {
    ...createEmptyLedger('Legacy User'),
    receivables: [
      {
        id: 'rec-old',
        debtorName: 'Koto',
        originalAmount: 50000,
        repaidAmount: 10000,
        reason: 'Vidin-javatra',
        createdDate: '2026-11-01',
        expectedDate: '2026-12-20',
        status: 'partial' as const,
        updatedAt: '2026-11-05T00:00:00Z',
      },
    ],
  };
  delete (legacyRaw as { ordinaryReceivables?: unknown }).ordinaryReceivables;

  const normalized = normalizeServerLedger(legacyRaw, 'Legacy User');
  assert.equal(normalized.receivables.length, 1);
  assert.equal(normalized.receivables[0].debtorName, 'Koto');
  assert.deepEqual(normalized.ordinaryReceivables, []);

  const ordItem: OrdinaryReceivableRecord = {
    id: 'ord-sync-1',
    title: 'Jiro',
    category: 'electricity',
    amount: 55000,
    dueDate: '2026-12-25',
    status: 'unpaid',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
  };
  const op = buildSyncOp('ordinaryReceivables', 'upsert', ordItem.id, ordItem);
  const applied = applyOperationsToLedger(normalized, [op], []);
  assert.equal(applied.nextLedger.ordinaryReceivables?.length, 1);
  assert.equal(applied.nextLedger.receivables.length, 1);

  const merged = mergeLedgers(normalized, applied.nextLedger, [op]);
  assert.equal(merged.ordinaryReceivables?.length, 1);
  assert.equal(merged.ordinaryReceivables?.[0].title, 'Jiro');
  assert.equal(merged.receivables[0].id, 'rec-old');
});
