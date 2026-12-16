import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type AccountLicenseStatus,
  type AuditActionType,
  type AuditLogEntry,
  type PasswordResetRecord,
  type ServerUserRecord,
  type UserRole,
  RESET_TOKEN_TTL_MS,
  TEMP_PASSWORD_TTL_MS,
  constantTimeEqualHex,
  generateSecureTemporaryPassword,
  hashPasswordScrypt,
  isStrictGasWebAppUrl,
  isStrongEnoughPassword,
  isValidCustomerSlug,
  isValidEmail,
  normalizeEmail,
  sha256Hex,
  verifyPasswordScrypt,
} from './authCore.ts';

export interface PersistedStoreShape {
  version: 1;
  signingSecret: string;
  users: Record<string, ServerUserRecord>;
  resetTokens: PasswordResetRecord[];
  auditLogs?: AuditLogEntry[];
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

  private normalizeShape(
    parsed: Partial<PersistedStoreShape> | null | undefined
  ): PersistedStoreShape | null {
    if (!parsed || !parsed.users || typeof parsed.signingSecret !== 'string') {
      return null;
    }
    return {
      version: 1,
      signingSecret: parsed.signingSecret,
      users: parsed.users,
      resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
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
      ...(gasCustomerId ? { gasCustomerId } : {}),
      ...(cleanUrl ? { webAppUrl: cleanUrl } : {}),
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
        user.activatedAt = now;
        user.revokedAt = undefined;
      } else if (patch.status === 'suspended' || patch.status === 'revoked') {
        user.revokedAt = now;
        user.tokenVersion += 1;
      } else if (patch.status === 'pending') {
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
      activatedAt: u.activatedAt,
      revokedAt: u.revokedAt,
      lastLoginAt: u.lastLoginAt,
      lastSyncedAt: u.lastSyncedAt,
      notes: u.notes,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));
  }

  async restoreCustomerMetadata(
    entries: Array<{
      id?: string;
      email?: string;
      fullName?: string;
      status?: AccountLicenseStatus;
      notes?: string;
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
      target.updatedAt = now;
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      await this.persist();
    }
    return { updatedCount, skippedIds };
  }
}
