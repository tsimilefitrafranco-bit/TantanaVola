import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCustomerConfig,
  loadCustomerLedger,
  loadSyncQueue,
  saveCustomerConfig,
  saveCustomerLedger,
  enqueueSyncOperation,
} from './storage';
import { createEmptyLedger } from './seed';

test('multi-customer isolation: Customer A, Customer B, and Customer C remain strictly isolated', async () => {
  const customers = [
    {
      customerId: 'mpanjifa_A',
      customerName: 'Mpanjifa A',
      mode: 'cloud' as const,
      backendVersion: '2.0.0-central',
      pinEnabled: false,
      failedAttempts: 0,
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    },
    {
      customerId: 'mpanjifa_B',
      customerName: 'Mpanjifa B',
      mode: 'cloud' as const,
      backendVersion: '2.0.0-central',
      pinEnabled: false,
      failedAttempts: 0,
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    },
    {
      customerId: 'mpanjifa_C',
      customerName: 'Mpanjifa C',
      mode: 'local' as const,
      backendVersion: '2.0.0-central',
      pinEnabled: false,
      failedAttempts: 0,
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    },
  ];

  for (const cfg of customers) {
    await saveCustomerConfig(cfg);
    const ledger = createEmptyLedger(cfg.customerName);
    ledger.incomes.push({
      id: `inc-${cfg.customerId}`,
      title: `Karama ${cfg.customerName}`,
      source: 'salary',
      amount: cfg.customerId === 'mpanjifa_A' ? 100000 : cfg.customerId === 'mpanjifa_B' ? 200000 : 300000,
      status: 'received',
      date: '2026-12-13',
      accountId: 'acc-cash-default',
      createdAt: '2026-12-13T00:00:00Z',
      updatedAt: '2026-12-13T00:00:00Z',
    });
    await saveCustomerLedger(cfg.customerId, ledger);
    await enqueueSyncOperation(cfg.customerId, {
      opId: `op-${cfg.customerId}`,
      entity: 'incomes',
      action: 'upsert',
      recordId: `inc-${cfg.customerId}`,
      createdAt: '2026-12-13T00:00:00Z',
      attempts: 0,
    });
  }

  const cfgA = await getCustomerConfig('mpanjifa_A');
  const cfgB = await getCustomerConfig('mpanjifa_B');
  const cfgC = await getCustomerConfig('mpanjifa_C');
  assert.equal(cfgA?.mode, 'cloud');
  assert.equal(cfgB?.mode, 'cloud');
  assert.equal(cfgC?.mode, 'local');

  const ledA = await loadCustomerLedger('mpanjifa_A');
  const ledB = await loadCustomerLedger('mpanjifa_B');
  const ledC = await loadCustomerLedger('mpanjifa_C');
  assert.equal(ledA?.incomes.length, 1);
  assert.equal(ledA?.incomes[0].amount, 100000);
  assert.equal(ledB?.incomes[0].amount, 200000);
  assert.equal(ledC?.incomes[0].amount, 300000);

  const qA = await loadSyncQueue('mpanjifa_A');
  const qB = await loadSyncQueue('mpanjifa_B');
  assert.equal(qA[0].recordId, 'inc-mpanjifa_A');
  assert.equal(qB[0].recordId, 'inc-mpanjifa_B');
});
