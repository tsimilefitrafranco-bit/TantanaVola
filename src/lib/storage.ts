import type { CustomerConfig, LedgerData, SyncOperation } from '../types/finance';
import { createDefaultCustomerConfig, stripLegacyDemoRecords } from './seed';

const DB_NAME = 'TantanaVolaDB';
const DB_VERSION = 1;
const STORE_CUSTOMERS = 'customers';
const STORE_LEDGERS = 'ledgers';
const STORE_SYNC = 'syncQueue';
const STORE_META = 'meta';

const ACTIVE_CUSTOMER_KEY = 'activeCustomerId';
const MEMORY_FALLBACK: Record<string, unknown> = {};

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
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
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  if (!hasIndexedDb()) {
    try {
      const raw = localStorage.getItem(`${DB_NAME}:${storeName}:${key}`);
      return raw ? (JSON.parse(raw) as T) : (MEMORY_FALLBACK[`${storeName}:${key}`] as T);
    } catch {
      return MEMORY_FALLBACK[`${storeName}:${key}`] as T;
    }
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T, fallbackKey: string): Promise<void> {
  if (!hasIndexedDb()) {
    MEMORY_FALLBACK[`${storeName}:${fallbackKey}`] = value;
    try {
      localStorage.setItem(`${DB_NAME}:${storeName}:${fallbackKey}`, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors in fallback
    }
    return;
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  if (!hasIndexedDb()) {
    return Object.entries(MEMORY_FALLBACK)
      .filter(([k]) => k.startsWith(`${storeName}:`))
      .map(([, v]) => v as T);
  }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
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
    if (changed) {
      await saveCustomerLedger(customerId, cleaned);
    }
    return cleaned;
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
  const { coalesceSyncOperations } = await import('./syncEngine');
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
