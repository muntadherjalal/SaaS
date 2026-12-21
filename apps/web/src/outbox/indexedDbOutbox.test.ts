import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { FixtureDawamApi } from '../api/fixtureClient';
import { DawamApi } from '../api/types';
import {
  DEFAULT_V4_OUTBOX_DB_NAME,
  IndexedDbOutbox,
  OutboxScope,
} from './indexedDbOutbox';

function uniqueDbName(label: string): string {
  return `test_outbox_v4_${label}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

const SCOPE_EMP1: OutboxScope = {
  companyId: 'company-1',
  actorId: 'employee-1',
  apiOrigin: 'http://127.0.0.1:5175',
};

const SCOPE_EMP2: OutboxScope = {
  companyId: 'company-1',
  actorId: 'employee-2',
  apiOrigin: 'http://127.0.0.1:5175',
};

const SCOPE_OTHER_COMPANY: OutboxScope = {
  companyId: 'company-2',
  actorId: 'employee-1',
  apiOrigin: 'http://127.0.0.1:5175',
};

describe('IndexedDbOutbox (V4 Principal-Scoped)', () => {
  it('uses a new versioned V4 IndexedDB namespace distinct from V1 and V2', () => {
    expect(DEFAULT_V4_OUTBOX_DB_NAME).toBe('dawam_outbox_v4');
    expect(DEFAULT_V4_OUTBOX_DB_NAME).not.toBe('dawam_demo_outbox_v1');
    expect(DEFAULT_V4_OUTBOX_DB_NAME).not.toBe('dawam_outbox_v2');
  });

  it('persists queued events across reload and keeps clientEventId stable on retry', async () => {
    const dbName = uniqueDbName('persist');
    const outbox1 = new IndexedDbOutbox(dbName);

    const record = await outbox1.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const outbox2 = new IndexedDbOutbox(dbName);
    const itemsAfterReload = await outbox2.list(SCOPE_EMP1);
    expect(itemsAfterReload).toHaveLength(1);
    expect(itemsAfterReload[0].clientEventId).toBe(record.clientEventId);
    expect(itemsAfterReload[0].status).toBe('pending');

    const failingApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockRejectedValueOnce(
        new ApiClientError('offline', { status: 0, code: 'NETWORK_ERROR', isNetworkError: true }),
      ),
    };

    const failedResult = await outbox2.sendItem(record.clientEventId, failingApi, SCOPE_EMP1);
    expect(failedResult.authFailure).toBe(false);
    expect(failedResult.record?.status).toBe('failed');
    expect(failedResult.record?.attempts).toBe(1);

    const workingApi = new FixtureDawamApi('employee-1');
    const postSpy = vi.spyOn(workingApi, 'postAttendanceEvent');
    const summary = await outbox2.flushPending(workingApi, SCOPE_EMP1, { includeFailed: true });

    expect(summary.synced).toBe(1);
    expect(summary.haltedAuth).toBe(false);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0].clientEventId).toBe(record.clientEventId);

    const secondSummary = await outbox2.flushPending(workingApi, SCOPE_EMP1, { includeFailed: true });
    expect(secondSummary.attempted).toBe(0);
    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it('isolates outbox records by companyId, actorId, and apiOrigin', async () => {
    const dbName = uniqueDbName('scope-isolation');
    const outbox = new IndexedDbOutbox(dbName);

    const rec1 = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    await outbox.enqueue(SCOPE_EMP2, {
      employeeId: 'employee-2',
      kind: 'IN',
      occurredAt: '2026-12-18T07:05:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    expect(await outbox.list(SCOPE_EMP1)).toHaveLength(1);
    expect(await outbox.list(SCOPE_EMP2)).toHaveLength(1);
    expect(await outbox.list(SCOPE_OTHER_COMPANY)).toHaveLength(0);

    // Flushing as employee-2 must NEVER send employee-1's record.
    const apiEmp2 = new FixtureDawamApi('employee-2');
    const postSpy = vi.spyOn(apiEmp2, 'postAttendanceEvent');
    const summary = await outbox.flushPending(apiEmp2, SCOPE_EMP2);
    expect(summary.synced).toBe(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0].employeeId).toBe('employee-2');

    // Employee-1's record remains untouched and pending.
    const emp1Items = await outbox.list(SCOPE_EMP1);
    expect(emp1Items).toHaveLength(1);
    expect(emp1Items[0].clientEventId).toBe(rec1.clientEventId);
    expect(emp1Items[0].status).toBe('pending');
  });

  it('halts replay on 401 or 403 CSRF_INVALID without marking records rejected', async () => {
    const dbName = uniqueDbName('halt-auth');
    const outbox = new IndexedDbOutbox(dbName);

    const rec1 = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });
    const rec2 = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'OUT',
      occurredAt: '2026-12-18T15:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const postMock = vi.fn().mockRejectedValue(
      new ApiClientError('CSRF invalid', { status: 403, code: 'CSRF_INVALID' }),
    );
    const csrfFailApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: postMock,
    };

    const summary = await outbox.flushPending(csrfFailApi, SCOPE_EMP1);
    expect(summary.haltedAuth).toBe(true);
    expect(postMock).toHaveBeenCalledTimes(1);

    const stored1 = await outbox.get(rec1.clientEventId, SCOPE_EMP1);
    const stored2 = await outbox.get(rec2.clientEventId, SCOPE_EMP1);
    expect(stored1?.status).toBe('pending');
    expect(stored2?.status).toBe('pending');
  });

  it('bounds transient retries in flushPending', async () => {
    const dbName = uniqueDbName('bounded-retry');
    const outbox = new IndexedDbOutbox(dbName);

    const rec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const postMock = vi.fn().mockRejectedValue(
      new ApiClientError('Server unavailable', { status: 503, code: 'SERVICE_UNAVAILABLE' }),
    );
    const flakyApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: postMock,
    };

    await outbox.flushPending(flakyApi, SCOPE_EMP1, { includeFailed: true, maxAttempts: 2 });
    await outbox.flushPending(flakyApi, SCOPE_EMP1, { includeFailed: true, maxAttempts: 2 });
    const third = await outbox.flushPending(flakyApi, SCOPE_EMP1, { includeFailed: true, maxAttempts: 2 });

    expect(postMock).toHaveBeenCalledTimes(2);
    expect(third.attempted).toBe(0);
    const stored = await outbox.get(rec.clientEventId, SCOPE_EMP1);
    expect(stored?.status).toBe('failed');
    expect(stored?.attempts).toBe(2);
  });

  it('records 409 conflicts explicitly without retrying', async () => {
    const dbName = uniqueDbName('conflict');
    const outbox = new IndexedDbOutbox(dbName);
    const record = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const conflictApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockRejectedValue(
        new ApiClientError('Payload mismatch', { status: 409, code: 'CLIENT_EVENT_CONFLICT' }),
      ),
    };

    const result = await outbox.sendItem(record.clientEventId, conflictApi, SCOPE_EMP1);
    expect(result.record?.status).toBe('conflict');
    expect(result.record?.lastErrorCode).toBe('CLIENT_EVENT_CONFLICT');

    const flushAgain = await outbox.flushPending(conflictApi, SCOPE_EMP1, { includeFailed: true });
    expect(flushAgain.attempted).toBe(0);
  });

  it('classifies HTTP 400 as terminal rejection, preserves immutable payload/id with Arabic error, and does not retry', async () => {
    const dbName = uniqueDbName('rejected-400');
    const outbox = new IndexedDbOutbox(dbName);
    const originalInput = {
      employeeId: 'employee-1',
      kind: 'IN' as const,
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE' as const,
      verification: 'DEMO_PIN' as const,
    };
    const record = await outbox.enqueue(SCOPE_EMP1, originalInput);

    const postMock = vi.fn().mockRejectedValue(
      new ApiClientError('PHONE requires DEMO_QR verification', {
        status: 400,
        code: 'INVALID_VERIFICATION_PAIRING',
      }),
    );
    const badRequestApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: postMock,
    };

    const result = await outbox.sendItem(record.clientEventId, badRequestApi, SCOPE_EMP1);
    expect(result.record?.status).toBe('rejected');
    expect(result.record?.clientEventId).toBe(record.clientEventId);
    expect(result.record?.payload).toEqual({ ...originalInput, clientEventId: record.clientEventId });
    expect(result.record?.lastErrorCode).toBe('INVALID_VERIFICATION_PAIRING');
    expect(result.record?.lastError).toMatch(/تم رفض الحدث نهائياً من الخادم \(HTTP 400\)/);
    expect(postMock).toHaveBeenCalledTimes(1);

    const flushSummary = await outbox.flushPending(badRequestApi, SCOPE_EMP1, { includeFailed: true });
    expect(flushSummary.attempted).toBe(0);
    expect(flushSummary.rejected).toBe(0);

    const secondSend = await outbox.sendItem(record.clientEventId, badRequestApi, SCOPE_EMP1);
    expect(secondSend.record?.status).toBe('rejected');
    expect(postMock).toHaveBeenCalledTimes(1);

    const stored = await outbox.get(record.clientEventId, SCOPE_EMP1);
    expect(stored?.status).toBe('rejected');
    expect(stored?.payload).toEqual({ ...originalInput, clientEventId: record.clientEventId });
  });

  it('recovers stale interrupted syncing records without interfering with fresh syncing in another tab', async () => {
    const dbName = uniqueDbName('stale-syncing');
    const outbox = new IndexedDbOutbox(dbName);
    const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);

    const staleRecord = await outbox.enqueue(SCOPE_EMP1, {
      clientEventId: 'stale-cid-1',
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });
    await outbox.put({
      ...staleRecord,
      status: 'syncing',
      attempts: 1,
      updatedAt: new Date(nowMs - 120_000).toISOString(),
    });

    const freshTabRecord = await outbox.enqueue(SCOPE_EMP1, {
      clientEventId: 'fresh-tab-cid-2',
      employeeId: 'employee-1',
      kind: 'OUT',
      occurredAt: '2026-12-18T08:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });
    await outbox.put({
      ...freshTabRecord,
      status: 'syncing',
      attempts: 1,
      updatedAt: new Date(nowMs - 2_000).toISOString(),
    });

    const workingApi = new FixtureDawamApi('employee-1');
    const postSpy = vi.spyOn(workingApi, 'postAttendanceEvent');

    const summary = await outbox.flushPending(workingApi, SCOPE_EMP1, {
      syncingStaleMs: 60_000,
      nowMs,
    });

    // Stale record was recovered and synced with its immutable clientEventId.
    expect(summary.synced).toBe(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0].clientEventId).toBe('stale-cid-1');

    // Fresh syncing record (active in another tab) was NOT touched or double-sent.
    const freshAfter = await outbox.get('fresh-tab-cid-2', SCOPE_EMP1);
    expect(freshAfter?.status).toBe('syncing');
  });

  it('cancels sendItem before dispatching postAttendanceEvent when shouldContinue becomes false after IndexedDB writes', async () => {
    const dbName = uniqueDbName('cancel-before-dispatch');
    const outbox = new IndexedDbOutbox(dbName);
    const rec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const api = new FixtureDawamApi('employee-1');
    const postSpy = vi.spyOn(api, 'postAttendanceEvent');

    let checks = 0;
    const res = await outbox.sendItem(rec.clientEventId, api, SCOPE_EMP1, {
      // Allow initial check, then return false right after atomic claim before postAttendanceEvent
      shouldContinue: () => {
        checks += 1;
        return checks < 2;
      },
    });

    expect(res.cancelled).toBe(true);
    expect(postSpy).not.toHaveBeenCalled();

    const stored = await outbox.get(rec.clientEventId, SCOPE_EMP1);
    expect(stored?.status).toBe('pending');
    expect(stored?.attempts).toBe(0);
  });

  it('prevents stale sendItem finalization from overwriting a newer terminal state written by another tab', async () => {
    const dbName = uniqueDbName('guarded-finalize');
    const outboxTabA = new IndexedDbOutbox(dbName);
    const outboxTabB = new IndexedDbOutbox(dbName);
    const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);

    const rec = await outboxTabA.enqueue(SCOPE_EMP1, {
      clientEventId: 'race-cid-1',
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    // Tab A starts sending and blocks in postAttendanceEvent
    let rejectTabA!: (err: Error) => void;
    const slowFailingApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectTabA = reject;
          }),
      ),
    };

    const tabAPromise = outboxTabA.sendItem(rec.clientEventId, slowFailingApi, SCOPE_EMP1, {
      claimTtlMs: 1000,
      nowMs,
    });

    // Wait until Tab A has atomically claimed the record as syncing
    await vi.waitFor(async () => {
      const current = await outboxTabB.get(rec.clientEventId, SCOPE_EMP1);
      expect(current?.status).toBe('syncing');
      expect(current?.claimId).toBeTruthy();
    });

    // While Tab A's claim is still active (nowMs + 500 < claimExpiresAt), Tab B must NOT interfere
    const workingApi = new FixtureDawamApi('employee-1');
    const tabBSpy = vi.spyOn(workingApi, 'postAttendanceEvent');
    const premature = await outboxTabB.sendItem(rec.clientEventId, workingApi, SCOPE_EMP1, {
      claimTtlMs: 1000,
      nowMs: nowMs + 500,
    });
    expect(premature.record?.status).toBe('syncing');
    expect(tabBSpy).not.toHaveBeenCalled();

    // After Tab A's claim expires (nowMs + 2000), Tab B reclaims and finalizes as synced
    const tabBResult = await outboxTabB.sendItem(rec.clientEventId, workingApi, SCOPE_EMP1, {
      claimTtlMs: 1000,
      nowMs: nowMs + 2000,
    });
    expect(tabBResult.record?.status).toBe('synced');
    expect(tabBSpy).toHaveBeenCalledTimes(1);

    // Now Tab A's stale request fails with 500 -> guarded finalization MUST NOT overwrite 'synced'!
    rejectTabA(new ApiClientError('Late 500', { status: 500, code: 'INTERNAL_ERROR' }));
    const tabAResult = await tabAPromise;
    expect(tabAResult.record?.status).toBe('synced');

    const finalStored = await outboxTabB.get(rec.clientEventId, SCOPE_EMP1);
    expect(finalStored?.status).toBe('synced');
    expect(finalStored?.claimId).toBeUndefined();
  });

  it('F01 (r2-A1): halts replay and preserves pending status on 409 SESSION_SCOPE_CHANGED instead of marking terminal conflict', async () => {
    const dbName = uniqueDbName('scope-changed-409');
    const outbox = new IndexedDbOutbox(dbName);
    const rec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-20T08:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const scopeChangedApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockRejectedValue(
        new ApiClientError('Session scope changed', { status: 409, code: 'SESSION_SCOPE_CHANGED' }),
      ),
    };

    const summary = await outbox.flushPending(scopeChangedApi, SCOPE_EMP1);
    expect(summary.haltedScopeChanged).toBe(true);
    expect(summary.conflicts).toBe(0);

    const stored = await outbox.get(rec.clientEventId, SCOPE_EMP1);
    expect(stored?.status).toBe('pending');
    expect(stored?.attempts).toBe(0);
  });

  it('QA #13: classifies non-CSRF HTTP 403 as terminal rejection without transient retries', async () => {
    const dbName = uniqueDbName('rejected-403-non-csrf');
    const outbox = new IndexedDbOutbox(dbName);
    const rec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-2',
      kind: 'IN',
      occurredAt: '2026-12-20T08:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const postMock = vi.fn().mockRejectedValue(
      new ApiClientError('Forbidden for actor', { status: 403, code: 'FORBIDDEN' }),
    );
    const forbiddenApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      login: vi.fn(),
      me: vi.fn(),
      logout: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: postMock,
    };

    const first = await outbox.sendItem(rec.clientEventId, forbiddenApi, SCOPE_EMP1);
    expect(first.authFailure).toBe(false);
    expect(first.record?.status).toBe('rejected');
    expect(first.record?.lastErrorCode).toBe('FORBIDDEN');
    expect(first.record?.lastError).toMatch(/تم رفض الحدث نهائياً من الخادم \(HTTP 403\)/);
    expect(postMock).toHaveBeenCalledTimes(1);

    const flushSummary = await outbox.flushPending(forbiddenApi, SCOPE_EMP1, { includeFailed: true });
    expect(flushSummary.attempted).toBe(0);
    expect(flushSummary.failed).toBe(0);
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('QA #13: clearSyncedForOrigin removes only synced rows for the matching origin and preserves pending/other origins', async () => {
    const dbName = uniqueDbName('clear-synced-origin');
    const outbox = new IndexedDbOutbox(dbName);

    const syncedRec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-20T08:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });
    const pendingRec = await outbox.enqueue(SCOPE_EMP1, {
      employeeId: 'employee-1',
      kind: 'OUT',
      occurredAt: '2026-12-20T16:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });
    const otherOriginScope: OutboxScope = {
      ...SCOPE_EMP1,
      apiOrigin: 'http://127.0.0.1:5199',
    };
    const otherOriginSynced = await outbox.enqueue(otherOriginScope, {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-20T09:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const api = new FixtureDawamApi('employee-1');
    await outbox.sendItem(syncedRec.clientEventId, api, SCOPE_EMP1);
    await outbox.sendItem(otherOriginSynced.clientEventId, api, otherOriginScope);

    const removed = await outbox.clearSyncedForOrigin(SCOPE_EMP1.apiOrigin);
    expect(removed).toBe(1);

    expect(await outbox.get(syncedRec.clientEventId, SCOPE_EMP1)).toBeUndefined();
    expect((await outbox.get(pendingRec.clientEventId, SCOPE_EMP1))?.status).toBe('pending');
    expect((await outbox.get(otherOriginSynced.clientEventId, otherOriginScope))?.status).toBe('synced');
  });
});

describe('outbox replay after interruptions', () => {
  const punch = { employeeId: 'employee-1', kind: 'IN', occurredAt: '2026-12-18T07:00:00.000Z', source: 'PHONE', verification: 'DEMO_QR' } as const;
  it('stops at 429 and keeps a scoped cooldown and unchanged retry budget across tabs', async () => {
    const name = uniqueDbName('rate-limit');
    const outbox = new IndexedDbOutbox(name);
    const api = new FixtureDawamApi('employee-1');
    const post = vi.spyOn(api, 'postAttendanceEvent').mockRejectedValueOnce(new ApiClientError('Slow down', {
      status: 429, code: 'RATE_LIMIT', retryAfter: '5',
    }));
    const first = await outbox.enqueue(SCOPE_EMP1, punch);
    const second = await outbox.enqueue(SCOPE_EMP1, { ...punch, kind: 'OUT' });
    const now = Date.now();
    expect((await outbox.flushPending(api, SCOPE_EMP1, { nowMs: now })).retryAtMs).toBe(now + 5000);
    expect(post).toHaveBeenCalledTimes(1);
    const peer = new IndexedDbOutbox(name);
    expect((await peer.sendItem(second.clientEventId, api, SCOPE_EMP1, { nowMs: now + 4000 })).retryAtMs).toBe(now + 5000);
    expect((await peer.list(SCOPE_EMP1)).map((item) => item.attempts)).toEqual([0, 0]);
    expect((await peer.flushPending(api, SCOPE_EMP1, { nowMs: now + 5000 })).synced).toBe(2);
    expect(post.mock.calls.slice(1).map(([event]) => event.clientEventId).sort()).toEqual([first.clientEventId, second.clientEventId].sort());
  });

  it('retains a pending replay ID when a successful response arrives after invalidation', async () => {
    const outbox = new IndexedDbOutbox(uniqueDbName('late-success'));
    const record = await outbox.enqueue(SCOPE_EMP1, punch);
    const api = new FixtureDawamApi('employee-1');
    const send = api.postAttendanceEvent.bind(api);
    let active = true;
    vi.spyOn(api, 'postAttendanceEvent').mockImplementationOnce(async (event) => {
      const accepted = await send(event);
      active = false;
      await outbox.clearSynced(SCOPE_EMP1);
      return accepted;
    });
    expect((await outbox.sendItem(record.clientEventId, api, SCOPE_EMP1, { shouldContinue: () => active })).cancelled).toBe(true);
    expect(await outbox.get(record.clientEventId, SCOPE_EMP1)).toMatchObject({ status: 'pending', attempts: 0 });
    expect(await outbox.list(SCOPE_EMP2)).toEqual([]);
    expect((await outbox.flushPending(api, SCOPE_EMP1)).synced).toBe(1);
  });
});
