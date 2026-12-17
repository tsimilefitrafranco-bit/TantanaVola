import fs from 'node:fs';
import path from 'node:path';
import type {
  LedgerData,
  NotificationSettings,
  SyncOperation,
  ThreeMonthPlanState,
  UserProfile,
} from '../src/types/finance.ts';
import { migrateOrdinaryReceivablesToExpenses } from '../src/lib/legacyMigration.ts';

const ARRAY_ENTITIES = [
  'accounts',
  'incomes',
  'expenses',
  'receivables',
  'otherReceivables',
  'ordinaryReceivables',
  'debts',
  'repayments',
  'savingsGoals',
  'savingsTransactions',
  'transfers',
] as const;

type ArrayEntityKey = (typeof ARRAY_ENTITIES)[number];

interface TimestampedRecord {
  id: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface StoredCustomerLedger {
  version: 1;
  userId: string;
  ledger: LedgerData;
  processedOpIds: string[];
  updatedAt: string;
}

export interface LedgerBlobBackend {
  readCustomerLedger(userId: string): Promise<StoredCustomerLedger | null>;
  writeCustomerLedger(userId: string, record: StoredCustomerLedger): Promise<void>;
  deleteCustomerLedger(userId: string): Promise<void>;
  pingStorage?(): Promise<void>;
}

export interface CustomerLedgerRepository {
  getCustomerLedger(userId: string): Promise<StoredCustomerLedger | null>;
  saveCustomerLedger(userId: string, record: StoredCustomerLedger): Promise<void>;
  deleteCustomerLedger(userId: string): Promise<void>;
  syncCustomerOperations(params: {
    userId: string;
    fullName: string;
    operations: SyncOperation[];
    snapshotLedger?: Partial<LedgerData>;
  }): Promise<{
    appliedOpIds: string[];
    skippedOpIds: string[];
    mergedLedger: LedgerData;
    serverVersion: string;
  }>;
  exportAllCustomerLedgers(userIds: string[]): Promise<Record<string, StoredCustomerLedger>>;
  restoreCustomerLedgers(
    entries: Array<{ userId: string; record: StoredCustomerLedger }>
  ): Promise<void>;
  checkHealth(): Promise<void>;
}

export function isSafeUserId(userId: string): boolean {
  return typeof userId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(userId);
}

function assertSafeUserId(userId: string): string {
  if (!isSafeUserId(userId)) {
    throw new Error('INVALID_CUSTOMER_ID');
  }
  return userId;
}

function createServerEmptyLedger(fullName = 'Mpandrindra vola'): LedgerData {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  return {
    profile: {
      fullName: fullName.trim().slice(0, 80) || 'Mpandrindra vola',
      householdLabel: 'Tokantrano sy tetikasa',
      monthlyIncomeTarget: 0,
      monthlySavingsTarget: 0,
    },
    accounts: [
      {
        id: 'acc-cash-default',
        name: 'Vola an-tanana',
        type: 'cash',
        initialBalance: 0,
        notes: 'Tahirim-bola fampiasa andavanandro',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    incomes: [],
    expenses: [],
    receivables: [],
    otherReceivables: [],
    debts: [],
    repayments: [],
    savingsGoals: [],
    savingsTransactions: [],
    transfers: [],
    readNotificationIds: [],
    notificationsSettings: {
      enabled: true,
      leadDays: 5,
      pushEnabled: false,
      remindExpenses: true,
      remindDebts: true,
      remindReceivables: true,
      remindSavings: true,
    },
    plan: {
      startDate: today,
      baselineAvailable: 0,
      baselineMonthlyExpense: 0,
      baselineSavingsRate: 0,
      baselineNonEssentialShare: 0,
      completedChecklistIds: [],
    },
    tombstones: {},
    lastUpdatedAt: nowIso,
  };
}

export function normalizeServerLedger(
  raw: Partial<LedgerData> | null | undefined,
  fallbackFullName = 'Mpandrindra vola'
): LedgerData {
  const base = createServerEmptyLedger(fallbackFullName);
  if (!raw || typeof raw !== 'object') return base;

  const tombstones: Record<string, string> = {};
  if (raw.tombstones && typeof raw.tombstones === 'object' && !Array.isArray(raw.tombstones)) {
    for (const [k, v] of Object.entries(raw.tombstones)) {
      if (typeof v === 'string' && k.length <= 120) {
        tombstones[k] = v;
      }
    }
  }

  const normalized: LedgerData = {
    profile: {
      ...base.profile,
      ...(raw.profile && typeof raw.profile === 'object' ? raw.profile : {}),
    },
    accounts:
      Array.isArray(raw.accounts) && raw.accounts.length > 0 ? raw.accounts : base.accounts,
    incomes: Array.isArray(raw.incomes) ? raw.incomes : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    receivables: Array.isArray(raw.receivables) ? raw.receivables : [],
    otherReceivables: Array.isArray(raw.otherReceivables) ? raw.otherReceivables : [],
    ordinaryReceivables: Array.isArray(raw.ordinaryReceivables) ? raw.ordinaryReceivables : [],
    debts: Array.isArray(raw.debts) ? raw.debts : [],
    repayments: Array.isArray(raw.repayments) ? raw.repayments : [],
    savingsGoals: Array.isArray(raw.savingsGoals) ? raw.savingsGoals : [],
    savingsTransactions: Array.isArray(raw.savingsTransactions) ? raw.savingsTransactions : [],
    transfers: Array.isArray(raw.transfers) ? raw.transfers : [],
    readNotificationIds: Array.isArray(raw.readNotificationIds)
      ? raw.readNotificationIds.filter((id): id is string => typeof id === 'string')
      : [],
    notificationsSettings: {
      ...base.notificationsSettings,
      ...(raw.notificationsSettings && typeof raw.notificationsSettings === 'object'
        ? raw.notificationsSettings
        : {}),
    },
    plan: {
      ...base.plan,
      ...(raw.plan && typeof raw.plan === 'object' ? raw.plan : {}),
      completedChecklistIds: Array.isArray(raw.plan?.completedChecklistIds)
        ? raw.plan.completedChecklistIds.filter((id): id is string => typeof id === 'string')
        : [],
    },
    tombstones,
    lastUpdatedAt:
      typeof raw.lastUpdatedAt === 'string' && raw.lastUpdatedAt
        ? raw.lastUpdatedAt
        : base.lastUpdatedAt,
  };

  return migrateOrdinaryReceivablesToExpenses(normalized).migrated;
}

function isArrayEntity(entity: string): entity is ArrayEntityKey {
  return (ARRAY_ENTITIES as readonly string[]).includes(entity);
}

function itemTimestamp(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const obj = item as Partial<TimestampedRecord>;
  return obj.updatedAt || obj.createdAt || '';
}

function cloneLedger(ledger: LedgerData): LedgerData {
  return {
    ...ledger,
    accounts: [...ledger.accounts],
    incomes: [...ledger.incomes],
    expenses: [...ledger.expenses],
    receivables: [...ledger.receivables],
    otherReceivables: [...(ledger.otherReceivables ?? [])],
    ordinaryReceivables: [...(ledger.ordinaryReceivables ?? [])],
    debts: [...ledger.debts],
    repayments: [...ledger.repayments],
    savingsGoals: [...ledger.savingsGoals],
    savingsTransactions: [...ledger.savingsTransactions],
    transfers: [...ledger.transfers],
    readNotificationIds: [...ledger.readNotificationIds],
    tombstones: { ...(ledger.tombstones ?? {}) },
  };
}

function mergeArrayItems(
  serverArr: TimestampedRecord[],
  snapshotArr: TimestampedRecord[],
  entity: ArrayEntityKey,
  tombstones: Record<string, string>
): TimestampedRecord[] {
  const byId = new Map<string, TimestampedRecord>();
  for (const sItem of serverArr) {
    if (!sItem || typeof sItem.id !== 'string') continue;
    const deletedAt = tombstones[`${entity}:${sItem.id}`];
    const sTime = itemTimestamp(sItem);
    if (deletedAt && (!sTime || deletedAt >= sTime)) continue;
    byId.set(sItem.id, sItem);
  }
  for (const lItem of snapshotArr) {
    if (!lItem || typeof lItem.id !== 'string') continue;
    const deletedAt = tombstones[`${entity}:${lItem.id}`];
    const lTime = itemTimestamp(lItem);
    if (deletedAt && (!lTime || deletedAt >= lTime)) continue;
    const existing = byId.get(lItem.id);
    if (!existing) {
      byId.set(lItem.id, lItem);
    } else {
      const sTime = itemTimestamp(existing);
      if (lTime && (!sTime || lTime > sTime)) {
        byId.set(lItem.id, lItem);
      }
    }
  }
  return Array.from(byId.values());
}

export function applySyncOperationsOnServer(
  baseLedger: LedgerData,
  operations: SyncOperation[],
  processedOpIds: string[] = []
): {
  nextLedger: LedgerData;
  appliedOpIds: string[];
  skippedOpIds: string[];
  nextProcessedOpIds: string[];
} {
  const next = cloneLedger(baseLedger);
  const tombstones = { ...(next.tombstones ?? {}) };
  const processedSet = new Set(processedOpIds);
  const appliedOpIds: string[] = [];
  const skippedOpIds: string[] = [];

  for (const op of operations) {
    if (!op || typeof op.opId !== 'string' || !op.opId) continue;
    if (processedSet.has(op.opId)) {
      skippedOpIds.push(op.opId);
      continue;
    }

    const opTime = op.updatedAt || op.createdAt || new Date().toISOString();
    const tombKey = `${op.entity}:${op.recordId}`;

    if (isArrayEntity(op.entity)) {
      const list = [...(next[op.entity] as unknown as TimestampedRecord[])];
      const existingIdx = list.findIndex((item) => item.id === op.recordId);

      if (op.action === 'delete') {
        const deletedAt = tombstones[tombKey];
        if (!deletedAt || opTime >= deletedAt) {
          tombstones[tombKey] = opTime;
        }
        if (existingIdx !== -1) {
          const existingTime = itemTimestamp(list[existingIdx]);
          if (!existingTime || opTime >= existingTime) {
            list.splice(existingIdx, 1);
          }
        }
        (next[op.entity] as unknown) = list;
      } else if (op.payload && typeof op.payload === 'object') {
        const incoming = op.payload as TimestampedRecord;
        if (typeof incoming.id === 'string' && incoming.id) {
          const incomingTime = itemTimestamp(incoming) || opTime;
          const deletedAt = tombstones[tombKey];
          if (!deletedAt || incomingTime > deletedAt) {
            if (deletedAt) delete tombstones[tombKey];
            if (existingIdx === -1) {
              list.unshift(incoming);
            } else {
              const existingTime = itemTimestamp(list[existingIdx]);
              if (!existingTime || incomingTime >= existingTime) {
                list[existingIdx] = incoming;
              }
            }
            (next[op.entity] as unknown) = list;
          }
        }
      }
    } else if (op.entity === 'profile' && op.payload && typeof op.payload === 'object') {
      next.profile = { ...next.profile, ...(op.payload as Partial<UserProfile>) };
    } else if (op.entity === 'plan' && op.payload && typeof op.payload === 'object') {
      next.plan = { ...next.plan, ...(op.payload as Partial<ThreeMonthPlanState>) };
    } else if (
      op.entity === 'notificationsSettings' &&
      op.payload &&
      typeof op.payload === 'object'
    ) {
      next.notificationsSettings = {
        ...next.notificationsSettings,
        ...(op.payload as Partial<NotificationSettings>),
      };
    }

    processedSet.add(op.opId);
    appliedOpIds.push(op.opId);
  }

  next.tombstones = tombstones;
  next.lastUpdatedAt = new Date().toISOString();
  const migratedNext = migrateOrdinaryReceivablesToExpenses(next).migrated;

  return {
    nextLedger: migratedNext,
    appliedOpIds,
    skippedOpIds,
    nextProcessedOpIds: Array.from(processedSet).slice(-1000),
  };
}

export class CentralizedLedgerRepository implements CustomerLedgerRepository {
  private readonly ledgersDir: string;
  private readonly getBlobBackend?: () => LedgerBlobBackend | null;
  private readonly requireDurableBlob: boolean;
  private readonly userLocks = new Map<string, Promise<void>>();

  constructor(options: {
    dataDir: string;
    requireDurableBlob?: boolean;
    getBlobBackend?: () => LedgerBlobBackend | null;
  }) {
    const resolvedBase = path.resolve(options.dataDir);
    this.ledgersDir = path.resolve(resolvedBase, 'ledgers');
    this.requireDurableBlob = Boolean(options.requireDurableBlob);
    this.getBlobBackend = options.getBlobBackend;

    if (!this.requireDurableBlob) {
      if (!fs.existsSync(this.ledgersDir)) {
        fs.mkdirSync(this.ledgersDir, { recursive: true, mode: 0o700 });
      }
    }
  }

  private resolveSafeLocalPath(userId: string): string {
    const safeId = assertSafeUserId(userId);
    const baseWithSep = this.ledgersDir.endsWith(path.sep)
      ? this.ledgersDir
      : `${this.ledgersDir}${path.sep}`;
    const candidate = path.resolve(this.ledgersDir, `${safeId}.json`);
    if (!candidate.startsWith(baseWithSep)) {
      throw new Error('INVALID_CUSTOMER_PATH');
    }
    return candidate;
  }

  private async withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const safeId = assertSafeUserId(userId);
    const prev = this.userLocks.get(safeId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.catch(() => undefined).then(() => current);
    this.userLocks.set(safeId, tail);

    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.userLocks.get(safeId) === tail) {
        this.userLocks.delete(safeId);
      }
    }
  }

  private normalizeStoredRecord(
    userId: string,
    raw: Partial<StoredCustomerLedger> | null | undefined,
    fallbackName = 'Mpandrindra vola'
  ): StoredCustomerLedger | null {
    if (!raw || typeof raw !== 'object' || !raw.ledger) return null;
    return {
      version: 1,
      userId,
      ledger: normalizeServerLedger(raw.ledger, fallbackName),
      processedOpIds: Array.isArray(raw.processedOpIds)
        ? raw.processedOpIds.filter((x): x is string => typeof x === 'string').slice(-1000)
        : [],
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt
          ? raw.updatedAt
          : new Date().toISOString(),
    };
  }

  private readLocalSync(userId: string): StoredCustomerLedger | null {
    const filePath = this.resolveSafeLocalPath(userId);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCustomerLedger>;
    return this.normalizeStoredRecord(userId, parsed);
  }

  private writeLocalAtomicSync(userId: string, record: StoredCustomerLedger): void {
    const filePath = this.resolveSafeLocalPath(userId);
    if (!fs.existsSync(this.ledgersDir)) {
      fs.mkdirSync(this.ledgersDir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Ignore chmod errors on unsupported filesystems
    }
  }

  private deleteLocalSync(userId: string): void {
    const filePath = this.resolveSafeLocalPath(userId);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  async getCustomerLedger(userId: string): Promise<StoredCustomerLedger | null> {
    const safeId = assertSafeUserId(userId);
    return this.withUserLock(safeId, async () => {
      const blob = this.getBlobBackend?.() ?? null;
      if (blob) {
        const remote = await blob.readCustomerLedger(safeId);
        return this.normalizeStoredRecord(safeId, remote);
      }
      if (this.requireDurableBlob) {
        throw new Error('STORAGE_UNAVAILABLE');
      }
      return this.readLocalSync(safeId);
    });
  }

  async saveCustomerLedger(userId: string, record: StoredCustomerLedger): Promise<void> {
    const safeId = assertSafeUserId(userId);
    const normalized: StoredCustomerLedger = {
      version: 1,
      userId: safeId,
      ledger: normalizeServerLedger(record.ledger),
      processedOpIds: record.processedOpIds.slice(-1000),
      updatedAt: new Date().toISOString(),
    };
    return this.withUserLock(safeId, async () => {
      const blob = this.getBlobBackend?.() ?? null;
      if (blob) {
        await blob.writeCustomerLedger(safeId, normalized);
        return;
      }
      if (this.requireDurableBlob) {
        throw new Error('STORAGE_UNAVAILABLE');
      }
      this.writeLocalAtomicSync(safeId, normalized);
    });
  }

  async deleteCustomerLedger(userId: string): Promise<void> {
    const safeId = assertSafeUserId(userId);
    return this.withUserLock(safeId, async () => {
      const blob = this.getBlobBackend?.() ?? null;
      if (blob) {
        await blob.deleteCustomerLedger(safeId);
        return;
      }
      if (this.requireDurableBlob) {
        throw new Error('STORAGE_UNAVAILABLE');
      }
      this.deleteLocalSync(safeId);
    });
  }

  async syncCustomerOperations(params: {
    userId: string;
    fullName: string;
    operations: SyncOperation[];
    snapshotLedger?: Partial<LedgerData>;
  }): Promise<{
    appliedOpIds: string[];
    skippedOpIds: string[];
    mergedLedger: LedgerData;
    serverVersion: string;
  }> {
    const safeId = assertSafeUserId(params.userId);
    return this.withUserLock(safeId, async () => {
      const blob = this.getBlobBackend?.() ?? null;
      if (this.requireDurableBlob && !blob) {
        throw new Error('STORAGE_UNAVAILABLE');
      }

      const existingRaw = blob
        ? await blob.readCustomerLedger(safeId)
        : this.readLocalSync(safeId);
      const existing = this.normalizeStoredRecord(safeId, existingRaw, params.fullName);

      let baseLedger: LedgerData;
      let processedOpIds: string[] = existing?.processedOpIds ?? [];

      if (!existing && params.snapshotLedger && typeof params.snapshotLedger === 'object') {
        // First-time centralized upload from client snapshot (non-destructive transition)
        baseLedger = normalizeServerLedger(params.snapshotLedger, params.fullName);
      } else if (existing) {
        baseLedger = existing.ledger;
        // Reconcile any snapshot fields if server ledger exists and snapshot has newer records
        if (
          params.snapshotLedger &&
          typeof params.snapshotLedger === 'object' &&
          params.operations.length === 0
        ) {
          const snap = normalizeServerLedger(params.snapshotLedger, params.fullName);
          const combinedTombstones: Record<string, string> = {
            ...(baseLedger.tombstones ?? {}),
            ...(snap.tombstones ?? {}),
          };
          const reconciled = cloneLedger(baseLedger);
          for (const entity of ARRAY_ENTITIES) {
            (reconciled[entity] as unknown) = mergeArrayItems(
              baseLedger[entity] as unknown as TimestampedRecord[],
              snap[entity] as unknown as TimestampedRecord[],
              entity,
              combinedTombstones
            );
          }
          reconciled.tombstones = combinedTombstones;
          baseLedger = reconciled;
        }
      } else {
        baseLedger = createServerEmptyLedger(params.fullName);
      }

      const applied = applySyncOperationsOnServer(
        baseLedger,
        params.operations,
        processedOpIds
      );

      const nextRecord: StoredCustomerLedger = {
        version: 1,
        userId: safeId,
        ledger: applied.nextLedger,
        processedOpIds: applied.nextProcessedOpIds,
        updatedAt: new Date().toISOString(),
      };

      if (blob) {
        await blob.writeCustomerLedger(safeId, nextRecord);
      } else {
        this.writeLocalAtomicSync(safeId, nextRecord);
      }

      return {
        appliedOpIds: applied.appliedOpIds,
        skippedOpIds: applied.skippedOpIds,
        mergedLedger: applied.nextLedger,
        serverVersion: '2.0.0-central',
      };
    });
  }

  async exportAllCustomerLedgers(
    userIds: string[]
  ): Promise<Record<string, StoredCustomerLedger>> {
    const out: Record<string, StoredCustomerLedger> = {};
    for (const userId of userIds) {
      if (!isSafeUserId(userId)) continue;
      const existing = await this.getCustomerLedger(userId);
      if (existing) {
        out[userId] = existing;
      }
    }
    return out;
  }

  async restoreCustomerLedgers(
    entries: Array<{ userId: string; record: StoredCustomerLedger }>
  ): Promise<void> {
    const snapshots = new Map<string, StoredCustomerLedger | null>();
    try {
      for (const { userId } of entries) {
        snapshots.set(userId, await this.getCustomerLedger(userId));
      }
      for (const { userId, record } of entries) {
        await this.saveCustomerLedger(userId, record);
      }
    } catch (err) {
      // Roll back restored ledgers if any write fails mid-restore
      for (const [userId, prev] of snapshots.entries()) {
        try {
          if (prev) {
            await this.saveCustomerLedger(userId, prev);
          } else {
            await this.deleteCustomerLedger(userId);
          }
        } catch {
          // Best-effort rollback
        }
      }
      throw err;
    }
  }

  async checkHealth(): Promise<void> {
    const blob = this.getBlobBackend?.() ?? null;
    if (blob) {
      if (blob.pingStorage) {
        await blob.pingStorage();
      } else {
        await blob.readCustomerLedger('health_probe');
      }
      return;
    }
    if (this.requireDurableBlob) {
      throw new Error('STORAGE_UNAVAILABLE');
    }
    if (!fs.existsSync(this.ledgersDir)) {
      fs.mkdirSync(this.ledgersDir, { recursive: true, mode: 0o700 });
    }
    fs.accessSync(this.ledgersDir, fs.constants.R_OK | fs.constants.W_OK);
  }
}
