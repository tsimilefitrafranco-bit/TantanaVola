import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createServerApp } from './app.ts';

function extractCookieValue(setCookieHeader: string | null): string | null {
  if (!setCookieHeader) return null;
  const first = setCookieHeader.split(';')[0]?.trim() || '';
  return first.includes('=') && !first.endsWith('=') ? first : null;
}

test('full centralized backend: access control, customer ledger isolation, temp password recovery, audit logs, and backup/restore', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tantanavola-srv-test-'));
  const originalFetch = globalThis.fetch;
  const testSetupKey = 'TestSetupKey!2026';
  const server = await new Promise<http.Server>((resolve) => {
    const { app } = createServerApp({ dataDir: tmpDir, adminSetupKey: testSetupKey });
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const api = async (
      route: string,
      opts: { method?: string; body?: unknown; cookie?: string | null; omitCsrf?: boolean } = {}
    ) => {
      const headers: Record<string, string> = {};
      if (!opts.omitCsrf && opts.method && opts.method !== 'GET') {
        headers['X-Requested-With'] = 'TantanaVola-App';
      }
      if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (opts.cookie) {
        headers['Cookie'] = opts.cookie;
      }
      const res = await originalFetch(`${baseUrl}${route}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const json = (await res.json()) as Record<string, unknown>;
      return {
        status: res.status,
        setCookie: res.headers.get('set-cookie'),
        json,
      };
    };

    // 1. Unauthenticated access must fail on all protected routes
    assert.equal((await api('/api/auth/me')).status, 401);
    assert.equal((await api('/api/admin/customers')).status, 401);
    assert.equal((await api('/api/admin/audit-logs')).status, 401);
    assert.equal((await api('/api/admin/backup')).status, 401);
    assert.equal((await api('/api/sync/pull', { method: 'POST', body: {} })).status, 401);
    assert.equal((await api('/api/sync/batch', { method: 'POST', body: {} })).status, 401);

    // Health checks both auth and centralized ledger stores
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.centralizedLedgers, true);

    // CSRF header missing on mutating route must fail
    const csrfBlocked = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'a@b.com', password: 'password123' },
      omitCsrf: true,
    });
    assert.equal(csrfBlocked.status, 403);

    // 2. Nonexistent account MUST be rejected with 401
    const unknownLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'mail@mail.mail', password: 'AnyPassword!123' },
    });
    assert.equal(unknownLogin.status, 401);
    assert.equal(unknownLogin.json.errorCode, 'INVALID_CREDENTIALS');
    assert.equal(extractCookieValue(unknownLogin.setCookie), null);

    // 3. Initial admin bootstrap requires valid setupKey, succeeds once, then locks permanently
    const bootStatus = await api('/api/auth/bootstrap-status');
    assert.equal(bootStatus.json.needsAdminSetup, true);

    const bootWrongKey = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        email: 'intruder@example.com',
        fullName: 'Tsiory',
        password: 'IntruderPassword!1',
        setupKey: 'wrong-key-123',
      },
    });
    assert.equal(bootWrongKey.status, 403);
    assert.equal(bootWrongKey.json.errorCode, 'INVALID_SETUP_KEY');

    const boot1 = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        email: 'admin@tantanavola.mg',
        fullName: 'Mpitantana Fototra',
        password: 'AdminPassword!2026',
        setupKey: testSetupKey,
      },
    });
    assert.equal(boot1.status, 201);
    const adminCookie = extractCookieValue(boot1.setCookie);
    assert.ok(adminCookie, 'Expected HttpOnly session cookie after admin bootstrap');

    const boot2 = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        email: 'attacker@evil.com',
        fullName: 'Attacker',
        password: 'AttackerPassword!1',
        setupKey: testSetupKey,
      },
    });
    assert.equal(boot2.status, 403);
    assert.equal(boot2.json.errorCode, 'ALREADY_BOOTSTRAPPED');

    // 4. Public visitor self-registration defaults to 'pending' and NEVER gets immediate access
    const regVisitor = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'visitor@example.mg',
        fullName: 'Mpitsidika Vaovao',
        password: 'VisitorPassword!2026',
      },
    });
    assert.equal(regVisitor.status, 201);
    assert.equal(regVisitor.setCookie, null);

    const visitorLogin = await api('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'visitor@example.mg',
        password: 'VisitorPassword!2026',
      },
    });
    assert.equal(visitorLogin.status, 403);
    assert.equal(visitorLogin.json.errorCode, 'ACCOUNT_PENDING');

    // 5. Admin creates Customer A (regular) & Customer B (auto-generated temporary password)
    const createCustA = await api('/api/admin/customers', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        email: 'cust-a@example.mg',
        fullName: 'Mpanjifa A',
        password: 'CustomerA!2026',
        status: 'active',
      },
    });
    assert.equal(createCustA.status, 201);
    const custAId = String((createCustA.json.customer as { id: string }).id);

    const createCustB = await api('/api/admin/customers', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        email: 'cust-b@example.mg',
        fullName: 'Mpanjifa B',
        generateTemporaryPassword: true,
        status: 'active',
      },
    });
    assert.equal(createCustB.status, 201);
    const custBId = String((createCustB.json.customer as { id: string }).id);
    const custBTempPass = String(createCustB.json.temporaryPassword || '');
    assert.ok(custBTempPass.length >= 10, 'Expected generated temporaryPassword');
    assert.equal((createCustB.json.customer as { mustChangePassword: boolean }).mustChangePassword, true);

    // 6. Customer A logs in -> records lastLoginAt, hasCentralSync=true, blocked from admin
    const loginA = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    assert.equal(loginA.status, 200);
    const userA = loginA.json.user as Record<string, unknown>;
    assert.equal(userA.hasCentralSync, true);
    assert.ok(typeof userA.lastLoginAt === 'string');
    const cookieA = extractCookieValue(loginA.setCookie);
    assert.ok(cookieA);

    assert.equal((await api('/api/admin/customers', { cookie: cookieA })).status, 403);

    // 7. Centralized Ledger Storage + Strict Customer Isolation (spoofed customerId ignored)
    const batchA = await api('/api/sync/batch', {
      method: 'POST',
      cookie: cookieA,
      body: {
        customerId: custBId, // Malicious IDOR attempt MUST be ignored
        operations: [
          {
            opId: 'op-a-inc-1',
            entity: 'incomes',
            action: 'upsert',
            recordId: 'inc-a-1',
            createdAt: '2026-12-15T10:00:00.000Z',
            updatedAt: '2026-12-15T10:00:00.000Z',
            attempts: 0,
            payload: {
              id: 'inc-a-1',
              title: 'Karama A',
              source: 'salary',
              amount: 1250000,
              status: 'received',
              date: '2026-12-15',
              accountId: 'acc-cash-default',
              createdAt: '2026-12-15T10:00:00.000Z',
              updatedAt: '2026-12-15T10:00:00.000Z',
            },
          },
        ],
      },
    });
    assert.equal(batchA.status, 200);
    const mergedA = (batchA.json.data as { mergedLedger: { incomes: Array<{ amount: number }> } }).mergedLedger;
    assert.equal(mergedA.incomes.length, 1);
    assert.equal(mergedA.incomes[0].amount, 1250000);

    // Verify Customer A data persists across logout & fresh login
    await api('/api/auth/logout', { method: 'POST', cookie: cookieA, body: {} });
    assert.equal((await api('/api/auth/me', { cookie: cookieA })).status, 401);

    const reloginA = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    const cookieA2 = extractCookieValue(reloginA.setCookie);
    const pullA = await api('/api/sync/pull', {
      method: 'POST',
      cookie: cookieA2,
      body: { customerId: custBId },
    });
    assert.equal(pullA.status, 200);
    const pulledLedgerA = (pullA.json.data as { ledger: { incomes: Array<{ amount: number }> } }).ledger;
    assert.equal(pulledLedgerA.incomes.length, 1);
    assert.equal(pulledLedgerA.incomes[0].amount, 1250000);

    // 8. Customer B forced password change on temporary password
    const loginBTemp = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-b@example.mg', password: custBTempPass },
    });
    assert.equal(loginBTemp.status, 200);
    assert.equal((loginBTemp.json.user as { mustChangePassword: boolean }).mustChangePassword, true);
    const cookieBTemp = extractCookieValue(loginBTemp.setCookie);

    // Sync blocked until Customer B changes temporary password
    const blockedSyncB = await api('/api/sync/pull', {
      method: 'POST',
      cookie: cookieBTemp,
      body: {},
    });
    assert.equal(blockedSyncB.status, 403);
    assert.equal(blockedSyncB.json.errorCode, 'PASSWORD_CHANGE_REQUIRED');

    // Reusing temporary password rejected
    const samePassB = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: cookieBTemp,
      body: { currentPassword: custBTempPass, newPassword: custBTempPass },
    });
    assert.equal(samePassB.status, 400);
    assert.equal(samePassB.json.errorCode, 'SAME_AS_TEMPORARY');

    // Changing to a new password clears mustChangePassword and unlocks sync (with empty ledger, isolated from A!)
    const changePassB = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: cookieBTemp,
      body: { currentPassword: custBTempPass, newPassword: 'CustomerB_Personal!2026' },
    });
    assert.equal(changePassB.status, 200);
    assert.equal((changePassB.json.user as { mustChangePassword: boolean }).mustChangePassword, false);
    const cookieBUnlocked = extractCookieValue(changePassB.setCookie);

    const pullB = await api('/api/sync/pull', {
      method: 'POST',
      cookie: cookieBUnlocked,
      body: {},
    });
    assert.equal(pullB.status, 200);
    assert.equal((pullB.json.data as { ledger: unknown }).ledger, null);

    // 9. Honest forgot-password without Resend configured + Admin temporary-password reset ("Hanavao teny miafina")
    const forgotA = await api('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'cust-a@example.mg' },
    });
    assert.equal(forgotA.status, 200);
    assert.equal(forgotA.json.emailSent, false);

    const tempResetA = await api(`/api/admin/customers/${custAId}/temporary-password`, {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(tempResetA.status, 200);
    const issuedTempA = String(tempResetA.json.temporaryPassword || '');
    assert.ok(issuedTempA.length >= 10);

    // Prior session cookieA2 invalidated immediately by tokenVersion bump
    assert.equal((await api('/api/auth/me', { cookie: cookieA2 })).status, 401);

    // Customer A logs in with issued temporary password, changes password, and retains ledger data
    const loginATemp = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: issuedTempA },
    });
    assert.equal(loginATemp.status, 200);
    assert.equal((loginATemp.json.user as { mustChangePassword: boolean }).mustChangePassword, true);
    const cookieATemp = extractCookieValue(loginATemp.setCookie);

    const changePassA = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: cookieATemp,
      body: { currentPassword: issuedTempA, newPassword: 'CustomerA_Updated!2026' },
    });
    assert.equal(changePassA.status, 200);
    const cookieAFinal = extractCookieValue(changePassA.setCookie);

    const pullAAfterReset = await api('/api/sync/pull', {
      method: 'POST',
      cookie: cookieAFinal,
      body: {},
    });
    assert.equal(pullAAfterReset.status, 200);
    assert.equal(
      (pullAAfterReset.json.data as { ledger: { incomes: Array<{ amount: number }> } }).ledger.incomes[0]
        .amount,
      1250000
    );

    // 10. Account suspension & revocation
    const suspendA = await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'suspended' },
    });
    assert.equal(suspendA.status, 200);
    assert.ok([401, 403].includes((await api('/api/auth/me', { cookie: cookieAFinal })).status));

    const suspendedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA_Updated!2026' },
    });
    assert.equal(suspendedLogin.status, 403);
    assert.equal(suspendedLogin.json.errorCode, 'ACCOUNT_SUSPENDED');

    await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'revoked' },
    });
    const revokedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA_Updated!2026' },
    });
    assert.equal(revokedLogin.status, 403);
    assert.equal(revokedLogin.json.errorCode, 'ACCOUNT_REVOKED');

    // Reactivate Customer A
    await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'active' },
    });

    // 11. Centralized Backup & Restore (must never expose hashes, salts, or tokens)
    const backupRes = await api('/api/admin/backup', { cookie: adminCookie });
    assert.equal(backupRes.status, 200);
    const backupRaw = JSON.stringify(backupRes.json.backup);
    assert.equal(backupRaw.includes('passwordHash'), false);
    assert.equal(backupRaw.includes('passwordSalt'), false);
    assert.equal(backupRaw.includes('signingSecret'), false);
    assert.equal(backupRaw.includes('CustomerA_Updated!2026'), false);

    // Modify Customer A's ledger with a delete, then restore from backup
    const reloginA3 = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA_Updated!2026' },
    });
    const cookieA3 = extractCookieValue(reloginA3.setCookie);
    await api('/api/sync/batch', {
      method: 'POST',
      cookie: cookieA3,
      body: {
        operations: [
          {
            opId: 'op-a-del-all',
            entity: 'incomes',
            action: 'delete',
            recordId: 'inc-a-1',
            createdAt: '2026-12-15T12:00:00.000Z',
            updatedAt: '2026-12-15T12:00:00.000Z',
            attempts: 0,
          },
        ],
      },
    });
    const pullCleared = await api('/api/sync/pull', { method: 'POST', cookie: cookieA3, body: {} });
    assert.equal(
      (pullCleared.json.data as { ledger: { incomes: unknown[] } }).ledger.incomes.length,
      0
    );

    const restoreRes = await api('/api/admin/restore', {
      method: 'POST',
      cookie: adminCookie,
      body: { backup: backupRes.json.backup },
    });
    assert.equal(restoreRes.status, 200);

    const pullRestored = await api('/api/sync/pull', { method: 'POST', cookie: cookieA3, body: {} });
    assert.equal(
      (pullRestored.json.data as { ledger: { incomes: Array<{ amount: number }> } }).ledger.incomes
        .length,
      1
    );

    // 12. Deleting Customer B deletes both user record and isolated ledger; admin cannot be deleted
    const deleteAdminBlocked = await api(
      `/api/admin/customers/${String((boot1.json.user as { id: string }).id)}`,
      { method: 'DELETE', cookie: adminCookie, body: {} }
    );
    assert.equal(deleteAdminBlocked.status, 400);

    const deleteCustB = await api(`/api/admin/customers/${custBId}`, {
      method: 'DELETE',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(deleteCustB.status, 200);
    assert.equal(fs.existsSync(path.join(tmpDir, 'ledgers', `${custBId}.json`)), false);

    // 13. Audit logs recorded admin and security events
    const logsRes = await api('/api/admin/audit-logs', { cookie: adminCookie });
    assert.equal(logsRes.status, 200);
    const logs = logsRes.json.logs as Array<{ action: string }>;
    const actions = new Set(logs.map((l) => l.action));
    for (const expectedAction of [
      'customer_created',
      'password_reset_temp',
      'password_changed',
      'password_forgot_request',
      'customer_suspended',
      'customer_blocked',
      'customer_reactivated',
      'backup_exported',
      'backup_restored',
      'customer_deleted',
    ]) {
      assert.ok(actions.has(expectedAction), `Expected audit action ${expectedAction}`);
    }

    // 14. Verify plaintext passwords and setup keys are NEVER stored in auth-store.json
    const rawDisk = fs.readFileSync(path.join(tmpDir, 'auth-store.json'), 'utf8');
    assert.equal(rawDisk.includes('AdminPassword!2026'), false);
    assert.equal(rawDisk.includes('CustomerA_Updated!2026'), false);
    assert.equal(rawDisk.includes('CustomerB_Personal!2026'), false);
    assert.equal(rawDisk.includes(testSetupKey), false);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
