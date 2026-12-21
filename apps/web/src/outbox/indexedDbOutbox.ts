import { ApiClientError, isAuthFailureError, isSessionScopeChangedError } from '../api/client';
import {
  AttendanceEvent,
  AttendanceEventInput,
  AttendanceStatus,
  DawamApi,
  ProtectedRequestOptions,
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
  claimId?: string;
  claimExpiresAt?: string;
  lastError?: string;
  lastErrorCode?: string;
  retryAtMs?: number;
  serverEventId?: string;
  serverStatus?: AttendanceStatus;
  receivedAt?: string;
}

export const DEFAULT_V4_OUTBOX_DB_NAME = 'dawam_outbox_v4';
export const MAX_TRANSIENT_ATTEMPTS = 5;
export const DEFAULT_SYNCING_STALE_MS = 60_000;
const DEFAULT_RATE_LIMIT_DELAY_MS = 60_000;
const STORE_NAME = 'outbox_events';
const DB_VERSION = 1;

export function matchesScope(record: OutboxRecord, scope: OutboxScope): boolean {
  return (
    record.companyId === scope.companyId &&
    record.actorId === scope.actorId &&
    record.apiOrigin === scope.apiOrigin
  );
}

function isTerminalStatus(status: OutboxItemStatus): boolean {
  return status === 'synced' || status === 'conflict' || status === 'rejected';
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
  retryAtMs?: number;
  attempted: number;
  synced: number;
  review: number;
  conflicts: number;
  rejected: number;
  failed: number;
  haltedAuth: boolean;
  haltedScopeChanged?: boolean;
  cancelled: boolean;
}

export interface SendItemResult {
  retryAtMs?: number;
  record?: OutboxRecord;
  authFailure: boolean;
  scopeChanged?: boolean;
  cancelled?: boolean;
}

interface ClaimResult {
  retryAtMs?: number;
  claimed: boolean;
  previous?: OutboxRecord;
  record?: OutboxRecord;
}

export class IndexedDbOutbox {
  private readonly dbName: string;
  private readonly inFlight = new Set<string>();

  constructor(dbName: string = DEFAULT_V4_OUTBOX_DB_NAME) {
    this.dbName = dbName;
  }

  private isClaimExpired(
    record: OutboxRecord,
    syncingStaleMs: number,
    nowMs: number,
    options?: { ignoreLocalInFlight?: boolean },
  ): boolean {
    if (record.status !== 'syncing') return false;
    if (!options?.ignoreLocalInFlight && this.inFlight.has(record.clientEventId)) return false;
    if (record.claimExpiresAt) {
      const expMs = Date.parse(record.claimExpiresAt);
      if (Number.isFinite(expMs)) {
        return nowMs >= expMs;
      }
    }
    const updatedMs = Date.parse(record.updatedAt);
    if (!Number.isFinite(updatedMs)) return true;
    return nowMs - updatedMs >= syncingStaleMs;
  }

  private async claimForSend(
    clientEventId: string,
    scope: OutboxScope,
    claimId: string,
    claimTtlMs: number,
    nowMs: number,
  ): Promise<ClaimResult> {
    const db = await openOutboxDb(this.dbName);
    try {
      return await new Promise<ClaimResult>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const scopedItems = store.index('principal').getAll([scope.companyId, scope.actorId, scope.apiOrigin]);
        let outcome: ClaimResult = { claimed: false };

        scopedItems.onsuccess = () => {
          const records = scopedItems.result as OutboxRecord[];
          const retryAtMs = records.reduce((latest, item) => Math.max(latest, item.retryAtMs ?? 0), 0);
          if (retryAtMs > nowMs) {
            outcome = { claimed: false, retryAtMs };
            return;
          }
          const current = records.find((item) => item.clientEventId === clientEventId);
          if (!current || !matchesScope(current, scope)) {
            outcome = { claimed: false };
            return;
          }
          if (isTerminalStatus(current.status)) {
            outcome = { claimed: false, previous: current, record: current };
            return;
          }
          if (
            current.status === 'syncing' &&
            !this.isClaimExpired(current, claimTtlMs, nowMs, { ignoreLocalInFlight: true })
          ) {
            // Active claim held by another tab/worker; do not interfere.
            outcome = { claimed: false, previous: current, record: current };
            return;
          }

          const claimedRecord: OutboxRecord = {
            ...current,
            status: 'syncing',
            attempts: current.attempts + 1,
            updatedAt: new Date(nowMs).toISOString(),
            claimId,
            claimExpiresAt: new Date(nowMs + claimTtlMs).toISOString(),
            lastError: undefined,
            lastErrorCode: undefined,
            retryAtMs: undefined,
          };
          store.put(claimedRecord);
          outcome = { claimed: true, previous: current, record: claimedRecord };
        };

        tx.oncomplete = () => resolve(outcome);
        tx.onerror = () => reject(tx.error ?? new Error('فشل حجز الحدث للمزامنة'));
        tx.onabort = () => reject(tx.error ?? new Error('تم إلغاء حجز الحدث للمزامنة'));
      });
    } finally {
      db.close();
    }
  }

  private async finalizeClaimedSend(
    clientEventId: string,
    scope: OutboxScope,
    claimId: string,
    buildNext: (latest: OutboxRecord) => OutboxRecord,
  ): Promise<{ applied: boolean; record?: OutboxRecord }> {
    const db = await openOutboxDb(this.dbName);
    try {
      return await new Promise<{ applied: boolean; record?: OutboxRecord }>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(clientEventId);
        let outcome: { applied: boolean; record?: OutboxRecord } = { applied: false };

        getReq.onsuccess = () => {
          const latest = getReq.result as OutboxRecord | undefined;
          if (!latest || !matchesScope(latest, scope)) {
            outcome = { applied: false };
            return;
          }
          // Guard: never overwrite newer terminal states or another claim's ownership.
          if (isTerminalStatus(latest.status) || latest.claimId !== claimId) {
            outcome = { applied: false, record: latest };
            return;
          }
          const next = buildNext(latest);
          delete next.claimId;
          delete next.claimExpiresAt;
          store.put(next);
          outcome = { applied: true, record: next };
        };

        tx.oncomplete = () => resolve(outcome);
        tx.onerror = () => reject(tx.error ?? new Error('فشل تحديث حالة الحدث'));
        tx.onabort = () => reject(tx.error ?? new Error('تم إلغاء تحديث حالة الحدث'));
      });
    } finally {
      db.close();
    }
  }

  async recoverInterruptedSyncing(
    scope: OutboxScope,
    options?: { maxAttempts?: number; syncingStaleMs?: number; nowMs?: number },
  ): Promise<number> {
    const maxAttempts = options?.maxAttempts ?? MAX_TRANSIENT_ATTEMPTS;
    const syncingStaleMs = options?.syncingStaleMs ?? DEFAULT_SYNCING_STALE_MS;
    const nowMs = options?.nowMs ?? Date.now();
    const db = await openOutboxDb(this.dbName);
    try {
      return await new Promise<number>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const getAllReq = store.index('principal').getAll([scope.companyId, scope.actorId, scope.apiOrigin]);
        let recovered = 0;

        getAllReq.onsuccess = () => {
          const items = getAllReq.result as OutboxRecord[];
          for (const item of items) {
            if (!matchesScope(item, scope)) continue;
            if (!this.isClaimExpired(item, syncingStaleMs, nowMs)) continue;
            const exhausted = item.attempts >= maxAttempts;
            const updated: OutboxRecord = {
              ...item,
              status: exhausted ? 'failed' : 'pending',
              updatedAt: new Date(nowMs).toISOString(),
              lastError: exhausted
                ? 'تجاوز الحدث الحد الأقصى لمحاولات المزامنة بعد انقطاع سابق.'
                : 'تمت استعادة حدث متوقف أثناء المزامنة وسيُعاد إرساله.',
            };
            delete updated.claimId;
            delete updated.claimExpiresAt;
            store.put(updated);
            recovered += 1;
          }
        };

        tx.oncomplete = () => resolve(recovered);
        tx.onerror = () => reject(tx.error ?? new Error('فشلت استعادة السجلات المتوقفة'));
        tx.onabort = () => reject(tx.error ?? new Error('تم إلغاء استعادة السجلات المتوقفة'));
      });
    } finally {
      db.close();
    }
  }

  async list(scope: OutboxScope): Promise<OutboxRecord[]> {
    const db = await openOutboxDb(this.dbName);
    try {
      const items = await runTx<OutboxRecord[]>(db, 'readonly', (store) =>
        store.index('principal').getAll([scope.companyId, scope.actorId, scope.apiOrigin]),
      );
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

  async clearSyncedForOrigin(apiOrigin: string): Promise<number> {
    const db = await openOutboxDb(this.dbName);
    try {
      const items = await runTx<OutboxRecord[]>(db, 'readonly', (store) => store.getAll());
      const toDelete = items
        .filter((i) => i.apiOrigin === apiOrigin && i.status === 'synced')
        .map((i) => i.clientEventId);
      if (toDelete.length === 0) return 0;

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
    options?: {
      shouldContinue?: () => boolean;
      claimTtlMs?: number;
      nowMs?: number;
      requestOptions?: ProtectedRequestOptions;
    },
  ): Promise<SendItemResult> {
    const shouldContinue = options?.shouldContinue;
    if (shouldContinue && !shouldContinue()) {
      return { record: undefined, authFailure: false, cancelled: true };
    }

    if (this.inFlight.has(clientEventId)) {
      return { record: await this.get(clientEventId, scope), authFailure: false };
    }

    const claimId = createClientEventId();
    const claimTtlMs = options?.claimTtlMs ?? DEFAULT_SYNCING_STALE_MS;
    const nowMs = options?.nowMs ?? Date.now();

    this.inFlight.add(clientEventId);
    try {
      const claimResult = await this.claimForSend(
        clientEventId,
        scope,
        claimId,
        claimTtlMs,
        nowMs,
      );
      if (!claimResult.claimed || !claimResult.record || !claimResult.previous) {
        return { record: claimResult.record, retryAtMs: claimResult.retryAtMs, authFailure: false };
      }

      const previous = claimResult.previous;
      const syncingRecord = claimResult.record;

      // Re-check active session generation immediately before dispatching the protected mutation.
      if (shouldContinue && !shouldContinue()) {
        const reverted = await this.finalizeClaimedSend(
          clientEventId,
          scope,
          claimId,
          () => ({ ...previous }),
        );
        return { record: reverted.record, authFailure: false, cancelled: true };
      }

      let response: AttendanceEvent;
      try {
        response = await api.postAttendanceEvent(syncingRecord.payload, options?.requestOptions);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 429) {
          const receivedAt = options?.nowMs ?? Date.now();
          const header = err.retryAfter?.trim();
          const parsed = header && /^\d+$/.test(header) ? receivedAt + Number(header) * 1000 : Date.parse(header ?? '');
          const retryAtMs = Number.isFinite(parsed) ? Math.max(receivedAt, parsed) : receivedAt + DEFAULT_RATE_LIMIT_DELAY_MS;
          const finalized = await this.finalizeClaimedSend(clientEventId, scope, claimId, (latest) => ({
            ...latest,
            status: 'pending',
            attempts: previous.attempts,
            updatedAt: new Date(receivedAt).toISOString(),
            lastError: err.message,
            lastErrorCode: err.code,
            retryAtMs,
          }));
          return { record: finalized.record, retryAtMs, authFailure: false };
        }
        if (isAuthFailureError(err) || isSessionScopeChangedError(err)) {
          const authErr = err as ApiClientError;
          const isScope = isSessionScopeChangedError(authErr);
          const finalized = await this.finalizeClaimedSend(
            clientEventId,
            scope,
            claimId,
            (latest) => ({
              ...latest,
              status: 'pending',
              attempts: previous.attempts,
              updatedAt: new Date().toISOString(),
              lastError: isScope
                ? 'تغير نطاق الجلسة على الخادم؛ تم إيقاف المزامنة دون إرسال الحدث.'
                : 'تتطلب المزامنة إعادة المصادقة أو التحقق من الجلسة الحالية.',
              lastErrorCode: authErr.code,
            }),
          );
          return {
            record: finalized.record,
            authFailure: !isScope,
            scopeChanged: isScope,
          };
        }

        const isConflict = err instanceof ApiClientError && err.status === 409;
        const isRejected =
          err instanceof ApiClientError &&
          (err.status === 400 || (err.status === 403 && err.code !== 'CSRF_INVALID'));
        const rawMessage = err instanceof Error ? err.message : 'فشلت المزامنة';
        const message = isRejected
          ? `تم رفض الحدث نهائياً من الخادم (HTTP ${err.status}): ${rawMessage}`
          : rawMessage;
        const code = err instanceof ApiClientError ? err.code : 'UNKNOWN_ERROR';
        const nextStatus: OutboxItemStatus = isConflict
          ? 'conflict'
          : isRejected
            ? 'rejected'
            : 'failed';

        const finalized = await this.finalizeClaimedSend(
          clientEventId,
          scope,
          claimId,
          (latest) => ({
            ...latest,
            status: nextStatus,
            updatedAt: new Date().toISOString(),
            lastError: message,
            lastErrorCode: code,
          }),
        );
        return { record: finalized.record, authFailure: false };
      }

      let cancelled = false;
      const finalized = await this.finalizeClaimedSend(
        clientEventId,
        scope,
        claimId,
        (latest) => {
          if (shouldContinue && !shouldContinue()) {
            cancelled = true;
            return { ...latest, status: 'pending', attempts: previous.attempts };
          }
          return {
            ...latest,
            status: 'synced',
            updatedAt: new Date().toISOString(),
            serverEventId: response.id,
            serverStatus: response.status,
            receivedAt: response.receivedAt,
            lastError: undefined,
            lastErrorCode: undefined,
          };
        },
      );
      return { record: finalized.record, authFailure: false, cancelled };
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
      requestOptions?: ProtectedRequestOptions;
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
      haltedScopeChanged: false,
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
      const { record: result, authFailure, scopeChanged, cancelled, retryAtMs } = await this.sendItem(
        item.clientEventId,
        api,
        scope,
        {
          shouldContinue,
          claimTtlMs: options?.syncingStaleMs,
          nowMs: options?.nowMs,
          requestOptions: options?.requestOptions,
        },
      );
      if (retryAtMs !== undefined) {
        summary.retryAtMs = retryAtMs;
        break;
      }
      if (cancelled) {
        summary.attempted -= 1;
        summary.cancelled = true;
        break;
      }
      if (scopeChanged) {
        summary.haltedScopeChanged = true;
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
