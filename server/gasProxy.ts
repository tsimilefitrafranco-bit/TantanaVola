import { type ServerUserRecord, isStrictGasWebAppUrl } from './authCore.ts';

export interface GasProxyResult<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  messageMg?: string;
  serverVersion?: string;
}

const gasSessionCache = new Map<string, { token: string; expiresAtMs: number }>();

export function invalidateUserGasSession(userId: string): void {
  gasSessionCache.delete(userId);
}

async function postToGas(
  webAppUrl: string,
  payload: Record<string, unknown>
): Promise<GasProxyResult> {
  if (!isStrictGasWebAppUrl(webAppUrl)) {
    return {
      ok: false,
      errorCode: 'GAS_NOT_CONFIGURED',
      messageMg: 'Tsy mbola namboarin’ny mpitantana ny adiresy Google Apps Script ho an’ity kaonty ity.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    // Follow Apps Script 302 redirect cleanly while verifying every redirect stays on Google Apps Script hosts
    let currentUrl = webAppUrl.trim();
    let response: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      if (!isStrictGasWebAppUrl(currentUrl)) {
        clearTimeout(timeout);
        return {
          ok: false,
          errorCode: 'UNSAFE_REDIRECT',
          messageMg: 'Voasakana ny fivilian’ny adiresy tsy azo antoka.',
        };
      }
      const res = await fetch(currentUrl, {
        method: hop === 0 ? 'POST' : 'GET',
        headers:
          hop === 0
            ? { 'Content-Type': 'text/plain;charset=utf-8' }
            : undefined,
        body: hop === 0 ? JSON.stringify(payload) : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          response = res;
          break;
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = nextUrl;
        continue;
      }
      response = res;
      break;
    }
    clearTimeout(timeout);

    if (!response || !response.ok) {
      return {
        ok: false,
        errorCode: `HTTP_${response?.status ?? 502}`,
        messageMg: 'Tsy nahazo valiny avy amin’ny lohamilina Google Sheets.',
      };
    }

    const raw = await response.text();
    let parsed: GasProxyResult | null = null;
    try {
      parsed = JSON.parse(raw) as GasProxyResult;
    } catch {
      return {
        ok: false,
        errorCode: 'INVALID_GAS_RESPONSE',
        messageMg:
          'Tsy ara-dalàna ny valiny avy amin’ny Google Apps Script. Hamarino fa navoaka ho azon’ny rehetra idirana (Web App) ilay script.',
      };
    }
    if (!parsed || typeof parsed.ok !== 'boolean') {
      return {
        ok: false,
        errorCode: 'INVALID_GAS_RESPONSE',
        messageMg: 'Tsy ara-dalàna ny valiny avy amin’ny Google Sheets.',
      };
    }
    return parsed;
  } catch {
    clearTimeout(timeout);
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageMg: 'Tsy afaka nifandray tamin’ny Google Sheets amin’izao fotoana izao.',
    };
  }
}

async function ensureGasSessionToken(user: ServerUserRecord): Promise<GasProxyResult<{ token: string }>> {
  const cached = gasSessionCache.get(user.id);
  if (cached && cached.expiresAtMs > Date.now() + 60_000) {
    return { ok: true, data: { token: cached.token } };
  }

  let authRes = await postToGas(user.webAppUrl || '', {
    action: 'authenticate',
    customerId: user.gasCustomerId,
    pinHash: user.gasPinHash,
  });

  // If the Google Sheet wasn't initialized with this customer's server secret yet, initialize safely
  if (!authRes.ok && authRes.errorCode === 'NOT_INITIALIZED') {
    const initRes = await postToGas(user.webAppUrl || '', {
      action: 'initDatabase',
      customerId: user.gasCustomerId,
      customerName: user.fullName,
      pinHash: user.gasPinHash,
      pinSalt: user.gasPinSalt,
    });
    if (!initRes.ok) {
      return initRes as GasProxyResult<{ token: string }>;
    }
    authRes = await postToGas(user.webAppUrl || '', {
      action: 'authenticate',
      customerId: user.gasCustomerId,
      pinHash: user.gasPinHash,
    });
  }

  if (!authRes.ok) {
    return authRes as GasProxyResult<{ token: string }>;
  }
  const data = authRes.data as { sessionToken?: string; expiresAt?: string } | undefined;
  if (!data?.sessionToken) {
    return {
      ok: false,
      errorCode: 'AUTH_FAILED',
      messageMg: 'Tsy nahazo fahazoan-dalana avy amin’ny Google Sheets.',
    };
  }
  const expMs = data.expiresAt ? Date.parse(data.expiresAt) : Date.now() + 6 * 3600_000;
  gasSessionCache.set(user.id, {
    token: data.sessionToken,
    expiresAtMs: Number.isFinite(expMs) ? expMs : Date.now() + 6 * 3600_000,
  });
  return { ok: true, data: { token: data.sessionToken } };
}

export async function proxyPingUserGas(user: ServerUserRecord): Promise<GasProxyResult> {
  return postToGas(user.webAppUrl || '', {
    action: 'ping',
    customerId: user.gasCustomerId,
  });
}

export async function proxyInitUserGas(user: ServerUserRecord): Promise<GasProxyResult> {
  gasSessionCache.delete(user.id);
  const res = await postToGas(user.webAppUrl || '', {
    action: 'initDatabase',
    customerId: user.gasCustomerId,
    customerName: user.fullName,
    pinHash: user.gasPinHash,
    pinSalt: user.gasPinSalt,
  });
  return res;
}

export async function proxyPullUserLedger(user: ServerUserRecord): Promise<GasProxyResult> {
  const sessionRes = await ensureGasSessionToken(user);
  if (!sessionRes.ok || !sessionRes.data?.token) {
    return sessionRes;
  }
  let res = await postToGas(user.webAppUrl || '', {
    action: 'pullAll',
    customerId: user.gasCustomerId,
    sessionToken: sessionRes.data.token,
  });
  if (!res.ok && (res.errorCode === 'SESSION_EXPIRED' || res.errorCode === 'UNAUTHORIZED')) {
    gasSessionCache.delete(user.id);
    const retrySession = await ensureGasSessionToken(user);
    if (!retrySession.ok || !retrySession.data?.token) return retrySession;
    res = await postToGas(user.webAppUrl || '', {
      action: 'pullAll',
      customerId: user.gasCustomerId,
      sessionToken: retrySession.data.token,
    });
  }
  return res;
}

export async function proxySyncBatchUserLedger(
  user: ServerUserRecord,
  operations: unknown[],
  snapshotLedger: unknown
): Promise<GasProxyResult> {
  const sessionRes = await ensureGasSessionToken(user);
  if (!sessionRes.ok || !sessionRes.data?.token) {
    return sessionRes;
  }
  let res = await postToGas(user.webAppUrl || '', {
    action: 'syncBatch',
    customerId: user.gasCustomerId,
    sessionToken: sessionRes.data.token,
    operations,
    snapshotLedger,
  });
  if (!res.ok && (res.errorCode === 'SESSION_EXPIRED' || res.errorCode === 'UNAUTHORIZED')) {
    gasSessionCache.delete(user.id);
    const retrySession = await ensureGasSessionToken(user);
    if (!retrySession.ok || !retrySession.data?.token) return retrySession;
    res = await postToGas(user.webAppUrl || '', {
      action: 'syncBatch',
      customerId: user.gasCustomerId,
      sessionToken: retrySession.data.token,
      operations,
      snapshotLedger,
    });
  }
  return res;
}
