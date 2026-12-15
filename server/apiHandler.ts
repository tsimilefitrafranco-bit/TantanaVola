import {
  type AccountLicenseStatus,
  type ServerUserRecord,
  SESSION_TTL_MS,
  computeNextLoginRateLimit,
  isStrictGasWebAppUrl,
  isStrongEnoughPassword,
  isValidEmail,
  normalizeEmail,
  parseCookieHeader,
  sanitizeAdminCustomer,
  sanitizePublicUser,
  signSessionToken,
  verifyPasswordScrypt,
  verifySessionToken,
} from './authCore.ts';
import {
  invalidateUserGasSession,
  proxyInitUserGas,
  proxyPingUserGas,
  proxyPullUserLedger,
  proxySyncBatchUserLedger,
} from './gasProxy.ts';
import { ServerAuthStore, isStorageError } from './store.ts';

const SESSION_COOKIE_NAME = 'tv_session';
const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024;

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
  const host = (getHeader(headers, 'x-forwarded-host') || getHeader(headers, 'host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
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
    console.error('[TantanaVola] Failed sending recovery email:', err instanceof Error ? err.message : err);
    return false;
  }
}

export class ApiRuntimeContext {
  readonly bootstrapFailures = new Map<string, { count: number; lockedUntil?: number }>();
}

function parseJsonPayload(req: NormalizedApiRequest): {
  ok: true;
  data: Record<string, unknown>;
} | {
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
  runtimeCtx: ApiRuntimeContext = new ApiRuntimeContext()
): Promise<NormalizedApiResponse> {
  const method = (req.method || 'GET').toUpperCase();
  const apiPath = normalizeApiPath(req.path);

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
    // Health endpoint verifies active storage availability (Netlify Blobs strong consistency or local disk)
    if (method === 'GET' && apiPath === '/api/health') {
      const health = await store.checkHealth();
      return respond(200, {
        ok: true,
        service: 'TantanaVola',
        storage: health.storage,
        consistency: health.storage === 'netlify-blobs-strong' ? 'strong' : 'local',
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

      const clientIp = req.ip || getHeader(req.headers, 'x-nf-client-connection-ip') || 'unknown';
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
          messageMg: 'Diso na tsy ampy ny kaody fananganana mpitantana avy amin’ny lohamilina.',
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

      try {
        await store.createUserInternal({
          email,
          fullName,
          password,
          role: 'customer',
          status: 'pending',
        });
        return respond(201, {
          ok: true,
          pendingApproval: true,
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

      if (user.failedLoginAttempts > 0 || user.lockedUntil) {
        await store.updateUser(user.id, {
          failedLoginAttempts: 0,
          lockedUntil: undefined,
        });
      }

      if (user.status !== 'active') {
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

      const token = signSessionToken(
        { sub: user.id, tv: user.tokenVersion, role: user.role },
        store.getSigningSecret()
      );
      setCookies.push(buildSetSessionCookie(req.headers, token));

      return respond(200, {
        ok: true,
        user: sanitizePublicUser(user),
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

      const user = store.findUserByEmail(email);
      if (user) {
        const { rawToken } = await store.createPasswordResetToken(user.id, 'user');
        const resetUrl = `${resolveAppOrigin(req.headers)}/?resetToken=${encodeURIComponent(rawToken)}`;
        await sendRecoveryEmailIfConfigured(user.email, user.fullName, resetUrl);
      }

      return respond(200, {
        ok: true,
        messageMg:
          'Raha voasoratra ao amin’ny rafitra ny mailakao dia voaray ny fangatahana fanavaozana teny miafina. Raha tsy maharay hafatra ianao dia mangataha rohy fanavaozana amin’ny mpitantana.',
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
          messageMg: 'Ilaina ny kaody fanavaozana sy teny miafina vaovao (8 tarehin-tsoratra farafahakeliny).',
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
      setCookies.push(buildClearSessionCookie(req.headers));
      return respond(200, {
        ok: true,
        messageMg: 'Voaova soa aman-tsara ny teny miafinao. Afaka miditra amin’ny teny miafina vaovao ianao izao.',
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

      const updated = await store.updateUser(user.id, { newPassword });
      if (!updated) {
        return respond(404, { ok: false, messageMg: 'Tsy hita ny kaonty.' });
      }

      const freshToken = signSessionToken(
        { sub: updated.id, tv: updated.tokenVersion, role: updated.role },
        store.getSigningSecret()
      );
      setCookies.push(buildSetSessionCookie(req.headers, freshToken));
      return respond(200, {
        ok: true,
        messageMg: 'Voaova soa aman-tsara ny teny miafinao.',
      });
    }

    // =====================================================================
    // PROTECTED CUSTOMER GOOGLE SHEETS PROXY ROUTES
    // =====================================================================

    if (method === 'POST' && apiPath === '/api/sync/ping') {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const result = await proxyPingUserGas(auth.user);
      return respond(result.ok ? 200 : 502, result);
    }

    if (method === 'POST' && apiPath === '/api/sync/pull') {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const result = await proxyPullUserLedger(auth.user);
      if (result.ok) {
        await store.updateUser(auth.user.id, { lastSyncedAt: new Date().toISOString() });
      }
      return respond(result.ok ? 200 : 502, result);
    }

    if (method === 'POST' && apiPath === '/api/sync/batch') {
      const auth = authenticateActiveUser();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const bodyRes = parseJsonPayload(req);
      if (!bodyRes.ok) return respond(bodyRes.statusCode, bodyRes);
      const operations = Array.isArray(bodyRes.data.operations) ? bodyRes.data.operations : [];
      const snapshotLedger =
        bodyRes.data.snapshotLedger && typeof bodyRes.data.snapshotLedger === 'object'
          ? bodyRes.data.snapshotLedger
          : {};

      const result = await proxySyncBatchUserLedger(auth.user, operations, snapshotLedger);
      if (result.ok) {
        await store.updateUser(auth.user.id, { lastSyncedAt: new Date().toISOString() });
      }
      return respond(result.ok ? 200 : 502, result);
    }

    // =====================================================================
    // ADMINISTRATOR CUSTOMER MANAGEMENT ROUTES
    // =====================================================================

    if (method === 'GET' && apiPath === '/api/admin/customers') {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const pendingResets = store.getPendingResetUserIds();
      const users = store.listAllUsers().map((u) => sanitizeAdminCustomer(u, pendingResets));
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
      const password = String(body.password || '');
      const statusRaw = String(body.status || 'active');
      const status: AccountLicenseStatus =
        statusRaw === 'pending' || statusRaw === 'suspended' || statusRaw === 'revoked'
          ? statusRaw
          : 'active';
      const webAppUrl = String(body.webAppUrl || '');
      const spreadsheetId = String(body.spreadsheetId || '');
      const gasCustomerId = body.gasCustomerId ? String(body.gasCustomerId) : undefined;
      const notes = body.notes ? String(body.notes) : undefined;

      if (webAppUrl.trim() && !isStrictGasWebAppUrl(webAppUrl)) {
        return respond(400, {
          ok: false,
          errorCode: 'INVALID_GAS_URL',
          messageMg: 'Tsy ara-dalàna ny adiresy HTTPS Google Apps Script (https://script.google.com/...).',
        });
      }

      try {
        const created = await store.createUserInternal({
          email,
          fullName,
          password,
          role: 'customer',
          status,
          webAppUrl,
          spreadsheetId,
          gasCustomerId,
          notes,
        });
        return respond(201, {
          ok: true,
          customer: sanitizeAdminCustomer(created, store.getPendingResetUserIds()),
          messageMg: 'Voaforona soa aman-tsara ny kaontin’ny mpanjifa.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'CREATE_FAILED';
        const msgMap: Record<string, string> = {
          INVALID_EMAIL: 'Tsy ara-dalàna ny adiresy mailaka.',
          WEAK_PASSWORD: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
          EMAIL_EXISTS: 'Efa misy mpanjifa mampiasa io mailaka io.',
          INVALID_GAS_URL: 'Tsy ara-dalàna ny adiresy Google Apps Script.',
          INVALID_CUSTOMER_SLUG: 'Litera, isa, « - » na « _ » ihany ho an’ny famantarana Sheets.',
        };
        return respond(code === 'EMAIL_EXISTS' ? 409 : 400, {
          ok: false,
          errorCode: code,
          messageMg: msgMap[code] || 'Tsy tontosa ny famoronana mpanjifa.',
        });
      }
    }

    const adminCustomerMatch = apiPath.match(
      /^\/api\/admin\/customers\/([^/]+)(?:\/(reset-token|test-gas|init-gas))?$/
    );
    if (adminCustomerMatch) {
      const auth = requireAdmin();
      if (!auth.ok) return respond(auth.statusCode, auth.payload);
      const targetId = decodeURIComponent(adminCustomerMatch[1]);
      const action = adminCustomerMatch[2];

      if (!action && method === 'PATCH') {
        const existing = store.findUserById(targetId);
        if (!existing) {
          return respond(404, { ok: false, errorCode: 'NOT_FOUND', messageMg: 'Tsy hita ny mpanjifa.' });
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
          return respond(400, { ok: false, errorCode: 'INVALID_STATUS', messageMg: 'Sata tsy ara-dalàna.' });
        }

        if (existing.id === auth.user.id && nextStatus && nextStatus !== 'active') {
          return respond(400, {
            ok: false,
            errorCode: 'CANNOT_REVOKE_SELF',
            messageMg: 'Tsy azo sakanana ny kaonty mpitantana miasa ankehitriny.',
          });
        }

        try {
          const updated = await store.updateUser(targetId, {
            fullName: body.fullName !== undefined ? String(body.fullName) : undefined,
            status: nextStatus,
            webAppUrl: body.webAppUrl !== undefined ? String(body.webAppUrl) : undefined,
            spreadsheetId:
              body.spreadsheetId !== undefined ? String(body.spreadsheetId) : undefined,
            gasCustomerId:
              body.gasCustomerId !== undefined ? String(body.gasCustomerId) : undefined,
            notes: body.notes !== undefined ? String(body.notes) : undefined,
            newPassword: body.newPassword ? String(body.newPassword) : undefined,
          });
          if (!updated) {
            return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
          }
          invalidateUserGasSession(targetId);
          return respond(200, {
            ok: true,
            customer: sanitizeAdminCustomer(updated, store.getPendingResetUserIds()),
            messageMg: 'Voavao soa aman-tsara ny mombamomba ny mpanjifa.',
          });
        } catch (err) {
          const code = err instanceof Error ? err.message : 'UPDATE_FAILED';
          return respond(400, {
            ok: false,
            errorCode: code,
            messageMg:
              code === 'INVALID_GAS_URL'
                ? 'Tsy ara-dalàna ny adiresy HTTPS Google Apps Script.'
                : code === 'WEAK_PASSWORD'
                ? 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.'
                : 'Tsy tontosa ny fanavaozana.',
          });
        }
      }

      if (!action && method === 'DELETE') {
        const existing = store.findUserById(targetId);
        if (!existing) {
          return respond(404, { ok: false, errorCode: 'NOT_FOUND', messageMg: 'Tsy hita ny mpanjifa.' });
        }
        if (existing.role === 'admin' || existing.id === auth.user.id) {
          return respond(400, {
            ok: false,
            errorCode: 'CANNOT_DELETE_ADMIN',
            messageMg: 'Tsy azo fafana ny kaonty mpitantana.',
          });
        }
        const deleted = await store.deleteCustomerUser(targetId);
        invalidateUserGasSession(targetId);
        return respond(200, {
          ok: deleted,
          messageMg: deleted ? 'Voafafa ny kaontin’ny mpanjifa.' : 'Tsy hita ny mpanjifa.',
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

      if (action === 'test-gas' && method === 'POST') {
        const target = store.findUserById(targetId);
        if (!target) {
          return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        }
        const result = await proxyPingUserGas(target);
        return respond(result.ok ? 200 : 502, result);
      }

      if (action === 'init-gas' && method === 'POST') {
        const target = store.findUserById(targetId);
        if (!target) {
          return respond(404, { ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        }
        const result = await proxyInitUserGas(target);
        return respond(result.ok ? 200 : 502, result);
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
