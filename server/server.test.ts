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

test('seller referral codes, commission eligibility & workflow, anti-tampering, legacy migration tracking, and backup/restore', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tantanavola-seller-test-'));
  const originalFetch = globalThis.fetch;
  const testSetupKey = 'SellerTestKey!2026';
  const server = await new Promise<http.Server>((resolve) => {
    const { app, store } = createServerApp({ dataDir: tmpDir, adminSetupKey: testSetupKey });
    // Seed a legacy GAS user directly in store to verify migration failure observability cleanly
    void store.createUserInternal({
      email: 'legacy@example.mg',
      fullName: 'Mpanjifa Taloha',
      password: 'LegacyUser!2026',
      role: 'customer',
      status: 'active',
      webAppUrl: 'https://script.google.com/macros/s/FAKE_LEGACY_ENDPOINT/exec',
      gasCustomerId: 'legacy-slug-1',
    });
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const api = async (
      route: string,
      opts: { method?: string; body?: unknown; cookie?: string | null } = {}
    ) => {
      const headers: Record<string, string> = {};
      if (opts.method && opts.method !== 'GET') {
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

    // Bootstrap Admin
    const boot = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        email: 'admin@tantanavola.mg',
        fullName: 'Mpitantana',
        password: 'AdminSeller!2026',
        setupKey: testSetupKey,
      },
    });
    assert.equal(boot.status, 201);
    const adminCookie = extractCookieValue(boot.setCookie);
    assert.ok(adminCookie);

    // 1. Default commission config starts at 0 (never invented)
    const initialCommRes = await api('/api/admin/commissions', { cookie: adminCookie });
    assert.equal(initialCommRes.status, 200);
    assert.equal(
      (initialCommRes.json.commissionConfig as { fixedAmount: number }).fixedAmount,
      0
    );

    // Admin configures fixed 12,000 Ar commission
    const cfgRes = await api('/api/admin/commission-config', {
      method: 'PATCH',
      cookie: adminCookie,
      body: { mode: 'fixed', fixedAmount: 12000, defaultPurchaseAmount: 50000 },
    });
    assert.equal(cfgRes.status, 200);

    // 2. Admin creates Seller 1 (auto-generated code) & Seller 2 (inactive)
    const createSel1 = await api('/api/admin/sellers', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: 'Hery Mpivarotra',
        email: 'hery.seller@example.mg',
        phone: '0341234567',
      },
    });
    assert.equal(createSel1.status, 201);
    const sel1 = createSel1.json.seller as { id: string; code: string; active: boolean };
    assert.match(sel1.code, /^TV-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(sel1.active, true);

    const createSel2 = await api('/api/admin/sellers', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        fullName: 'Mpivarotra Naato',
        code: 'TV-INACTIVE-01',
        active: false,
      },
    });
    assert.equal(createSel2.status, 201);

    // Duplicate seller code rejected
    const dupSellerCode = await api('/api/admin/sellers', {
      method: 'POST',
      cookie: adminCookie,
      body: { fullName: 'Hafa', code: sel1.code.toLowerCase() },
    });
    assert.equal(dupSellerCode.status, 409);

    // 3. Invalid, inactive, and self-referral seller codes rejected cleanly
    const badCodeReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'c1@example.mg',
        fullName: 'Mpanjifa 1',
        password: 'Password!2026',
        sellerCode: 'TV-DOES-NOT-EXIST',
      },
    });
    assert.equal(badCodeReg.status, 400);
    assert.equal(badCodeReg.json.errorCode, 'INVALID_SELLER_CODE');

    const inactiveCodeReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'c1@example.mg',
        fullName: 'Mpanjifa 1',
        password: 'Password!2026',
        sellerCode: 'TV-INACTIVE-01',
      },
    });
    assert.equal(inactiveCodeReg.status, 400);
    assert.equal(inactiveCodeReg.json.errorCode, 'INACTIVE_SELLER_CODE');

    const selfRefReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'hery.seller@example.mg',
        fullName: 'Hery Self',
        password: 'Password!2026',
        sellerCode: sel1.code,
      },
    });
    assert.equal(selfRefReg.status, 400);
    assert.equal(selfRefReg.json.errorCode, 'SELF_REFERRAL_NOT_ALLOWED');

    // 4. Customer registration WITHOUT seller code succeeds as independent pending customer
    const regIndep = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'indep@example.mg',
        fullName: 'Mpanjifa Tsy Miankina',
        password: 'IndepPassword!2026',
        referredBySellerId: sel1.id, // Spoofed client attribution MUST be ignored!
      },
    });
    assert.equal(regIndep.status, 201);
    assert.equal(regIndep.json.referredBySellerCode, undefined);

    // 5. Customer registration WITH valid seller code (lowercase accepted & normalized)
    const regRef = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'referred@example.mg',
        fullName: 'Mpanjifa Nentina',
        password: 'RefPassword!2026',
        sellerCode: sel1.code.toLowerCase(),
      },
    });
    assert.equal(regRef.status, 201);
    assert.equal(regRef.json.referredBySellerCode, sel1.code);

    // Duplicate email rejected
    const dupReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'referred@example.mg',
        fullName: 'Duplicate',
        password: 'RefPassword!2026',
      },
    });
    assert.equal(dupReg.status, 409);

    // Pending registration creates ZERO commissions
    const commsAfterPending = await api('/api/admin/commissions', { cookie: adminCookie });
    assert.equal((commsAfterPending.json.commissions as unknown[]).length, 0);

    // Find customer IDs from admin list
    const listCusts = await api('/api/admin/customers', { cookie: adminCookie });
    const custs = listCusts.json.customers as Array<{
      id: string;
      email: string;
      referredBySellerId?: string;
      referredBySellerCode?: string;
      purchaseConfirmed: boolean;
      hasLegacyGasBinding: boolean;
      legacyMigrationStatus: string;
    }>;
    const indepCust = custs.find((c) => c.email === 'indep@example.mg')!;
    const refCust = custs.find((c) => c.email === 'referred@example.mg')!;
    const legacyCust = custs.find((c) => c.email === 'legacy@example.mg')!;

    assert.equal(indepCust.referredBySellerId, undefined);
    assert.equal(refCust.referredBySellerId, sel1.id);
    assert.equal(refCust.referredBySellerCode, sel1.code);
    assert.equal(refCust.purchaseConfirmed, false);
    assert.equal(legacyCust.hasLegacyGasBinding, true);
    assert.equal(legacyCust.legacyMigrationStatus, 'pending');
    assert.equal('webAppUrl' in legacyCust, false);

    // 6. Approving WITHOUT purchaseConfirmed=true must NOT create commission yet
    const activateNoConfirm = await api(`/api/admin/customers/${refCust.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'active', purchaseConfirmed: false },
    });
    assert.equal(activateNoConfirm.status, 200);
    assert.equal(activateNoConfirm.json.commissionCreated, undefined);
    assert.equal(
      ((await api('/api/admin/commissions', { cookie: adminCookie })).json.commissions as unknown[])
        .length,
      0
    );

    // 7. Confirming purchase + active status creates exactly ONE commission
    const confirmPurchase = await api(`/api/admin/customers/${refCust.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'active', purchaseConfirmed: true, purchaseAmount: 50000 },
    });
    assert.equal(confirmPurchase.status, 200);
    const createdComm = confirmPurchase.json.commissionCreated as {
      id: string;
      amount: number;
      status: string;
      sellerId: string;
    };
    assert.ok(createdComm);
    assert.equal(createdComm.amount, 12000);
    assert.equal(createdComm.status, 'pending');
    assert.equal(createdComm.sellerId, sel1.id);

    // Re-approving / calling PATCH again must NOT create a duplicate commission
    const repeatConfirm = await api(`/api/admin/customers/${refCust.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'active', purchaseConfirmed: true, purchaseAmount: 50000 },
    });
    assert.equal(repeatConfirm.status, 200);
    assert.equal(repeatConfirm.json.commissionCreated, undefined);
    assert.equal(
      ((await api('/api/admin/commissions', { cookie: adminCookie })).json.commissions as unknown[])
        .length,
      1
    );

    // 8. Referred customer can log in with their own password (NOT forced to change) & cannot access admin APIs
    const loginRef = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'referred@example.mg', password: 'RefPassword!2026' },
    });
    assert.equal(loginRef.status, 200);
    assert.equal((loginRef.json.user as { mustChangePassword: boolean }).mustChangePassword, false);
    const refCookie = extractCookieValue(loginRef.setCookie);
    assert.equal((await api('/api/admin/sellers', { cookie: refCookie })).status, 403);
    assert.equal((await api('/api/admin/commissions', { cookie: refCookie })).status, 403);

    // 9. Commission workflow: pending -> approved -> paid; paid commission cannot be tampered with
    const approveComm = await api(`/api/admin/commissions/${createdComm.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'approved', notes: 'Voamarina ny kaomisiona' },
    });
    assert.equal(approveComm.status, 200);
    assert.equal((approveComm.json.commission as { status: string }).status, 'approved');

    const payComm = await api(`/api/admin/commissions/${createdComm.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'paid' },
    });
    assert.equal(payComm.status, 200);
    assert.equal((payComm.json.commission as { status: string }).status, 'paid');

    const tamperPaid = await api(`/api/admin/commissions/${createdComm.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'cancelled', amount: 999999 },
    });
    assert.equal(tamperPaid.status, 400);
    assert.equal(tamperPaid.json.errorCode, 'COMMISSION_FINALIZED');

    // Verify Seller stats updated accurately
    const sellersAfterPay = await api('/api/admin/sellers', { cookie: adminCookie });
    const sel1Stats = (sellersAfterPay.json.sellers as Array<{
      id: string;
      totalReferredCustomers: number;
      approvedCustomersCount: number;
      paidCommissionTotal: number;
      unpaidCommissionTotal: number;
    }>).find((s) => s.id === sel1.id)!;
    assert.equal(sel1Stats.totalReferredCustomers, 1);
    assert.equal(sel1Stats.approvedCustomersCount, 1);
    assert.equal(sel1Stats.paidCommissionTotal, 12000);
    assert.equal(sel1Stats.unpaidCommissionTotal, 0);

    // 10. Legacy GAS migration failure tracking: mock fetch failing on script.google.com, pull succeeds centrally & records failed status
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.startsWith('https://script.google.com/')) {
        throw new Error('GAS endpoint unreachable test');
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const legacyLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'legacy@example.mg', password: 'LegacyUser!2026' },
    });
    assert.equal(legacyLogin.status, 200);
    const legacyCookie = extractCookieValue(legacyLogin.setCookie);
    const legacyPull = await api('/api/sync/pull', { method: 'POST', cookie: legacyCookie, body: {} });
    assert.equal(legacyPull.status, 200);

    const custsAfterPull = (await api('/api/admin/customers', { cookie: adminCookie })).json
      .customers as Array<{ email: string; legacyMigrationStatus: string }>;
    assert.equal(
      custsAfterPull.find((c) => c.email === 'legacy@example.mg')?.legacyMigrationStatus,
      'failed'
    );

    // 11. Centralized Backup exports sellers, commissionConfig & commissions and restores them cleanly
    const fullBackup = await api('/api/admin/backup', { cookie: adminCookie });
    assert.equal(fullBackup.status, 200);
    const bkp = fullBackup.json.backup as { sellers: unknown[]; commissions: unknown[] };
    assert.equal(bkp.sellers.length, 2);
    assert.equal(bkp.commissions.length, 1);
    const restoreFull = await api('/api/admin/restore', {
      method: 'POST',
      cookie: adminCookie,
      body: { backup: fullBackup.json.backup },
    });
    assert.equal(restoreFull.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
