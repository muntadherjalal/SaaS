import { ApiClientError, isAuthFailureError } from '../api/client';
import {
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceStatus,
  DawamApi,
} from '../api/types';

export type OutboxItemStatus = 'pending' | 'syncing' | 'synced' | 'conflict' | 'rejected' | 'failed';

export interface OutboxScope {
  companyId: string;
  actorId: string;
  apiOrigin: string;
}

export interface OutboxRecord {
  clientEventId: string;
  companyId: string;
  actorId: string;
  apiOrigin: string;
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

export const DEFAULT_V2_OUTBOX_DB_NAME = 'dawam_outbox_v2';
export const MAX_TRANSIENT_ATTEMPTS = 5;
export const DEFAULT_SYNCING_STALE_MS = 60_000;
const STORE_NAME = 'outbox_events';
const DB_VERSION = 1;

export function matchesScope(record: OutboxRecord, scope: OutboxScope): boolean {
  return (
    record.companyId === scope.companyId &&
    record.actorId === scope.actorId &&
    record.apiOrigin === scope.apiOrigin
  );
}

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
        store.createIndex('principal', ['companyId', 'actorId', 'apiOrigin'], { unique: false });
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
  haltedAuth: boolean;
  cancelled: boolean;
}

export interface SendItemResult {
  record?: OutboxRecord;
  authFailure: boolean;
  cancelled?: boolean;
}

export class IndexedDbOutbox {
  private readonly dbName: string;
  private readonly inFlight = new Set<string>();

  constructor(dbName: string = DEFAULT_V2_OUTBOX_DB_NAME) {
    this.dbName = dbName;
  }

  private isStaleSyncing(record: OutboxRecord, syncingStaleMs: number, nowMs: number): boolean {
    if (record.status !== 'syncing') return false;
    if (this.inFlight.has(record.clientEventId)) return false;
    const updatedMs = Date.parse(record.updatedAt);
    if (!Number.isFinite(updatedMs)) return true;
    return nowMs - updatedMs >= syncingStaleMs;
  }

  async recoverInterruptedSyncing(
    scope: OutboxScope,
    options?: { maxAttempts?: number; syncingStaleMs?: number; nowMs?: number },
  ): Promise<number> {
    const maxAttempts = options?.maxAttempts ?? MAX_TRANSIENT_ATTEMPTS;
    const syncingStaleMs = options?.syncingStaleMs ?? DEFAULT_SYNCING_STALE_MS;
    const nowMs = options?.nowMs ?? Date.now();
    const items = await this.list(scope);
    let recovered = 0;

    for (const item of items) {
      if (!this.isStaleSyncing(item, syncingStaleMs, nowMs)) continue;
      const exhausted = item.attempts >= maxAttempts;
      const updated: OutboxRecord = {
        ...item,
        status: exhausted ? 'failed' : 'pending',
        updatedAt: new Date(nowMs).toISOString(),
        lastError: exhausted
          ? 'تجاوز الحدث الحد الأقصى لمحاولات المزامنة بعد انقطاع سابق.'
          : 'تمت استعادة حدث متوقف أثناء المزامنة وسيُعاد إرساله.',
      };
      await this.put(updated);
      recovered += 1;
    }

    return recovered;
  }

  async list(scope: OutboxScope): Promise<OutboxRecord[]> {
    const db = await openOutboxDb(this.dbName);
    try {
      const items = await runTx<OutboxRecord[]>(db, 'readonly', (store) => store.getAll());
      return items
        .filter((item) => matchesScope(item, scope))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } finally {
      db.close();
    }
  }

  async get(clientEventId: string, scope?: OutboxScope): Promise<OutboxRecord | undefined> {
    const db = await openOutboxDb(this.dbName);
    try {
      const item = await runTx<OutboxRecord | undefined>(db, 'readonly', (store) =>
        store.get(clientEventId),
      );
      if (!item) return undefined;
      if (scope && !matchesScope(item, scope)) return undefined;
      return item;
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
    scope: OutboxScope,
    input: Omit<AttendanceEventInput, 'clientEventId'> & { clientEventId?: string },
  ): Promise<OutboxRecord> {
    const now = new Date().toISOString();
    const clientEventId = input.clientEventId ?? createClientEventId();
    const record: OutboxRecord = {
      clientEventId,
      companyId: scope.companyId,
      actorId: scope.actorId,
      apiOrigin: scope.apiOrigin,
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

  async clearSynced(scope: OutboxScope): Promise<number> {
    const items = await this.list(scope);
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

  async sendItem(
    clientEventId: string,
    api: DawamApi,
    scope: OutboxScope,
    options?: { shouldContinue?: () => boolean },
  ): Promise<SendItemResult> {
    const shouldContinue = options?.shouldContinue;
    if (shouldContinue && !shouldContinue()) {
      return { record: undefined, authFailure: false, cancelled: true };
    }

    if (this.inFlight.has(clientEventId)) {
      return { record: await this.get(clientEventId, scope), authFailure: false };
    }

    const current = await this.get(clientEventId, scope);
    if (shouldContinue && !shouldContinue()) {
      return { record: current, authFailure: false, cancelled: true };
    }
    if (!current) return { record: undefined, authFailure: false };
    if (
      current.status === 'synced' ||
      current.status === 'conflict' ||
      current.status === 'rejected' ||
      current.status === 'syncing'
    ) {
      return { record: current, authFailure: false };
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

      // Re-check active session generation immediately before dispatching the protected mutation.
      if (shouldContinue && !shouldContinue()) {
        await this.put(current);
        return { record: current, authFailure: false, cancelled: true };
      }

      let response: AttendanceEvent;
      try {
        response = await api.postAttendanceEvent(syncingRecord.payload);
      } catch (err) {
        if (isAuthFailureError(err)) {
          const authErr = err as ApiClientError;
          const haltedRecord: OutboxRecord = {
            ...current,
            status: 'pending',
            updatedAt: new Date().toISOString(),
            lastError: 'تتطلب المزامنة إعادة المصادقة أو التحقق من الجلسة الحالية.',
            lastErrorCode: authErr.code,
          };
          await this.put(haltedRecord);
          return { record: haltedRecord, authFailure: true };
        }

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
        return { record: failedRecord, authFailure: false };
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
      return { record: syncedRecord, authFailure: false };
    } finally {
      this.inFlight.delete(clientEventId);
    }
  }

  async flushPending(
    api: DawamApi,
    scope: OutboxScope,
    options?: {
      includeFailed?: boolean;
      maxAttempts?: number;
      syncingStaleMs?: number;
      nowMs?: number;
      shouldContinue?: () => boolean;
    },
  ): Promise<FlushSummary> {
    const shouldContinue = options?.shouldContinue;
    const summary: FlushSummary = {
      attempted: 0,
      synced: 0,
      review: 0,
      conflicts: 0,
      rejected: 0,
      failed: 0,
      haltedAuth: false,
      cancelled: false,
    };

    if (shouldContinue && !shouldContinue()) {
      summary.cancelled = true;
      return summary;
    }

    const maxAttempts = options?.maxAttempts ?? MAX_TRANSIENT_ATTEMPTS;
    await this.recoverInterruptedSyncing(scope, {
      maxAttempts,
      syncingStaleMs: options?.syncingStaleMs,
      nowMs: options?.nowMs,
    });

    if (shouldContinue && !shouldContinue()) {
      summary.cancelled = true;
      return summary;
    }

    const items = await this.list(scope);
    if (shouldContinue && !shouldContinue()) {
      summary.cancelled = true;
      return summary;
    }

    // Send oldest first to preserve chronological ordering during replay.
    const candidates = items
      .slice()
      .reverse()
      .filter((item) => {
        if (item.status === 'pending') return true;
        if (options?.includeFailed && item.status === 'failed') {
          return item.attempts < maxAttempts;
        }
        return false;
      });

    for (const item of candidates) {
      if (shouldContinue && !shouldContinue()) {
        summary.cancelled = true;
        break;
      }
      summary.attempted += 1;
      const { record: result, authFailure, cancelled } = await this.sendItem(
        item.clientEventId,
        api,
        scope,
        { shouldContinue },
      );
      if (cancelled) {
        summary.attempted -= 1;
        summary.cancelled = true;
        break;
      }
      if (authFailure) {
        summary.haltedAuth = true;
        break;
      }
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
