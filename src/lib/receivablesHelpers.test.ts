import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDebtReceivablesSummary,
  calculateOtherReceivablesSummary,
  mapOtherReceivableSourceToIncomeSource,
  migrateOrdinaryReceivablesToExpenses,
  OTHER_RECEIVABLE_SOURCE_LABELS,
  OTHER_RECEIVABLE_STATUS_LABELS,
  resolveOtherReceivableStatus,
} from './receivablesHelpers';
import { buildHistoryEvents, calculateDashboardSummary, roundMoney } from './finance';
import { createEmptyLedger } from './seed';
import { applyOperationsToLedger, buildSyncOp, mergeLedgers } from './syncEngine';
import { normalizeServerLedger } from '../../server/ledgerRepository';
import type {
  OrdinaryReceivableRecord,
  OtherReceivableRecord,
  ReceivableRecord,
  RepaymentRecord,
} from '../types/finance';

test('Trosa and Vola raisina tsotra keep strictly separate totals and receipt histories', () => {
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

  const otherItems: OtherReceivableRecord[] = [
    {
      id: 'oth-1',
      title: 'Karama Desambra',
      source: 'salary',
      payer: 'Orinasa ABC',
      expectedAmount: 800000,
      receivedAmount: 300000,
      expectedDate: '2026-12-28',
      status: 'partial',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 'oth-2',
      title: 'Tolotra famolavolana',
      source: 'service',
      payer: 'Mpanjifa Beta',
      expectedAmount: 250000,
      receivedAmount: 0,
      expectedDate: '2026-12-12', // overdue relative to 2026-12-16
      status: 'pending',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'oth-3',
      title: 'Tambiny faran’ny taona',
      source: 'bonus',
      payer: 'Orinasa ABC',
      expectedAmount: 150000,
      receivedAmount: 150000,
      expectedDate: '2026-12-14',
      status: 'received',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-14T00:00:00Z',
    },
  ];

  const repayments: RepaymentRecord[] = [
    {
      id: 'rep-debt-1',
      targetType: 'receivable',
      targetId: 'rec-legacy-1',
      amount: 50000,
      date: '2026-12-05',
      accountId: 'acc-cash-default',
      createdAt: '2026-12-05T00:00:00Z',
    },
    {
      id: 'rep-oth-1',
      targetType: 'other_receivable',
      targetId: 'oth-1',
      amount: 300000,
      date: '2026-12-10',
      accountId: 'acc-cash-default',
      notes: 'Avance karama',
      createdAt: '2026-12-10T00:00:00Z',
    },
  ];

  assert.equal(OTHER_RECEIVABLE_SOURCE_LABELS.salary, 'Karama');
  assert.equal(OTHER_RECEIVABLE_SOURCE_LABELS.business, 'Fandraharahana');
  assert.equal(OTHER_RECEIVABLE_SOURCE_LABELS.service, 'Tolotra / Asa');
  assert.equal(OTHER_RECEIVABLE_SOURCE_LABELS.bonus, 'Tambiny / Prime');
  assert.equal(OTHER_RECEIVABLE_SOURCE_LABELS.sales, 'Varotra');
  assert.ok(OTHER_RECEIVABLE_STATUS_LABELS.received.length > 0);

  const debtSum = calculateDebtReceivablesSummary(debtsOwedToUser, repayments, '2026-12-16');
  assert.equal(debtSum.totalRemaining, 250000);
  assert.equal(debtSum.totalRepaid, 50000);
  assert.equal(debtSum.overdueCount, 1);
  assert.equal(debtSum.items[0].history.length, 1);
  assert.equal(debtSum.items[0].history[0].id, 'rep-debt-1');

  const otherSum = calculateOtherReceivablesSummary(otherItems, repayments, '2026-12-16');
  assert.equal(otherSum.totalExpected, 1200000);
  assert.equal(otherSum.totalReceived, 450000);
  assert.equal(otherSum.totalRemaining, 750000); // 500k + 250k + 0
  assert.equal(otherSum.overdueCount, 1);
  assert.equal(otherSum.activeCount, 2);
  assert.equal(otherSum.items[0].status, 'partial');
  assert.equal(otherSum.items[0].history.length, 1);
  assert.equal(otherSum.items[0].history[0].id, 'rep-oth-1');
  assert.equal(otherSum.items[1].status, 'overdue');
  assert.equal(otherSum.items[2].status, 'received');
});

test('unreceived Vola raisina tsotra never inflates received income or balance, and partial/full receipt avoids double counting', () => {
  const ledger = createEmptyLedger('Tester');
  ledger.accounts[0].initialBalance = 100000;
  ledger.receivables = [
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

  // 1. Add unreceived expected salary (600,000 Ar)
  ledger.otherReceivables = [
    {
      id: 'oth-sal-1',
      title: 'Karama Desambra',
      source: 'salary',
      payer: 'Orinasa ABC',
      expectedAmount: 600000,
      receivedAmount: 0,
      expectedDate: '2026-12-28',
      status: 'pending',
      createdAt: '2026-12-16T00:00:00Z',
      updatedAt: '2026-12-16T00:00:00Z',
    },
  ];

  const beforeReceipt = calculateDashboardSummary(ledger, 'monthly', '2026-12-16');
  assert.equal(beforeReceipt.totalIncomeReceived, 0);
  assert.equal(beforeReceipt.availableMoney, 100000);
  assert.equal(beforeReceipt.accountBalances['acc-cash-default'], 100000);
  assert.equal(beforeReceipt.totalReceivablesOutstanding, 80000); // Trosa only!
  assert.equal(beforeReceipt.totalIncomeExpected, 680000); // 80k Trosa + 600k Other expected

  // 2. Record partial receipt of 200,000 Ar (simulating handleRecordOtherReceivableReceipt)
  const partialAmt = 200000;
  ledger.otherReceivables[0].receivedAmount = roundMoney(partialAmt);
  ledger.otherReceivables[0].status = resolveOtherReceivableStatus(
    600000,
    partialAmt,
    '2026-12-28',
    '2026-12-16'
  );
  ledger.repayments.push({
    id: 'rep-sal-1',
    targetType: 'other_receivable',
    targetId: 'oth-sal-1',
    amount: partialAmt,
    date: '2026-12-16',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-16T10:00:00Z',
  });
  ledger.incomes.push({
    id: 'inc-sal-1',
    title: 'Karama Desambra (Orinasa ABC)',
    source: mapOtherReceivableSourceToIncomeSource('salary'),
    amount: partialAmt,
    status: 'received',
    date: '2026-12-16',
    accountId: 'acc-cash-default',
    linkedRepaymentId: 'rep-sal-1',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
  });

  const afterPartial = calculateDashboardSummary(ledger, 'monthly', '2026-12-16');
  assert.equal(afterPartial.totalIncomeReceived, 200000); // Counted ONCE
  assert.equal(afterPartial.availableMoney, 300000); // 100k + 200k ONCE
  assert.equal(afterPartial.accountBalances['acc-cash-default'], 300000);
  assert.equal(afterPartial.totalIncomeExpected, 480000); // 80k Trosa + 400k remaining
  assert.equal(afterPartial.totalReceivablesOutstanding, 80000);

  // History event reflects other_receivable_receipt cleanly
  const events = buildHistoryEvents(ledger);
  assert.ok(events.some((ev) => ev.kind === 'other_receivable_receipt' && ev.amount === 200000));

  // 3. Record remaining 400,000 Ar -> received status, 0 remaining
  const restAmt = 400000;
  ledger.otherReceivables[0].receivedAmount = 600000;
  ledger.otherReceivables[0].status = resolveOtherReceivableStatus(
    600000,
    600000,
    '2026-12-28',
    '2026-12-16'
  );
  assert.equal(ledger.otherReceivables[0].status, 'received');
  ledger.incomes.push({
    id: 'inc-sal-2',
    title: 'Karama Desambra (Orinasa ABC)',
    source: 'salary',
    amount: restAmt,
    status: 'received',
    date: '2026-12-28',
    accountId: 'acc-cash-default',
    linkedRepaymentId: 'rep-sal-2',
    createdAt: '2026-12-28T10:00:00Z',
    updatedAt: '2026-12-28T10:00:00Z',
  });

  const afterFull = calculateDashboardSummary(ledger, 'monthly', '2026-12-28');
  assert.equal(afterFull.totalIncomeReceived, 600000);
  assert.equal(afterFull.availableMoney, 700000);
  assert.equal(afterFull.totalIncomeExpected, 80000); // Only Trosa remains expected
});

test('migration: legacy ordinaryReceivables safely and idempotently move to expenses without duplicates or phantom deductions', () => {
  const base = createEmptyLedger('Migrated User');
  base.accounts[0].initialBalance = 500000;
  const legacyOrd: OrdinaryReceivableRecord[] = [
    {
      id: 'ord-rent-1',
      title: 'Hofan-trano Desambra',
      category: 'rent',
      amount: 200000,
      dueDate: '2026-12-25',
      status: 'unpaid',
      notes: 'Trano vaovao',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'ord-net-2',
      title: 'Internet',
      category: 'internet',
      amount: 60000,
      dueDate: '2026-12-10',
      status: 'paid',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 'ord-elec-3',
      title: 'Jiro',
      category: 'electricity',
      amount: 45000,
      dueDate: '2026-12-12',
      status: 'collected',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-11T00:00:00Z',
    },
  ];
  base.ordinaryReceivables = legacyOrd;

  const firstRun = migrateOrdinaryReceivablesToExpenses(base, '2026-12-16');
  assert.equal(firstRun.changed, true);
  assert.equal(firstRun.migrated.ordinaryReceivables?.length, 0);
  assert.equal(firstRun.migrated.expenses.length, 3);

  const rentExp = firstRun.migrated.expenses.find((e) => e.id === 'migrated-ord-ord-rent-1');
  const netExp = firstRun.migrated.expenses.find((e) => e.id === 'migrated-ord-ord-net-2');
  const elecExp = firstRun.migrated.expenses.find((e) => e.id === 'migrated-ord-ord-elec-3');
  assert.ok(rentExp && netExp && elecExp);
  assert.equal(rentExp.actualPaidAmount, 0);
  assert.equal(rentExp.status, 'planned');
  assert.equal(netExp.actualPaidAmount, 60000);
  assert.equal(netExp.status, 'paid');
  assert.equal(elecExp.actualPaidAmount, 0); // collected != paid, avoids phantom balance drop
  assert.equal(elecExp.status, 'overdue');

  // Re-running migration or server normalization never creates duplicates
  const secondRun = migrateOrdinaryReceivablesToExpenses(firstRun.migrated, '2026-12-16');
  assert.equal(secondRun.changed, false);
  assert.equal(secondRun.migrated.expenses.length, 3);

  // Even if legacy array appears again alongside tombstones, deleted items stay deleted and existing items don't duplicate
  const withDeletionAndRetry = {
    ...firstRun.migrated,
    expenses: firstRun.migrated.expenses.filter((e) => e.id !== 'migrated-ord-ord-rent-1'),
    tombstones: { 'expenses:migrated-ord-ord-rent-1': '2026-12-16T12:00:00Z' },
    ordinaryReceivables: legacyOrd,
  };
  const thirdRun = normalizeServerLedger(withDeletionAndRetry, 'Migrated User');
  assert.equal(thirdRun.expenses.length, 2);
  assert.equal(thirdRun.ordinaryReceivables?.length, 0);
});

test('backward compatibility: legacy ledgers missing otherReceivables normalize, sync, and merge without losing debts', () => {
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
  delete (legacyRaw as { otherReceivables?: unknown }).otherReceivables;

  const normalized = normalizeServerLedger(legacyRaw, 'Legacy User');
  assert.equal(normalized.receivables.length, 1);
  assert.equal(normalized.receivables[0].debtorName, 'Koto');
  assert.deepEqual(normalized.otherReceivables, []);

  const otherItem: OtherReceivableRecord = {
    id: 'oth-sync-1',
    title: 'Karama Janoary',
    source: 'salary',
    payer: 'Orinasa XYZ',
    expectedAmount: 900000,
    receivedAmount: 0,
    expectedDate: '2026-12-30',
    status: 'pending',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
  };
  const op = buildSyncOp('otherReceivables', 'upsert', otherItem.id, otherItem);
  const applied = applyOperationsToLedger(normalized, [op], []);
  assert.equal(applied.nextLedger.otherReceivables?.length, 1);
  assert.equal(applied.nextLedger.receivables.length, 1);

  const merged = mergeLedgers(normalized, applied.nextLedger, [op]);
  assert.equal(merged.otherReceivables?.length, 1);
  assert.equal(merged.otherReceivables?.[0].title, 'Karama Janoary');
  assert.equal(merged.receivables[0].id, 'rec-old');
});
