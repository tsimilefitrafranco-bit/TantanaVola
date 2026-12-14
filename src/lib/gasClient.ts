import type { CustomerConfig, LedgerData, SyncOperation } from '../types/finance';
import { isWebAppUrlValid } from './security';

export interface GasApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  messageMg?: string;
  serverVersion?: string;
  timestamp?: string;
}

async function callGasEndpoint<T>(
  webAppUrl: string,
  body: Record<string, unknown>
): Promise<GasApiResponse<T>> {
  if (!isWebAppUrlValid(webAppUrl)) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      messageMg: 'Tsy marina ny adiresin’ny lohamilina Google Apps Script.',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;

  try {
    const response = await fetch(webAppUrl, {
      method: 'POST',
      headers: {
        // text/plain avoids CORS preflight issues on script.google.com Web Apps
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);

    if (!response.ok) {
      return {
        ok: false,
        errorCode: `HTTP_${response.status}`,
        messageMg: 'Tsy nahazo valiny avy amin’ny lohamilina Google Sheets.',
      };
    }

    const rawText = await response.text();
    let parsed: GasApiResponse<T> | null = null;
    try {
      parsed = JSON.parse(rawText) as GasApiResponse<T>;
    } catch {
      return {
        ok: false,
        errorCode: 'INVALID_RESPONSE',
        messageMg:
          'Tsy ara-dalàna ny valiny avy amin’ny lohamilina — hamarino fa navoaka ho azon’ny fampiharana ampiasaina ny Google Apps Script.',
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
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    console.warn('GAS API connection error:', err);
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageMg:
        'Tsy afaka nifandray tamin’ny aterineto na tamin’ny Google Sheets. Voatahiry eto an-toerana ny angona.',
    };
  }
}

export async function pingGasBackend(
  config: CustomerConfig
): Promise<GasApiResponse<{ customerId: string; backendVersion: string }>> {
  return callGasEndpoint(config.webAppUrl, {
    action: 'ping',
    customerId: config.customerId,
  });
}

export async function initGasDatabase(
  config: CustomerConfig,
  pinHash: string,
  pinSalt: string
): Promise<GasApiResponse<{ initialized: boolean; spreadsheetUrl?: string }>> {
  return callGasEndpoint(config.webAppUrl, {
    action: 'initDatabase',
    customerId: config.customerId,
    customerName: config.customerName,
    pinHash,
    pinSalt,
  });
}

export async function authenticateGasSession(
  config: CustomerConfig,
  pinHash: string
): Promise<GasApiResponse<{ sessionToken: string; expiresAt: string }>> {
  return callGasEndpoint(config.webAppUrl, {
    action: 'authenticate',
    customerId: config.customerId,
    pinHash,
  });
}

export async function pullGasLedger(
  config: CustomerConfig,
  sessionToken: string
): Promise<GasApiResponse<{ ledger: LedgerData }>> {
  return callGasEndpoint(config.webAppUrl, {
    action: 'pullAll',
    customerId: config.customerId,
    sessionToken,
  });
}

export async function pushSyncBatchToGas(
  config: CustomerConfig,
  sessionToken: string,
  operations: SyncOperation[],
  snapshotLedger: LedgerData
): Promise<
  GasApiResponse<{
    appliedOpIds: string[];
    skippedOpIds: string[];
    mergedLedger?: LedgerData;
    serverVersion: string;
  }>
> {
  return callGasEndpoint(config.webAppUrl, {
    action: 'syncBatch',
    customerId: config.customerId,
    sessionToken,
    operations,
    snapshotLedger,
  });
}
