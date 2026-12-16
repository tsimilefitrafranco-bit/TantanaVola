import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNextLoginRateLimit,
  generateSecureTemporaryPassword,
  hashGasPinCompat,
  hashPasswordScrypt,
  isStrictGasWebAppUrl,
  sanitizeAdminCustomer,
  sanitizePublicUser,
  signSessionToken,
  verifyPasswordScrypt,
  verifySessionToken,
  type ServerUserRecord,
} from './authCore.ts';

test('scrypt password hashing never stores plaintext and validates with timing-safe equality', () => {
  const secretPass = 'TantanaVola#2026!';
  const { hash, salt } = hashPasswordScrypt(secretPass);
  assert.notEqual(hash, secretPass);
  assert.ok(hash.length >= 64);
  assert.ok(salt.length >= 16);
  assert.equal(verifyPasswordScrypt(secretPass, salt, hash), true);
  assert.equal(verifyPasswordScrypt('diso-teny-miafina', salt, hash), false);
});

test('signed session token validates integrity, expiration, and rejects tampering', () => {
  const secret = 'test-signing-secret-0123456789abcdef';
  const now = 1_700_000_000_000;
  const token = signSessionToken({ sub: 'usr_1', tv: 2, role: 'customer' }, secret, 60_000, now);

  const verified = verifySessionToken(token, secret, now + 10_000);
  assert.ok(verified);
  assert.equal(verified?.sub, 'usr_1');
  assert.equal(verified?.tv, 2);

  // Tamper payload
  const [body, sig] = token.split('.');
  const fakePayload = Buffer.from(
    JSON.stringify({ sub: 'usr_1', tv: 2, role: 'admin', iat: now, exp: now + 60_000 })
  ).toString('base64url');
  assert.equal(verifySessionToken(`${fakePayload}.${sig}`, secret, now + 10_000), null);
  assert.equal(verifySessionToken(`${body}.invalidsig`, secret, now + 10_000), null);

  // Expired
  assert.equal(verifySessionToken(token, secret, now + 65_000), null);
});

test('SSRF protection permits only HTTPS Google Apps Script domains and rejects local/private/arbitrary hosts', () => {
  assert.equal(
    isStrictGasWebAppUrl('https://script.google.com/macros/s/AKfycbzDemoScriptId/exec'),
    true
  );
  assert.equal(
    isStrictGasWebAppUrl('https://script.googleusercontent.com/macros/echo?user_content_key=abc'),
    true
  );

  // Reject unsafe schemes, loopback, metadata IPs, private LANs, and third-party hosts
  for (const bad of [
    'http://script.google.com/macros/s/abc/exec',
    'https://localhost:3000/api/auth/me',
    'https://127.0.0.1/admin',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.1/internal',
    'https://192.168.1.50/router',
    'https://evil.example.com/steal',
    'https://user:pass@script.google.com/macros/s/abc/exec',
  ]) {
    assert.equal(isStrictGasWebAppUrl(bad), false, `Expected false for ${bad}`);
  }
});

test('sanitizePublicUser and sanitizeAdminCustomer strip hashes, salts, and legacy Google Apps Script bindings', () => {
  const internalUser: ServerUserRecord = {
    id: 'usr_cust_a',
    email: 'a@example.com',
    fullName: 'Mpanjifa A',
    role: 'customer',
    status: 'active',
    purchaseType: 'one_time',
    mustChangePassword: true,
    tempPasswordExpiresAt: 1_800_000_000_000,
    passwordHash: 'secret_hash_hex',
    passwordSalt: 'secret_salt_hex',
    gasCustomerId: 'cust_a_slug',
    webAppUrl: 'https://script.google.com/macros/s/SECRET_DEPLOYMENT_URL/exec',
    spreadsheetId: '1AbcPrivateSpreadsheetId',
    gasPinHash: 'secret_gas_pin_hash',
    gasPinSalt: 'secret_gas_pin_salt',
    tokenVersion: 3,
    failedLoginAttempts: 0,
    lastLoginAt: '2026-01-02T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const dto = sanitizePublicUser(internalUser) as unknown as Record<string, unknown>;
  assert.equal(dto.hasCentralSync, true);
  assert.equal(dto.mustChangePassword, true);
  assert.equal(dto.lastLoginAt, '2026-01-02T00:00:00.000Z');
  assert.equal(dto.passwordHash, undefined);
  assert.equal(dto.passwordSalt, undefined);
  assert.equal(dto.webAppUrl, undefined);
  assert.equal(dto.spreadsheetId, undefined);
  assert.equal(dto.gasPinHash, undefined);
  assert.equal(dto.gasPinSalt, undefined);
  assert.equal(dto.gasCustomerId, undefined);

  const adminDto = sanitizeAdminCustomer(internalUser) as unknown as Record<string, unknown>;
  assert.equal(adminDto.mustChangePassword, true);
  assert.equal(adminDto.passwordHash, undefined);
  assert.equal(adminDto.webAppUrl, undefined);
  assert.equal(adminDto.spreadsheetId, undefined);
});

test('generateSecureTemporaryPassword creates 12-char mixed-entropy passwords', () => {
  const p1 = generateSecureTemporaryPassword();
  const p2 = generateSecureTemporaryPassword();
  assert.equal(p1.length, 12);
  assert.notEqual(p1, p2);
  assert.match(p1, /[A-Z]/);
  assert.match(p1, /[a-z]/);
  assert.match(p1, /[2-9]/);
  assert.match(p1, /[@#$%*!?]/);
});

test('login rate limit locks after 5 consecutive failures and gas PIN hash matches 1000-round digest', () => {
  let state: { failedLoginAttempts: number; lockedUntil?: number } = { failedLoginAttempts: 0 };
  for (let i = 0; i < 4; i++) {
    state = computeNextLoginRateLimit(state.failedLoginAttempts, state.lockedUntil, 1000);
    assert.equal(state.lockedUntil, undefined);
  }
  state = computeNextLoginRateLimit(state.failedLoginAttempts, state.lockedUntil, 1000);
  assert.equal(state.failedLoginAttempts, 5);
  assert.ok(typeof state.lockedUntil === 'number' && state.lockedUntil > 1000);

  const gasHash = hashGasPinCompat('pin-secret', 'salt-1');
  assert.equal(gasHash.length, 64);
  assert.equal(gasHash, hashGasPinCompat('pin-secret', 'salt-1'));
});

import {
  computeCommissionAmount,
  generateUniqueSellerCode,
  isValidSellerCode,
  normalizeSellerCode,
} from './authCore.ts';

test('seller code generator produces unique high-entropy codes and validates formats', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const code = generateUniqueSellerCode(seen);
    assert.equal(isValidSellerCode(code), true);
    assert.equal(seen.has(code), false);
    seen.add(code);
  }
  assert.equal(normalizeSellerCode('  tv-ab12-cd34 '), 'TV-AB12-CD34');
  assert.equal(isValidSellerCode('TV-AB12-CD34'), true);
  assert.equal(isValidSellerCode('AB'), false);
  assert.equal(isValidSellerCode('bad code!'), false);
});

test('computeCommissionAmount computes fixed and percentage commissions without inventing defaults', () => {
  assert.deepEqual(
    computeCommissionAmount({ mode: 'fixed', fixedAmount: 0, percentage: 0, defaultPurchaseAmount: 0 }),
    { amount: 0, appliedRate: 0, effectivePurchaseAmount: 0 }
  );
  assert.deepEqual(
    computeCommissionAmount({ mode: 'fixed', fixedAmount: 10000, percentage: 0, defaultPurchaseAmount: 50000 }),
    { amount: 10000, appliedRate: 10000, effectivePurchaseAmount: 50000 }
  );
  assert.deepEqual(
    computeCommissionAmount(
      { mode: 'percent', fixedAmount: 0, percentage: 15, defaultPurchaseAmount: 40000 },
      60000
    ),
    { amount: 9000, appliedRate: 15, effectivePurchaseAmount: 60000 }
  );
});
