import { useState } from 'react';
import { AttendanceEvent, EmployeeSummary, Role } from '../api/types';
import { formatDateTimeInZone } from '../utils/format';

interface AttendanceTableProps {
  role: Role;
  events: AttendanceEvent[];
  employees: EmployeeSummary[];
  timezone?: string;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function AttendanceTable({
  role,
  events,
  employees,
  timezone = 'Asia/Baghdad',
  loading,
  onRefresh,
}: AttendanceTableProps) {
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = events.filter((ev) => {
    if (employeeFilter !== 'all' && ev.employeeId !== employeeFilter) return false;
    if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
    return true;
  });

  const reviewCount = events.filter((ev) => ev.status === 'REVIEW').length;

  return (
    <section className="card card-full" aria-labelledby="attendance-log-title">
      <div className="card-header">
        <h2 id="attendance-log-title">
          {role === 'admin' || role === 'accountant'
            ? 'سجل الحضور على الخادم (نطاق الشركة التجريبية)'
            : 'سجل حضوري المسجل على الخادم'}
        </h2>
        <div className="status-bar">
          {reviewCount > 0 && <span className="pill warn">يتطلب مراجعة (REVIEW): {reviewCount}</span>}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading}
            onClick={() => void onRefresh()}
          >
            {loading ? 'جاري التحديث...' : 'تحديث السجل'}
          </button>
        </div>
      </div>

      {(role === 'admin' || role === 'accountant') && (
        <div className="controls-grid">
          <div className="field">
            <label htmlFor="filter-employee">تصفية حسب الموظف</label>
            <select
              id="filter-employee"
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
            >
              <option value="all">كل الموظفين</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.displayName} ({emp.id})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-status">تصفية حسب الحالة</label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">كل الحالات</option>
              <option value="ACCEPTED">مقبول أولياً (ACCEPTED)</option>
              <option value="REVIEW">يتطلب مراجعة (REVIEW)</option>
            </select>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="muted">لا توجد أحداث حضور مطابقة ضمن النطاق الحالي.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الموظف</th>
                <th>النوع</th>
                <th>وقت الحدث ({timezone})</th>
                <th>المصدر والتحقق</th>
                <th>الحالة</th>
                <th>معرف العميل</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ev) => (
                <tr key={ev.id}>
                  <td>{ev.employeeId}</td>
                  <td>
                    <strong>{ev.kind}</strong>
                  </td>
                  <td>{formatDateTimeInZone(ev.occurredAt, timezone)}</td>
                  <td>
                    {ev.source} · {ev.verification}
                  </td>
                  <td>
                    <span className={`pill ${ev.status === 'REVIEW' ? 'warn' : 'ok'}`}>
                      {ev.status}
                    </span>
                  </td>
                  <td className="mono">{ev.clientEventId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
