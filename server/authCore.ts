import crypto from 'node:crypto';

export type UserRole = 'admin' | 'customer';
export type AccountLicenseStatus = 'pending' | 'active' | 'suspended' | 'revoked';
export type LegacyMigrationStatus = 'not_needed' | 'pending' | 'migrated' | 'failed';
export type CommissionMode = 'fixed' | 'percent';
export type CommissionStatus = 'pending' | 'approved' | 'paid' | 'cancelled';

export type AuditActionType =
  | 'customer_created'
  | 'customer_approved'
  | 'customer_suspended'
  | 'customer_reactivated'
  | 'customer_blocked'
  | 'customer_updated'
  | 'customer_deleted'
  | 'password_reset_temp'
  | 'password_reset_token'
  | 'password_forgot_request'
  | 'password_changed'
  | 'backup_exported'
  | 'backup_restored'
  | 'seller_created'
  | 'seller_updated'
  | 'seller_activated'
  | 'seller_deactivated'
  | 'commission_config_updated'
  | 'commission_created'
  | 'commission_approved'
  | 'commission_paid'
  | 'commission_cancelled'
  | 'commission_updated'
  | 'legacy_migration_succeeded'
  | 'legacy_migration_failed';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  action: AuditActionType;
  targetUserId?: string;
  targetEmail?: string;
  summaryMg: string;
}

export interface SellerRecord {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  code: string;
  active: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SellerDto extends SellerRecord {
  totalReferredCustomers: number;
  approvedCustomersCount: number;
  pendingCustomersCount: number;
  eligibleCommissionTotal: number;
  approvedCommissionTotal: number;
  paidCommissionTotal: number;
  unpaidCommissionTotal: number;
  commissionCount: number;
}

export interface CommissionConfig {
  mode: CommissionMode;
  fixedAmount: number;
  percentage: number;
  defaultPurchaseAmount: number;
  updatedAt?: string;
}

export interface CommissionRecord {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerCode: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerRegisteredAt: string;
  customerApprovedAt: string;
  purchaseConfirmed: boolean;
  purchaseAmount: number;
  commissionMode: CommissionMode;
  commissionRateApplied: number;
  amount: number;
  status: CommissionStatus;
  notes?: string;
  approvedAt?: string;
  paidAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerUserRecord {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountLicenseStatus;
  purchaseType: 'one_time';
  passwordHash: string;
  passwordSalt: string;
  mustChangePassword?: boolean;
  tempPasswordExpiresAt?: number;
  // Seller referral attribution & purchase verification
  referredBySellerId?: string;
  referredBySellerCode?: string;
  purchaseConfirmed?: boolean;
  purchaseConfirmedAt?: string;
  purchaseAmount?: number;
  // Legacy optional fields kept read-only for backward compatibility & non-destructive migration
  gasCustomerId?: string;
  webAppUrl?: string;
  spreadsheetId?: string;
  gasPinHash?: string;
  gasPinSalt?: string;
  legacyMigrationStatus?: LegacyMigrationStatus;
  legacyMigrationError?: string;
  legacyMigratedAt?: string;
  tokenVersion: number;
  failedLoginAttempts: number;
  lockedUntil?: number;
  activatedAt?: string;
  revokedAt?: string;
  lastLoginAt?: string;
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
  hasCentralSync: boolean;
  mustChangePassword: boolean;
  activatedAt?: string;
  lastLoginAt?: string;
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
  hasPendingResetRequest: boolean;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: number;
  referredBySellerId?: string;
  referredBySellerCode?: string;
  referredBySellerName?: string;
  purchaseConfirmed: boolean;
  purchaseConfirmedAt?: string;
  purchaseAmount?: number;
  hasLegacyGasBinding: boolean;
  legacyMigrationStatus: LegacyMigrationStatus;
  legacyMigrationError?: string;
  legacyMigratedAt?: string;
  activatedAt?: string;
  revokedAt?: string;
  lastLoginAt?: string;
  lastSyncedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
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
  return /^[a-zA-Z0-9_-]{3,64}$/.test(String(id || '').trim());
}

export function normalizeSellerCode(code: string): string {
  return String(code || '').trim().toUpperCase();
}

export function isValidSellerCode(code: string): boolean {
  const norm = normalizeSellerCode(code);
  return /^[A-Z0-9][A-Z0-9_-]{3,23}$/.test(norm);
}

export function generateUniqueSellerCode(existingCodes?: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () => {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += alphabet[crypto.randomInt(alphabet.length)];
    }
    return out;
  };
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = `TV-${block()}-${block()}`;
    if (!existingCodes || !existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return `TV-${block()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function computeCommissionAmount(
  config: CommissionConfig,
  purchaseAmount?: number
): { amount: number; appliedRate: number; effectivePurchaseAmount: number } {
  const cleanPurchase =
    typeof purchaseAmount === 'number' && Number.isFinite(purchaseAmount) && purchaseAmount > 0
      ? Math.round(purchaseAmount)
      : Math.max(0, Math.round(config.defaultPurchaseAmount || 0));

  if (config.mode === 'percent') {
    const pct = Math.max(0, Math.min(100, Number(config.percentage) || 0));
    return {
      amount: Math.max(0, Math.round((cleanPurchase * pct) / 100)),
      appliedRate: pct,
      effectivePurchaseAmount: cleanPurchase,
    };
  }

  const fixed = Math.max(0, Math.round(Number(config.fixedAmount) || 0));
  return {
    amount: fixed,
    appliedRate: fixed,
    effectivePurchaseAmount: cleanPurchase,
  };
}

/**
 * Generates a high-entropy 12-character temporary password without ambiguous characters.
 */
export function generateSecureTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%*!?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  for (let i = chars.length; i < 12; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

/**
 * Strict SSRF-safe check retained only for one-time non-destructive import of legacy Apps Script data.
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
    hasCentralSync: true,
    mustChangePassword: Boolean(user.mustChangePassword),
    activatedAt: user.activatedAt,
    lastLoginAt: user.lastLoginAt,
    lastSyncedAt: user.lastSyncedAt,
    createdAt: user.createdAt,
  };
}

export function sanitizeAdminCustomer(
  user: ServerUserRecord,
  pendingResetUserIds?: Set<string>,
  sellersById?: Record<string, SellerRecord>
): AdminCustomerDto {
  const hasLegacyGasBinding = Boolean(user.webAppUrl && isStrictGasWebAppUrl(user.webAppUrl));
  const legacyMigrationStatus: LegacyMigrationStatus = user.legacyMigrationStatus
    ? user.legacyMigrationStatus
    : hasLegacyGasBinding
    ? 'pending'
    : 'not_needed';
  const linkedSeller =
    user.referredBySellerId && sellersById ? sellersById[user.referredBySellerId] : undefined;

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    purchaseType: user.purchaseType,
    hasPendingResetRequest: pendingResetUserIds ? pendingResetUserIds.has(user.id) : false,
    mustChangePassword: Boolean(user.mustChangePassword),
    tempPasswordExpiresAt: user.tempPasswordExpiresAt,
    referredBySellerId: user.referredBySellerId,
    referredBySellerCode: linkedSeller?.code ?? user.referredBySellerCode,
    referredBySellerName: linkedSeller?.fullName,
    purchaseConfirmed: Boolean(user.purchaseConfirmed),
    purchaseConfirmedAt: user.purchaseConfirmedAt,
    purchaseAmount: user.purchaseAmount,
    hasLegacyGasBinding,
    legacyMigrationStatus,
    legacyMigrationError: user.legacyMigrationError,
    legacyMigratedAt: user.legacyMigratedAt,
    activatedAt: user.activatedAt,
    revokedAt: user.revokedAt,
    lastLoginAt: user.lastLoginAt,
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
