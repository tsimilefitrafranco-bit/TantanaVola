const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_LOCK_MS = 5 * 60 * 1000; // 5 minutes

export function generateSalt(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  // Fallback for older Node environments without global subtle
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.createHash('sha256').update(input).digest('hex');
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  // Iterated salted SHA-256 matching Google Apps Script Utilities.computeDigest compatibility
  let current = `${salt}:${pin}`;
  for (let i = 0; i < 1000; i++) {
    current = await sha256Hex(current);
  }
  return current;
}

export async function verifyPinHash(
  pin: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  if (!pin || !salt || !expectedHash) return false;
  const computed = await hashPin(pin, salt);
  if (computed.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function isCustomerIdValid(id: string): boolean {
  return /^[a-zA-Z0-9_-]{3,48}$/.test(id.trim());
}

export function isWebAppUrlValid(url: string): boolean {
  if (!url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Allow Google Apps Script deployment domains or explicitly configured HTTPS backend
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return (
      host === 'script.google.com' ||
      host === 'script.googleusercontent.com' ||
      host.endsWith('.run.app')
    );
  } catch {
    return false;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remainingAttempts: number;
  lockedSecondsRemaining: number;
}

export function checkPinRateLimit(
  failedAttempts: number,
  lockedUntil?: number,
  now: number = Date.now()
): RateLimitResult {
  if (lockedUntil && lockedUntil > now) {
    return {
      allowed: false,
      remainingAttempts: 0,
      lockedSecondsRemaining: Math.ceil((lockedUntil - now) / 1000),
    };
  }
  const effectiveAttempts = lockedUntil && lockedUntil <= now ? 0 : failedAttempts;
  return {
    allowed: true,
    remainingAttempts: Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - effectiveAttempts),
    lockedSecondsRemaining: 0,
  };
}

export function nextRateLimitState(
  failedAttempts: number,
  lockedUntil?: number,
  now: number = Date.now()
): { failedAttempts: number; lockedUntil?: number } {
  const baseAttempts = lockedUntil && lockedUntil <= now ? 0 : failedAttempts;
  const next = baseAttempts + 1;
  if (next >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      failedAttempts: next,
      lockedUntil: now + RATE_LIMIT_LOCK_MS,
    };
  }
  return {
    failedAttempts: next,
    lockedUntil: undefined,
  };
}

export interface PublicCustomerLinkPayload {
  v: 1;
  cid: string;
  name: string;
  mode: 'local' | 'gas';
  url?: string;
}

export function encodeCustomerLinkPayload(
  payload: PublicCustomerLinkPayload
): string {
  // Never includes PINs, salts, or session tokens
  const json = JSON.stringify({
    v: 1,
    cid: payload.cid,
    name: payload.name,
    mode: payload.mode,
    url: payload.mode === 'gas' ? payload.url : undefined,
  });
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeCustomerLinkPayload(
  encoded: string
): PublicCustomerLinkPayload | null {
  try {
    const padded =
      encoded.replace(/-/g, '+').replace(/_/g, '/') +
      '==='.slice((encoded.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<PublicCustomerLinkPayload>;
    if (!parsed || parsed.v !== 1 || !parsed.cid || !isCustomerIdValid(parsed.cid)) {
      return null;
    }
    const mode = parsed.mode === 'gas' ? 'gas' : 'local';
    if (mode === 'gas' && (!parsed.url || !isWebAppUrlValid(parsed.url))) {
      return null;
    }
    return {
      v: 1,
      cid: parsed.cid.trim(),
      name: String(parsed.name || parsed.cid).slice(0, 60),
      mode,
      url: mode === 'gas' ? parsed.url : undefined,
    };
  } catch {
    return null;
  }
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `tv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
