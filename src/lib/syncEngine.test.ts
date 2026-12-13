import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyLedger } from './seed';
import {
  applyOperationsToLedger,
  buildSyncOp,
  coalesceSyncOperations,
  markConfirmedOperations,
  markFailedOperations,
  mergeLedgers,
} from './syncEngine';
import {
  enqueueSyncOperations,
  loadCustomerLedger,
  loadSyncQueue,
  saveCustomerLedger,
} from './storage';
import type { ExpenseRecord, IncomeRecord } from '../types/finance';

test('syncEngine prevents duplicate transactions when the same opId is sent twice', () => {
  const server = createEmptyLedger('Mpanjifa');
  const inc: IncomeRecord = {
    id: 'tv-inc-1',
    title: 'Karama',
    source: 'salary',
    amount: 450000,
    status: 'received',
    date: '2026-12-13',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-13T08:00:00Z',
    updatedAt: '2026-12-13T08:00:00Z',
  };
  const op = buildSyncOp('incomes', 'upsert', inc.id, inc);

  // First sync applies operation
  const first = applyOperationsToLedger(server, [op], []);
  assert.deepEqual(first.appliedOpIds, [op.opId]);
  assert.deepEqual(first.skippedOpIds, []);
  assert.equal(first.nextLedger.incomes.length, 1);

  // Retry of the exact same opId skips without duplicating
  const retry = applyOperationsToLedger(
    first.nextLedger,
    [op],
    first.nextProcessedOpIds
  );
  assert.deepEqual(retry.appliedOpIds, []);
  assert.deepEqual(retry.skippedOpIds, [op.opId]);
  assert.equal(retry.nextLedger.incomes.length, 1);
  assert.equal(retry.nextLedger.incomes[0].amount, 450000);
});

test('syncEngine preserves all pending ops on server failure and drops only confirmed ops on partial/full success', () => {
  const op1 = buildSyncOp('incomes', 'upsert', 'tv-1', { id: 'tv-1' });
  const op2 = buildSyncOp('expenses', 'upsert', 'tv-2', { id: 'tv-2' });

  // Failure must never drop any local pending operation
  const failed = markFailedOperations([op1, op2], 'NETWORK_ERROR');
  assert.equal(failed.length, 2);
  assert.equal(failed[0].attempts, 1);
  assert.equal(failed[1].lastError, 'NETWORK_ERROR');

  // Partial server confirmation removes only confirmed op1, keeping op2 safely
  const remaining = markConfirmedOperations(failed, [op1.opId]);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].opId, op2.opId);
});

test('syncEngine merges offline changes with concurrent server records and respects tombstones', () => {
  const server = createEmptyLedger('Mpanjifa');
  const serverIncome: IncomeRecord = {
    id: 'tv-server-inc',
    title: 'Varotra tamin’ny finday',
    source: 'sales',
    amount: 200000,
    status: 'received',
    date: '2026-12-13',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-13T09:00:00Z',
    updatedAt: '2026-12-13T09:00:00Z',
  };
  const deletedOnServerIncome: IncomeRecord = {
    id: 'tv-deleted-inc',
    title: 'Vola diso',
    source: 'other',
    amount: 10000,
    status: 'received',
    date: '2026-12-12',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-12T08:00:00Z',
    updatedAt: '2026-12-12T08:00:00Z',
  };
  server.incomes = [serverIncome];
  server.tombstones = {
    'incomes:tv-deleted-inc': '2026-12-13T09:30:00Z',
  };

  // Offline device still had deletedOnServerIncome locally, plus created a new offline expense
  const offlineLocal = createEmptyLedger('Mpanjifa');
  offlineLocal.incomes = [deletedOnServerIncome];
  const offlineExpense: ExpenseRecord = {
    id: 'tv-offline-exp',
    name: 'Sakafo offline',
    category: 'food_daily',
    subcategory: 'Sakafo',
    plannedAmount: 35000,
    actualPaidAmount: 35000,
    dueDate: '2026-12-13',
    paymentDate: '2026-12-13',
    priority: 'essential',
    obligation: 'mandatory',
    frequency: 'once',
    status: 'paid',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-13T10:00:00Z',
    updatedAt: '2026-12-13T10:00:00Z',
  };
  offlineLocal.expenses = [offlineExpense];
  const pendingOp = buildSyncOp('expenses', 'upsert', offlineExpense.id, offlineExpense);

  const merged = mergeLedgers(server, offlineLocal, [pendingOp]);
  // Server income preserved, deleted record stays deleted (tombstone respected), offline expense survives
  assert.equal(merged.incomes.length, 1);
  assert.equal(merged.incomes[0].id, 'tv-server-inc');
  assert.equal(merged.expenses.length, 1);
  assert.equal(merged.expenses[0].id, 'tv-offline-exp');
});

test('coalesceSyncOperations merges repeated offline edits and honors delete after upsert', () => {
  const opA1 = buildSyncOp('incomes', 'upsert', 'rec-1', { id: 'rec-1', amount: 1000 });
  const opA2 = buildSyncOp('incomes', 'upsert', 'rec-1', { id: 'rec-1', amount: 2500 });
  const coalesced = coalesceSyncOperations([opA1], [opA2]);
  assert.equal(coalesced.length, 1);
  assert.equal((coalesced[0].payload as { amount: number }).amount, 2500);

  const opDel = buildSyncOp('incomes', 'delete', 'rec-1');
  const afterDel = coalesceSyncOperations(coalesced, [opDel]);
  assert.equal(afterDel.length, 1);
  assert.equal(afterDel[0].action, 'delete');
});

test('offline storage and sync queue remain strictly isolated per customer across restarts', async () => {
  const ledA = createEmptyLedger('Mpanjifa A');
  const ledB = createEmptyLedger('Mpanjifa B');
  const expA: ExpenseRecord = {
    id: 'tv-a-exp',
    name: 'Fandaniana A',
    category: 'housing',
    subcategory: 'Jiro',
    plannedAmount: 50000,
    actualPaidAmount: 50000,
    dueDate: '2026-12-13',
    paymentDate: '2026-12-13',
    priority: 'urgent',
    obligation: 'mandatory',
    frequency: 'once',
    status: 'paid',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-13T10:00:00Z',
    updatedAt: '2026-12-13T10:00:00Z',
  };
  ledA.expenses = [expA];

  await saveCustomerLedger('cust-iso-a', ledA);
  await saveCustomerLedger('cust-iso-b', ledB);
  await enqueueSyncOperations('cust-iso-a', [
    buildSyncOp('expenses', 'upsert', expA.id, expA),
  ]);

  const reloadedA = await loadCustomerLedger('cust-iso-a');
  const reloadedB = await loadCustomerLedger('cust-iso-b');
  const queueA = await loadSyncQueue('cust-iso-a');
  const queueB = await loadSyncQueue('cust-iso-b');

  assert.equal(reloadedA?.expenses.length, 1);
  assert.equal(reloadedB?.expenses.length, 0);
  assert.equal(queueA.length, 1);
  assert.equal(queueB.length, 0);
});
