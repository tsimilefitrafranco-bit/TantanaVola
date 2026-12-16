import type { LedgerData, SyncOperation } from '../types/finance';

export interface CentralSyncResponse<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  messageMg?: string;
  serverVersion?: string;
  timestamp?: string;
  authRevoked?: boolean;
  passwordChangeRequired?: boolean;
}

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function callProtectedSyncEndpoint<T>(
  endpoint: '/api/sync/ping' | '/api/sync/pull' | '/api/sync/batch',
  body: Record<string, unknown> = {}
): Promise<CentralSyncResponse<T>> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 20000) : null;

  try {
    const response = await fetch(API_BASE ? `${API_BASE}${endpoint}` : endpoint, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'TantanaVola-App',
      },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);

    const rawText = await response.text();
    let parsed: CentralSyncResponse<T> | null = null;
    try {
      parsed = JSON.parse(rawText) as CentralSyncResponse<T>;
    } catch {
      return {
        ok: false,
        errorCode: `HTTP_${response.status}`,
        messageMg: 'Tsy nahazo valiny ara-dalàna avy amin’ny lohamilina.',
      };
    }

    if (response.status === 403 && parsed?.errorCode === 'PASSWORD_CHANGE_REQUIRED') {
      return {
        ok: false,
        passwordChangeRequired: true,
        errorCode: 'PASSWORD_CHANGE_REQUIRED',
        messageMg:
          parsed.messageMg ||
          'Mila manova ny teny miafina vonjimaika aloha ianao vao afaka mampifanaraka angona.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        authRevoked: true,
        errorCode: parsed?.errorCode || 'UNAUTHORIZED',
        messageMg:
          parsed?.messageMg ||
          'Tapitra na voasakana ny fahazoan-dalana amin’ny kaontinao.',
      };
    }

    if (!parsed || typeof parsed.ok !== 'boolean') {
      return {
        ok: false,
        errorCode: 'INVALID_RESPONSE',
        messageMg: 'Tsy ara-dalàna ny valiny avy amin’ny lohamilina.',
      };
    }
    return parsed;
  } catch {
    if (timeoutId) clearTimeout(timeoutId);
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageMg:
        'Tsy afaka nifandray tamin’ny aterineto na tamin’ny lohamilina TantanaVola. Voatahiry eto an-toerana ny angona.',
    };
  }
}

export async function pingCentralSync(): Promise<
  CentralSyncResponse<{ customerId: string; backendVersion: string }>
> {
  return callProtectedSyncEndpoint('/api/sync/ping');
}

export async function pullCentralLedger(): Promise<
  CentralSyncResponse<{ ledger: LedgerData | null; updatedAt?: string | null }>
> {
  return callProtectedSyncEndpoint('/api/sync/pull');
}

export async function pushSyncBatchToServer(
  operations: SyncOperation[],
  snapshotLedger: LedgerData
): Promise<
  CentralSyncResponse<{
    appliedOpIds: string[];
    skippedOpIds: string[];
    mergedLedger?: LedgerData;
    serverVersion: string;
  }>
> {
  return callProtectedSyncEndpoint('/api/sync/batch', {
    operations,
    snapshotLedger,
  });
}
