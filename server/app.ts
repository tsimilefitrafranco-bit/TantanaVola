import express, { type NextFunction, type Request, type Response } from 'express';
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
import { type AuthBlobBackend, ServerAuthStore } from './store.ts';
import {
  invalidateUserGasSession,
  proxyInitUserGas,
  proxyPingUserGas,
  proxyPullUserLedger,
  proxySyncBatchUserLedger,
} from './gasProxy.ts';

const SESSION_COOKIE_NAME = 'tv_session';

interface AuthenticatedRequest extends Request {
  authUser?: ServerUserRecord;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure || req.protocol === 'https') return true;
  const xfProto = String(
    req.headers['x-forwarded-proto'] || req.headers['cloudfront-forwarded-proto'] || ''
  ).toLowerCase();
  return xfProto.split(',')[0].trim() === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractRequestToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

function resolveAppOrigin(req: Request): string {
  const envUrl = (
    process.env.APP_URL ||
    process.env.URL ||
    process.env.DEPLOY_PRIME_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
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
  } catch {
    return false;
  }
}

export interface CreateAppOptions {
  dataDir?: string;
  adminSetupKey?: string;
  serverless?: boolean;
  getBlobBackend?: () => AuthBlobBackend | null;
}

export function createServerApp(options?: CreateAppOptions): {
  app: express.Express;
  store: ServerAuthStore;
} {
  const store = new ServerAuthStore({
    dataDir: options?.dataDir,
    adminSetupKey: options?.adminSetupKey,
    serverless: options?.serverless,
    getBlobBackend: options?.getBlobBackend,
  });
  const app = express();
  const bootstrapFailures = new Map<string, { count: number; lockedUntil?: number }>();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Normalize direct Netlify Function invocation paths (/.netlify/functions/api/* -> /api/*)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url === '/.netlify/functions/api' || req.url.startsWith('/.netlify/functions/api?')) {
      req.url = `/api${req.url.slice('/.netlify/functions/api'.length)}`;
    } else if (req.url.startsWith('/.netlify/functions/api/')) {
      req.url = `/api/${req.url.slice('/.netlify/functions/api/'.length)}`;
    }
    next();
  });

  const allowedOrigins = new Set(
    String(process.env.CORS_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // Baseline API security, optional strict CORS allowlist (never '*'), & no-store headers
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Ensure serverless/durable auth store is loaded & synced with env admin before handling /api requests
  app.use('/api', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      await store.ensureReady();
      next();
    } catch (err) {
      console.error('Auth store readiness error:', err);
      res.status(500).json({
        ok: false,
        errorCode: 'STORE_UNAVAILABLE',
        messageMg: 'Nisy olana ara-teknika tamin’ny tahiry eo amin’ny lohamilina.',
      });
    }
  });

  // CSRF & Origin guard on mutating API endpoints
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const hasBearer = String(req.headers.authorization || '').startsWith('Bearer ');
    const hasCustomHeader = String(req.headers['x-requested-with'] || '') === 'TantanaVola-App';
    if (!hasBearer && !hasCustomHeader) {
      res.status(403).json({
        ok: false,
        errorCode: 'CSRF_HEADER_REQUIRED',
        messageMg: 'Voasakana ny fangatahana tsy ara-dalàna.',
      });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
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
          res.status(403).json({
            ok: false,
            errorCode: 'ORIGIN_MISMATCH',
            messageMg: 'Tsy azo ekena ity loharano ity.',
          });
          return;
        }
      } catch {
        res.status(403).json({
          ok: false,
          errorCode: 'INVALID_ORIGIN',
          messageMg: 'Tsy ara-dalàna ny loharano.',
        });
        return;
      }
    }
    next();
  });

  const requireActiveAuth = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    const token = extractRequestToken(req);
    if (!token) {
      res.status(401).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageMg: 'Mila miditra amin’ny kaontinao aloha ianao.',
      });
      return;
    }

    const payload = verifySessionToken(token, store.getSigningSecret());
    if (!payload) {
      clearSessionCookie(req, res);
      res.status(401).json({
        ok: false,
        errorCode: 'INVALID_SESSION',
        messageMg: 'Tapitra na tsy manan-kery ny fidiranao. Midira indray azafady.',
      });
      return;
    }

    const user = store.findUserById(payload.sub);
    if (!user || user.tokenVersion !== payload.tv) {
      clearSessionCookie(req, res);
      res.status(401).json({
        ok: false,
        errorCode: 'SESSION_REVOKED',
        messageMg: 'Nivoaka na tapitra ny fidiranao. Midira indray azafady.',
      });
      return;
    }

    if (user.status !== 'active') {
      clearSessionCookie(req, res);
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
      res.status(403).json({
        ok: false,
        errorCode: meta.code,
        messageMg: meta.msg,
      });
      return;
    }

    req.authUser = user;
    next();
  };

  const requireAdmin = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    requireActiveAuth(req, res, () => {
      if (!req.authUser || req.authUser.role !== 'admin') {
        res.status(403).json({
          ok: false,
          errorCode: 'ADMIN_REQUIRED',
          messageMg: 'Ny mpitantana ihany no mahazo alalana hanao izany.',
        });
        return;
      }
      next();
    });
  };

  // Healthcheck
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'TantanaVola' });
  });

  // Bootstrap status (reveals only whether initial admin has been claimed)
  app.get('/api/auth/bootstrap-status', (_req: Request, res: Response) => {
    const needsSetup = store.needsAdminSetup();
    res.json({
      ok: true,
      needsAdminSetup: needsSetup,
    });
  });

  // One-time first-run admin bootstrap (strictly guarded by server-side ADMIN_SETUP_KEY + permanently locked once an admin exists)
  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    if (!store.needsAdminSetup()) {
      res.status(403).json({
        ok: false,
        errorCode: 'ALREADY_BOOTSTRAPPED',
        messageMg: 'Efa voaforona ny kaonty mpitantana fototra.',
      });
      return;
    }

    const clientIp = req.ip || 'unknown';
    const rl = bootstrapFailures.get(clientIp);
    const nowMs = Date.now();
    if (rl?.lockedUntil && rl.lockedUntil > nowMs) {
      res.status(429).json({
        ok: false,
        errorCode: 'RATE_LIMITED',
        messageMg: 'Fanandramana diso matetika loatra. Andraso 5 minitra.',
      });
      return;
    }

    const setupKey = String(req.body?.setupKey || '');
    if (!store.verifyAdminSetupKey(setupKey)) {
      const nextCount = (rl && (!rl.lockedUntil || rl.lockedUntil <= nowMs) ? rl.count : 0) + 1;
      bootstrapFailures.set(clientIp, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? nowMs + 5 * 60 * 1000 : undefined,
      });
      res.status(403).json({
        ok: false,
        errorCode: 'INVALID_SETUP_KEY',
        messageMg: 'Diso na tsy ampy ny kaody fananganana mpitantana avy amin’ny lohamilina.',
      });
      return;
    }

    const email = String(req.body?.email || '');
    const fullName = String(req.body?.fullName || '');
    const password = String(req.body?.password || '');

    if (!isValidEmail(email)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_EMAIL',
        messageMg: 'Tsy ara-dalàna ny adiresy mailaka.',
      });
      return;
    }
    if (!isStrongEnoughPassword(password)) {
      res.status(400).json({
        ok: false,
        errorCode: 'WEAK_PASSWORD',
        messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
      });
      return;
    }

    try {
      const admin = await store.bootstrapInitialAdmin({ email, fullName, password, setupKey });
      bootstrapFailures.delete(clientIp);
      const token = signSessionToken(
        { sub: admin.id, tv: admin.tokenVersion, role: admin.role },
        store.getSigningSecret()
      );
      setSessionCookie(req, res, token);
      res.status(201).json({
        ok: true,
        user: sanitizePublicUser(admin),
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'BOOTSTRAP_FAILED';
      res.status(code === 'ALREADY_BOOTSTRAPPED' || code === 'INVALID_SETUP_KEY' ? 403 : 400).json({
        ok: false,
        errorCode: code,
        messageMg: 'Tsy afaka namorona ny kaonty mpitantana.',
      });
    }
  });

  // Self-registration: ALWAYS creates a pending customer account; never grants immediate access
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const email = String(req.body?.email || '');
    const fullName = String(req.body?.fullName || '');
    const password = String(req.body?.password || '');

    if (!isValidEmail(email)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_EMAIL',
        messageMg: 'Tsy ara-dalàna ny adiresy mailaka.',
      });
      return;
    }
    if (!fullName.trim()) {
      res.status(400).json({
        ok: false,
        errorCode: 'MISSING_NAME',
        messageMg: 'Soraty ny anaranao feno.',
      });
      return;
    }
    if (!isStrongEnoughPassword(password)) {
      res.status(400).json({
        ok: false,
        errorCode: 'WEAK_PASSWORD',
        messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina.',
      });
      return;
    }

    try {
      await store.createUserInternal({
        email,
        fullName,
        password,
        role: 'customer',
        status: 'pending',
      });
      res.status(201).json({
        ok: true,
        pendingApproval: true,
        messageMg:
          'Voaray ny fangatahana kaonty. Mila fanamarinana fividianana sy fankatoavana avy amin’ny mpitantana aloha vao afaka miditra.',
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : 'REGISTER_ERROR';
      if (code === 'EMAIL_EXISTS') {
        res.status(409).json({
          ok: false,
          errorCode: 'EMAIL_EXISTS',
          messageMg: 'Efa misy kaonty mampiasa io mailaka io.',
        });
        return;
      }
      res.status(400).json({
        ok: false,
        errorCode: code,
        messageMg: 'Tsy tontosa ny fisoratana anarana.',
      });
    }
  });

  // Email + password login with server-side rate limiting and license check
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || !password) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_CREDENTIALS',
        messageMg: 'Ampidiro ny mailaka sy ny teny miafina.',
      });
      return;
    }

    const user = store.findUserByEmail(email);
    if (!user) {
      res.status(401).json({
        ok: false,
        errorCode: 'INVALID_CREDENTIALS',
        messageMg: 'Diso ny mailaka na ny teny miafina.',
      });
      return;
    }

    const nowMs = Date.now();
    if (user.lockedUntil && user.lockedUntil > nowMs) {
      const waitSec = Math.ceil((user.lockedUntil - nowMs) / 1000);
      res.status(429).json({
        ok: false,
        errorCode: 'RATE_LIMITED',
        messageMg: `Voahidy vetivety noho ny fanandramana diso matetika. Andraso ${waitSec} segondra.`,
      });
      return;
    }

    const validPass = verifyPasswordScrypt(password, user.passwordSalt, user.passwordHash);
    if (!validPass) {
      const rl = computeNextLoginRateLimit(
        user.failedLoginAttempts,
        user.lockedUntil,
        nowMs
      );
      await store.updateUser(user.id, rl);
      res.status(401).json({
        ok: false,
        errorCode: 'INVALID_CREDENTIALS',
        messageMg: 'Diso ny mailaka na ny teny miafina.',
      });
      return;
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await store.updateUser(user.id, {
        failedLoginAttempts: 0,
        lockedUntil: undefined,
      });
    }

    if (user.status !== 'active') {
      clearSessionCookie(req, res);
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
      res.status(403).json({
        ok: false,
        errorCode: meta.code,
        messageMg: meta.msg,
      });
      return;
    }

    const token = signSessionToken(
      { sub: user.id, tv: user.tokenVersion, role: user.role },
      store.getSigningSecret()
    );
    setSessionCookie(req, res, token);

    res.json({
      ok: true,
      user: sanitizePublicUser(user),
    });
  });

  // Server-enforced logout (invalidates tokenVersion + clears HttpOnly cookie)
  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const token = extractRequestToken(req);
    if (token) {
      const payload = verifySessionToken(token, store.getSigningSecret());
      if (payload) {
        await store.updateUser(payload.sub, { bumpTokenVersion: true });
        invalidateUserGasSession(payload.sub);
      }
    }
    clearSessionCookie(req, res);
    res.json({ ok: true, messageMg: 'Tafavoaka soa aman-tsara ianao.' });
  });

  // Current authenticated session validation
  app.get('/api/auth/me', requireActiveAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      ok: true,
      authenticated: true,
      user: sanitizePublicUser(req.authUser!),
    });
  });

  // Password recovery request (generic non-enumerating response; optionally sends email via Resend)
  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const email = normalizeEmail(String(req.body?.email || ''));
    if (!isValidEmail(email)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_EMAIL',
        messageMg: 'Ampidiro ny adiresy mailaka manan-kery.',
      });
      return;
    }

    const user = store.findUserByEmail(email);
    if (user) {
      const { rawToken } = await store.createPasswordResetToken(user.id, 'user');
      const resetUrl = `${resolveAppOrigin(req)}/?resetToken=${encodeURIComponent(rawToken)}`;
      await sendRecoveryEmailIfConfigured(user.email, user.fullName, resetUrl);
    }

    res.json({
      ok: true,
      messageMg:
        'Raha voasoratra ao amin’ny rafitra ny mailakao dia voaray ny fangatahana fanavaozana teny miafina. Raha tsy maharay hafatra ianao dia mangataha rohy fanavaozana amin’ny mpitantana.',
    });
  });

  // Complete password reset using single-use token
  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!token || !isStrongEnoughPassword(newPassword)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_RESET_PAYLOAD',
        messageMg: 'Ilaina ny kaody fanavaozana sy teny miafina vaovao (8 tarehin-tsoratra farafahakeliny).',
      });
      return;
    }

    const updated = await store.consumePasswordResetToken(token, newPassword);
    if (!updated) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_OR_EXPIRED_TOKEN',
        messageMg: 'Tsy manan-kery na efa tapitra ny kaody fanavaozana teny miafina.',
      });
      return;
    }

    invalidateUserGasSession(updated.id);
    clearSessionCookie(req, res);
    res.json({
      ok: true,
      messageMg: 'Voaova soa aman-tsara ny teny miafinao. Afaka miditra amin’ny teny miafina vaovao ianao izao.',
    });
  });

  // Authenticated self-service password change
  app.post(
    '/api/auth/change-password',
    requireActiveAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const user = req.authUser!;

      if (!verifyPasswordScrypt(currentPassword, user.passwordSalt, user.passwordHash)) {
        res.status(401).json({
          ok: false,
          errorCode: 'WRONG_CURRENT_PASSWORD',
          messageMg: 'Diso ny teny miafina ankehitriny.',
        });
        return;
      }
      if (!isStrongEnoughPassword(newPassword)) {
        res.status(400).json({
          ok: false,
          errorCode: 'WEAK_PASSWORD',
          messageMg: 'Tokony ho tarehin-tsoratra 8 fara-fahakeliny ny teny miafina vaovao.',
        });
        return;
      }

      const updated = await store.updateUser(user.id, { newPassword });
      if (!updated) {
        res.status(404).json({ ok: false, messageMg: 'Tsy hita ny kaonty.' });
        return;
      }

      const freshToken = signSessionToken(
        { sub: updated.id, tv: updated.tokenVersion, role: updated.role },
        store.getSigningSecret()
      );
      setSessionCookie(req, res, freshToken);
      res.json({
        ok: true,
        messageMg: 'Voaova soa aman-tsara ny teny miafinao.',
      });
    }
  );

  // =========================================================================
  // PROTECTED CUSTOMER GOOGLE SHEETS PROXY ROUTES
  // Strictly isolated: ignores any customerId, spreadsheetId, or webAppUrl
  // sent by the browser; always uses req.authUser's server-stored binding.
  // =========================================================================

  app.post('/api/sync/ping', requireActiveAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const result = await proxyPingUserGas(user);
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/sync/pull', requireActiveAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const result = await proxyPullUserLedger(user);
    if (result.ok) {
      await store.updateUser(user.id, { lastSyncedAt: new Date().toISOString() });
    }
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/sync/batch', requireActiveAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
    const snapshotLedger =
      req.body?.snapshotLedger && typeof req.body.snapshotLedger === 'object'
        ? req.body.snapshotLedger
        : {};

    const result = await proxySyncBatchUserLedger(user, operations, snapshotLedger);
    if (result.ok) {
      await store.updateUser(user.id, { lastSyncedAt: new Date().toISOString() });
    }
    res.status(result.ok ? 200 : 502).json(result);
  });

  // =========================================================================
  // ADMINISTRATOR PURCHASE AUTHORIZATION & CUSTOMER MANAGEMENT ROUTES
  // =========================================================================

  app.get('/api/admin/customers', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const pendingResets = store.getPendingResetUserIds();
    const users = store.listAllUsers().map((u) => sanitizeAdminCustomer(u, pendingResets));
    res.json({ ok: true, customers: users });
  });

  app.post('/api/admin/customers', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const email = String(req.body?.email || '');
    const fullName = String(req.body?.fullName || '');
    const password = String(req.body?.password || '');
    const statusRaw = String(req.body?.status || 'active');
    const status: AccountLicenseStatus =
      statusRaw === 'pending' || statusRaw === 'suspended' || statusRaw === 'revoked'
        ? statusRaw
        : 'active';
    const webAppUrl = String(req.body?.webAppUrl || '');
    const spreadsheetId = String(req.body?.spreadsheetId || '');
    const gasCustomerId = req.body?.gasCustomerId ? String(req.body.gasCustomerId) : undefined;
    const notes = req.body?.notes ? String(req.body.notes) : undefined;

    if (webAppUrl.trim() && !isStrictGasWebAppUrl(webAppUrl)) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_GAS_URL',
        messageMg: 'Tsy ara-dalàna ny adiresy HTTPS Google Apps Script (https://script.google.com/...).',
      });
      return;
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
      res.status(201).json({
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
      res.status(code === 'EMAIL_EXISTS' ? 409 : 400).json({
        ok: false,
        errorCode: code,
        messageMg: msgMap[code] || 'Tsy tontosa ny famoronana mpanjifa.',
      });
    }
  });

  app.patch(
    '/api/admin/customers/:id',
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const targetId = String(req.params.id || '');
      const existing = store.findUserById(targetId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', messageMg: 'Tsy hita ny mpanjifa.' });
        return;
      }

      const nextStatus = req.body?.status as AccountLicenseStatus | undefined;
      if (
        nextStatus !== undefined &&
        nextStatus !== 'active' &&
        nextStatus !== 'pending' &&
        nextStatus !== 'suspended' &&
        nextStatus !== 'revoked'
      ) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_STATUS', messageMg: 'Sata tsy ara-dalàna.' });
        return;
      }

      if (existing.id === req.authUser!.id && nextStatus && nextStatus !== 'active') {
        res.status(400).json({
          ok: false,
          errorCode: 'CANNOT_REVOKE_SELF',
          messageMg: 'Tsy azo sakanana ny kaonty mpitantana miasa ankehitriny.',
        });
        return;
      }

      try {
        const updated = await store.updateUser(targetId, {
          fullName: req.body?.fullName !== undefined ? String(req.body.fullName) : undefined,
          status: nextStatus,
          webAppUrl: req.body?.webAppUrl !== undefined ? String(req.body.webAppUrl) : undefined,
          spreadsheetId:
            req.body?.spreadsheetId !== undefined ? String(req.body.spreadsheetId) : undefined,
          gasCustomerId:
            req.body?.gasCustomerId !== undefined ? String(req.body.gasCustomerId) : undefined,
          notes: req.body?.notes !== undefined ? String(req.body.notes) : undefined,
          newPassword: req.body?.newPassword ? String(req.body.newPassword) : undefined,
        });
        if (!updated) {
          res.status(404).json({ ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
          return;
        }
        invalidateUserGasSession(targetId);
        res.json({
          ok: true,
          customer: sanitizeAdminCustomer(updated, store.getPendingResetUserIds()),
          messageMg: 'Voavao soa aman-tsara ny mombamomba ny mpanjifa.',
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'UPDATE_FAILED';
        res.status(400).json({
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
  );

  app.delete(
    '/api/admin/customers/:id',
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const targetId = String(req.params.id || '');
      const existing = store.findUserById(targetId);
      if (!existing) {
        res.status(404).json({ ok: false, errorCode: 'NOT_FOUND', messageMg: 'Tsy hita ny mpanjifa.' });
        return;
      }
      if (existing.role === 'admin' || existing.id === req.authUser!.id) {
        res.status(400).json({
          ok: false,
          errorCode: 'CANNOT_DELETE_ADMIN',
          messageMg: 'Tsy azo fafana ny kaonty mpitantana.',
        });
        return;
      }
      const deleted = await store.deleteCustomerUser(targetId);
      invalidateUserGasSession(targetId);
      res.json({
        ok: deleted,
        messageMg: deleted ? 'Voafafa ny kaontin’ny mpanjifa.' : 'Tsy hita ny mpanjifa.',
      });
    }
  );

  app.post(
    '/api/admin/customers/:id/reset-token',
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const targetId = String(req.params.id || '');
      const target = store.findUserById(targetId);
      if (!target) {
        res.status(404).json({ ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        return;
      }
      const { rawToken, expiresAt } = await store.createPasswordResetToken(target.id, 'admin');
      const resetUrl = `${resolveAppOrigin(req)}/?resetToken=${encodeURIComponent(rawToken)}`;
      const emailed = await sendRecoveryEmailIfConfigured(target.email, target.fullName, resetUrl);
      res.json({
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
  );

  app.post(
    '/api/admin/customers/:id/test-gas',
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const target = store.findUserById(String(req.params.id || ''));
      if (!target) {
        res.status(404).json({ ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        return;
      }
      const result = await proxyPingUserGas(target);
      res.status(result.ok ? 200 : 502).json(result);
    }
  );

  app.post(
    '/api/admin/customers/:id/init-gas',
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const target = store.findUserById(String(req.params.id || ''));
      if (!target) {
        res.status(404).json({ ok: false, messageMg: 'Tsy hita ny mpanjifa.' });
        return;
      }
      const result = await proxyInitUserGas(target);
      res.status(result.ok ? 200 : 502).json(result);
    }
  );

  return { app, store };
}
