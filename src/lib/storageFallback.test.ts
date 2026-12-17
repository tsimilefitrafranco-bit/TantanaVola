import test from 'node:test';
import assert from 'node:assert/strict';

test('storage falls back gracefully when indexedDB.open throws or fires onerror', async () => {
  const origIndexedDB = (globalThis as { indexedDB?: unknown }).indexedDB;
  try {
    // Simulate a browser (e.g. Safari/Firefox restricted private mode) where indexedDB exists
    // on globalThis, but open() immediately fires onerror.
    (globalThis as { indexedDB: unknown }).indexedDB = {
      open() {
        const req: Record<string, unknown> = {
          error: new Error('SecurityError: IDB blocked in private mode'),
          onerror: null,
          onsuccess: null,
          onupgradeneeded: null,
          onblocked: null,
        };
        queueMicrotask(() => {
          if (typeof req.onerror === 'function') {
            (req.onerror as () => void)();
          }
        });
        return req;
      },
    };

    const storage = await import('./storage');
    await storage.saveCustomerConfig({
      customerId: 'cust_private_mode',
      customerName: 'Mpanjifa Private',
      mode: 'local',
      backendVersion: '2.0.0-central',
      pinEnabled: false,
      failedAttempts: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const loaded = await storage.getCustomerConfig('cust_private_mode');
    assert.ok(loaded);
    assert.equal(loaded.customerName, 'Mpanjifa Private');

    await storage.saveOfflineAuthSession({
      id: 'cust_private_mode',
      email: 'private@example.mg',
      fullName: 'Mpanjifa Private',
      role: 'customer',
      status: 'active',
      purchaseType: 'one_time',
      hasCentralSync: false,
      mustChangePassword: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const auth = await storage.loadOfflineAuthSession(Date.now());
    assert.ok(auth);
    assert.equal(auth.user.email, 'private@example.mg');

    await storage.clearOfflineAuthSession();
    const afterClear = await storage.loadOfflineAuthSession(Date.now());
    assert.equal(afterClear, null);
  } finally {
    (globalThis as { indexedDB?: unknown }).indexedDB = origIndexedDB;
  }
});
