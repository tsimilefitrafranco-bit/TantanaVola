import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { IncomeRecord, SyncOperation } from '../src/types/finance.ts';
import {
  CentralizedLedgerRepository,
  type LedgerBlobBackend,
  type StoredCustomerLedger,
} from './ledgerRepository.ts';

function makeIncomeOp(id: string, opId: string, amount: number, updatedAt: string): SyncOperation {
  const payload: IncomeRecord = {
    id,
    title: `Karama ${id}`,
    source: 'salary',
    amount,
    status: 'received',
    date: '2026-12-13',
    accountId: 'acc-cash-default',
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt,
  };
  return {
    opId,
    entity: 'incomes',
    action: 'upsert',
    recordId: id,
    payload,
    createdAt: updatedAt,
    updatedAt,
    attempts: 0,
  };
}

test('CentralizedLedgerRepository isolates per-customer files, rejects path traversal, and keeps operations idempotent', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-ledger-repo-'));
  try {
    const repo = new CentralizedLedgerRepository({ dataDir: tmpDir });

    await assert.rejects(
      () => repo.getCustomerLedger('../etc/passwd'),
      /INVALID_CUSTOMER_ID/
    );
    await assert.rejects(
      () => repo.deleteCustomerLedger('usr/../../bad'),
      /INVALID_CUSTOMER_ID/
    );

    const syncA1 = await repo.syncCustomerOperations({
      userId: 'usr_cust_a',
      fullName: 'Mpanjifa A',
      operations: [makeIncomeOp('inc-a1', 'op-a1', 500000, '2026-12-13T10:00:00.000Z')],
    });
    assert.deepEqual(syncA1.appliedOpIds, ['op-a1']);
    assert.equal(syncA1.mergedLedger.incomes.length, 1);

    // Replay same opId -> skipped idempotently, no duplicate row
    const syncA2 = await repo.syncCustomerOperations({
      userId: 'usr_cust_a',
      fullName: 'Mpanjifa A',
      operations: [makeIncomeOp('inc-a1', 'op-a1', 500000, '2026-12-13T10:00:00.000Z')],
    });
    assert.deepEqual(syncA2.appliedOpIds, []);
    assert.deepEqual(syncA2.skippedOpIds, ['op-a1']);
    assert.equal(syncA2.mergedLedger.incomes.length, 1);

    // Customer B remains completely isolated
    await repo.syncCustomerOperations({
      userId: 'usr_cust_b',
      fullName: 'Mpanjifa B',
      operations: [makeIncomeOp('inc-b1', 'op-b1', 900000, '2026-12-13T11:00:00.000Z')],
    });

    const loadedA = await repo.getCustomerLedger('usr_cust_a');
    const loadedB = await repo.getCustomerLedger('usr_cust_b');
    assert.equal(loadedA?.ledger.incomes.length, 1);
    assert.equal(loadedA?.ledger.incomes[0]?.amount, 500000);
    assert.equal(loadedB?.ledger.incomes.length, 1);
    assert.equal(loadedB?.ledger.incomes[0]?.amount, 900000);

    // Tombstone deletion prevents stale upsert resurrection and allows newer upsert
    const delRes = await repo.syncCustomerOperations({
      userId: 'usr_cust_a',
      fullName: 'Mpanjifa A',
      operations: [
        {
          opId: 'op-a-del',
          entity: 'incomes',
          action: 'delete',
          recordId: 'inc-a1',
          createdAt: '2026-12-13T12:00:00.000Z',
          updatedAt: '2026-12-13T12:00:00.000Z',
          attempts: 0,
        },
      ],
    });
    assert.equal(delRes.mergedLedger.incomes.length, 0);
    assert.equal(delRes.mergedLedger.tombstones?.['incomes:inc-a1'], '2026-12-13T12:00:00.000Z');

    // Stale upsert before tombstone is ignored
    const staleRes = await repo.syncCustomerOperations({
      userId: 'usr_cust_a',
      fullName: 'Mpanjifa A',
      operations: [makeIncomeOp('inc-a1', 'op-a-stale', 500000, '2026-12-13T11:30:00.000Z')],
    });
    assert.equal(staleRes.mergedLedger.incomes.length, 0);

    // Concurrent updates on same userId execute sequentially under per-user lock without losing operations
    await Promise.all([
      repo.syncCustomerOperations({
        userId: 'usr_cust_a',
        fullName: 'Mpanjifa A',
        operations: [makeIncomeOp('inc-c1', 'op-c1', 100000, '2026-12-13T13:00:00.000Z')],
      }),
      repo.syncCustomerOperations({
        userId: 'usr_cust_a',
        fullName: 'Mpanjifa A',
        operations: [makeIncomeOp('inc-c2', 'op-c2', 200000, '2026-12-13T13:01:00.000Z')],
      }),
    ]);
    const afterConcurrent = await repo.getCustomerLedger('usr_cust_a');
    assert.equal(afterConcurrent?.ledger.incomes.length, 2);

    // Export & deletion
    const exported = await repo.exportAllCustomerLedgers(['usr_cust_a', 'usr_cust_b']);
    assert.ok(exported['usr_cust_a']);
    assert.ok(exported['usr_cust_b']);

    await repo.deleteCustomerLedger('usr_cust_b');
    assert.equal(await repo.getCustomerLedger('usr_cust_b'), null);
    assert.equal(fs.existsSync(path.join(tmpDir, 'ledgers', 'usr_cust_b.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CentralizedLedgerRepository rolls back restore on partial failure and requires durable blob when configured', async () => {
  const mem = new Map<string, StoredCustomerLedger>();
  let failOnUser = '';

  const blobBackend: LedgerBlobBackend = {
    async readCustomerLedger(userId) {
      return mem.get(userId) ? structuredClone(mem.get(userId)!) : null;
    },
    async writeCustomerLedger(userId, record) {
      if (userId === failOnUser) {
        throw new Error('SIMULATED_BLOB_WRITE_FAILURE');
      }
      mem.set(userId, structuredClone(record));
    },
    async deleteCustomerLedger(userId) {
      mem.delete(userId);
    },
  };

  const repo = new CentralizedLedgerRepository({
    dataDir: os.tmpdir(),
    requireDurableBlob: true,
    getBlobBackend: () => blobBackend,
  });

  await repo.syncCustomerOperations({
    userId: 'usr_a',
    fullName: 'A',
    operations: [makeIncomeOp('inc-1', 'op-1', 111000, '2026-12-13T10:00:00.000Z')],
  });
  await repo.syncCustomerOperations({
    userId: 'usr_b',
    fullName: 'B',
    operations: [makeIncomeOp('inc-2', 'op-2', 222000, '2026-12-13T10:00:00.000Z')],
  });

  const backupA = (await repo.getCustomerLedger('usr_a'))!;
  const backupB = (await repo.getCustomerLedger('usr_b'))!;
  const modifiedA: StoredCustomerLedger = {
    ...structuredClone(backupA),
    ledger: {
      ...structuredClone(backupA.ledger),
      incomes: [{ ...backupA.ledger.incomes[0], amount: 999000 }],
    },
  };

  // Trigger failure when restoring usr_b -> usr_a MUST roll back to 111000
  failOnUser = 'usr_b';
  await assert.rejects(
    () =>
      repo.restoreCustomerLedgers([
        { userId: 'usr_a', record: modifiedA },
        { userId: 'usr_b', record: backupB },
      ]),
    /SIMULATED_BLOB_WRITE_FAILURE/
  );
  const rolledBackA = await repo.getCustomerLedger('usr_a');
  assert.equal(rolledBackA?.ledger.incomes[0]?.amount, 111000);

  // Missing durable blob fails loudly
  const missingRepo = new CentralizedLedgerRepository({
    dataDir: os.tmpdir(),
    requireDurableBlob: true,
    getBlobBackend: () => null,
  });
  await assert.rejects(() => missingRepo.checkHealth(), /STORAGE_UNAVAILABLE/);
});
