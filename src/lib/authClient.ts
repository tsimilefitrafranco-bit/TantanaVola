import type { AdminCustomerItem, AuthenticatedUser, AccountLicenseStatus } from '../types/finance';

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  return API_BASE ? `${API_BASE}${path}` : path;
}

export interface ApiResult<T = unknown> {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  messageMg?: string;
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

  try {
    const res = await fetch(buildApiUrl(url), {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok || parsed.ok === false) {
      return {
        ok: false,
        statusCode: res.status,
        errorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : `HTTP_${res.status}`,
        messageMg:
          typeof parsed.messageMg === 'string'
            ? parsed.messageMg
            : 'Nisy olana ara-teknika tamin’ny lohamilina.',
      };
    }

    return {
      ok: true,
      statusCode: res.status,
      messageMg: typeof parsed.messageMg === 'string' ? parsed.messageMg : undefined,
      data: parsed as unknown as T,
    };
  } catch {
    return {
      ok: false,
      statusCode: 0,
      errorCode: 'NETWORK_ERROR',
      messageMg: 'Tsy afaka nifandray tamin’ny lohamilina (tsy misy aterineto).',
    };
  }
}

export async function fetchBootstrapStatus(): Promise<
  ApiResult<{ needsAdminSetup: boolean }>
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
}): Promise<ApiResult<{ pendingApproval: boolean }>> {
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

export async function requestPasswordRecovery(email: string): Promise<ApiResult> {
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
}): Promise<ApiResult> {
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
  password: string;
  status: AccountLicenseStatus;
  webAppUrl?: string;
  spreadsheetId?: string;
  gasCustomerId?: string;
  notes?: string;
}): Promise<ApiResult<{ customer: AdminCustomerItem }>> {
  return apiRequest('/api/admin/customers', { method: 'POST', body: params });
}

export async function updateAdminCustomer(
  id: string,
  patch: {
    fullName?: string;
    status?: AccountLicenseStatus;
    webAppUrl?: string;
    spreadsheetId?: string;
    gasCustomerId?: string;
    notes?: string;
    newPassword?: string;
  }
): Promise<ApiResult<{ customer: AdminCustomerItem }>> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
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

export async function testCustomerGasConnection(id: string): Promise<ApiResult> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}/test-gas`, {
    method: 'POST',
    body: {},
  });
}

export async function initCustomerGasDatabase(id: string): Promise<ApiResult> {
  return apiRequest(`/api/admin/customers/${encodeURIComponent(id)}/init-gas`, {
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
