import { EmployeeSummary, PayrollPreview, Role } from '../api/types';
import { formatIqd, formatMinutesAsHours } from '../utils/format';

interface PayrollPanelProps {
  role: Role;
  employees: EmployeeSummary[];
  selectedEmployeeId: string;
  month: string;
  preview: PayrollPreview | null;
  loading: boolean;
  onChangeEmployee: (employeeId: string) => void;
  onChangeMonth: (month: string) => void;
  onRefresh: () => Promise<void>;
}

export function PayrollPanel({
  role,
  employees,
  selectedEmployeeId,
  month,
  preview,
  loading,
  onChangeEmployee,
  onChangeMonth,
  onRefresh,
}: PayrollPanelProps) {
  const canSelectEmployee = role === 'admin' || role === 'accountant';

  return (
    <section className="card card-full" aria-labelledby="payroll-title">
      <div className="card-header">
        <h2 id="payroll-title">معاينة الرواتب التجريبية (IQD — أرقام اصطناعية)</h2>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading}
          onClick={() => void onRefresh()}
        >
          {loading ? 'جاري التحميل...' : 'تحديث المعاينة'}
        </button>
      </div>

      <div className="controls-grid">
        {canSelectEmployee && (
          <div className="field">
            <label htmlFor="payroll-employee">الموظف</label>
            <select
              id="payroll-employee"
              value={selectedEmployeeId}
              onChange={(e) => onChangeEmployee(e.target.value)}
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.displayName} ({emp.id})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="field">
          <label htmlFor="payroll-month">الشهر</label>
          <input
            id="payroll-month"
            type="month"
            value={month}
            onChange={(e) => onChangeMonth(e.target.value)}
          />
        </div>
      </div>

      {preview ? (
        <>
          <div className="metrics-grid">
            <div className="metric-box">
              <span className="label">السياسة التجريبية</span>
              <span className="value">{preview.policy === 'monthly' ? 'شهري' : 'بالساعة'}</span>
            </div>
            <div className="metric-box">
              <span className="label">الدقائق المحتسبة (مقترنة ومقبولة)</span>
              <span className="value">{formatMinutesAsHours(preview.workedMinutes)}</span>
            </div>
            <div className="metric-box">
              <span className="label">المبلغ الأساسي</span>
              <span className="value">{formatIqd(preview.baseAmount)}</span>
            </div>
            <div className="metric-box">
              <span className="label">التسويات</span>
              <span className="value">{formatIqd(preview.adjustmentsAmount)}</span>
            </div>
            <div className="metric-box">
              <span className="label">الإجمالي التجريبي</span>
              <span className="value">{formatIqd(preview.totalAmount)}</span>
            </div>
          </div>

          {preview.warnings.length > 0 && (
            <div className="alert warn" role="status">
              <ul style={{ margin: 0, paddingInlineStart: '1.2rem' }}>
                {preview.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="muted">لم يتم تحميل معاينة الراتب بعد.</p>
      )}
    </section>
  );
}
