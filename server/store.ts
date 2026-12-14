import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  type AccountLicenseStatus,
  type PasswordResetRecord,
  type ServerUserRecord,
  type UserRole,
  RESET_TOKEN_TTL_MS,
  constantTimeEqualHex,
  hashGasPinCompat,
  hashPasswordScrypt,
  isStrictGasWebAppUrl,
  isStrongEnoughPassword,
  isValidCustomerSlug,
  isValidEmail,
  normalizeEmail,
  sha256Hex,
} from './authCore.ts';

interface PersistedStoreShape {
  version: 1;
  signingSecret: string;
  users: Record<string, ServerUserRecord>;
  resetTokens: PasswordResetRecord[];
}

export class ServerAuthStore {
  private readonly filePath: string;
  private state: PersistedStoreShape;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir?: string) {
    const resolvedDir = path.resolve(dataDir || process.env.DATA_DIR || './data');
    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
    }
    this.filePath = path.join(resolvedDir, 'auth-store.json');
    this.state = this.loadFromDisk();
    this.syncEnvAdmin();
  }

  private loadFromDisk(): PersistedStoreShape {
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedStoreShape>;
        if (parsed && parsed.users && typeof parsed.signingSecret === 'string') {
          return {
            version: 1,
            signingSecret: parsed.signingSecret,
            users: parsed.users,
            resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
          };
        }
      } catch (err) {
        console.error('Failed to parse auth store, initializing clean store:', err);
      }
    }
    const fresh: PersistedStoreShape = {
      version: 1,
      signingSecret: crypto.randomBytes(32).toString('hex'),
      users: {},
      resetTokens: [],
    };
    this.writeSyncAtomic(fresh);
    return fresh;
  }

  private writeSyncAtomic(data: PersistedStoreShape): void {
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // Ignore chmod issues on unsupported filesystems
    }
  }

  private persist(): Promise<void> {
    const snapshot = structuredClone(this.state);
    this.writeChain = this.writeChain.then(() => {
      this.writeSyncAtomic(snapshot);
    });
    return this.writeChain;
  }

  private syncEnvAdmin(): void {
    const envEmail = normalizeEmail(process.env.ADMIN_EMAIL || '');
    const envPass = process.env.ADMIN_PASSWORD || '';
    if (!envEmail || !envPass) return;
    if (!isValidEmail(envEmail) || !isStrongEnoughPassword(envPass)) return;

    const existing = this.findUserByEmail(envEmail);
    const { hash, salt } = hashPasswordScrypt(envPass);
    const now = new Date().toISOString();

    if (existing) {
      existing.role = 'admin';
      existing.status = 'active';
      existing.passwordHash = hash;
      existing.passwordSalt = salt;
      existing.activatedAt = existing.activatedAt || now;
      existing.revokedAt = undefined;
      existing.updatedAt = now;
    } else {
      const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const gasSalt = crypto.randomBytes(16).toString('hex');
      const gasSecret = crypto.randomBytes(24).toString('hex');
      this.state.users[id] = {
        id,
        email: envEmail,
        fullName: 'Mpitantana TantanaVola',
        role: 'admin',
        status: 'active',
        purchaseType: 'one_time',
        passwordHash: hash,
        passwordSalt: salt,
        gasCustomerId: `tv-${id}`,
        webAppUrl: '',
        spreadsheetId: '',
        gasPinHash: hashGasPinCompat(gasSecret, gasSalt),
        gasPinSalt: gasSalt,
        tokenVersion: 1,
        failedLoginAttempts: 0,
        activatedAt: now,
        createdAt: now,
        updatedAt: now,
      };
    }
    this.writeSyncAtomic(this.state);
  }

  getSigningSecret(): string {
    return process.env.SESSION_SECRET || this.state.signingSecret;
  }

  hasAnyAdmin(): boolean {
    return Object.values(this.state.users).some((u) => u.role === 'admin');
  }

  needsAdminSetup(): boolean {
    return !this.hasAnyAdmin();
  }

  findUserById(id: string): ServerUserRecord | undefined {
    return this.state.users[id];
  }

  findUserByEmail(email: string): ServerUserRecord | undefined {
    const norm = normalizeEmail(email);
    return Object.values(this.state.users).find((u) => u.email === norm);
  }

  listAllUsers(): ServerUserRecord[] {
    return Object.values(this.state.users).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  getPendingResetUserIds(nowMs: number = Date.now()): Set<string> {
    const set = new Set<string>();
    for (const rt of this.state.resetTokens) {
      if (!rt.used && rt.expiresAt > nowMs) {
        set.add(rt.userId);
      }
    }
    return set;
  }

  async bootstrapInitialAdmin(params: {
    email: string;
    fullName: string;
    password: string;
  }): Promise<ServerUserRecord> {
    if (this.hasAnyAdmin()) {
      throw new Error('ALREADY_BOOTSTRAPPED');
    }
    return this.createUserInternal({
      email: params.email,
      fullName: params.fullName || 'Mpitantana',
      password: params.password,
      role: 'admin',
      status: 'active',
    });
  }

  async createUserInternal(params: {
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
    status: AccountLicenseStatus;
    gasCustomerId?: string;
    webAppUrl?: string;
    spreadsheetId?: string;
    notes?: string;
  }): Promise<ServerUserRecord> {
    const email = normalizeEmail(params.email);
    if (!isValidEmail(email)) throw new Error('INVALID_EMAIL');
    if (!isStrongEnoughPassword(params.password)) throw new Error('WEAK_PASSWORD');
    if (this.findUserByEmail(email)) throw new Error('EMAIL_EXISTS');

    const cleanUrl = (params.webAppUrl || '').trim();
    if (cleanUrl && !isStrictGasWebAppUrl(cleanUrl)) {
      throw new Error('INVALID_GAS_URL');
    }

    const id = `${params.role === 'admin' ? 'adm' : 'cus'}_${crypto
      .randomUUID()
      .replace(/-/g, '')
      .slice(0, 16)}`;

    let gasCustomerId = (params.gasCustomerId || '').trim();
    if (!gasCustomerId) {
      gasCustomerId = `tv_${id}`;
    } else if (!isValidCustomerSlug(gasCustomerId)) {
      throw new Error('INVALID_CUSTOMER_SLUG');
    }

    const { hash, salt } = hashPasswordScrypt(params.password);
    const gasSalt = crypto.randomBytes(16).toString('hex');
    const gasSecret = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();

    const record: ServerUserRecord = {
      id,
      email,
      fullName: (params.fullName || '').trim().slice(0, 80) || email.split('@')[0],
      role: params.role,
      status: params.status,
      purchaseType: 'one_time',
      passwordHash: hash,
      passwordSalt: salt,
      gasCustomerId,
      webAppUrl: cleanUrl,
      spreadsheetId: (params.spreadsheetId || '').trim().slice(0, 140),
      gasPinHash: hashGasPinCompat(gasSecret, gasSalt),
      gasPinSalt: gasSalt,
      tokenVersion: 1,
      failedLoginAttempts: 0,
      activatedAt: params.status === 'active' ? now : undefined,
      revokedAt: params.status === 'revoked' ? now : undefined,
      notes: (params.notes || '').trim().slice(0, 400) || undefined,
      createdAt: now,
      updatedAt: now,
    };

    this.state.users[id] = record;
    await this.persist();
    return record;
  }

  async updateUser(
    id: string,
    patch: {
      fullName?: string;
      status?: AccountLicenseStatus;
      webAppUrl?: string;
      spreadsheetId?: string;
      gasCustomerId?: string;
      notes?: string;
      newPassword?: string;
      bumpTokenVersion?: boolean;
      failedLoginAttempts?: number;
      lockedUntil?: number | undefined;
      lastSyncedAt?: string;
      gasPinHash?: string;
      gasPinSalt?: string;
    }
  ): Promise<ServerUserRecord | null> {
    const user = this.state.users[id];
    if (!user) return null;

    if (patch.webAppUrl !== undefined) {
      const cleanUrl = patch.webAppUrl.trim();
      if (cleanUrl && !isStrictGasWebAppUrl(cleanUrl)) {
        throw new Error('INVALID_GAS_URL');
      }
      user.webAppUrl = cleanUrl;
    }

    if (patch.gasCustomerId !== undefined) {
      const slug = patch.gasCustomerId.trim();
      if (!isValidCustomerSlug(slug)) {
        throw new Error('INVALID_CUSTOMER_SLUG');
      }
      user.gasCustomerId = slug;
    }

    if (patch.spreadsheetId !== undefined) {
      user.spreadsheetId = patch.spreadsheetId.trim().slice(0, 140);
    }

    if (patch.fullName !== undefined) {
      const cleanName = patch.fullName.trim().slice(0, 80);
      if (cleanName) user.fullName = cleanName;
    }

    if (patch.notes !== undefined) {
      user.notes = patch.notes.trim().slice(0, 400) || undefined;
    }

    if (patch.newPassword !== undefined) {
      if (!isStrongEnoughPassword(patch.newPassword)) {
        throw new Error('WEAK_PASSWORD');
      }
      const { hash, salt } = hashPasswordScrypt(patch.newPassword);
      user.passwordHash = hash;
      user.passwordSalt = salt;
      user.tokenVersion += 1;
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
    }

    const now = new Date().toISOString();
    if (patch.status !== undefined && patch.status !== user.status) {
      user.status = patch.status;
      if (patch.status === 'active') {
        user.activatedAt = now;
        user.revokedAt = undefined;
      } else if (patch.status === 'revoked') {
        user.revokedAt = now;
        user.tokenVersion += 1;
      }
    }

    if (patch.bumpTokenVersion) {
      user.tokenVersion += 1;
    }

    if (patch.failedLoginAttempts !== undefined) {
      user.failedLoginAttempts = patch.failedLoginAttempts;
    }
    if ('lockedUntil' in patch) {
      user.lockedUntil = patch.lockedUntil;
    }
    if (patch.lastSyncedAt !== undefined) {
      user.lastSyncedAt = patch.lastSyncedAt;
    }
    if (patch.gasPinHash !== undefined && patch.gasPinSalt !== undefined) {
      user.gasPinHash = patch.gasPinHash;
      user.gasPinSalt = patch.gasPinSalt;
    }

    user.updatedAt = now;
    await this.persist();
    return user;
  }

  async createPasswordResetToken(
    userId: string,
    requestedBy: 'user' | 'admin'
  ): Promise<{ rawToken: string; expiresAt: number }> {
    const user = this.state.users[userId];
    if (!user) throw new Error('USER_NOT_FOUND');

    const nowMs = Date.now();
    // Prune expired or used tokens and invalidate previous unused tokens for this user
    this.state.resetTokens = this.state.resetTokens.filter(
      (rt) => !rt.used && rt.expiresAt > nowMs && rt.userId !== userId
    );

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const expiresAt = nowMs + RESET_TOKEN_TTL_MS;

    this.state.resetTokens.push({
      id: crypto.randomUUID(),
      userId,
      tokenHash: sha256Hex(rawToken),
      expiresAt,
      used: false,
      createdAt: new Date(nowMs).toISOString(),
      requestedBy,
    });

    await this.persist();
    return { rawToken, expiresAt };
  }

  async consumePasswordResetToken(
    rawToken: string,
    newPassword: string
  ): Promise<ServerUserRecord | null> {
    if (!rawToken || !isStrongEnoughPassword(newPassword)) {
      return null;
    }
    const candidateHash = sha256Hex(rawToken.trim());
    const nowMs = Date.now();

    const found = this.state.resetTokens.find(
      (rt) =>
        !rt.used &&
        rt.expiresAt > nowMs &&
        constantTimeEqualHex(rt.tokenHash, candidateHash)
    );
    if (!found) return null;

    const user = this.state.users[found.userId];
    if (!user) return null;

    found.used = true;
    const { hash, salt } = hashPasswordScrypt(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.tokenVersion += 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.updatedAt = new Date().toISOString();

    await this.persist();
    return user;
  }
}
