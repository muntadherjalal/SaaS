import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api/client';
import { FixtureDawamApi } from '../api/fixtureClient';
import { DawamApi } from '../api/types';
import { IndexedDbOutbox } from './indexedDbOutbox';

function uniqueDbName(label: string): string {
  return `test_outbox_${label}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

describe('IndexedDbOutbox', () => {
  it('persists queued events across reload and keeps clientEventId stable on retry', async () => {
    const dbName = uniqueDbName('persist');
    const outbox1 = new IndexedDbOutbox(dbName);

    const record = await outbox1.enqueue('employee-1', {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    // Simulate reload with a fresh instance pointing at the same IndexedDB database.
    const outbox2 = new IndexedDbOutbox(dbName);
    const itemsAfterReload = await outbox2.list();
    expect(itemsAfterReload).toHaveLength(1);
    expect(itemsAfterReload[0].clientEventId).toBe(record.clientEventId);
    expect(itemsAfterReload[0].status).toBe('pending');

    // First send fails with network error.
    const failingApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockRejectedValueOnce(
        new ApiClientError('offline', { status: 0, code: 'NETWORK_ERROR', isNetworkError: true }),
      ),
    };

    const failedResult = await outbox2.sendItem(record.clientEventId, failingApi);
    expect(failedResult?.status).toBe('failed');
    expect(failedResult?.attempts).toBe(1);

    // Retry succeeds using the exact same clientEventId.
    const workingApi = new FixtureDawamApi();
    const postSpy = vi.spyOn(workingApi, 'postAttendanceEvent');
    const summary = await outbox2.flushPending(workingApi, { includeFailed: true });

    expect(summary.synced).toBe(1);
    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][1].clientEventId).toBe(record.clientEventId);

    // Flushing again does not duplicate sends for already-synced items.
    const secondSummary = await outbox2.flushPending(workingApi, { includeFailed: true });
    expect(secondSummary.attempted).toBe(0);
    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it('records 409 conflicts explicitly without retrying', async () => {
    const dbName = uniqueDbName('conflict');
    const outbox = new IndexedDbOutbox(dbName);
    const record = await outbox.enqueue('employee-1', {
      employeeId: 'employee-1',
      kind: 'IN',
      occurredAt: '2026-12-18T07:00:00.000Z',
      source: 'PHONE',
      verification: 'DEMO_QR',
    });

    const conflictApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: vi.fn().mockRejectedValue(
        new ApiClientError('Payload mismatch', { status: 409, code: 'CLIENT_EVENT_CONFLICT' }),
      ),
    };

    const result = await outbox.sendItem(record.clientEventId, conflictApi);
    expect(result?.status).toBe('conflict');
    expect(result?.lastErrorCode).toBe('CLIENT_EVENT_CONFLICT');

    const flushAgain = await outbox.flushPending(conflictApi, { includeFailed: true });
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
    const record = await outbox.enqueue('employee-1', originalInput);

    const postMock = vi.fn().mockRejectedValue(
      new ApiClientError('PHONE requires DEMO_QR verification', {
        status: 400,
        code: 'INVALID_VERIFICATION_PAIRING',
      }),
    );
    const badRequestApi: DawamApi = {
      kind: 'api',
      health: vi.fn(),
      bootstrap: vi.fn(),
      listAttendance: vi.fn(),
      payrollPreview: vi.fn(),
      postAttendanceEvent: postMock,
    };

    const result = await outbox.sendItem(record.clientEventId, badRequestApi);
    expect(result?.status).toBe('rejected');
    expect(result?.clientEventId).toBe(record.clientEventId);
    expect(result?.payload).toEqual({ ...originalInput, clientEventId: record.clientEventId });
    expect(result?.lastErrorCode).toBe('INVALID_VERIFICATION_PAIRING');
    expect(result?.lastError).toMatch(/تم رفض الحدث نهائياً من الخادم \(HTTP 400\)/);
    expect(postMock).toHaveBeenCalledTimes(1);

    // Neither flushPending(includeFailed: true) nor direct sendItem retries a rejected record.
    const flushSummary = await outbox.flushPending(badRequestApi, { includeFailed: true });
    expect(flushSummary.attempted).toBe(0);
    expect(flushSummary.rejected).toBe(0);

    const secondSend = await outbox.sendItem(record.clientEventId, badRequestApi);
    expect(secondSend?.status).toBe('rejected');
    expect(postMock).toHaveBeenCalledTimes(1);

    // Record remains preserved in IndexedDB (no silent deletion or mutation).
    const stored = await outbox.get(record.clientEventId);
    expect(stored?.status).toBe('rejected');
    expect(stored?.payload).toEqual({ ...originalInput, clientEventId: record.clientEventId });
  });
});
