import type {
  AccountLicenseStatus,
  AdminCustomerItem,
  AuditLogItem,
  AuthenticatedUser,
  CommissionConfig,
  CommissionItem,
  CommissionMode,
  CommissionStatus,
  SellerItem,
} from '../types/finance';

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

export interface ApiResult<T = unknown> {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  messageMg?: string;
  detail?: string;
  data?: T;
}

async function apiRequest<T>(
  url: string,
  options: { method?: string; body?: unknown } = {}
): Promise<ApiResult<T>> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'TantanaVola-App',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = method === 'GET' ? 12000 : 20000;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(buildApiUrl(url), {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller?.signal,
    });
    if (timeoutId) clearTimeout(timeoutId);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = null;
    }

    if (!parsed || (contentType.includes('text/html') && res.ok)) {
      const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 140);
      const devDetail = `HTTP ${res.status} (${contentType || 'unknown'}): ${snippet || 'empty response'}`;
      if (import.meta.env.DEV) {
        console.error(`[TantanaVola API] ${method} ${url} returned non-JSON -> ${devDetail}`);
      }
      const mappedStatus = res.status === 200 ? 502 : res.status;
      return {
        ok: false,
        statusCode: mappedStatus,
        errorCode: res.status === 404 ? 'API_ENDPOINT_NOT_FOUND' : 'INVALID_API_RESPONSE',
        detail: import.meta.env.DEV ? devDetail : undefined,
        messageMg: import.meta.env.DEV
          ? `Tsy nahazo valiny JSON avy amin’ny lohamilina (${devDetail}).`
          : 'Tsy afaka nifandray tamin’ny lohamilina fanamarinana (tsy hita na tsy miasa ny sampana /api).',
      };
    }

    if (!res.ok || parsed.ok === false) {
      const serverDetail =
        typeof parsed.detail === 'string'
          ? parsed.detail
          : `HTTP ${res.status}${typeof parsed.errorCode === 'string' ? ` (${parsed.errorCode})` : ''}`;
      if (import.meta.env.DEV && res.status >= 500) {
        console.error(`[TantanaVola API] ${method} ${url} failed -> ${serverDetail}`);
      }
      const baseMsg =
        typeof parsed.messageMg === 'string'
          ? parsed.messageMg
          : 'Nisy olana ara-teknika tamin’ny lohamilina.';
      return {
        ok: false,
        statusCode: res.status,
        errorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : `HTTP_${res.status}`,
        detail: import.meta.env.DEV ? serverDetail : undefined,
        messageMg:
          import.meta.env.DEV && res.status >= 500 && typeof parsed.detail === 'string'
            ? `${baseMsg} [${parsed.detail}]`
            : baseMsg,
      };
    }

    return {
      ok: true,
      statusCode: res.status,
      messageMg: typeof parsed.messageMg === 'string' ? parsed.messageMg : undefined,
      data: parsed as unknown as T,
    };
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    const netDetail = err instanceof Error ? err.message : String(err);
    if (import.meta.env.DEV) {
      console.error(`[TantanaVola API] ${method} ${url} network error:`, netDetail);
    }
    return {
      ok: false,
      statusCode: 0,
      errorCode: 'NETWORK_ERROR',
      detail: import.meta.env.DEV ? netDetail : undefined,
      messageMg: 'Tsy afaka nifandray tamin’ny lohamilina (tsy misy aterineto).',
    };
  }
}

export async function fetchBootstrapStatus(): Promise<
  ApiResult<{ needsAdminSetup: boolean; envAdminConfigError?: boolean }>
> {
  return apiRequest('/api/auth/bootstrap-status');
}

export async function bootstrapAdminAccount(params: {
  email: string;
  fullName: string;
  password: string;
  setupKey: string;
}): Promise<ApiResult<{ user: AuthenticatedUser }>> {
  return apiRequest('/api/auth/bootstrap-admin', { method: 'POST', body: params });
}

export async function registerCustomerRequest(params: {
  email: string;
  fullName: string;
  password: string;
  sellerCode?: string;
}): Promise<ApiResult<{ pendingApproval: boolean; referredBySellerCode?: string }>> {
  return apiRequest('/api/auth/register', { method: 'POST', body: params });
}

export async function loginWithEmailPassword(params: {
  email: string;
  password: string;
}): Promise<ApiResult<{ user: AuthenticatedUser }>> {
  return apiRequest('/api/auth/login', { method: 'POST', body: params });
}

export async function logoutSession(): Promise<ApiResult> {
  return apiRequest('/api/auth/logout', { method: 'POST', body: {} });
}

export async function fetchCurrentSession(): Promise<
  ApiResult<{ authenticated: boolean; user: AuthenticatedUser }>
> {
  return apiRequest('/api/auth/me');
}

export async function requestPasswordRecovery(
  email: string
): Promise<ApiResult<{ emailSent?: boolean }>> {
  return apiRequest('/api/auth/forgot-password', { method: 'POST', body: { email } });
}

export async function resetPasswordWithToken(params: {
  token: string;
  newPassword: string;
}): Promise<ApiResult> {
  return apiRequest('/api/auth/reset-password', { method: 'POST', body: params });
}

export async function changeOwnPassword(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<ApiResult<{ user?: AuthenticatedUser }>> {
  return apiRequest('/api/auth/change-password', { method: 'POST', body: params });
}

// Admin APIs
export async function listAdminCustomers(): Promise<
  ApiResult<{ customers: AdminCustomerItem[] }>
> {
  return apiRequest('/api/admin/customers');
}

export async function createAdminCustomer(params: {
  email: string;
  fullName: string;
  password?: string;
  generateTemporaryPassword?: boolean;
  requirePasswordChange?: boolean;
  status: AccountLicenseStatus;
  sellerCode?: string;
  purchaseConfirmed?: boolean;
  purchaseAmount?: number;
  notes?: string;
}): Promise<
  ApiResult<{
    customer: AdminCustomerItem;
    commissionCreated?: CommissionItem;
    temporaryPassword?: string;
    tempPasswordExpiresAt?: string;
  }>
> {
  return apiRequest('/api/admin/customers', { method: 'POST', body: params });
}

export async function updateAdminCustomer(
  id: string,
  patch: {
    fullName?: string;
    status?: AccountLicenseStatus;
    purchaseConfirmed?: boolean;
    purchaseAmount?: number;
    notes?: string;
    newPassword?: string;
  }
): Promise<ApiResult<{ customer: AdminCustomerItem; commissionCreated?: CommissionItem }>> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function issueCustomerTemporaryPassword(id: string): Promise<
  ApiResult<{
    temporaryPassword: string;
    expiresAt: string;
    customer: AdminCustomerItem;
  }>
> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}/temporary-password`, {
    method: 'POST',
    body: {},
  });
}

export async function generateCustomerResetToken(id: string): Promise<
  ApiResult<{ resetToken: string; resetUrl: string; expiresAt: string; emailed: boolean }>
> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}/reset-token`, {
    method: 'POST',
    body: {},
  });
}

export async function deleteAdminCustomer(id: string): Promise<ApiResult> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: {},
  });
}

export async function listAdminSellers(): Promise<
  ApiResult<{ sellers: SellerItem[]; commissionConfig: CommissionConfig }>
> {
  return apiRequest('/api/admin/sellers');
}

export async function createAdminSeller(params: {
  fullName: string;
  email?: string;
  phone?: string;
  code?: string;
  active?: boolean;
  notes?: string;
}): Promise<ApiResult<{ seller: SellerItem }>> {
  return apiRequest('/api/admin/sellers', { method: 'POST', body: params });
}

export async function updateAdminSeller(
  id: string,
  patch: {
    fullName?: string;
    email?: string;
    phone?: string;
    active?: boolean;
    notes?: string;
    code?: string;
    regenerateCode?: boolean;
  }
): Promise<ApiResult<{ seller: SellerItem }>> {
  return apiRequest(`/api/admin/sellers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function listAdminCommissions(): Promise<
  ApiResult<{
    commissions: CommissionItem[];
    commissionConfig: CommissionConfig;
    sellers: SellerItem[];
  }>
> {
  return apiRequest('/api/admin/commissions');
}

export async function updateAdminCommissionConfig(patch: {
  mode?: CommissionMode;
  fixedAmount?: number;
  percentage?: number;
  defaultPurchaseAmount?: number;
}): Promise<ApiResult<{ commissionConfig: CommissionConfig }>> {
  return apiRequest('/api/admin/commission-config', {
    method: 'PATCH',
    body: patch,
  });
}

export async function updateAdminCommission(
  id: string,
  patch: {
    status?: CommissionStatus;
    amount?: number;
    notes?: string;
  }
): Promise<ApiResult<{ commission: CommissionItem }>> {
  return apiRequest(`/api/admin/commissions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function listAdminAuditLogs(): Promise<ApiResult<{ logs: AuditLogItem[] }>> {
  return apiRequest('/api/admin/audit-logs');
}

export async function exportAdminBackup(): Promise<
  ApiResult<{ backup: Record<string, unknown> }>
> {
  return apiRequest('/api/admin/backup');
}

export async function restoreAdminBackup(backupPayload: unknown): Promise<
  ApiResult<{
    restoredLedgersCount: number;
    updatedUsersCount: number;
    skippedUserIds: string[];
  }>
> {
  return apiRequest('/api/admin/restore', {
    method: 'POST',
    body: { backup: backupPayload },
  });
}
