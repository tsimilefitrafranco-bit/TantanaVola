import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type AccountLicenseStatus,
  type AuditActionType,
  type AuditLogEntry,
  type CommissionConfig,
  type CommissionMode,
  type CommissionRecord,
  type CommissionStatus,
  type LegacyMigrationStatus,
  type PasswordResetRecord,
  type SellerDto,
  type SellerRecord,
  type ServerUserRecord,
  type UserRole,
  RESET_TOKEN_TTL_MS,
  TEMP_PASSWORD_TTL_MS,
  computeCommissionAmount,
  constantTimeEqualHex,
  generateSecureTemporaryPassword,
  generateUniqueSellerCode,
  hashPasswordScrypt,
  isStrictGasWebAppUrl,
  isStrongEnoughPassword,
  isValidCustomerSlug,
  isValidEmail,
  isValidSellerCode,
  normalizeEmail,
  normalizeSellerCode,
  sha256Hex,
  verifyPasswordScrypt,
} from './authCore.ts';

export interface PersistedStoreShape {
  version: 1;
  signingSecret: string;
  users: Record<string, ServerUserRecord>;
  resetTokens: PasswordResetRecord[];
  auditLogs?: AuditLogEntry[];
  sellers?: Record<string, SellerRecord>;
  commissionConfig?: CommissionConfig;
  commissions?: CommissionRecord[];
}

export interface AuthBlobBackend {
  read(): Promise<PersistedStoreShape | null>;
  write(state: PersistedStoreShape): Promise<void>;
}

export interface ServerAuthStoreOptions {
  dataDir?: string;
  adminSetupKey?: string;
  serverless?: boolean;
  requireDurableBlob?: boolean;
  getBlobBackend?: () => AuthBlobBackend | null;
}

export class StorageUnavailableError extends Error {
  constructor(message: string, public readonly causeError?: unknown) {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export function isStorageError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown; code?: unknown };
  const name = typeof e.name === 'string' ? e.name : '';
  const code = typeof e.code === 'string' ? e.code : '';
  const msg = typeof e.message === 'string' ? e.message : '';
  if (
    name === 'StorageUnavailableError' ||
    name === 'BlobsConsistencyError' ||
    name === 'MissingBlobsEnvironmentError' ||
    name === 'BlobsInternalError' ||
    name === 'InvalidBlobsRegionError'
  ) {
    return true;
  }
  if (code === 'EROFS' || code === 'EACCES' || code === 'ENOENT' || code === 'ENOSPC') {
    return true;
  }
  return /netlify blobs|uncachededgeurl|storage unavailable/i.test(msg);
}

export class ServerAuthStore {
  private filePath: string;
  private state: PersistedStoreShape;
  private writeChain: Promise<void> = Promise.resolve();
  private runtimeSetupKey: string;
  private readonly explicitSetupKey: string;
  private readonly getBlobBackend?: () => AuthBlobBackend | null;
  private readonly isServerless: boolean;
  private readonly requireDurableBlob: boolean;
  private loggedMissingAdminNotice = false;
  private warnedInvalidEnvAdmin = false;
  private envAdminConfigInvalid = false;

  constructor(
    dataDirOrOptions?: string | ServerAuthStoreOptions,
    adminSetupKeyOverride?: string
  ) {
    const opts: ServerAuthStoreOptions =
      typeof dataDirOrOptions === 'string'
        ? { dataDir: dataDirOrOptions, adminSetupKey: adminSetupKeyOverride }
        : dataDirOrOptions ?? {};

    this.getBlobBackend = opts.getBlobBackend;
    this.isServerless =
      Boolean(opts.serverless) ||
      process.env.NETLIFY === 'true' ||
      Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
    this.requireDurableBlob = Boolean(opts.requireDurableBlob);

    const explicitDir = opts.dataDir || process.env.DATA_DIR;
    const preferredDir = explicitDir
      ? path.resolve(explicitDir)
      : this.isServerless
      ? path.join(os.tmpdir(), 'tantanavola-data')
      : path.resolve('./data');

    this.filePath = path.join(this.ensureWritableDir(preferredDir), 'auth-store.json');
    this.state = this.loadFromDisk();
    this.syncEnvAdmin(true);

    this.explicitSetupKey = (opts.adminSetupKey ?? process.env.ADMIN_SETUP_KEY ?? '').trim();
    if (!this.hasAnyAdmin()) {
      this.runtimeSetupKey =
        this.explicitSetupKey || crypto.randomBytes(18).toString('base64url');
      // Defer setup-key logging in serverless mode until ensureReady() has checked durable Blob storage
      if (
        !this.isServerless &&
        !this.explicitSetupKey &&
        process.env.NODE_ENV !== 'test'
      ) {
        this.loggedMissingAdminNotice = true;
        console.info(
          `[TantanaVola] Mbola tsy misy mpitantana voafaritra. Ampidiro ADMIN_EMAIL sy ADMIN_PASSWORD na ampiasao ity ADMIN_SETUP_KEY tokana ity: ${this.runtimeSetupKey}`
        );
      }
    } else {
      this.runtimeSetupKey = this.explicitSetupKey;
    }
  }

  private ensureWritableDir(targetDir: string): string {
    try {
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
      }
      fs.accessSync(targetDir, fs.constants.W_OK);
      return targetDir;
    } catch {
      const tmpFallback = path.join(os.tmpdir(), 'tantanavola-data');
      if (!fs.existsSync(tmpFallback)) {
        fs.mkdirSync(tmpFallback, { recursive: true, mode: 0o700 });
      }
      return tmpFallback;
    }
  }

  private defaultCommissionConfig(): CommissionConfig {
    return {
      mode: 'fixed',
      fixedAmount: 0,
      percentage: 0,
      defaultPurchaseAmount: 0,
    };
  }

  private normalizeShape(
    parsed: Partial<PersistedStoreShape> | null | undefined
  ): PersistedStoreShape | null {
    if (!parsed || !parsed.users || typeof parsed.signingSecret !== 'string') {
      return null;
    }
    const rawCfg = parsed.commissionConfig;
    const cfg: CommissionConfig =
      rawCfg && typeof rawCfg === 'object'
        ? {
            mode: rawCfg.mode === 'percent' ? 'percent' : 'fixed',
            fixedAmount: Math.max(0, Number(rawCfg.fixedAmount) || 0),
            percentage: Math.max(0, Math.min(100, Number(rawCfg.percentage) || 0)),
            defaultPurchaseAmount: Math.max(0, Number(rawCfg.defaultPurchaseAmount) || 0),
            updatedAt: typeof rawCfg.updatedAt === 'string' ? rawCfg.updatedAt : undefined,
          }
        : this.defaultCommissionConfig();

    return {
      version: 1,
      signingSecret: parsed.signingSecret,
      users: parsed.users,
      resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      sellers:
        parsed.sellers && typeof parsed.sellers === 'object' && !Array.isArray(parsed.sellers)
          ? parsed.sellers
          : {},
      commissionConfig: cfg,
      commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
    };
  }

  private loadFromDisk(): PersistedStoreShape {
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = this.normalizeShape(JSON.parse(raw) as Partial<PersistedStoreShape>);
        if (parsed) {
          return parsed;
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
      auditLogs: [],
      sellers: {},
      commissionConfig: this.defaultCommissionConfig(),
      commissions: [],
    };
    this.writeSyncAtomic(fresh);
    return fresh;
  }

  private writeSyncAtomic(data: PersistedStoreShape): void {
    try {
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
      try {
        fs.chmodSync(this.filePath, 0o600);
      } catch {
        // Ignore chmod issues on unsupported filesystems
      }
    } catch (err) {
      // Ignore write failure on read-only serverless root when blob storage is used
      if (!this.getBlobBackend) {
        throw err;
      }
    }
  }

  private persist(): Promise<void> {
    const snapshot = structuredClone(this.state);
    this.writeChain = this.writeChain
      .catch(() => undefined)
      .then(async () => {
        this.writeSyncAtomic(snapshot);
        const blobBackend = this.getBlobBackend?.();
        if (blobBackend) {
          await blobBackend.write(snapshot);
        }
      });
    return this.writeChain;
  }

  /**
   * Synchronizes state with external durable blob storage (e.g. Netlify Blobs)
   * and applies server-only ADMIN_EMAIL / ADMIN_PASSWORD environment variables.
   */
  async ensureReady(): Promise<void> {
    await this.writeChain.catch(() => undefined);

    const blobBackend = this.getBlobBackend?.() ?? null;
    if (!blobBackend) {
      if (this.requireDurableBlob) {
        throw new StorageUnavailableError(
          'Netlify Blobs storage is required in this serverless runtime but is not configured.'
        );
      }
      if (this.syncEnvAdmin(false)) {
        await this.persist();
      }
      this.logMissingAdminOnceIfNeeded();
      return;
    }

    const remoteRaw = await blobBackend.read();
    const remote = this.normalizeShape(remoteRaw);
    if (remote) {
      this.state = remote;
      const envUpdated = this.syncEnvAdmin(false);
      this.writeSyncAtomic(this.state);
      if (envUpdated) {
        await this.persist();
      }
      this.logMissingAdminOnceIfNeeded();
      return;
    }

    // First-time initialization of the blob store
    this.syncEnvAdmin(false);
    await this.persist();
    this.logMissingAdminOnceIfNeeded();
  }

  /**
   * Actively checks storage availability (reads Netlify Blobs with strong consistency
   * or verifies local file storage accessibility). Throws on storage error.
   */
  async checkHealth(): Promise<{ storage: 'netlify-blobs-strong' | 'local-file' }> {
    await this.ensureReady();
    const blobBackend = this.getBlobBackend?.() ?? null;
    if (blobBackend) {
      return { storage: 'netlify-blobs-strong' };
    }
    fs.accessSync(path.dirname(this.filePath), fs.constants.R_OK | fs.constants.W_OK);
    return { storage: 'local-file' };
  }

  private logMissingAdminOnceIfNeeded(): void {
    if (
      !this.loggedMissingAdminNotice &&
      !this.hasAnyAdmin() &&
      !this.explicitSetupKey &&
      process.env.NODE_ENV !== 'test'
    ) {
      this.loggedMissingAdminNotice = true;
      if (!this.runtimeSetupKey) {
        this.runtimeSetupKey = crypto.randomBytes(18).toString('base64url');
      }
      console.info(
        `[TantanaVola] Mbola tsy misy mpitantana voafaritra. Ampidiro ADMIN_EMAIL sy ADMIN_PASSWORD na ampiasao ADMIN_SETUP_KEY.`
      );
    }
  }

  private syncEnvAdmin(writeImmediately: boolean): boolean {
    const rawEmail = process.env.ADMIN_EMAIL || '';
    const rawPass = process.env.ADMIN_PASSWORD || '';
    if (!rawEmail && !rawPass) {
      this.envAdminConfigInvalid = false;
      return false;
    }

    const envEmail = normalizeEmail(rawEmail);
    if (!isValidEmail(envEmail) || !isStrongEnoughPassword(rawPass)) {
      this.envAdminConfigInvalid = true;
      if (!this.warnedInvalidEnvAdmin) {
        this.warnedInvalidEnvAdmin = true;
        console.warn(
          '[TantanaVola] ADMIN_EMAIL na ADMIN_PASSWORD tsy ara-dalàna (ilaina adiresy mailaka marina sy teny miafina 8+ tarehin-tsoratra).'
        );
      }
      return false;
    }
    this.envAdminConfigInvalid = false;

    const existing = this.findUserByEmail(envEmail);
    if (
      existing &&
      existing.role === 'admin' &&
      existing.status === 'active' &&
      verifyPasswordScrypt(rawPass, existing.passwordSalt, existing.passwordHash)
    ) {
      return false;
    }

    const { hash, salt } = hashPasswordScrypt(rawPass);
    const now = new Date().toISOString();

    if (existing) {
      existing.role = 'admin';
      existing.status = 'active';
      existing.passwordHash = hash;
      existing.passwordSalt = salt;
      existing.activatedAt = existing.activatedAt || now;
      existing.revokedAt = undefined;
      existing.failedLoginAttempts = 0;
      existing.lockedUntil = undefined;
      existing.updatedAt = now;
    } else {
      const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      this.state.users[id] = {
        id,
        email: envEmail,
        fullName: 'Mpitantana TantanaVola',
        role: 'admin',
        status: 'active',
        purchaseType: 'one_time',
        passwordHash: hash,
        passwordSalt: salt,
        mustChangePassword: false,
        tokenVersion: 1,
        failedLoginAttempts: 0,
        activatedAt: now,
        createdAt: now,
        updatedAt: now,
      };
    }

    if (writeImmediately) {
      this.writeSyncAtomic(this.state);
    }
    return true;
  }

  hasEnvAdminConfigError(): boolean {
    return this.envAdminConfigInvalid;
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

  verifyAdminSetupKey(candidate: string): boolean {
    const activeKey = (this.runtimeSetupKey || process.env.ADMIN_SETUP_KEY || '').trim();
    if (!this.needsAdminSetup() || !activeKey || typeof candidate !== 'string') {
      return false;
    }
    const clean = candidate.trim();
    if (!clean) return false;
    return constantTimeEqualHex(sha256Hex(clean), sha256Hex(activeKey));
  }

  async bootstrapInitialAdmin(params: {
    email: string;
    fullName: string;
    password: string;
    setupKey: string;
  }): Promise<ServerUserRecord> {
    if (this.hasAnyAdmin()) {
      throw new Error('ALREADY_BOOTSTRAPPED');
    }
    if (!this.verifyAdminSetupKey(params.setupKey)) {
      throw new Error('INVALID_SETUP_KEY');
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
    mustChangePassword?: boolean;
    tempPasswordExpiresAt?: number;
    referredBySellerId?: string;
    referredBySellerCode?: string;
    purchaseConfirmed?: boolean;
    purchaseAmount?: number;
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
    if (gasCustomerId && !isValidCustomerSlug(gasCustomerId)) {
      throw new Error('INVALID_CUSTOMER_SLUG');
    }

    const { hash, salt } = hashPasswordScrypt(params.password);
    const now = new Date().toISOString();
    const isPurchaseConfirmed =
      params.purchaseConfirmed ?? (params.role === 'customer' && params.status === 'active');

    const record: ServerUserRecord = {
      id,
      email,
      fullName: (params.fullName || '').trim().slice(0, 80) || email.split('@')[0],
      role: params.role,
      status: params.status,
      purchaseType: 'one_time',
      passwordHash: hash,
      passwordSalt: salt,
      mustChangePassword: Boolean(params.mustChangePassword),
      tempPasswordExpiresAt: params.tempPasswordExpiresAt,
      ...(params.referredBySellerId ? { referredBySellerId: params.referredBySellerId } : {}),
      ...(params.referredBySellerCode
        ? { referredBySellerCode: normalizeSellerCode(params.referredBySellerCode) }
        : {}),
      purchaseConfirmed: Boolean(isPurchaseConfirmed),
      purchaseConfirmedAt: isPurchaseConfirmed ? now : undefined,
      ...(typeof params.purchaseAmount === 'number' &&
      Number.isFinite(params.purchaseAmount) &&
      params.purchaseAmount > 0
        ? { purchaseAmount: Math.round(params.purchaseAmount) }
        : {}),
      ...(gasCustomerId ? { gasCustomerId } : {}),
      ...(cleanUrl ? { webAppUrl: cleanUrl, legacyMigrationStatus: 'pending' as const } : {}),
      ...(params.spreadsheetId ? { spreadsheetId: params.spreadsheetId.trim().slice(0, 140) } : {}),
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
      notes?: string;
      newPassword?: string;
      mustChangePassword?: boolean;
      tempPasswordExpiresAt?: number | undefined;
      purchaseConfirmed?: boolean;
      purchaseAmount?: number;
      legacyMigrationStatus?: LegacyMigrationStatus;
      legacyMigrationError?: string | undefined;
      legacyMigratedAt?: string;
      bumpTokenVersion?: boolean;
      failedLoginAttempts?: number;
      lockedUntil?: number | undefined;
      lastLoginAt?: string;
      lastSyncedAt?: string;
    }
  ): Promise<ServerUserRecord | null> {
    const user = this.state.users[id];
    if (!user) return null;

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
      user.mustChangePassword = patch.mustChangePassword ?? false;
      user.tempPasswordExpiresAt = patch.tempPasswordExpiresAt;
    } else {
      if (patch.mustChangePassword !== undefined) {
        user.mustChangePassword = patch.mustChangePassword;
      }
      if ('tempPasswordExpiresAt' in patch) {
        user.tempPasswordExpiresAt = patch.tempPasswordExpiresAt;
      }
    }

    const now = new Date().toISOString();
    if (patch.status !== undefined && patch.status !== user.status) {
      user.status = patch.status;
      if (patch.status === 'active') {
        user.activatedAt = user.activatedAt || now;
        user.revokedAt = undefined;
      } else if (patch.status === 'suspended' || patch.status === 'revoked') {
        user.revokedAt = now;
        user.tokenVersion += 1;
      } else if (patch.status === 'pending') {
        user.tokenVersion += 1;
      }
    }

    if (patch.purchaseConfirmed !== undefined) {
      user.purchaseConfirmed = patch.purchaseConfirmed;
      if (patch.purchaseConfirmed && !user.purchaseConfirmedAt) {
        user.purchaseConfirmedAt = now;
      }
    }
    if (
      patch.purchaseAmount !== undefined &&
      Number.isFinite(patch.purchaseAmount) &&
      patch.purchaseAmount >= 0
    ) {
      user.purchaseAmount = Math.round(patch.purchaseAmount);
    }

    if (patch.legacyMigrationStatus !== undefined) {
      user.legacyMigrationStatus = patch.legacyMigrationStatus;
    }
    if ('legacyMigrationError' in patch) {
      user.legacyMigrationError = patch.legacyMigrationError;
    }
    if (patch.legacyMigratedAt !== undefined) {
      user.legacyMigratedAt = patch.legacyMigratedAt;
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
    if (patch.lastLoginAt !== undefined) {
      user.lastLoginAt = patch.lastLoginAt;
    }
    if (patch.lastSyncedAt !== undefined) {
      user.lastSyncedAt = patch.lastSyncedAt;
    }

    user.updatedAt = now;
    await this.persist();
    return user;
  }

  async issueTemporaryPassword(
    userId: string
  ): Promise<{ user: ServerUserRecord; temporaryPassword: string; expiresAt: number }> {
    const user = this.state.users[userId];
    if (!user) throw new Error('USER_NOT_FOUND');

    const temporaryPassword = generateSecureTemporaryPassword();
    const expiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
    const { hash, salt } = hashPasswordScrypt(temporaryPassword);

    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.mustChangePassword = true;
    user.tempPasswordExpiresAt = expiresAt;
    user.tokenVersion += 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.updatedAt = new Date().toISOString();

    // Clear any unused older reset tokens for this user since a fresh temporary password was issued
    this.state.resetTokens = this.state.resetTokens.filter((rt) => rt.userId !== userId || rt.used);

    await this.persist();
    return { user, temporaryPassword, expiresAt };
  }

  async deleteCustomerUser(id: string): Promise<boolean> {
    const existing = this.state.users[id];
    if (!existing || existing.role === 'admin') return false;
    delete this.state.users[id];
    this.state.resetTokens = this.state.resetTokens.filter((rt) => rt.userId !== id);
    await this.persist();
    return true;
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
    user.mustChangePassword = false;
    user.tempPasswordExpiresAt = undefined;
    user.tokenVersion += 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.updatedAt = new Date().toISOString();

    await this.persist();
    return user;
  }

  async recordAuditLog(params: {
    actorId: string;
    actorEmail: string;
    action: AuditActionType;
    targetUserId?: string;
    targetEmail?: string;
    summaryMg: string;
  }): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = {
      id: `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      timestamp: new Date().toISOString(),
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: params.action,
      targetUserId: params.targetUserId,
      targetEmail: params.targetEmail,
      summaryMg: params.summaryMg.slice(0, 240),
    };
    const current = Array.isArray(this.state.auditLogs) ? this.state.auditLogs : [];
    this.state.auditLogs = [entry, ...current].slice(0, 500);
    await this.persist();
    return entry;
  }

  listAuditLogs(limit = 100): AuditLogEntry[] {
    const current = Array.isArray(this.state.auditLogs) ? this.state.auditLogs : [];
    return current.slice(0, Math.max(1, Math.min(500, limit)));
  }

  // =========================================================================
  // SELLER IDENTIFICATION & COMMISSION MANAGEMENT
  // =========================================================================

  getSellersMap(): Record<string, SellerRecord> {
    if (!this.state.sellers || typeof this.state.sellers !== 'object') {
      this.state.sellers = {};
    }
    return this.state.sellers;
  }

  findSellerById(id: string): SellerRecord | undefined {
    return this.getSellersMap()[id];
  }

  findSellerByCode(code: string): SellerRecord | undefined {
    const target = normalizeSellerCode(code);
    if (!target) return undefined;
    return Object.values(this.getSellersMap()).find(
      (s) => normalizeSellerCode(s.code) === target
    );
  }

  private getSellerCodeSet(excludeSellerId?: string): Set<string> {
    const codes = new Set<string>();
    for (const seller of Object.values(this.getSellersMap())) {
      if (excludeSellerId && seller.id === excludeSellerId) continue;
      codes.add(normalizeSellerCode(seller.code));
    }
    return codes;
  }

  listSellersWithStats(): SellerDto[] {
    const sellers = Object.values(this.getSellersMap()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const customers = Object.values(this.state.users).filter((u) => u.role === 'customer');
    const commissions = this.listCommissions();

    return sellers.map((seller) => {
      const referred = customers.filter((c) => c.referredBySellerId === seller.id);
      const sellerComms = commissions.filter(
        (cm) => cm.sellerId === seller.id && cm.status !== 'cancelled'
      );
      const eligibleCommissionTotal = sellerComms.reduce((sum, cm) => sum + cm.amount, 0);
      const approvedCommissionTotal = sellerComms
        .filter((cm) => cm.status === 'approved' || cm.status === 'paid')
        .reduce((sum, cm) => sum + cm.amount, 0);
      const paidCommissionTotal = sellerComms
        .filter((cm) => cm.status === 'paid')
        .reduce((sum, cm) => sum + cm.amount, 0);
      const unpaidCommissionTotal = sellerComms
        .filter((cm) => cm.status === 'pending' || cm.status === 'approved')
        .reduce((sum, cm) => sum + cm.amount, 0);

      return {
        ...seller,
        totalReferredCustomers: referred.length,
        approvedCustomersCount: referred.filter(
          (c) => c.status === 'active' && Boolean(c.purchaseConfirmed)
        ).length,
        pendingCustomersCount: referred.filter((c) => c.status === 'pending').length,
        eligibleCommissionTotal,
        approvedCommissionTotal,
        paidCommissionTotal,
        unpaidCommissionTotal,
        commissionCount: sellerComms.length,
      };
    });
  }

  async createSeller(params: {
    fullName: string;
    email?: string;
    phone?: string;
    code?: string;
    active?: boolean;
    notes?: string;
  }): Promise<SellerRecord> {
    const fullName = String(params.fullName || '').trim().slice(0, 80);
    if (!fullName) throw new Error('MISSING_SELLER_NAME');

    const cleanEmail = params.email ? normalizeEmail(params.email) : undefined;
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      throw new Error('INVALID_EMAIL');
    }

    const existingCodes = this.getSellerCodeSet();
    let finalCode = '';
    if (params.code && params.code.trim()) {
      finalCode = normalizeSellerCode(params.code);
      if (!isValidSellerCode(finalCode)) throw new Error('INVALID_SELLER_CODE_FORMAT');
      if (existingCodes.has(finalCode)) throw new Error('SELLER_CODE_EXISTS');
    } else {
      finalCode = generateUniqueSellerCode(existingCodes);
    }

    const id = `sel_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const now = new Date().toISOString();
    const record: SellerRecord = {
      id,
      fullName,
      ...(cleanEmail ? { email: cleanEmail } : {}),
      ...(params.phone?.trim() ? { phone: params.phone.trim().slice(0, 40) } : {}),
      code: finalCode,
      active: params.active ?? true,
      ...(params.notes?.trim() ? { notes: params.notes.trim().slice(0, 400) } : {}),
      createdAt: now,
      updatedAt: now,
    };

    this.getSellersMap()[id] = record;
    await this.persist();
    return record;
  }

  async updateSeller(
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
  ): Promise<SellerRecord | null> {
    const seller = this.getSellersMap()[id];
    if (!seller) return null;

    if (patch.fullName !== undefined) {
      const cleanName = patch.fullName.trim().slice(0, 80);
      if (!cleanName) throw new Error('MISSING_SELLER_NAME');
      seller.fullName = cleanName;
    }

    if (patch.email !== undefined) {
      const cleanEmail = normalizeEmail(patch.email);
      if (cleanEmail && !isValidEmail(cleanEmail)) {
        throw new Error('INVALID_EMAIL');
      }
      seller.email = cleanEmail || undefined;
    }

    if (patch.phone !== undefined) {
      seller.phone = patch.phone.trim().slice(0, 40) || undefined;
    }

    if (patch.notes !== undefined) {
      seller.notes = patch.notes.trim().slice(0, 400) || undefined;
    }

    if (patch.active !== undefined) {
      seller.active = Boolean(patch.active);
    }

    const existingCodes = this.getSellerCodeSet(id);
    if (patch.regenerateCode) {
      seller.code = generateUniqueSellerCode(existingCodes);
    } else if (patch.code !== undefined) {
      const nextCode = normalizeSellerCode(patch.code);
      if (!isValidSellerCode(nextCode)) throw new Error('INVALID_SELLER_CODE_FORMAT');
      if (existingCodes.has(nextCode)) throw new Error('SELLER_CODE_EXISTS');
      seller.code = nextCode;
    }

    seller.updatedAt = new Date().toISOString();
    await this.persist();
    return seller;
  }

  getCommissionConfig(): CommissionConfig {
    if (!this.state.commissionConfig) {
      this.state.commissionConfig = this.defaultCommissionConfig();
    }
    return this.state.commissionConfig;
  }

  async updateCommissionConfig(patch: {
    mode?: CommissionMode;
    fixedAmount?: number;
    percentage?: number;
    defaultPurchaseAmount?: number;
  }): Promise<CommissionConfig> {
    const current = this.getCommissionConfig();
    const nextMode: CommissionMode =
      patch.mode === 'percent' || patch.mode === 'fixed' ? patch.mode : current.mode;

    const nextFixed =
      patch.fixedAmount !== undefined
        ? Math.max(0, Math.round(Number(patch.fixedAmount) || 0))
        : current.fixedAmount;
    const nextPercent =
      patch.percentage !== undefined
        ? Math.max(0, Math.min(100, Number(patch.percentage) || 0))
        : current.percentage;
    const nextDefaultPurchase =
      patch.defaultPurchaseAmount !== undefined
        ? Math.max(0, Math.round(Number(patch.defaultPurchaseAmount) || 0))
        : current.defaultPurchaseAmount;

    const updated: CommissionConfig = {
      mode: nextMode,
      fixedAmount: nextFixed,
      percentage: nextPercent,
      defaultPurchaseAmount: nextDefaultPurchase,
      updatedAt: new Date().toISOString(),
    };
    this.state.commissionConfig = updated;
    await this.persist();
    return updated;
  }

  listCommissions(): CommissionRecord[] {
    if (!Array.isArray(this.state.commissions)) {
      this.state.commissions = [];
    }
    return [...this.state.commissions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  findCommissionById(id: string): CommissionRecord | undefined {
    return (this.state.commissions || []).find((c) => c.id === id);
  }

  async issueCommissionForApprovedPurchase(
    customerId: string,
    purchaseAmountOverride?: number
  ): Promise<{
    created: boolean;
    reason?: string;
    commission?: CommissionRecord;
  }> {
    const customer = this.findUserById(customerId);
    if (!customer || customer.role !== 'customer') {
      return { created: false, reason: 'CUSTOMER_NOT_FOUND' };
    }
    if (customer.status !== 'active' || !customer.purchaseConfirmed) {
      return { created: false, reason: 'PURCHASE_NOT_CONFIRMED' };
    }
    if (!customer.referredBySellerId) {
      return { created: false, reason: 'NO_SELLER_ATTRIBUTION' };
    }

    const seller = this.findSellerById(customer.referredBySellerId);
    if (!seller) {
      return { created: false, reason: 'SELLER_NOT_FOUND' };
    }
    if (!seller.active) {
      return { created: false, reason: 'SELLER_INACTIVE' };
    }

    if (!Array.isArray(this.state.commissions)) {
      this.state.commissions = [];
    }

    // Strict duplicate prevention: never create a second non-cancelled commission for the same customer
    const existing = this.state.commissions.find(
      (c) => c.customerId === customer.id && c.status !== 'cancelled'
    );
    if (existing) {
      return { created: false, reason: 'DUPLICATE_PREVENTED', commission: existing };
    }

    const config = this.getCommissionConfig();
    const { amount, appliedRate, effectivePurchaseAmount } = computeCommissionAmount(
      config,
      purchaseAmountOverride ?? customer.purchaseAmount
    );

    const now = new Date().toISOString();
    const record: CommissionRecord = {
      id: `com_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      sellerId: seller.id,
      sellerName: seller.fullName,
      sellerCode: seller.code,
      customerId: customer.id,
      customerName: customer.fullName,
      customerEmail: customer.email,
      customerRegisteredAt: customer.createdAt,
      customerApprovedAt: customer.purchaseConfirmedAt || customer.activatedAt || now,
      purchaseConfirmed: true,
      purchaseAmount: effectivePurchaseAmount,
      commissionMode: config.mode,
      commissionRateApplied: appliedRate,
      amount,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    this.state.commissions.unshift(record);
    await this.persist();
    return { created: true, commission: record };
  }

  async updateCommission(
    id: string,
    patch: {
      status?: CommissionStatus;
      amount?: number;
      notes?: string;
    }
  ): Promise<{ commission: CommissionRecord; prevStatus: CommissionStatus } | null> {
    if (!Array.isArray(this.state.commissions)) {
      this.state.commissions = [];
    }
    const target = this.state.commissions.find((c) => c.id === id);
    if (!target) return null;

    const prevStatus = target.status;
    if ((prevStatus === 'paid' || prevStatus === 'cancelled') && (patch.status !== undefined && patch.status !== prevStatus || patch.amount !== undefined)) {
      throw new Error('COMMISSION_FINALIZED');
    }

    if (patch.status !== undefined && patch.status !== prevStatus) {
      const allowedTransitions: Record<CommissionStatus, CommissionStatus[]> = {
        pending: ['approved', 'cancelled'],
        approved: ['paid', 'cancelled'],
        paid: [],
        cancelled: [],
      };
      if (!allowedTransitions[prevStatus].includes(patch.status)) {
        throw new Error('INVALID_COMMISSION_TRANSITION');
      }
      target.status = patch.status;
      const now = new Date().toISOString();
      if (patch.status === 'approved') target.approvedAt = now;
      if (patch.status === 'paid') {
        target.approvedAt = target.approvedAt || now;
        target.paidAt = now;
      }
      if (patch.status === 'cancelled') target.cancelledAt = now;
    }

    if (patch.amount !== undefined) {
      const num = Number(patch.amount);
      if (!Number.isFinite(num) || num < 0) {
        throw new Error('INVALID_COMMISSION_AMOUNT');
      }
      target.amount = Math.round(num);
    }

    if (patch.notes !== undefined) {
      target.notes = patch.notes.trim().slice(0, 400) || undefined;
    }

    target.updatedAt = new Date().toISOString();
    await this.persist();
    return { commission: target, prevStatus };
  }

  getDataDir(): string {
    return path.dirname(this.filePath);
  }

  exportSanitizedBackupUsers(): Array<{
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    status: AccountLicenseStatus;
    purchaseType: 'one_time';
    mustChangePassword: boolean;
    referredBySellerId?: string;
    referredBySellerCode?: string;
    purchaseConfirmed: boolean;
    purchaseConfirmedAt?: string;
    purchaseAmount?: number;
    activatedAt?: string;
    revokedAt?: string;
    lastLoginAt?: string;
    lastSyncedAt?: string;
    notes?: string;
    createdAt: string;
    updatedAt: string;
  }> {
    return this.listAllUsers().map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      status: u.status,
      purchaseType: u.purchaseType,
      mustChangePassword: Boolean(u.mustChangePassword),
      referredBySellerId: u.referredBySellerId,
      referredBySellerCode: u.referredBySellerCode,
      purchaseConfirmed: Boolean(u.purchaseConfirmed),
      purchaseConfirmedAt: u.purchaseConfirmedAt,
      purchaseAmount: u.purchaseAmount,
      activatedAt: u.activatedAt,
      revokedAt: u.revokedAt,
      lastLoginAt: u.lastLoginAt,
      lastSyncedAt: u.lastSyncedAt,
      notes: u.notes,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));
  }

  exportSellersAndCommissionsBackup(): {
    sellers: SellerRecord[];
    commissionConfig: CommissionConfig;
    commissions: CommissionRecord[];
  } {
    return {
      sellers: Object.values(this.getSellersMap()),
      commissionConfig: this.getCommissionConfig(),
      commissions: this.listCommissions(),
    };
  }

  async restoreSellersAndCommissionsBackup(payload: {
    sellers?: SellerRecord[];
    commissionConfig?: CommissionConfig;
    commissions?: CommissionRecord[];
  }): Promise<void> {
    let changed = false;
    if (Array.isArray(payload.sellers)) {
      const map = this.getSellersMap();
      for (const s of payload.sellers) {
        if (!s || typeof s.id !== 'string' || typeof s.code !== 'string' || typeof s.fullName !== 'string') {
          continue;
        }
        map[s.id] = {
          id: s.id,
          fullName: s.fullName.trim().slice(0, 80),
          email: s.email ? normalizeEmail(s.email) : undefined,
          phone: s.phone ? String(s.phone).slice(0, 40) : undefined,
          code: normalizeSellerCode(s.code),
          active: Boolean(s.active),
          notes: s.notes ? String(s.notes).slice(0, 400) : undefined,
          createdAt: s.createdAt || new Date().toISOString(),
          updatedAt: s.updatedAt || new Date().toISOString(),
        };
        changed = true;
      }
    }

    if (payload.commissionConfig && typeof payload.commissionConfig === 'object') {
      const cfg = payload.commissionConfig;
      this.state.commissionConfig = {
        mode: cfg.mode === 'percent' ? 'percent' : 'fixed',
        fixedAmount: Math.max(0, Number(cfg.fixedAmount) || 0),
        percentage: Math.max(0, Math.min(100, Number(cfg.percentage) || 0)),
        defaultPurchaseAmount: Math.max(0, Number(cfg.defaultPurchaseAmount) || 0),
        updatedAt: cfg.updatedAt,
      };
      changed = true;
    }

    if (Array.isArray(payload.commissions)) {
      if (!Array.isArray(this.state.commissions)) {
        this.state.commissions = [];
      }
      const byId = new Map(this.state.commissions.map((c) => [c.id, c]));
      for (const c of payload.commissions) {
        if (!c || typeof c.id !== 'string' || typeof c.sellerId !== 'string' || typeof c.customerId !== 'string') {
          continue;
        }
        byId.set(c.id, c);
        changed = true;
      }
      this.state.commissions = Array.from(byId.values());
    }

    if (changed) {
      await this.persist();
    }
  }

  async restoreCustomerMetadata(
    entries: Array<{
      id?: string;
      email?: string;
      fullName?: string;
      status?: AccountLicenseStatus;
      notes?: string;
      referredBySellerId?: string;
      referredBySellerCode?: string;
      purchaseConfirmed?: boolean;
      purchaseConfirmedAt?: string;
      purchaseAmount?: number;
    }>
  ): Promise<{ updatedCount: number; skippedIds: string[] }> {
    let updatedCount = 0;
    const skippedIds: string[] = [];
    const now = new Date().toISOString();

    for (const item of entries) {
      if (!item || typeof item !== 'object') continue;
      const byId = typeof item.id === 'string' ? this.findUserById(item.id) : undefined;
      const byEmail =
        !byId && typeof item.email === 'string' ? this.findUserByEmail(item.email) : undefined;
      const target = byId || byEmail;
      if (!target) {
        if (typeof item.id === 'string') skippedIds.push(item.id);
        continue;
      }
      if (target.role === 'admin') continue;

      if (typeof item.fullName === 'string' && item.fullName.trim()) {
        target.fullName = item.fullName.trim().slice(0, 80);
      }
      if (
        item.status === 'active' ||
        item.status === 'pending' ||
        item.status === 'suspended' ||
        item.status === 'revoked'
      ) {
        target.status = item.status;
      }
      if (typeof item.notes === 'string') {
        target.notes = item.notes.trim().slice(0, 400) || undefined;
      }
      if (!target.referredBySellerId && typeof item.referredBySellerId === 'string') {
        target.referredBySellerId = item.referredBySellerId;
      }
      if (!target.referredBySellerCode && typeof item.referredBySellerCode === 'string') {
        target.referredBySellerCode = normalizeSellerCode(item.referredBySellerCode);
      }
      if (typeof item.purchaseConfirmed === 'boolean') {
        target.purchaseConfirmed = item.purchaseConfirmed;
        if (item.purchaseConfirmedAt) target.purchaseConfirmedAt = item.purchaseConfirmedAt;
      }
      if (typeof item.purchaseAmount === 'number' && Number.isFinite(item.purchaseAmount)) {
        target.purchaseAmount = Math.round(item.purchaseAmount);
      }
      target.updatedAt = now;
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      await this.persist();
    }
    return { updatedCount, skippedIds };
  }
}
