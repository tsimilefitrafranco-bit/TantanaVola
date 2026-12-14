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

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256PureJs(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  const withOne = bytes.length + 1;
  const padLen = withOne % 64 <= 56 ? 56 - (withOne % 64) : 120 - (withOne % 64);
  const totalLen = withOne + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes, 0);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  const high = Math.floor(bitLen / 0x100000000);
  const low = bitLen >>> 0;
  view.setUint32(totalLen - 8, high, false);
  view.setUint32(totalLen - 4, low, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h, (v) => v.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  return sha256PureJs(data);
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
