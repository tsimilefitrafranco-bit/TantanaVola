import type {
  LedgerData,
  NotificationSettings,
  SyncOperation,
  ThreeMonthPlanState,
  UserProfile,
} from '../types/finance';
import { generateUuid } from './security';
import { migrateOrdinaryReceivablesToExpenses } from './legacyMigration';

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

interface TimestampedItem {
  id: string;
  updatedAt?: string;
  createdAt?: string;
}

function isArrayEntity(entity: string): entity is ArrayEntityKey {
  return (ARRAY_ENTITIES as readonly string[]).includes(entity);
}

function itemTimestamp(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const obj = item as Partial<TimestampedItem>;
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

/**
 * Coalesces offline mutations into a clean, ordered sync queue persisted in IndexedDB.
 * Multiple edits to the same record while offline keep the latest payload with a fresh opId.
 * A delete supersedes a prior unsynced upsert for the same record.
 */
export function coalesceSyncOperations(
  existing: SyncOperation[],
  incoming: SyncOperation[]
): SyncOperation[] {
  const queue = [...existing];
  for (const op of incoming) {
    const idx = queue.findIndex(
      (item) => item.entity === op.entity && item.recordId === op.recordId
    );
    if (idx === -1) {
      queue.push(op);
      continue;
    }
    const prev = queue[idx];
    if (op.action === 'delete') {
      queue[idx] = {
        ...op,
        attempts: 0,
        lastError: undefined,
      };
    } else if (prev.action === 'upsert') {
      queue[idx] = {
        ...op,
        attempts: 0,
        lastError: undefined,
      };
    } else {
      // Previously deleted, now recreated with same ID
      queue.splice(idx, 1);
      queue.push(op);
    }
  }
  return queue;
}

export function buildSyncOp(
  entity: SyncOperation['entity'],
  action: 'upsert' | 'delete',
  recordId: string,
  payload?: unknown
): SyncOperation {
  const nowIso = new Date().toISOString();
  return {
    opId: generateUuid(),
    entity,
    action,
    recordId,
    payload,
    createdAt: nowIso,
    updatedAt: nowIso,
    attempts: 0,
  };
}

/**
 * Removes ONLY operations explicitly confirmed by the server (`appliedOpIds` or `skippedOpIds`).
 * Unconfirmed operations are NEVER dropped.
 */
export function markConfirmedOperations(
  existing: SyncOperation[],
  confirmedOpIds: string[]
): SyncOperation[] {
  const confirmed = new Set(confirmedOpIds);
  return existing.filter((op) => !confirmed.has(op.opId));
}

/**
 * Marks failed operations with incremented attempt counter and error message,
 * preserving every pending record safely in IndexedDB.
 */
export function markFailedOperations(
  existing: SyncOperation[],
  errorMsg: string
): SyncOperation[] {
  return existing.map((op) => ({
    ...op,
    attempts: op.attempts + 1,
    lastError: errorMsg,
  }));
}

/**
 * Idempotently applies queued sync operations onto a base ledger, preventing duplicate
 * application by opId and resolving record-level conflicts using timestamps + tombstones.
 */
export function applyOperationsToLedger(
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
    if (!op || !op.opId) continue;
    if (processedSet.has(op.opId)) {
      skippedOpIds.push(op.opId);
      continue;
    }

    const opTime = op.updatedAt || op.createdAt || new Date().toISOString();
    const tombKey = `${op.entity}:${op.recordId}`;

    if (isArrayEntity(op.entity)) {
      const list = [...(next[op.entity] as unknown as TimestampedItem[])];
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
        const incoming = op.payload as TimestampedItem;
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
    } else if (op.entity === 'profile' && op.payload) {
      next.profile = op.payload as UserProfile;
    } else if (op.entity === 'plan' && op.payload) {
      next.plan = op.payload as ThreeMonthPlanState;
    } else if (op.entity === 'notificationsSettings' && op.payload) {
      next.notificationsSettings = op.payload as NotificationSettings;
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

/**
 * Reconciles a server ledger snapshot with a local ledger and any remaining unsynced local operations.
 * Guarantees that:
 * 1) Records created on another device (present on server, absent locally, not tombstoned) are kept.
 * 2) Unsynced local operations (`pendingOps`) ALWAYS survive on top of server state.
 * 3) On same-record ID conflicts, newer `updatedAt` wins without creating duplicates.
 */
export function mergeLedgers(
  serverLedger: LedgerData,
  localLedger: LedgerData,
  remainingPendingOps: SyncOperation[] = []
): LedgerData {
  const merged = cloneLedger(serverLedger);
  const combinedTombstones: Record<string, string> = {
    ...(serverLedger.tombstones ?? {}),
    ...(localLedger.tombstones ?? {}),
  };

  for (const entity of ARRAY_ENTITIES) {
    const serverArr = (serverLedger[entity] ?? []) as unknown as TimestampedItem[];
    const localArr = (localLedger[entity] ?? []) as unknown as TimestampedItem[];
    const byId = new Map<string, TimestampedItem>();

    for (const sItem of serverArr) {
      const tKey = `${entity}:${sItem.id}`;
      const deletedAt = combinedTombstones[tKey];
      const sTime = itemTimestamp(sItem);
      if (deletedAt && (!sTime || deletedAt >= sTime)) continue;
      byId.set(sItem.id, sItem);
    }

    for (const lItem of localArr) {
      const tKey = `${entity}:${lItem.id}`;
      const deletedAt = combinedTombstones[tKey];
      const lTime = itemTimestamp(lItem);
      if (deletedAt && (!lTime || deletedAt >= lTime)) continue;
      const existing = byId.get(lItem.id);
      if (!existing) {
        // Only preserve local-only items if there is a pending op or local is strictly newer than server sync
        const hasPending = remainingPendingOps.some(
          (op) => op.entity === entity && op.recordId === lItem.id
        );
        if (hasPending || (lTime && lTime > (serverLedger.lastUpdatedAt || ''))) {
          byId.set(lItem.id, lItem);
        }
      } else {
        const sTime = itemTimestamp(existing);
        if (lTime && (!sTime || lTime > sTime)) {
          byId.set(lItem.id, lItem);
        }
      }
    }

    (merged[entity] as unknown) = Array.from(byId.values());
  }

  merged.tombstones = combinedTombstones;
  if (localLedger.lastUpdatedAt > serverLedger.lastUpdatedAt) {
    merged.profile = localLedger.profile;
    merged.plan = localLedger.plan;
    merged.notificationsSettings = localLedger.notificationsSettings;
  }

  if (remainingPendingOps.length > 0) {
    return applyOperationsToLedger(merged, remainingPendingOps, []).nextLedger;
  }

  return migrateOrdinaryReceivablesToExpenses(merged).migrated;
}
