import crypto from 'node:crypto';

export type UserRole = 'admin' | 'customer';
export type AccountLicenseStatus = 'pending' | 'active' | 'suspended' | 'revoked';

export interface ServerUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  passwordHash: string;
  passwordSalt: string;
  gasCustomerId: string;
  webAppUrl: string;
  spreadsheetId: string;
  gasPinHash: string;
  gasPinSalt: string;
  tokenVersion: number;
  failedLoginAttempts: number;
  lockedUntil?: number;
  activatedAt?: string;
  revokedAt?: string;
  lastSyncedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: number;
  used: boolean;
  createdAt: string;
  requestedBy: 'user' | 'admin';
}

export interface SessionTokenPayload {
  sub: string;
  tv: number;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface PublicUserDto {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  hasRemoteSync: boolean;
  activatedAt?: string;
  lastSyncedAt?: string;
  createdAt: string;
}

export interface AdminCustomerDto {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  gasCustomerId: string;
  webAppUrl: string;
  spreadsheetId: string;
  hasGasConfigured: boolean;
  hasPendingResetRequest: boolean;
  activatedAt?: string;
  revokedAt?: string;
  lastSyncedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

export function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const norm = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm) && norm.length <= 160;
}

export function isStrongEnoughPassword(password: string): boolean {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

export function isValidCustomerSlug(id: string): boolean {
  return /^[a-zA-Z0-9_-]{3,48}$/.test(String(id || '').trim());
}

/**
 * Strict SSRF-safe check for Google Apps Script Web App URLs.
 * Only permits HTTPS URLs hosted on script.google.com or script.googleusercontent.com.
 */
export function isStrictGasWebAppUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return host === 'script.google.com' || host === 'script.googleusercontent.com';
  } catch {
    return false;
  }
}

export function hashPasswordScrypt(
  password: string,
  existingSalt?: string
): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return {
    hash: derived.toString('hex'),
    salt,
  };
}

export function verifyPasswordScrypt(
  password: string,
  salt: string,
  expectedHex: string
): boolean {
  if (!password || !salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Generates an iterated salted SHA-256 hash matching apps-script/Code.gs Utilities.computeDigest compatibility.
 */
export function hashGasPinCompat(secret: string, salt: string): string {
  let current = `${salt}:${secret}`;
  for (let i = 0; i < 1000; i++) {
    current = sha256Hex(current);
  }
  return current;
}

export function signSessionToken(
  payload: Omit<SessionTokenPayload, 'iat' | 'exp'>,
  secret: string,
  ttlMs: number = SESSION_TTL_MS,
  nowMs: number = Date.now()
): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    iat: nowMs,
    exp: nowMs + ttlMs,
  };
  const encodedBody = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedBody, 'utf8')
    .digest('base64url');
  return `${encodedBody}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMs: number = Date.now()
): SessionTokenPayload | null {
  if (!token || !secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedBody, sig] = parts;
  if (!encodedBody || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(encodedBody, 'utf8')
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encodedBody, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;

    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.tv !== 'number' ||
      (parsed.role !== 'admin' && parsed.role !== 'customer') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowMs
    ) {
      return null;
    }

    return parsed as SessionTokenPayload;
  } catch {
    return null;
  }
}

export function sanitizePublicUser(user: ServerUserRecord): PublicUserDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    purchaseType: user.purchaseType,
    hasRemoteSync: Boolean(user.webAppUrl && isStrictGasWebAppUrl(user.webAppUrl)),
    activatedAt: user.activatedAt,
    lastSyncedAt: user.lastSyncedAt,
    createdAt: user.createdAt,
  };
}

export function sanitizeAdminCustomer(
  user: ServerUserRecord,
  pendingResetUserIds?: Set<string>
): AdminCustomerDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    purchaseType: user.purchaseType,
    gasCustomerId: user.gasCustomerId,
    webAppUrl: user.webAppUrl,
    spreadsheetId: user.spreadsheetId,
    hasGasConfigured: Boolean(user.webAppUrl && isStrictGasWebAppUrl(user.webAppUrl)),
    hasPendingResetRequest: pendingResetUserIds ? pendingResetUserIds.has(user.id) : false,
    activatedAt: user.activatedAt,
    revokedAt: user.revokedAt,
    lastSyncedAt: user.lastSyncedAt,
    notes: user.notes,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function computeNextLoginRateLimit(
  failedAttempts: number,
  lockedUntil?: number,
  nowMs: number = Date.now()
): { failedLoginAttempts: number; lockedUntil?: number } {
  const base = lockedUntil && lockedUntil <= nowMs ? 0 : failedAttempts;
  const next = base + 1;
  if (next >= LOGIN_MAX_ATTEMPTS) {
    return {
      failedLoginAttempts: next,
      lockedUntil: nowMs + LOGIN_LOCKOUT_MS,
    };
  }
  return {
    failedLoginAttempts: next,
    lockedUntil: undefined,
  };
}
