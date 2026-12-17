import type { CustomerConfig, LedgerData, SyncOperation } from '../types/finance';
import { createDefaultCustomerConfig, stripLegacyDemoRecords } from './seed';
import { migrateOrdinaryReceivablesToExpenses } from './legacyMigration';
import { coalesceSyncOperations } from './syncEngine';

const DB_NAME = 'TantanaVolaDB';
const DB_VERSION = 1;
const STORE_CUSTOMERS = 'customers';
const STORE_LEDGERS = 'ledgers';
const STORE_SYNC = 'syncQueue';
const STORE_META = 'meta';

const ACTIVE_CUSTOMER_KEY = 'activeCustomerId';
const MEMORY_FALLBACK: Record<string, unknown> = {};

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let idbUnavailable = false;

function hasIndexedDb(): boolean {
  return !idbUnavailable && typeof indexedDB !== 'undefined';
}

function readLocalFallback<T>(storeName: string, key: string): T | undefined {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${DB_NAME}:${storeName}:${key}`);
      if (raw) return JSON.parse(raw) as T;
    }
  } catch {
    // Ignore localStorage security/parse errors
  }
  return MEMORY_FALLBACK[`${storeName}:${key}`] as T | undefined;
}

function writeLocalFallback<T>(storeName: string, fallbackKey: string, value: T): void {
  MEMORY_FALLBACK[`${storeName}:${fallbackKey}`] = value;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${DB_NAME}:${storeName}:${fallbackKey}`, JSON.stringify(value));
    }
  } catch {
    // Ignore storage quota or SecurityError in restricted private browsing
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (idbUnavailable || typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CUSTOMERS)) {
          db.createObjectStore(STORE_CUSTOMERS, { keyPath: 'customerId' });
        }
        if (!db.objectStoreNames.contains(STORE_LEDGERS)) {
          db.createObjectStore(STORE_LEDGERS, { keyPath: 'customerId' });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC)) {
          db.createObjectStore(STORE_SYNC, { keyPath: 'customerId' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        cachedDbPromise = null;
        idbUnavailable = true;
        reject(req.error || new Error('IndexedDB open failed'));
      };
      req.onblocked = () => {
        cachedDbPromise = null;
        idbUnavailable = true;
        reject(new Error('IndexedDB open blocked'));
      };
    } catch (err) {
      cachedDbPromise = null;
      idbUnavailable = true;
      reject(err);
    }
  });
  return cachedDbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  if (!hasIndexedDb()) {
    return readLocalFallback<T>(storeName, key);
  }
  try {
    const db = await openDatabase();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    idbUnavailable = true;
    return readLocalFallback<T>(storeName, key);
  }
}

async function idbPut<T>(storeName: string, value: T, fallbackKey: string): Promise<void> {
  if (!hasIndexedDb()) {
    writeLocalFallback(storeName, fallbackKey, value);
    return;
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    idbUnavailable = true;
    writeLocalFallback(storeName, fallbackKey, value);
  }
}

function readAllLocalFallback<T>(storeName: string): T[] {
  const map = new Map<string, T>();
  const prefix = `${DB_NAME}:${storeName}:`;
  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) {
          const raw = localStorage.getItem(k);
          if (raw) {
            map.set(k.slice(prefix.length), JSON.parse(raw) as T);
          }
        }
      }
    }
  } catch {
    // Ignore localStorage enumeration errors
  }
  for (const [k, v] of Object.entries(MEMORY_FALLBACK)) {
    if (k.startsWith(`${storeName}:`)) {
      map.set(k.slice(`${storeName}:`.length), v as T);
    }
  }
  return Array.from(map.values());
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  if (!hasIndexedDb()) {
    return readAllLocalFallback<T>(storeName);
  }
  try {
    const db = await openDatabase();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    idbUnavailable = true;
    return readAllLocalFallback<T>(storeName);
  }
}

export async function getActiveCustomerId(): Promise<string> {
  const row = await idbGet<{ key: string; value: string }>(
    STORE_META,
    ACTIVE_CUSTOMER_KEY
  );
  if (row?.value) return row.value;
  const fallback = createDefaultCustomerConfig();
  return fallback.customerId;
}

export async function setActiveCustomerId(customerId: string): Promise<void> {
  await idbPut(STORE_META, { key: ACTIVE_CUSTOMER_KEY, value: customerId }, ACTIVE_CUSTOMER_KEY);
}

export async function listCustomerConfigs(): Promise<CustomerConfig[]> {
  const all = await idbGetAll<CustomerConfig>(STORE_CUSTOMERS);
  if (all.length === 0) {
    const def = createDefaultCustomerConfig();
    await saveCustomerConfig(def);
    return [def];
  }
  return all;
}

export async function getCustomerConfig(customerId: string): Promise<CustomerConfig | null> {
  const found = await idbGet<CustomerConfig>(STORE_CUSTOMERS, customerId);
  return found ?? null;
}

export async function saveCustomerConfig(config: CustomerConfig): Promise<void> {
  await idbPut(STORE_CUSTOMERS, config, config.customerId);
}

export async function loadCustomerLedger(
  customerId: string
): Promise<LedgerData | null> {
  const row = await idbGet<{ customerId: string; data: LedgerData }>(
    STORE_LEDGERS,
    customerId
  );
  if (row?.data) {
    const { cleaned, changed } = stripLegacyDemoRecords(row.data);
    const { migrated, changed: migratedChanged } =
      migrateOrdinaryReceivablesToExpenses(cleaned);
    if (changed || migratedChanged) {
      await saveCustomerLedger(customerId, migrated);
    }
    return migrated;
  }
  return null;
}

export async function saveCustomerLedger(
  customerId: string,
  data: LedgerData
): Promise<void> {
  const updated: LedgerData = {
    ...data,
    lastUpdatedAt: new Date().toISOString(),
  };
  await idbPut(STORE_LEDGERS, { customerId, data: updated }, customerId);
}

export async function loadSyncQueue(customerId: string): Promise<SyncOperation[]> {
  const row = await idbGet<{ customerId: string; operations: SyncOperation[] }>(
    STORE_SYNC,
    customerId
  );
  return row?.operations ?? [];
}

export async function saveSyncQueue(
  customerId: string,
  operations: SyncOperation[]
): Promise<void> {
  await idbPut(STORE_SYNC, { customerId, operations }, customerId);
}

export async function enqueueSyncOperations(
  customerId: string,
  ops: SyncOperation[]
): Promise<SyncOperation[]> {
  if (ops.length === 0) return loadSyncQueue(customerId);
  const existing = await loadSyncQueue(customerId);
  const next = coalesceSyncOperations(existing, ops);
  await saveSyncQueue(customerId, next);
  return next;
}

export async function enqueueSyncOperation(
  customerId: string,
  op: SyncOperation
): Promise<SyncOperation[]> {
  return enqueueSyncOperations(customerId, [op]);
}

const OFFLINE_AUTH_META_KEY = 'offlineAuthSession';
export const OFFLINE_AUTH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days max without online revalidation

function deleteLocalFallback(storeName: string, key: string): void {
  delete MEMORY_FALLBACK[`${storeName}:${key}`];
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`${DB_NAME}:${storeName}:${key}`);
    }
  } catch {
    // Ignore storage errors
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  if (!hasIndexedDb()) {
    deleteLocalFallback(storeName, key);
    return;
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    idbUnavailable = true;
    deleteLocalFallback(storeName, key);
  }
}

export async function saveOfflineAuthSession(
  user: import('../types/finance').AuthenticatedUser
): Promise<void> {
  const now = Date.now();
  const payload: import('../types/finance').OfflineAuthSession = {
    user,
    verifiedAt: new Date(now).toISOString(),
    offlineExpiresAt: now + OFFLINE_AUTH_MAX_AGE_MS,
  };
  await idbPut(STORE_META, { key: OFFLINE_AUTH_META_KEY, value: payload }, OFFLINE_AUTH_META_KEY);
}

export async function loadOfflineAuthSession(
  nowMs: number = Date.now()
): Promise<import('../types/finance').OfflineAuthSession | null> {
  const row = await idbGet<{
    key: string;
    value: import('../types/finance').OfflineAuthSession;
  }>(STORE_META, OFFLINE_AUTH_META_KEY);
  const session = row?.value;
  if (!session || !session.user || !session.user.id) return null;
  if (session.user.status !== 'active') return null;
  if (typeof session.offlineExpiresAt !== 'number' || session.offlineExpiresAt <= nowMs) {
    return null;
  }
  return session;
}

export async function clearOfflineAuthSession(): Promise<void> {
  await idbDelete(STORE_META, OFFLINE_AUTH_META_KEY);
}

