import { OutboxRecord } from '../outbox/indexedDbOutbox';
import { formatUtcDateTime } from '../utils/format';

interface OutboxPanelProps {
  items: OutboxRecord[];
  syncing: boolean;
  onFlushPending: () => Promise<void>;
  onRetryItem: (clientEventId: string) => Promise<void>;
  onClearSynced: () => Promise<void>;
}

const STATUS_LABEL: Record<OutboxRecord['status'], string> = {
  pending: 'قيد الانتظار',
  syncing: 'جاري الإرسال',
  synced: 'متزامن',
  conflict: 'تعارض (409)',
  rejected: 'مرفوض نهائياً',
  failed: 'فشل الإرسال',
};

export function OutboxPanel({
  items,
  syncing,
  onFlushPending,
  onRetryItem,
  onClearSynced,
}: OutboxPanelProps) {
  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'failed').length;
  const canFlush = pendingCount > 0 || items.some((item) => item.status === 'syncing');
  const syncedCount = items.filter((i) => i.status === 'synced').length;

  return (
    <section className="card" aria-labelledby="outbox-title">
      <div className="card-header">
        <h2 id="outbox-title">صندوق المزامنة المحلي (IndexedDB)</h2>
        <div className="status-bar">
          <span className={`pill ${pendingCount > 0 ? 'warn' : 'ok'}`}>
            معلق / يحتاج إعادة: {pendingCount}
          </span>
          <span className="pill">الإجمالي: {items.length}</span>
        </div>
      </div>

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={syncing || !canFlush}
          onClick={() => void onFlushPending()}
        >
          {syncing ? 'جاري المزامنة...' : 'مزامنة المعلق الآن'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={syncing || syncedCount === 0}
          onClick={() => void onClearSynced()}
        >
          تنظيف المتزامن ({syncedCount})
        </button>
      </div>

      {items.length === 0 ? (
        <p className="muted">لا توجد أحداث في صندوق الصادر المحلي حالياً.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الموظف</th>
                <th>الحركة</th>
                <th>الحالة المحلية</th>
                <th>حالة الخادم</th>
                <th>معرف العميل الثابت</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.clientEventId}>
                  <td>{item.payload.employeeId}</td>
                  <td>
                    <strong>{item.payload.kind}</strong> · {item.payload.source}
                    <div className="muted">{formatUtcDateTime(item.payload.occurredAt)}</div>
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        item.status === 'synced'
                          ? 'ok'
                          : item.status === 'conflict' || item.status === 'rejected' || item.status === 'failed'
                            ? 'err'
                            : 'warn'
                      }`}
                    >
                      {STATUS_LABEL[item.status]}
                    </span>
                    {item.lastError && <div className="muted">{item.lastError}</div>}
                  </td>
                  <td>
                    {item.serverStatus ? (
                      <span className={`pill ${item.serverStatus === 'REVIEW' ? 'warn' : 'ok'}`}>
                        {item.serverStatus}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="mono">{item.clientEventId.slice(0, 12)}</td>
                  <td>
                    {(item.status === 'failed' || item.status === 'pending') && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={syncing}
                        onClick={() => void onRetryItem(item.clientEventId)}
                      >
                        إعادة المحاولة
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
