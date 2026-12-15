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

test('full backend access control, customer approval, data isolation, revocation, and recovery suite', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tantanavola-srv-test-'));
  const originalFetch = globalThis.fetch;
  const outboundGasTargets: string[] = [];
  const testSetupKey = 'TestSetupKey!2026';
  const server = await new Promise<http.Server>((resolve) => {
    const { app } = createServerApp({ dataDir: tmpDir, adminSetupKey: testSetupKey });
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Helper for API calls using real server before mocking external GAS outbound fetch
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
    assert.equal((await api('/api/sync/pull', { method: 'POST', body: {} })).status, 401);
    assert.equal((await api('/api/sync/batch', { method: 'POST', body: {} })).status, 401);

    // CSRF header missing on mutating route must fail
    const csrfBlocked = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'a@b.com', password: 'password123' },
      omitCsrf: true,
    });
    assert.equal(csrfBlocked.status, 403);

    // 2. Nonexistent account (e.g. arbitrary email/password) MUST be rejected with 401
    const unknownLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'mail@mail.mail', password: 'AnyPassword!123' },
    });
    assert.equal(unknownLogin.status, 401);
    assert.equal(unknownLogin.json.errorCode, 'INVALID_CREDENTIALS');
    assert.equal(extractCookieValue(unknownLogin.setCookie), null);

    // 3. Initial admin bootstrap MUST fail without valid setupKey, succeeds once with valid key, then locks permanently
    const bootStatus = await api('/api/auth/bootstrap-status');
    assert.equal(bootStatus.json.needsAdminSetup, true);

    const bootMissingKey = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        email: 'intruder@example.com',
        fullName: 'Tsiory',
        password: 'IntruderPassword!1',
      },
    });
    assert.equal(bootMissingKey.status, 403);
    assert.equal(bootMissingKey.json.errorCode, 'INVALID_SETUP_KEY');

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

    // 3. Public visitor self-registration defaults to 'pending' and NEVER gets immediate access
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
    assert.equal(extractCookieValue(visitorLogin.setCookie), null);

    // 4. Admin creates Customer A & Customer B with isolated Google Apps Script URLs
    const createCustA = await api('/api/admin/customers', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        email: 'cust-a@example.mg',
        fullName: 'Mpanjifa A',
        password: 'CustomerA!2026',
        status: 'active',
        webAppUrl: 'https://script.google.com/macros/s/CUST_A_SCRIPT/exec',
        spreadsheetId: 'sheet-id-a',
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
        password: 'CustomerB!2026',
        status: 'active',
        webAppUrl: 'https://script.google.com/macros/s/CUST_B_SCRIPT/exec',
        spreadsheetId: 'sheet-id-b',
      },
    });
    assert.equal(createCustB.status, 201);
    const custBId = String((createCustB.json.customer as { id: string }).id);

    // Customer A logs in and cannot access admin panel (403)
    const loginA = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    assert.equal(loginA.status, 200);
    const cookieA = extractCookieValue(loginA.setCookie);
    assert.ok(cookieA);
    assert.equal((loginA.json.user as Record<string, unknown>).webAppUrl, undefined);

    const forbiddenAdmin = await api('/api/admin/customers', { cookie: cookieA });
    assert.equal(forbiddenAdmin.status, 403);

    // 5. Customer isolation: Even if Customer A injects Customer B's customerId & malicious URL in body,
    // server ignores browser values and targets ONLY Customer A's bound Apps Script URL!
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const target = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith('https://script.google.com/')) {
        outboundGasTargets.push(target);
        const bodyParsed = JSON.parse(String(init?.body || '{}')) as { action?: string; customerId?: string };
        assert.notEqual(bodyParsed.customerId, custBId);
        if (bodyParsed.action === 'authenticate') {
          return new Response(
            JSON.stringify({ ok: true, data: { sessionToken: 'gas_tok_a' } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (bodyParsed.action === 'pullAll') {
          return new Response(
            JSON.stringify({ ok: true, data: { ledger: { profile: { fullName: 'Mpanjifa A' } } } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const spoofedPull = await api('/api/sync/pull', {
      method: 'POST',
      cookie: cookieA,
      body: {
        customerId: custBId,
        spreadsheetId: 'sheet-id-b',
        webAppUrl: 'https://script.google.com/macros/s/CUST_B_SCRIPT/exec',
      },
    });
    assert.equal(spoofedPull.status, 200);
    assert.ok(
      outboundGasTargets.length > 0 &&
        outboundGasTargets.every((u) => u === 'https://script.google.com/macros/s/CUST_A_SCRIPT/exec'),
      `Expected only CUST_A_SCRIPT, got: ${outboundGasTargets.join(', ')}`
    );

    // Wrong password for existing user MUST be rejected with 401
    const wrongPassA = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'WrongPassword!999' },
    });
    assert.equal(wrongPassA.status, 401);
    assert.equal(wrongPassA.json.errorCode, 'INVALID_CREDENTIALS');
    assert.equal(extractCookieValue(wrongPassA.setCookie), null);

    // 6. Admin suspends Customer A -> existing session rejected AND login fails with ACCOUNT_SUSPENDED
    const suspendA = await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'suspended' },
    });
    assert.equal(suspendA.status, 200);
    assert.ok([401, 403].includes((await api('/api/auth/me', { cookie: cookieA })).status));
    const suspendedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    assert.equal(suspendedLogin.status, 403);
    assert.equal(suspendedLogin.json.errorCode, 'ACCOUNT_SUSPENDED');

    // Admin revokes Customer A -> existing session cookie A is immediately rejected (403)
    const revokeA = await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'revoked' },
    });
    assert.equal(revokeA.status, 200);

    assert.ok([401, 403].includes((await api('/api/auth/me', { cookie: cookieA })).status));
    assert.ok(
      [401, 403].includes(
        (await api('/api/sync/pull', { method: 'POST', cookie: cookieA, body: {} })).status
      )
    );
    const revokedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    assert.equal(revokedLogin.status, 403);
    assert.equal(revokedLogin.json.errorCode, 'ACCOUNT_REVOKED');

    // 7. Re-activate Customer A + Password recovery flow invalidates prior session tokens
    await api(`/api/admin/customers/${custAId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { status: 'active' },
    });
    const loginA2 = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    const cookieA2 = extractCookieValue(loginA2.setCookie);
    assert.equal((await api('/api/auth/me', { cookie: cookieA2 })).status, 200);

    const resetGen = await api(`/api/admin/customers/${custAId}/reset-token`, {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    assert.equal(resetGen.status, 200);
    const resetToken = String(resetGen.json.resetToken);

    const resetComplete = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'CustomerA_New!2026' },
    });
    assert.equal(resetComplete.status, 200);

    // Single-use token replay fails
    const resetReplay = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'CustomerA_Another!2026' },
    });
    assert.equal(resetReplay.status, 400);

    // Old session cookieA2 invalidated by password reset tokenVersion bump
    assert.equal((await api('/api/auth/me', { cookie: cookieA2 })).status, 401);

    // Old password rejected, new password works
    const oldLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA!2026' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-a@example.mg', password: 'CustomerA_New!2026' },
    });
    assert.equal(newLogin.status, 200);
    const cookieA3 = extractCookieValue(newLogin.setCookie);

    // 8. Secure logout invalidates session on server even if client replays cookieA3
    const logoutRes = await api('/api/auth/logout', {
      method: 'POST',
      cookie: cookieA3,
      body: {},
    });
    assert.equal(logoutRes.status, 200);
    assert.equal((await api('/api/auth/me', { cookie: cookieA3 })).status, 401);

    // 9. Admin can delete non-admin customer account (blocks admin deletion)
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
    const deletedBLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'cust-b@example.mg', password: 'CustomerB!2026' },
    });
    assert.equal(deletedBLogin.status, 401);

    // 10. Verify plaintext password is NEVER stored on disk in auth-store.json
    const rawDisk = fs.readFileSync(path.join(tmpDir, 'auth-store.json'), 'utf8');
    assert.equal(rawDisk.includes('AdminPassword!2026'), false);
    assert.equal(rawDisk.includes('CustomerA_New!2026'), false);
    assert.equal(rawDisk.includes('CustomerB!2026'), false);
    assert.equal(rawDisk.includes(testSetupKey), false);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
