import type { LedgerData, SyncOperation } from '../src/types/finance.ts';
import {
  type AccountLicenseStatus,
  type CommissionConfig,
  type CommissionMode,
  type CommissionRecord,
  type CommissionStatus,
  type SellerRecord,
  type ServerUserRecord,
  SESSION_TTL_MS,
  TEMP_PASSWORD_TTL_MS,
  computeNextLoginRateLimit,
  generateSecureTemporaryPassword,
  isStrictGasWebAppUrl,
  isStrongEnoughPassword,
  isValidEmail,
  isValidSellerCode,
  normalizeEmail,
  normalizeSellerCode,
  parseCookieHeader,
  sanitizeAdminCustomer,
  sanitizePublicUser,
  signSessionToken,
  verifyPasswordScrypt,
  verifySessionToken,
} from './authCore.ts';
import { invalidateUserGasSession, proxyPullUserLedger } from './gasProxy.ts';
import {
  CentralizedLedgerRepository,
  type CustomerLedgerRepository,
  type StoredCustomerLedger,
  isSafeUserId,
} from './ledgerRepository.ts';
import { ServerAuthStore, isStorageError } from './store.ts';

const SESSION_COOKIE_NAME = 'tv_session';
const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;

export interface NormalizedApiRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  bodyText?: string | null;
  parsedBody?: unknown;
  ip?: string;
}

export interface NormalizedApiResponse {
  statusCode: number;
  headers: Record<string, string>;
  multiValueHeaders?: Record<string, string[]>;
  body: string;
}

export function normalizeApiPath(rawPath: string | undefined): string {
  const clean = (rawPath || '/api').split('?')[0] || '/api';
  if (clean === '/.netlify/functions/api' || clean === '/.netlify/functions/api/') {
    return '/api';
  }
  if (clean.startsWith('/.netlify/functions/api/')) {
    return `/api/${clean.slice('/.netlify/functions/api/'.length)}`;
  }
  if (clean === '/api' || clean.startsWith('/api/')) {
    return clean;
  }
  return clean.startsWith('/') ? `/api${clean}` : `/api/${clean}`;
}

function getHeader(headers: Record<string, string>, name: string): string {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && v) return v;
  }
  return '';
}

function isHttpsRequest(headers: Record<string, string>): boolean {
  const xfProto = (
    getHeader(headers, 'x-forwarded-proto') ||
    getHeader(headers, 'cloudfront-forwarded-proto')
  ).toLowerCase();
  if (xfProto.split(',')[0].trim() === 'https') return true;
  const origin = getHeader(headers, 'origin').toLowerCase();
  if (origin.startsWith('https://')) return true;
  const netlifyUrl = (process.env.URL || process.env.DEPLOY_PRIME_URL || '').toLowerCase();
  if (netlifyUrl.startsWith('https://') && getHeader(headers, 'x-nf-request-id')) {
    return true;
  }
  return false;
}

function buildSetSessionCookie(headers: Record<string, string>, token: string): string {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(headers)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function buildClearSessionCookie(headers: Record<string, string>): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isHttpsRequest(headers)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function extractRequestToken(headers: Record<string, string>): string | null {
  const authHeader = getHeader(headers, 'authorization');
  if (authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookieHeader(getHeader(headers, 'cookie'));
  return cookies[SESSION_COOKIE_NAME] || null;
}

function resolveAppOrigin(headers: Record<string, string>): string {
  const envUrl = (
    process.env.APP_URL ||
    process.env.URL ||
    process.env.DEPLOY_PRIME_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const proto = isHttpsRequest(headers) ? 'https' : 'http';
  const host = (
    getHeader(headers, 'x-forwarded-host') ||
    getHeader(headers, 'host') ||
    'localhost:3000'
  )
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function isRecoveryEmailConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || '').trim() && (process.env.MAIL_FROM || '').trim());
}

async function sendRecoveryEmailIfConfigured(
  toEmail: string,
  fullName: string,
  resetUrl: string
): Promise<boolean> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const mailFrom = (process.env.MAIL_FROM || '').trim();
  if (!apiKey || !mailFrom) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: mailFrom,
        to: [toEmail],
        subject: 'TantanaVola — Fanavaozana teny miafina',
        text: `Salama ${fullName},\n\nNisy nangataka fanavaozana teny miafina ho an'ny kaontinao TantanaVola.\nSokafy ity rohy ity ao anatin'ny 15 minitra hanavaozana ny teny miafinao:\n${resetUrl}\n\nRaha tsy ianao no nangataka izany dia aza raharahiana ity hafatra ity.`,
      }),
    });
    return res.ok;
  } catch (err) {
    console.error(
      '[TantanaVola] Failed sending recovery email:',
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

export class ApiRuntimeContext {
  readonly bootstrapFailures = new Map<string, { count: number; lockedUntil?: number }>();
}

function parseJsonPayload(req: NormalizedApiRequest):
  | {
      ok: true;
      data: Record<string, unknown>;
    }
  | {
      ok: false;
      statusCode: number;
      errorCode: string;
      messageMg: string;
    } {
  if (req.parsedBody !== undefined) {
    if (req.parsedBody && typeof req.parsedBody === 'object' && !Array.isArray(req.parsedBody)) {
      return { ok: true, data: req.parsedBody as Record<string, unknown> };
    }
    return { ok: true, data: {} };
  }
  const raw = req.bodyText || '';
  if (!raw.trim()) return { ok: true, data: {} };
  if (Buffer.byteLength(raw, 'utf8') > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      errorCode: 'PAYLOAD_TOO_LARGE',
      messageMg: 'Lehibe loatra ny angona nalefa.',
    };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, data: parsed as Record<string, unknown> };
    }
    return { ok: true, data: {} };
  } catch {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'INVALID_JSON',
      messageMg: 'Tsy ara-dalàna ny endriky ny angona JSON nalefa.',
    };
  }
}

export async function handleApiRequest(
  req: NormalizedApiRequest,
  store: ServerAuthStore,
  runtimeCtx: ApiRuntimeContext = new ApiRuntimeContext(),
  ledgerRepo?: CustomerLedgerRepository
): Promise<NormalizedApiResponse> {
  const method = (req.method || 'GET').toUpperCase();
  const apiPath = normalizeApiPath(req.path);
  const activeLedgerRepo =
    ledgerRepo ?? new CentralizedLedgerRepository({ dataDir: store.getDataDir() });

  const baseHeaders: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    'Content-Type': 'application/json; charset=utf-8',
  };
  const setCookies: string[] = [];

  const allowedOrigins = new Set(
    String(process.env.CORS_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const origin = getHeader(req.headers, 'origin');
  if (origin && allowedOrigins.has(origin)) {
    baseHeaders['Access-Control-Allow-Origin'] = origin;
    baseHeaders['Access-Control-Allow-Credentials'] = 'true';
    baseHeaders['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Requested-With';
    baseHeaders['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, DELETE, OPTIONS';
    baseHeaders['Vary'] = 'Origin';
  }

  const respond = (statusCode: number, payload: unknown): NormalizedApiResponse => ({
    statusCode,
    headers: baseHeaders,
    multiValueHeaders: setCookies.length > 0 ? { 'set-cookie': setCookies } : undefined,
    body: JSON.stringify(payload),
  });

  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: baseHeaders,
      body: '',
    };
  }

  try {
    // Health endpoint verifies active storage availability for BOTH auth and centralized ledgers
    if (method === 'GET' && apiPath === '/api/health') {
      const health = await store.checkHealth();
      await activeLedgerRepo.checkHealth();
      return respond(200, {
        ok: true,
        service: 'TantanaVola',
        storage: health.storage,
        consistency: health.storage === 'netlify-blobs-strong' ? 'strong' : 'local',
        centralizedLedgers: true,
        needsAdminSetup: store.needsAdminSetup(),
      });
    }

    await store.ensureReady();

    // CSRF & Origin guard on mutating endpoints
    if (method !== 'GET' && method !== 'HEAD') {
      const hasBearer = getHeader(req.headers, 'authorization').startsWith('Bearer ');
      const hasCustomHeader = getHeader(req.headers, 'x-requested-with') === 'TantanaVola-App';
      if (!hasBearer && !hasCustomHeader) {
        return respond(403, {
          ok: false,
          errorCode: 'CSRF_HEADER_REQUIRED',
          messageMg: 'Voasakana ny fangatahana tsy ara-dalàna.',
        });
      }

      if (origin) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const requestHost = (
            getHeader(req.headers, 'x-forwarded-host') || getHeader(req.headers, 'host')
          )
            .split(',')[0]
            .trim()
            .toLowerCase();

          const trustedHosts = new Set<string>();
          if (requestHost) trustedHosts.add(requestHost);
          for (const candidateUrl of [
            process.env.APP_URL,
            process.env.URL,
            process.env.DEPLOY_PRIME_URL,
            process.env.DEPLOY_URL,
          ]) {
            if (candidateUrl) {
              try {
                trustedHosts.add(new URL(candidateUrl).host.toLowerCase());
              } catch {
                // Ignore malformed URL env var
              }
            }
          }

          if (!trustedHosts.has(originHost) && !allowedOrigins.has(origin)) {
            return respond(403, {
              ok: false,
              errorCode: 'ORIGIN_MISMATCH',
              messageMg: 'Tsy azo ekena ity loharano ity.',
            });
          }
        } catch {
          return respond(403, {
            ok: false,
            errorCode: 'INVALID_ORIGIN',
            messageMg: 'Tsy ara-dalàna ny loharano.',
          });
        }
      }
    }

    const authenticateActiveUser = ():
      | { ok: true; user: ServerUserRecord }
      | { ok: false; statusCode: number; payload: Record<string, unknown> } => {
      const token = extractRequestToken(req.headers);
      if (!token) {
        return {
          ok: false,
          statusCode: 401,
          payload: {
            ok: false,
            errorCode: 'UNAUTHORIZED',
            messageMg: 'Mila miditra amin’ny kaontinao aloha ianao.',
          },
        };
      }

      const payload = verifySessionToken(token, store.getSigningSecret());
      if (!payload) {
        setCookies.push(buildClearSessionCookie(req.headers));
        return {
          ok: false,
          statusCode: 401,
          payload: {
            ok: false,
            errorCode: 'INVALID_SESSION',
            messageMg: 'Tapitra na tsy manan-kery ny fidiranao. Midira indray azafady.',
          },
        };
      }

      const user = store.findUserById(payload.sub);
      if (!user || user.tokenVersion !== payload.tv) {
        setCookies.push(buildClearSessionCookie(req.headers));
        return {
          ok: false,
          statusCode: 401,
          payload: {
            ok: false,
            errorCode: 'SESSION_REVOKED',
            messageMg: 'Nivoaka na tapitra ny fidiranao. Midira indray azafady.',
          },
        };
      }

      if (user.status !== 'active') {
        setCookies.push(buildClearSessionCookie(req.headers));
        const statusMeta: Record<string, { code: string; msg: string }> = {
          pending: {
            code: 'ACCOUNT_PENDING',
            msg: 'Mbola miandry fanamarinana avy amin’ny mpitantana ny kaontinao.',
          },
          suspended: {
            code: 'ACCOUNT_SUSPENDED',
            msg: 'Naato vetivety ny fahazoan-dalana amin’ity kaonty ity. Mifandraisa amin’ny mpitantana.',
          },
          revoked: {
            code: 'ACCOUNT_REVOKED',
            msg: 'Voasakana na nesorina ny fahazoan-dalana amin’ity kaonty ity.',
          },
        };
        const meta = statusMeta[user.status] || statusMeta.revoked;
        return {
          ok: false,
          statusCode: 403,
          payload: {
            ok: false,
            errorCode: meta.code,
            messageMg: meta.msg,
          },
        };
      }

      return { ok: true, user };
    };

    const requireAdmin = ():
      | { ok: true; user: ServerUserRecord }
      | { ok: false; statusCode: number; payload: Record<string, unknown> } => {
      const auth = authenticateActiveUser();
      if (!auth.ok) return auth;
      if (auth.user.role !== 'admin') {
        return {
          ok: false,
          statusCode: 403,
          payload: {
            ok: false,
            errorCode: 'ADMIN_REQUIRED',
            messageMg: 'Ny mpitantana ihany no mahazo alalana hanao izany.',
          },
        };
      }
      return auth;
    };

    // =====================================================================
    // PUBLIC & AUTH ROUTES
    // =====================================================================

    if (method === 'GET' && apiPath === '/api/auth/bootstrap-status') {
      return respond(200, {
        ok: true,
        needsAdminSetup: store.needsAdminSetup(),
        envAdminConfigError: store.hasEnvAdminConfigError(),
      });
    }

    if (method === 'POST' && apiPath === '/api/auth/bootstrap-admin') {
      if (!store.needsAdminSetup()) {
        return respond(403, {
          ok: false,
          errorCode: 'ALREADY_BOOTSTRAPPED',
          messageMg: 'Efa voaforona ny kaonty mpitantana fototra.',
        });
      }

      const clientIp =
        req.ip || getHeader(req.headers, 'x-nf-client-connection-ip') || 'unknown';
      const rl = runtimeCtx.bootstrapFailures.get(clientIp);
      const nowMs = Date.now();
      if (rl?.lockedUntil && rl.lockedUntil > nowMs) {
        return respond(429, {
          ok: false,
          errorCode: 'RATE_LIMITED',
          messageMg: 'Fanandramana diso matetika loatra. Andraso 5 minitra.',
        });
      }

      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const setupKey = String(body.setupKey || '');
      if (!store.verifyAdminSetupKey(setupKey)) {
        const nextCount = (rl && (!rl.lockedUntil || rl.lockedUntil <= nowMs) ? rl.count : 0) + 1;
        runtimeCtx.bootstrapFailures.set(clientIp, {
          count: nextCount,
          lockedUntil: nextCount >= 5 ? nowMs + 5 * 60 * 1000 : undefined,
        });
        return respond(403, {
          ok: false,
          errorCode: 'INVALID_SETUP_KEY',
          messageMg:
            'Diso na tsy ampy ny kaody fananganana mpitantana avy amin’ny lohamilina.',
        });
      }

      const email = String(body.email || '');
      const fullName = String(body.fullName || '');
      const password = String(body.password || '');

      if (!isValidEmail(email)) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_EMAIL',
          messageMg: 'Tsy ara-dalàna ny adiresy mailaka.',
        });
      }
      if (!isStrongEnoughPassword(password)) {
        return respond(400, {
          ok: false,
          errorCode: 'WEAK_PASSWORD',
          messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
        });
      }

      try {
        const admin = await store.bootstrapInitialAdmin({ email, fullName, password, setupKey });
        runtimeCtx.bootstrapFailures.delete(clientIp);
        const token = signSessionToken(
          { sub: admin.id, tv: admin.tokenVersion, role: admin.role },
          store.getSigningSecret()
        );
        setCookies.push(buildSetSessionCookie(req.headers, token));
        return respond(201, {
          ok: true,
          user: sanitizePublicUser(admin),
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'BOOTSTRAP_FAILED';
        return respond(code === 'ALREADY_BOOTSTRAPPED' || code === 'INVALID_SETUP_KEY' ? 403 : 400, {
          ok: false,
          errorCode: code,
          messageMg: 'Tsy afaka namorona ny kaonty mpitantana.',
        });
      }
    }

    if (method === 'POST' && apiPath === '/api/auth/register') {
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const email = String(body.email || '');
      const fullName = String(body.fullName || '');
      const password = String(body.password || '');
      const rawSellerCode = typeof body.sellerCode === 'string' ? body.sellerCode.trim() : '';

      if (!isValidEmail(email)) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_EMAIL',
          messageMg: 'Tsy ara-dalàna ny adiresy mailaka.',
        });
      }
      if (!fullName.trim()) {
        return respond(400, {
          ok: false,
          errorCode: 'MISSING_NAME',
          messageMg: 'Soraty ny anaranao feno.',
        });
      }
      if (!isStrongEnoughPassword(password)) {
        return respond(400, {
          ok: false,
          errorCode: 'WEAK_PASSWORD',
          messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
        });
      }

      let resolvedSeller: SellerRecord | undefined;
      if (rawSellerCode) {
        const normalizedCode = normalizeSellerCode(rawSellerCode);
        if (!isValidSellerCode(normalizedCode)) {
          return respond(400, {
            ok: false,
            errorCode: 'INVALID_SELLER_CODE',
            messageMg: 'Tsy manan-kery ny kaodin’ny mpivarotra nampidirina.',
          });
        }
        const candidateSeller = store.findSellerByCode(normalizedCode);
        if (!candidateSeller) {
          return respond(400, {
            ok: false,
            errorCode: 'INVALID_SELLER_CODE',
            messageMg: 'Tsy hita ao amin’ny rafitra io kaodin’ny mpivarotra io.',
          });
        }
        if (!candidateSeller.active) {
          return respond(400, {
            ok: false,
            errorCode: 'INACTIVE_SELLER_CODE',
            messageMg: 'Tsy miasa intsony io kaodin’ny mpivarotra io.',
          });
        }
        if (
          candidateSeller.email &&
          normalizeEmail(candidateSeller.email) === normalizeEmail(email)
        ) {
          return respond(400, {
            ok: false,
            errorCode: 'SELF_REFERRAL_NOT_ALLOWED',
            messageMg: 'Tsy azo atao ny mampiasa ny kaodin’ny tenanao manokana.',
          });
        }
        resolvedSeller = candidateSeller;
      }

      try {
        // Note: Never trust client-supplied referredBySellerId or status; customer sets their own personal password
        const created = await store.createUserInternal({
          email,
          fullName,
          password,
          role: 'customer',
          status: 'pending',
          mustChangePassword: false,
          purchaseConfirmed: false,
          referredBySellerId: resolvedSeller?.id,
          referredBySellerCode: resolvedSeller?.code,
        });
        await store.recordAuditLog({
          actorId: created.id,
          actorEmail: created.email,
          action: 'customer_created',
          targetUserId: created.id,
          targetEmail: created.email,
          summaryMg: resolvedSeller
            ? `Nangataka kaonty vaovao i ${created.fullName} tamin’ny alalan’ny mpivarotra ${resolvedSeller.fullName} (${resolvedSeller.code}).`
            : `Nangataka kaonty vaovao tsy miankina i ${created.fullName} (miandry fankatoavana).`,
        });
        return respond(201, {
          ok: true,
          pendingApproval: true,
          referredBySellerCode: resolvedSeller?.code,
          messageMg:
            'Voaray ny fangatahana kaonty. Mila fanamarinana fividianana sy fankatoavana avy amin’ny mpitantana aloha vao afaka miditra.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'REGISTER_ERROR';
        if (code === 'EMAIL_EXISTS') {
          return respond(409, {
            ok: false,
            errorCode: 'EMAIL_EXISTS',
            messageMg: 'Efa misy kaonty mampiasa io mailaka io.',
          });
        }
        return respond(400, {
          ok: false,
          errorCode: code,
          messageMg: 'Tsy tontosa ny fisoratana anarana.',
        });
      }
    }

    if (method === 'POST' && apiPath === '/api/auth/login') {
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const email = normalizeEmail(String(body.email || ''));
      const password = String(body.password || '');

      if (!isValidEmail(email) || !password) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_CREDENTIALS',
          messageMg: 'Ampidiro ny mailaka sy ny teny miafina.',
        });
      }

      const user = store.findUserByEmail(email);
      if (!user) {
        return respond(401, {
          ok: false,
          errorCode: 'INVALID_CREDENTIALS',
          messageMg: 'Diso ny mailaka na ny teny miafina.',
        });
      }

      const nowMs = Date.now();
      if (user.lockedUntil && user.lockedUntil > nowMs) {
        const waitSec = Math.ceil((user.lockedUntil - nowMs) / 1000);
        return respond(429, {
          ok: false,
          errorCode: 'RATE_LIMITED',
          messageMg: `Voahidy vetivety noho ny fanandramana diso matetika. Andraso ${waitSec} segondra.`,
        });
      }

      const validPass = verifyPasswordScrypt(password, user.passwordSalt, user.passwordHash);
      if (!validPass) {
        const rl = computeNextLoginRateLimit(
          user.failedLoginAttempts,
          user.lockedUntil,
          nowMs
        );
        await store.updateUser(user.id, rl);
        return respond(401, {
          ok: false,
          errorCode: 'INVALID_CREDENTIALS',
          messageMg: 'Diso ny mailaka na ny teny miafina.',
        });
      }

      if (
        user.mustChangePassword &&
        user.tempPasswordExpiresAt &&
        nowMs > user.tempPasswordExpiresAt
      ) {
        setCookies.push(buildClearSessionCookie(req.headers));
        return respond(401, {
          ok: false,
          errorCode: 'TEMP_PASSWORD_EXPIRED',
          messageMg:
            'Efa tapitra ny fe-potoana (24 ora) ho an’ny teny miafina vonjimaika. Mifandraisa amin’ny mpitantana hahazoana vaovao.',
        });
      }

      if (user.status !== 'active') {
        if (user.failedLoginAttempts > 0 || user.lockedUntil) {
          await store.updateUser(user.id, { failedLoginAttempts: 0, lockedUntil: undefined });
        }
        setCookies.push(buildClearSessionCookie(req.headers));
        const statusMeta: Record<string, { code: string; msg: string }> = {
          pending: {
            code: 'ACCOUNT_PENDING',
            msg: 'Mbola tsy nankatoavina ny kaontinao. Andraso ny fanamafisan’ny mpitantana aorian’ny fividianana.',
          },
          suspended: {
            code: 'ACCOUNT_SUSPENDED',
            msg: 'Naato vetivety ity kaonty ity. Mifandraisa amin’ny mpitantana.',
          },
          revoked: {
            code: 'ACCOUNT_REVOKED',
            msg: 'Voasakana na nesorina ny fahazoan-dalana amin’ity kaonty ity.',
          },
        };
        const meta = statusMeta[user.status] || statusMeta.revoked;
        return respond(403, {
          ok: false,
          errorCode: meta.code,
          messageMg: meta.msg,
        });
      }

      const updatedUser =
        (await store.updateUser(user.id, {
          failedLoginAttempts: 0,
          lockedUntil: undefined,
          lastLoginAt: new Date(nowMs).toISOString(),
        })) || user;

      const token = signSessionToken(
        { sub: updatedUser.id, tv: updatedUser.tokenVersion, role: updatedUser.role },
        store.getSigningSecret()
      );
      setCookies.push(buildSetSessionCookie(req.headers, token));

      return respond(200, {
        ok: true,
        user: sanitizePublicUser(updatedUser),
      });
    }

    if (method === 'POST' && apiPath === '/api/auth/logout') {
      const token = extractRequestToken(req.headers);
      if (token) {
        const payload = verifySessionToken(token, store.getSigningSecret());
        if (payload) {
          await store.updateUser(payload.sub, { bumpTokenVersion: true });
          invalidateUserGasSession(payload.sub);
        }
      }
      setCookies.push(buildClearSessionCookie(req.headers));
      return respond(200, { ok: true, messageMg: 'Tafavoaka soa aman-tsara ianao.' });
    }

    if (method === 'GET' && apiPath === '/api/auth/me') {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      return respond(200, {
        ok: true,
        authenticated: true,
        user: sanitizePublicUser(auth.user),
      });
    }

    if (method === 'POST' && apiPath === '/api/auth/forgot-password') {
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const email = normalizeEmail(String(bodyRes.data.email || ''));
      if (!isValidEmail(email)) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_EMAIL',
          messageMg: 'Ampidiro ny adiresy mailaka manan-kery.',
        });
      }

      const emailConfigured = isRecoveryEmailConfigured();
      let emailed = false;
      const user = store.findUserByEmail(email);

      if (user) {
        const { rawToken } = await store.createPasswordResetToken(user.id, 'user');
        if (emailConfigured) {
          const resetUrl = `${resolveAppOrigin(req.headers)}/?resetToken=${encodeURIComponent(rawToken)}`;
          emailed = await sendRecoveryEmailIfConfigured(user.email, user.fullName, resetUrl);
        }
        await store.recordAuditLog({
          actorId: user.id,
          actorEmail: user.email,
          action: 'password_forgot_request',
          targetUserId: user.id,
          targetEmail: user.email,
          summaryMg: emailed
            ? `Nangataka fanavaozana teny miafina i ${user.fullName} (nalefa tamin’ny mailaka).`
            : `Nangataka fanavaozana teny miafina i ${user.fullName} (miandry fanampiana avy amin’ny mpitantana).`,
        });
      }

      if (!emailConfigured) {
        return respond(200, {
          ok: true,
          emailSent: false,
          messageMg:
            'Voaray ny fangatahana. Tsy mbola mandeha ny fandefasana mailaka mandeha ho azy eo amin’ny lohamilina, koa mifandraisa amin’ny mpitantana TantanaVola mba hahazoana teny miafina vonjimaika na rohy fanavaozana.',
        });
      }

      return respond(200, {
        ok: true,
        emailSent: emailed,
        messageMg: emailed
          ? 'Raha voasoratra ao amin’ny rafitra ny mailakao dia nalefa tamin’ny mailaka ny rohy fanavaozana teny miafina (manan-kery 15 minitra).'
          : 'Voaray ny fangatahana, saingy tsy nahomby ny fandefasana mailaka. Mifandraisa amin’ny mpitantana TantanaVola hahazoana teny miafina vonjimaika.',
      });
    }

    if (method === 'POST' && apiPath === '/api/auth/reset-password') {
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const token = String(bodyRes.data.token || '').trim();
      const newPassword = String(bodyRes.data.newPassword || '');
      if (!token || !isStrongEnoughPassword(newPassword)) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_RESET_PAYLOAD',
          messageMg:
            'Ilaina ny kaody fanavaozana sy teny miafina vaovao (8 tarehin-tsoratra farafahakeliny).',
        });
      }

      const updated = await store.consumePasswordResetToken(token, newPassword);
      if (!updated) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_OR_EXPIRED_TOKEN',
          messageMg: 'Tsy manan-kery na efa tapitra ny kaody fanavaozana teny miafina.',
        });
      }

      invalidateUserGasSession(updated.id);
      await store.recordAuditLog({
        actorId: updated.id,
        actorEmail: updated.email,
        action: 'password_changed',
        targetUserId: updated.id,
        targetEmail: updated.email,
        summaryMg: `Nanavao teny miafina tamin’ny alalan’ny kaody fanavaozana i ${updated.fullName}.`,
      });
      setCookies.push(buildClearSessionCookie(req.headers));
      return respond(200, {
        ok: true,
        messageMg:
          'Voaova soa aman-tsara ny teny miafinao. Afaka miditra amin’ny teny miafina vaovao ianao izao.',
      });
    }

    if (method === 'POST' && apiPath === '/api/auth/change-password') {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);

      const currentPassword = String(bodyRes.data.currentPassword || '');
      const newPassword = String(bodyRes.data.newPassword || '');
      const user = auth.user;

      if (!verifyPasswordScrypt(currentPassword, user.passwordSalt, user.passwordHash)) {
        return respond(401, {
          ok: false,
          errorCode: 'WRONG_CURRENT_PASSWORD',
          messageMg: 'Diso ny teny miafina ankehitriny.',
        });
      }
      if (!isStrongEnoughPassword(newPassword)) {
        return respond(400, {
          ok: false,
          errorCode: 'WEAK_PASSWORD',
          messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.',
        });
      }
      if (user.mustChangePassword && newPassword === currentPassword) {
        return respond(400, {
          ok: false,
          errorCode: 'SAME_AS_TEMPORARY',
          messageMg:
            'Tsy maintsy misafidy teny miafina vaovao hafa noho ny teny miafina vonjimaika ianao.',
        });
      }

      const updated = await store.updateUser(user.id, {
        newPassword,
        mustChangePassword: false,
        tempPasswordExpiresAt: undefined,
      });
      if (!updated) {
        return respond(404, { ok: false, messageMg: 'Tsy hita ny kaonty.' });
      }

      await store.recordAuditLog({
        actorId: updated.id,
        actorEmail: updated.email,
        action: 'password_changed',
        targetUserId: updated.id,
        targetEmail: updated.email,
        summaryMg: `Nanova ny teny miafin’ny kaontiny i ${updated.fullName}.`,
      });

      const freshToken = signSessionToken(
        { sub: updated.id, tv: updated.tokenVersion, role: updated.role },
        store.getSigningSecret()
      );
      setCookies.push(buildSetSessionCookie(req.headers, freshToken));
      return respond(200, {
        ok: true,
        user: sanitizePublicUser(updated),
        messageMg: 'Voaova soa aman-tsara ny teny miafinao.',
      });
    }

    // =====================================================================
    // PROTECTED CENTRALIZED CUSTOMER LEDGER ROUTES
    // =====================================================================

    if (
      method === 'POST' &&
      (apiPath === '/api/sync/ping' ||
        apiPath === '/api/sync/pull' ||
        apiPath === '/api/sync/batch')
    ) {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      if (auth.user.mustChangePassword) {
        return respond(403, {
          ok: false,
          errorCode: 'PASSWORD_CHANGE_REQUIRED',
          messageMg:
            'Mila manova ny teny miafina vonjimaika aloha ianao vao afaka miditra amin’ny angonao.',
        });
      }

      if (apiPath === '/api/sync/ping') {
        await activeLedgerRepo.checkHealth();
        return respond(200, {
          ok: true,
          data: {
            customerId: auth.user.id,
            backendVersion: '2.0.0-central',
          },
          messageMg: 'Mifandray tsara amin’ny tahiry foibe TantanaVola.',
        });
      }

      if (apiPath === '/api/sync/pull') {
        let stored = await activeLedgerRepo.getCustomerLedger(auth.user.id);

        // Non-destructive one-time legacy migration from old Google Apps Script binding if present
        if (
          !stored &&
          auth.user.webAppUrl &&
          isStrictGasWebAppUrl(auth.user.webAppUrl) &&
          auth.user.legacyMigrationStatus !== 'migrated'
        ) {
          try {
            const legacyRes = await proxyPullUserLedger(auth.user);
            const legacyLedger =
              legacyRes.ok &&
              legacyRes.data &&
              typeof legacyRes.data === 'object' &&
              'ledger' in (legacyRes.data as Record<string, unknown>)
                ? ((legacyRes.data as { ledger?: Partial<LedgerData> | null }).ledger ?? null)
                : null;
            if (legacyRes.ok) {
              if (legacyLedger) {
                await activeLedgerRepo.syncCustomerOperations({
                  userId: auth.user.id,
                  fullName: auth.user.fullName,
                  operations: [],
                  snapshotLedger: legacyLedger,
                });
                stored = await activeLedgerRepo.getCustomerLedger(auth.user.id);
              }
              await store.updateUser(auth.user.id, {
                legacyMigrationStatus: 'migrated',
                legacyMigrationError: undefined,
                legacyMigratedAt: new Date().toISOString(),
              });
              await store.recordAuditLog({
                actorId: auth.user.id,
                actorEmail: auth.user.email,
                action: 'legacy_migration_succeeded',
                targetUserId: auth.user.id,
                targetEmail: auth.user.email,
                summaryMg: legacyLedger
                  ? `Tafafindra soa aman-tsara avy amin’ny Google Sheets taloha ny tahirim-bolan’i ${auth.user.fullName}.`
                  : `Tsy nahitana rakitra taloha tao amin’ny Google Sheets ho an’i ${auth.user.fullName} (voamarika ho vita ny fifindrana).`,
              });
            } else {
              const reason = legacyRes.messageMg || legacyRes.errorCode || 'GAS_ERROR';
              await store.updateUser(auth.user.id, {
                legacyMigrationStatus: 'failed',
                legacyMigrationError: reason.slice(0, 200),
              });
              await store.recordAuditLog({
                actorId: auth.user.id,
                actorEmail: auth.user.email,
                action: 'legacy_migration_failed',
                targetUserId: auth.user.id,
                targetEmail: auth.user.email,
                summaryMg: `Tsy nahomby ny fakana angona taloha avy amin’ny Google Sheets ho an’i ${auth.user.fullName}: ${reason}`,
              });
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Tsy nifandray tamin’ny Google Sheets taloha';
            await store.updateUser(auth.user.id, {
              legacyMigrationStatus: 'failed',
              legacyMigrationError: errMsg.slice(0, 200),
            });
            await store.recordAuditLog({
              actorId: auth.user.id,
              actorEmail: auth.user.email,
              action: 'legacy_migration_failed',
              targetUserId: auth.user.id,
              targetEmail: auth.user.email,
              summaryMg: `Tsy nahomby ny fifindrana avy amin’ny Google Sheets ho an’i ${auth.user.fullName}: ${errMsg.slice(0, 140)}`,
            });
          }
        }

        await store.updateUser(auth.user.id, { lastSyncedAt: new Date().toISOString() });
        return respond(200, {
          ok: true,
          data: {
            ledger: stored?.ledger ?? null,
            updatedAt: stored?.updatedAt ?? null,
            serverVersion: '2.0.0-central',
          },
        });
      }

      if (apiPath === '/api/sync/batch') {
        const bodyRes = parseJsonPayload(req);
        if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
        const operations = Array.isArray(bodyRes.data.operations)
          ? (bodyRes.data.operations as SyncOperation[])
          : [];
        const snapshotLedger =
          bodyRes.data.snapshotLedger && typeof bodyRes.data.snapshotLedger === 'object'
            ? (bodyRes.data.snapshotLedger as Partial<LedgerData>)
            : undefined;

        const synced = await activeLedgerRepo.syncCustomerOperations({
          userId: auth.user.id,
          fullName: auth.user.fullName,
          operations,
          snapshotLedger,
        });
        await store.updateUser(auth.user.id, { lastSyncedAt: new Date().toISOString() });
        return respond(200, {
          ok: true,
          data: synced,
          messageMg: 'Voatahiry sy nifandrindra tsara ao amin’ny tahiry foibe TantanaVola.',
        });
      }
    }

    // =====================================================================
    // ADMINISTRATOR SELLER & COMMISSION ROUTES
    // =====================================================================

    if (method === 'GET' && apiPath === '/api/admin/sellers') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      return respond(200, {
        ok: true,
        sellers: store.listSellersWithStats(),
        commissionConfig: store.getCommissionConfig(),
      });
    }

    if (method === 'POST' && apiPath === '/api/admin/sellers') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      try {
        const created = await store.createSeller({
          fullName: String(body.fullName || ''),
          email: body.email ? String(body.email) : undefined,
          phone: body.phone ? String(body.phone) : undefined,
          code: body.code ? String(body.code) : undefined,
          active: body.active !== undefined ? Boolean(body.active) : true,
          notes: body.notes ? String(body.notes) : undefined,
        });

        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'seller_created',
          summaryMg: `Namorona mpivarotra vaovao: ${created.fullName} (Kaody: ${created.code}).`,
        });

        const dto = store.listSellersWithStats().find((s) => s.id === created.id);
        return respond(201, {
          ok: true,
          seller: dto,
          messageMg: `Voaforona ny mpivarotra ${created.fullName} (Kaody: ${created.code}).`,
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'SELLER_CREATE_FAILED';
        const msgMap: Record<string, string> = {
          MISSING_SELLER_NAME: 'Ampidiro ny anaran’ny mpivarotra.',
          INVALID_EMAIL: 'Tsy ara-dalàna ny adiresy mailaky ny mpivarotra.',
          INVALID_SELLER_CODE_FORMAT:
            'Ny kaodin’ny mpivarotra dia tokony ho litera na isa 4 hatramin’ny 24.',
          SELLER_CODE_EXISTS: 'Efa misy mpivarotra mampiasa io kaody io.',
        };
        return respond(code === 'SELLER_CODE_EXISTS' ? 409 : 400, {
          ok: false,
          errorCode: code,
          messageMg: msgMap[code] || 'Tsy tontosa ny famoronana mpivarotra.',
        });
      }
    }

    const adminSellerMatch = apiPath.match(/^\/api\/admin\/sellers\/([^/]+)$/);
    if (adminSellerMatch && method === 'PATCH') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const sellerId = decodeURIComponent(adminSellerMatch[1]);
      const existingSeller = store.findSellerById(sellerId);
      if (!existingSeller) {
        return respond(404, {
          ok: false,
          errorCode: 'SELLER_NOT_FOUND',
          messageMg: 'Tsy hita ny mpivarotra.',
        });
      }

      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;
      const prevActive = existingSeller.active;

      try {
        const updated = await store.updateSeller(sellerId, {
          fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
          email: body.email !== undefined ? String(body.email) : undefined,
          phone: body.phone !== undefined ? String(body.phone) : undefined,
          notes: body.notes !== undefined ? String(body.notes) : undefined,
          active: body.active !== undefined ? Boolean(body.active) : undefined,
          code: body.code !== undefined ? String(body.code) : undefined,
          regenerateCode: Boolean(body.regenerateCode),
        });
        if (!updated) {
          return respond(404, { ok: false, messageMg: 'Tsy hita ny mpivarotra.' });
        }

        const auditAction =
          body.active !== undefined && Boolean(body.active) !== prevActive
            ? updated.active
              ? 'seller_activated'
              : 'seller_deactivated'
            : 'seller_updated';
        const summaryMg =
          auditAction === 'seller_activated'
            ? `Naverina miasa ny mpivarotra ${updated.fullName} (${updated.code}).`
            : auditAction === 'seller_deactivated'
            ? `Naato ny mpivarotra ${updated.fullName} (${updated.code}).`
            : `Nanavao ny mombamomba ny mpivarotra ${updated.fullName} (${updated.code}).`;

        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: auditAction,
          summaryMg,
        });

        const dto = store.listSellersWithStats().find((s) => s.id === updated.id);
        return respond(200, {
          ok: true,
          seller: dto,
          messageMg: 'Voavao soa aman-tsara ny mombamomba ny mpivarotra.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'SELLER_UPDATE_FAILED';
        const msgMap: Record<string, string> = {
          MISSING_SELLER_NAME: 'Ampidiro ny anaran’ny mpivarotra.',
          INVALID_EMAIL: 'Tsy ara-dalàna ny adiresy mailaka.',
          INVALID_SELLER_CODE_FORMAT:
            'Ny kaodin’ny mpivarotra dia tokony ho litera na isa 4 hatramin’ny 24.',
          SELLER_CODE_EXISTS: 'Efa misy mpivarotra mampiasa io kaody io.',
        };
        return respond(code === 'SELLER_CODE_EXISTS' ? 409 : 400, {
          ok: false,
          errorCode: code,
          messageMg: msgMap[code] || 'Tsy tontosa ny fanavaozana mpivarotra.',
        });
      }
    }

    if (method === 'GET' && apiPath === '/api/admin/commissions') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      return respond(200, {
        ok: true,
        commissions: store.listCommissions(),
        commissionConfig: store.getCommissionConfig(),
        sellers: store.listSellersWithStats(),
      });
    }

    if (method === 'PATCH' && apiPath === '/api/admin/commission-config') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const mode = body.mode as CommissionMode | undefined;
      if (mode !== undefined && mode !== 'fixed' && mode !== 'percent') {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_COMMISSION_MODE',
          messageMg: 'Safidio na vola raikitra (Ar) na isan-jato (%).',
        });
      }

      const fixedAmount =
        body.fixedAmount !== undefined ? Number(body.fixedAmount) : undefined;
      const percentage =
        body.percentage !== undefined ? Number(body.percentage) : undefined;
      const defaultPurchaseAmount =
        body.defaultPurchaseAmount !== undefined
          ? Number(body.defaultPurchaseAmount)
          : undefined;

      if (
        (fixedAmount !== undefined && (!Number.isFinite(fixedAmount) || fixedAmount < 0)) ||
        (percentage !== undefined &&
          (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)) ||
        (defaultPurchaseAmount !== undefined &&
          (!Number.isFinite(defaultPurchaseAmount) || defaultPurchaseAmount < 0))
      ) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_COMMISSION_CONFIG',
          messageMg: 'Tsy ara-dalàna ny sandan’ny kaomisiona nampidirina.',
        });
      }

      const updated = await store.updateCommissionConfig({
        mode,
        fixedAmount,
        percentage,
        defaultPurchaseAmount,
      });

      await store.recordAuditLog({
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: 'commission_config_updated',
        summaryMg:
          updated.mode === 'percent'
            ? `Nanova ny fitsipiky ny kaomisiona ho ${updated.percentage}% (vidy fototra ${updated.defaultPurchaseAmount} Ar).`
            : `Nanova ny fitsipiky ny kaomisiona ho ${updated.fixedAmount} Ar raikitra.`,
      });

      return respond(200, {
        ok: true,
        commissionConfig: updated,
        messageMg: 'Voatahiry soa aman-tsara ny fandrindrana kaomisiona.',
      });
    }

    const adminCommissionMatch = apiPath.match(/^\/api\/admin\/commissions\/([^/]+)$/);
    if (adminCommissionMatch && method === 'PATCH') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const commissionId = decodeURIComponent(adminCommissionMatch[1]);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const status = body.status as CommissionStatus | undefined;
      if (
        status !== undefined &&
        status !== 'pending' &&
        status !== 'approved' &&
        status !== 'paid' &&
        status !== 'cancelled'
      ) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_COMMISSION_STATUS',
          messageMg: 'Satan’ny kaomisiona tsy ara-dalàna.',
        });
      }

      try {
        const res = await store.updateCommission(commissionId, {
          status,
          amount: body.amount !== undefined ? Number(body.amount) : undefined,
          notes: body.notes !== undefined ? String(body.notes) : undefined,
        });
        if (!res) {
          return respond(404, {
            ok: false,
            errorCode: 'COMMISSION_NOT_FOUND',
            messageMg: 'Tsy hita io kaomisiona io.',
          });
        }

        const { commission, prevStatus } = res;
        let auditAction: Parameters<ServerAuthStore['recordAuditLog']>[0]['action'] =
          'commission_updated';
        let summaryMg = `Nanavao kaomisiona ho an’i ${commission.sellerName} (${commission.amount} Ar).`;
        if (commission.status !== prevStatus) {
          if (commission.status === 'approved') {
            auditAction = 'commission_approved';
            summaryMg = `Nankatoa kaomisiona ${commission.amount} Ar ho an’i ${commission.sellerName} (mpanjifa: ${commission.customerEmail}).`;
          } else if (commission.status === 'paid') {
            auditAction = 'commission_paid';
            summaryMg = `Nanamarika ho efa voaloa ny kaomisiona ${commission.amount} Ar ho an’i ${commission.sellerName}.`;
          } else if (commission.status === 'cancelled') {
            auditAction = 'commission_cancelled';
            summaryMg = `Nanafoana kaomisiona ho an’i ${commission.sellerName} (mpanjifa: ${commission.customerEmail}).`;
          }
        }

        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: auditAction,
          targetUserId: commission.customerId,
          targetEmail: commission.customerEmail,
          summaryMg,
        });

        return respond(200, {
          ok: true,
          commission,
          messageMg: 'Voavao soa aman-tsara ny kaomisiona.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'COMMISSION_UPDATE_FAILED';
        const msgMap: Record<string, string> = {
          COMMISSION_FINALIZED: 'Efa voaloa na nofoanana ity kaomisiona ity ka tsy azo ovaina intsony.',
          INVALID_COMMISSION_TRANSITION: 'Tsy azo atao io fiovan’ny satan’ny kaomisiona io.',
          INVALID_COMMISSION_AMOUNT: 'Tsy ara-dalàna ny sandan’ny kaomisiona.',
        };
        return respond(400, {
          ok: false,
          errorCode: code,
          messageMg: msgMap[code] || 'Tsy tontosa ny fanavaozana ny kaomisiona.',
        });
      }
    }

    // =====================================================================
    // ADMINISTRATOR CUSTOMER MANAGEMENT, RECOVERY, AUDIT & BACKUP ROUTES
    // =====================================================================

    if (method === 'GET' && apiPath === '/api/admin/customers') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const pendingResets = store.getPendingResetUserIds();
      const sellersMap = store.getSellersMap();
      const users = store
        .listAllUsers()
        .map((u) => sanitizeAdminCustomer(u, pendingResets, sellersMap));
      return respond(200, { ok: true, customers: users });
    }

    if (method === 'POST' && apiPath === '/api/admin/customers') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const body = bodyRes.data;

      const email = String(body.email || '');
      const fullName = String(body.fullName || '');
      const generateTemporary = Boolean(body.generateTemporaryPassword);
      const requireChange = Boolean(body.requirePasswordChange);
      const suppliedPassword = String(body.password || '');
      const password = generateTemporary ? generateSecureTemporaryPassword() : suppliedPassword;
      const statusRaw = String(body.status || 'active');
      const status: AccountLicenseStatus =
        statusRaw === 'pending' || statusRaw === 'suspended' || statusRaw === 'revoked'
          ? statusRaw
          : 'active';
      const notes = body.notes ? String(body.notes) : undefined;
      const rawSellerCode = typeof body.sellerCode === 'string' ? body.sellerCode.trim() : '';
      const purchaseConfirmed =
        body.purchaseConfirmed !== undefined
          ? Boolean(body.purchaseConfirmed)
          : status === 'active';
      const purchaseAmount =
        body.purchaseAmount !== undefined && Number.isFinite(Number(body.purchaseAmount))
          ? Math.max(0, Number(body.purchaseAmount))
          : undefined;

      let resolvedSeller: SellerRecord | undefined;
      if (rawSellerCode) {
        const normalizedCode = normalizeSellerCode(rawSellerCode);
        const candidateSeller = store.findSellerByCode(normalizedCode);
        if (!candidateSeller) {
          return respond(400, {
            ok: false,
            errorCode: 'INVALID_SELLER_CODE',
            messageMg: 'Tsy hita ao amin’ny rafitra io kaodin’ny mpivarotra io.',
          });
        }
        if (!candidateSeller.active) {
          return respond(400, {
            ok: false,
            errorCode: 'INACTIVE_SELLER_CODE',
            messageMg: 'Tsy miasa intsony io kaodin’ny mpivarotra io.',
          });
        }
        if (
          candidateSeller.email &&
          normalizeEmail(candidateSeller.email) === normalizeEmail(email)
        ) {
          return respond(400, {
            ok: false,
            errorCode: 'SELF_REFERRAL_NOT_ALLOWED',
            messageMg: 'Tsy azo atao ny mampiasa ny kaodin’ny tenanao manokana.',
          });
        }
        resolvedSeller = candidateSeller;
      }

      const mustChangePassword = generateTemporary || requireChange;
      const tempPasswordExpiresAt = mustChangePassword
        ? Date.now() + TEMP_PASSWORD_TTL_MS
        : undefined;

      try {
        const created = await store.createUserInternal({
          email,
          fullName,
          password,
          role: 'customer',
          status,
          mustChangePassword,
          tempPasswordExpiresAt,
          referredBySellerId: resolvedSeller?.id,
          referredBySellerCode: resolvedSeller?.code,
          purchaseConfirmed,
          purchaseAmount,
          notes,
        });

        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'customer_created',
          targetUserId: created.id,
          targetEmail: created.email,
          summaryMg: generateTemporary
            ? `Namorona kaonty ho an’i ${created.fullName} niaraka tamin’ny teny miafina vonjimaika.`
            : `Namorona kaonty vaovao ho an’i ${created.fullName}.`,
        });

        let createdCommission: CommissionRecord | undefined;
        if (created.status === 'active' && created.purchaseConfirmed && created.referredBySellerId) {
          const commRes = await store.issueCommissionForApprovedPurchase(
            created.id,
            purchaseAmount
          );
          if (commRes.created && commRes.commission) {
            createdCommission = commRes.commission;
            await store.recordAuditLog({
              actorId: auth.user.id,
              actorEmail: auth.user.email,
              action: 'commission_created',
              targetUserId: created.id,
              targetEmail: created.email,
              summaryMg: `Namoaka kaomisiona (${createdCommission.amount} Ar) ho an’i ${createdCommission.sellerName} tamin’ny fividianan’i ${created.fullName}.`,
            });
          }
        }

        return respond(201, {
          ok: true,
          customer: sanitizeAdminCustomer(
            created,
            store.getPendingResetUserIds(),
            store.getSellersMap()
          ),
          ...(createdCommission ? { commissionCreated: createdCommission } : {}),
          ...(generateTemporary && tempPasswordExpiresAt
            ? {
                temporaryPassword: password,
                tempPasswordExpiresAt: new Date(tempPasswordExpiresAt).toISOString(),
              }
            : {}),
          messageMg: generateTemporary
            ? 'Voaforona ny kaonty ary vonona ny teny miafina vonjimaika (manan-kery 24 ora).'
            : 'Voaforona soa aman-tsara ny kaontin’ny mpanjifa.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'CREATE_FAILED';
        const msgMap: Record<string, string> = {
          INVALID_EMAIL: 'Tsy ara-dalàna ny adiresy mailaka.',
          WEAK_PASSWORD: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
          EMAIL_EXISTS: 'Efa misy mpanjifa mampiasa io mailaka io.',
        };
        return respond(code === 'EMAIL_EXISTS' ? 409 : 400, {
          ok: false,
          errorCode: code,
          messageMg: msgMap[code] || 'Tsy tontosa ny famoronana mpanjifa.',
        });
      }
    }

    if (method === 'GET' && apiPath === '/api/admin/audit-logs') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      return respond(200, {
        ok: true,
        logs: store.listAuditLogs(150),
      });
    }

    if (method === 'GET' && apiPath === '/api/admin/backup') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const users = store.exportSanitizedBackupUsers();
      const customerIds = users.filter((u) => u.role === 'customer').map((u) => u.id);
      const ledgers = await activeLedgerRepo.exportAllCustomerLedgers(customerIds);
      const sellerBackup = store.exportSellersAndCommissionsBackup();
      await store.recordAuditLog({
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: 'backup_exported',
        summaryMg: `Namoaka tahiry fiarovana foibe ho an’ny mpanjifa ${Object.keys(ledgers).length}.`,
      });
      return respond(200, {
        ok: true,
        backup: {
          version: 1,
          exportedAt: new Date().toISOString(),
          users,
          ledgers,
          sellers: sellerBackup.sellers,
          commissionConfig: sellerBackup.commissionConfig,
          commissions: sellerBackup.commissions,
          auditLogs: store.listAuditLogs(500),
        },
      });
    }

    if (method === 'POST' && apiPath === '/api/admin/restore') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);

      const rawBackup = (bodyRes.data.backup ?? bodyRes.data) as Record<string, unknown>;
      if (
        !rawBackup ||
        rawBackup.version !== 1 ||
        !rawBackup.ledgers ||
        typeof rawBackup.ledgers !== 'object' ||
        Array.isArray(rawBackup.ledgers)
      ) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_BACKUP_PAYLOAD',
          messageMg: 'Tsy ara-dalàna ity rakitra tahiry foibe ity.',
        });
      }

      const rawLedgers = rawBackup.ledgers as Record<string, StoredCustomerLedger>;
      const entriesToRestore: Array<{ userId: string; record: StoredCustomerLedger }> = [];
      const skippedLedgerUserIds: string[] = [];

      for (const [userId, rec] of Object.entries(rawLedgers)) {
        if (!isSafeUserId(userId) || !rec || typeof rec !== 'object' || !rec.ledger) {
          skippedLedgerUserIds.push(userId);
          continue;
        }
        const existingUser = store.findUserById(userId);
        if (!existingUser) {
          skippedLedgerUserIds.push(userId);
          continue;
        }
        entriesToRestore.push({ userId, record: rec });
      }

      await activeLedgerRepo.restoreCustomerLedgers(entriesToRestore);

      let updatedUsersCount = 0;
      if (Array.isArray(rawBackup.users)) {
        const metaRes = await store.restoreCustomerMetadata(
          rawBackup.users as Array<{
            id?: string;
            email?: string;
            fullName?: string;
            status?: AccountLicenseStatus;
            notes?: string;
            referredBySellerId?: string;
            referredBySellerCode?: string;
            purchaseConfirmed?: boolean;
            purchaseConfirmedAt?: string;
            purchaseAmount?: number;
          }>
        );
        updatedUsersCount = metaRes.updatedCount;
      }

      await store.restoreSellersAndCommissionsBackup({
        sellers: Array.isArray(rawBackup.sellers)
          ? (rawBackup.sellers as SellerRecord[])
          : undefined,
        commissionConfig:
          rawBackup.commissionConfig && typeof rawBackup.commissionConfig === 'object'
            ? (rawBackup.commissionConfig as CommissionConfig)
            : undefined,
        commissions: Array.isArray(rawBackup.commissions)
          ? (rawBackup.commissions as CommissionRecord[])
          : undefined,
      });

      await store.recordAuditLog({
        actorId: auth.user.id,
        actorEmail: auth.user.email,
        action: 'backup_restored',
        summaryMg: `Namerina tahiry foibe (${entriesToRestore.length} tahirim-bola, ${updatedUsersCount} mombamomba mpanjifa).`,
      });

      return respond(200, {
        ok: true,
        restoredLedgersCount: entriesToRestore.length,
        updatedUsersCount,
        skippedUserIds: skippedLedgerUserIds,
        messageMg: `Voaverina soa aman-tsara ny tahiry foibe ho an’ny mpanjifa ${entriesToRestore.length}.`,
      });
    }

    const adminCustomerMatch = apiPath.match(
      /^\/api\/admin\/customers\/([^/]+)(?:\/(reset-token|temporary-password))?$/
    );
    if (adminCustomerMatch) {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const targetId = decodeURIComponent(adminCustomerMatch[1]);
      const action = adminCustomerMatch[2];

      if (!action && method === 'PATCH') {
        const existing = store.findUserById(targetId);
        if (!existing) {
          return respond(404, {
            ok: false,
            errorCode: 'NOT_FOUND',
            messageMg: 'Tsy hita ny mpanjifa.',
          });
        }
        const bodyRes = parseJsonPayload(req);
        if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
        const body = bodyRes.data;

        const nextStatus = body.status as AccountLicenseStatus | undefined;
        if (
          nextStatus !== undefined &&
          nextStatus !== 'active' &&
          nextStatus !== 'pending' &&
          nextStatus !== 'suspended' &&
          nextStatus !== 'revoked'
        ) {
          return respond(400, {
            ok: false,
            errorCode: 'INVALID_STATUS',
            messageMg: 'Sata tsy ara-dalàna.',
          });
        }

        if (existing.id === auth.user.id && nextStatus && nextStatus !== 'active') {
          return respond(400, {
            ok: false,
            errorCode: 'CANNOT_REVOKE_SELF',
            messageMg: 'Tsy azo sakanana ny kaonty mpitantana miasa ankehitriny.',
          });
        }

        const prevStatus = existing.status;
        const newPasswordStr = body.newPassword ? String(body.newPassword) : undefined;
        const purchaseConfirmedPatch =
          body.purchaseConfirmed !== undefined ? Boolean(body.purchaseConfirmed) : undefined;
        const purchaseAmountPatch =
          body.purchaseAmount !== undefined && Number.isFinite(Number(body.purchaseAmount))
            ? Math.max(0, Number(body.purchaseAmount))
            : undefined;

        try {
          const updated = await store.updateUser(targetId, {
            fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
            status: nextStatus,
            notes: body.notes !== undefined ? String(body.notes) : undefined,
            purchaseConfirmed: purchaseConfirmedPatch,
            purchaseAmount: purchaseAmountPatch,
            newPassword: newPasswordStr,
            ...(newPasswordStr
              ? {
                  mustChangePassword: true,
                  tempPasswordExpiresAt: Date.now() + TEMP_PASSWORD_TTL_MS,
                }
              : {}),
          });
          if (!updated) {
            return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
          }

          let auditAction: Parameters<ServerAuthStore['recordAuditLog']>[0]['action'] =
            'customer_updated';
          let summaryMg = `Nanavao ny mombamomba an’i ${updated.fullName}.`;
          if (nextStatus && nextStatus !== prevStatus) {
            if (nextStatus === 'active') {
              auditAction = prevStatus === 'pending' ? 'customer_approved' : 'customer_reactivated';
              summaryMg =
                prevStatus === 'pending'
                  ? updated.purchaseConfirmed
                    ? `Nankatoavina ny kaonty sy nohamarinina ny fividianan’i ${updated.fullName}.`
                    : `Nankatoavina ny kaontin’i ${updated.fullName}.`
                  : `Naverina nalefa ny kaontin’i ${updated.fullName}.`;
            } else if (nextStatus === 'suspended') {
              auditAction = 'customer_suspended';
              summaryMg = `Naato vetivety ny kaontin’i ${updated.fullName}.`;
            } else if (nextStatus === 'revoked') {
              auditAction = 'customer_blocked';
              summaryMg = `Nosakanana ny kaontin’i ${updated.fullName}.`;
            }
          }

          await store.recordAuditLog({
            actorId: auth.user.id,
            actorEmail: auth.user.email,
            action: auditAction,
            targetUserId: updated.id,
            targetEmail: updated.email,
            summaryMg,
          });

          let createdCommission: CommissionRecord | undefined;
          if (
            updated.role === 'customer' &&
            updated.status === 'active' &&
            updated.purchaseConfirmed &&
            updated.referredBySellerId
          ) {
            const commRes = await store.issueCommissionForApprovedPurchase(
              updated.id,
              purchaseAmountPatch
            );
            if (commRes.created && commRes.commission) {
              createdCommission = commRes.commission;
              await store.recordAuditLog({
                actorId: auth.user.id,
                actorEmail: auth.user.email,
                action: 'commission_created',
                targetUserId: updated.id,
                targetEmail: updated.email,
                summaryMg: `Namoaka kaomisiona (${createdCommission.amount} Ar) ho an’i ${createdCommission.sellerName} tamin’ny fividianan’i ${updated.fullName}.`,
              });
            }
          }

          invalidateUserGasSession(targetId);
          return respond(200, {
            ok: true,
            customer: sanitizeAdminCustomer(
              updated,
              store.getPendingResetUserIds(),
              store.getSellersMap()
            ),
            ...(createdCommission ? { commissionCreated: createdCommission } : {}),
            messageMg: 'Voavao soa aman-tsara ny mombamomba ny mpanjifa.',
          });
        } catch (err) {
          const code = err instanceof Error ? err.message : 'UPDATE_FAILED';
          return respond(400, {
            ok: false,
            errorCode: code,
            messageMg:
              code === 'WEAK_PASSWORD'
                ? 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.'
                : 'Tsy tontosa ny fanavaozana.',
          });
        }
      }

      if (!action && method === 'DELETE') {
        const existing = store.findUserById(targetId);
        if (!existing) {
          return respond(404, {
            ok: false,
            errorCode: 'NOT_FOUND',
            messageMg: 'Tsy hita ny mpanjifa.',
          });
        }
        if (existing.role === 'admin' || existing.id === auth.user.id) {
          return respond(400, {
            ok: false,
            errorCode: 'CANNOT_DELETE_ADMIN',
            messageMg: 'Tsy azo fafana ny kaonty mpitantana.',
          });
        }
        const deleted = await store.deleteCustomerUser(targetId);
        await activeLedgerRepo.deleteCustomerLedger(targetId);
        invalidateUserGasSession(targetId);
        if (deleted) {
          await store.recordAuditLog({
            actorId: auth.user.id,
            actorEmail: auth.user.email,
            action: 'customer_deleted',
            targetUserId: existing.id,
            targetEmail: existing.email,
            summaryMg: `Namafa ny kaonty sy ny tahirim-bolan’i ${existing.fullName}.`,
          });
        }
        return respond(200, {
          ok: deleted,
          messageMg: deleted ? 'Voafafa ny kaontin’ny mpanjifa.' : 'Tsy hita ny mpanjifa.',
        });
      }

      if (action === 'temporary-password' && method === 'POST') {
        const target = store.findUserById(targetId);
        if (!target) {
          return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        }
        const issued = await store.issueTemporaryPassword(target.id);
        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'password_reset_temp',
          targetUserId: target.id,
          targetEmail: target.email,
          summaryMg: `Namoaka teny miafina vonjimaika (24 ora) ho an’i ${target.fullName}.`,
        });
        invalidateUserGasSession(target.id);
        return respond(200, {
          ok: true,
          temporaryPassword: issued.temporaryPassword,
          expiresAt: new Date(issued.expiresAt).toISOString(),
          customer: sanitizeAdminCustomer(
            issued.user,
            store.getPendingResetUserIds(),
            store.getSellersMap()
          ),
          messageMg:
            'Voaforona ny teny miafina vonjimaika (manan-kery 24 ora). Alefaso amin’ny mpanjifa izany ary tsy hiseho intsony rehefa akatona.',
        });
      }

      if (action === 'reset-token' && method === 'POST') {
        const target = store.findUserById(targetId);
        if (!target) {
          return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        }
        const { rawToken, expiresAt } = await store.createPasswordResetToken(target.id, 'admin');
        const resetUrl = `${resolveAppOrigin(req.headers)}/?resetToken=${encodeURIComponent(rawToken)}`;
        const emailed = await sendRecoveryEmailIfConfigured(target.email, target.fullName, resetUrl);
        await store.recordAuditLog({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'password_reset_token',
          targetUserId: target.id,
          targetEmail: target.email,
          summaryMg: `Namoaka rohy fanavaozana teny miafina (15 minitra) ho an’i ${target.fullName}.`,
        });
        return respond(200, {
          ok: true,
          resetToken: rawToken,
          resetUrl,
          expiresAt: new Date(expiresAt).toISOString(),
          emailed,
          messageMg: emailed
            ? 'Voaforona ary nalefa tamin’ny mailaka ny rohy fanavaozana teny miafina.'
            : 'Voaforona ny rohy fanavaozana teny miafina (manan-kery mandritra ny 15 minitra).',
        });
      }
    }

    return respond(404, {
      ok: false,
      errorCode: 'ENDPOINT_NOT_FOUND',
      messageMg: `Tsy hita ny sampana API (${method} ${apiPath}).`,
    });
  } catch (err) {
    const errName = err instanceof Error ? err.name : 'UnknownError';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = rawMsg
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[REDACTED]');

    console.error(`[TantanaVola API Error] ${method} ${apiPath} -> ${errName}: ${safeMsg}`);

    if (isStorageError(err)) {
      return {
        statusCode: 503,
        headers: baseHeaders,
        body: JSON.stringify({
          ok: false,
          service: 'TantanaVola',
          storage: 'unavailable',
          errorCode: 'STORAGE_UNAVAILABLE',
          errorName: errName,
          messageMg:
            'Tsy afaka mifandray amin’ny fitahirizana angona (Netlify Blobs) ny lohamilina.',
          detail: `${errName}: ${safeMsg}`,
        }),
      };
    }

    return {
      statusCode: 500,
      headers: baseHeaders,
      body: JSON.stringify({
        ok: false,
        errorCode: 'INTERNAL_SERVER_ERROR',
        messageMg: 'Nisy olana ara-teknika tamin’ny lohamilina.',
        detail: process.env.NODE_ENV !== 'production' ? `${errName}: ${safeMsg}` : undefined,
      }),
    };
  }
}
