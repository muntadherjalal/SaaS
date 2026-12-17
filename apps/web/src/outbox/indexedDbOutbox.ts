import { ApiClientError } from '../api/client';
import {
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceStatus,
  DawamApi,
  DemoActor,
} from '../api/types';

export type OutboxItemStatus = 'pending' | 'syncing' | 'synced' | 'conflict' | 'rejected' | 'failed';

export interface OutboxRecord {
  clientEventId: string;
  actor: DemoActor;
  payload: AttendanceEventInput;
  status: OutboxItemStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  lastErrorCode?: string;
  serverEventId?: string;
  serverStatus?: AttendanceStatus;
  receivedAt?: string;
}

const DEFAULT_DB_NAME = 'dawam_demo_outbox_v1';
const STORE_NAME = 'outbox_events';
const DB_VERSION = 1;

export function createClientEventId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const rand = Math.random().toString(16).slice(2, 10);
  return `evt-${Date.now().toString(36)}-${rand}`;
}

function openOutboxDb(dbName: string): Promise<IDBDatabase> {
  if (typeof globalThis.indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB غير متاح في هذا المتصفح'));
  }
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'clientEventId' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('status', 'status', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('تعذر فتح قاعدة بيانات المزامنة المحلية'));
  });
}

function runTx<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const req = fn(store);
    let result: T;
    req.onsuccess = () => {
      result = req.result;
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error ?? new Error('فشلت عملية IndexedDB'));
    tx.onabort = () => reject(tx.error ?? new Error('تم إلغاء عملية IndexedDB'));
  });
}

export interface FlushSummary {
  attempted: number;
  synced: number;
  review: number;
  conflicts: number;
  rejected: number;
  failed: number;
}

export class IndexedDbOutbox {
  private readonly dbName: string;
  private readonly inFlight = new Set<string>();

  constructor(dbName: string = DEFAULT_DB_NAME) {
    this.dbName = dbName;
  }

  async list(): Promise<OutboxRecord[]> {
    const db = await openOutboxDb(this.dbName);
    try {
      const items = await runTx<OutboxRecord[]>(db, 'readonly', (store) => store.getAll());
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } finally {
      db.close();
    }
  }

  async get(clientEventId: string): Promise<OutboxRecord | undefined> {
    const db = await openOutboxDb(this.dbName);
    try {
      return await runTx<OutboxRecord | undefined>(db, 'readonly', (store) =>
        store.get(clientEventId),
      );
    } finally {
      db.close();
    }
  }

  async put(record: OutboxRecord): Promise<void> {
    const db = await openOutboxDb(this.dbName);
    try {
      await runTx(db, 'readwrite', (store) => store.put(record));
    } finally {
      db.close();
    }
  }

  async enqueue(
    actor: DemoActor,
    input: Omit<AttendanceEventInput, 'clientEventId'> & { clientEventId?: string },
  ): Promise<OutboxRecord> {
    const now = new Date().toISOString();
    const clientEventId = input.clientEventId ?? createClientEventId();
    const record: OutboxRecord = {
      clientEventId,
      actor,
      payload: {
        ...input,
        clientEventId,
      },
      status: 'pending',
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    };
    await this.put(record);
    return record;
  }

  async clearSynced(): Promise<number> {
    const items = await this.list();
    const toDelete = items.filter((i) => i.status === 'synced').map((i) => i.clientEventId);
    if (toDelete.length === 0) return 0;

    const db = await openOutboxDb(this.dbName);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const id of toDelete) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('تعذر مسح السجلات المتزامنة'));
      });
      return toDelete.length;
    } finally {
      db.close();
    }
  }

  async sendItem(clientEventId: string, api: DawamApi): Promise<OutboxRecord | undefined> {
    if (this.inFlight.has(clientEventId)) {
      return this.get(clientEventId);
    }

    const current = await this.get(clientEventId);
    if (!current) return undefined;
    if (current.status === 'synced' || current.status === 'conflict' || current.status === 'rejected') {
      return current;
    }

    this.inFlight.add(clientEventId);
    try {
      const syncingRecord: OutboxRecord = {
        ...current,
        status: 'syncing',
        attempts: current.attempts + 1,
        updatedAt: new Date().toISOString(),
        lastError: undefined,
        lastErrorCode: undefined,
      };
      await this.put(syncingRecord);

      let response: AttendanceEvent;
      try {
        response = await api.postAttendanceEvent(syncingRecord.actor, syncingRecord.payload);
      } catch (err) {
        const isConflict = err instanceof ApiClientError && err.status === 409;
        const isRejected = err instanceof ApiClientError && err.status === 400;
        const rawMessage = err instanceof Error ? err.message : 'فشلت المزامنة';
        const message = isRejected
          ? `تم رفض الحدث نهائياً من الخادم (HTTP 400): ${rawMessage}`
          : rawMessage;
        const code = err instanceof ApiClientError ? err.code : 'UNKNOWN_ERROR';
        const nextStatus: OutboxItemStatus = isConflict
          ? 'conflict'
          : isRejected
            ? 'rejected'
            : 'failed';
        const failedRecord: OutboxRecord = {
          ...syncingRecord,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
          lastError: message,
          lastErrorCode: code,
        };
        await this.put(failedRecord);
        return failedRecord;
      }

      const syncedRecord: OutboxRecord = {
        ...syncingRecord,
        status: 'synced',
        updatedAt: new Date().toISOString(),
        serverEventId: response.id,
        serverStatus: response.status,
        receivedAt: response.receivedAt,
        lastError: undefined,
        lastErrorCode: undefined,
      };
      await this.put(syncedRecord);
      return syncedRecord;
    } finally {
      this.inFlight.delete(clientEventId);
    }
  }

  async flushPending(api: DawamApi, options?: { includeFailed?: boolean }): Promise<FlushSummary> {
    const items = await this.list();
    // Send oldest first to preserve chronological ordering during replay.
    const candidates = items
      .slice()
      .reverse()
      .filter((item) => {
        if (item.status === 'pending') return true;
        if (options?.includeFailed && item.status === 'failed') return true;
        return false;
      });

    const summary: FlushSummary = {
      attempted: 0,
      synced: 0,
      review: 0,
      conflicts: 0,
      rejected: 0,
      failed: 0,
    };

    for (const item of candidates) {
      summary.attempted += 1;
      const result = await this.sendItem(item.clientEventId, api);
      if (!result) continue;
      if (result.status === 'synced') {
        summary.synced += 1;
        if (result.serverStatus === 'REVIEW') {
          summary.review += 1;
        }
      } else if (result.status === 'conflict') {
        summary.conflicts += 1;
      } else if (result.status === 'rejected') {
        summary.rejected += 1;
      } else if (result.status === 'failed') {
        summary.failed += 1;
      }
    }

    return summary;
  }
}
