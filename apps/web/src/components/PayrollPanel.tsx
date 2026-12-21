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

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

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
  const hasValidMonth = YEAR_MONTH_RE.test(month);
  const matchingPreview =
    preview &&
    hasValidMonth &&
    preview.month === month &&
    Boolean(selectedEmployeeId) &&
    preview.employeeId === selectedEmployeeId
      ? preview
      : null;
  const matchedEmployeeName = matchingPreview
    ? employees.find((emp) => emp.id === matchingPreview.employeeId)?.displayName
    : undefined;

  return (
    <section className="card card-full" aria-labelledby="payroll-title">
      <div className="card-header">
        <h2 id="payroll-title">معاينة الرواتب التجريبية (IQD — أرقام اصطناعية)</h2>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={loading || !selectedEmployeeId || !hasValidMonth}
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

      {matchingPreview ? (
        <>
          <p className="muted" data-testid="payroll-preview-scope">
            المعاينة المعروضة لـ:{' '}
            <strong>
              {matchedEmployeeName
                ? `${matchedEmployeeName} (${matchingPreview.employeeId})`
                : matchingPreview.employeeId}
            </strong>{' '}
            · الشهر: <span className="mono">{matchingPreview.month}</span>
          </p>

          <div className="metrics-grid">
            <div className="metric-box">
              <span className="label">السياسة التجريبية</span>
              <span className="value">{matchingPreview.policy === 'monthly' ? 'شهري' : 'بالساعة'}</span>
            </div>
            <div className="metric-box">
              <span className="label">الدقائق المحتسبة (مقترنة ومقبولة)</span>
              <span className="value">{formatMinutesAsHours(matchingPreview.workedMinutes)}</span>
            </div>
            <div className="metric-box">
              <span className="label">المبلغ الأساسي</span>
              <span className="value">{formatIqd(matchingPreview.baseAmount)}</span>
            </div>
            <div className="metric-box">
              <span className="label">التسويات</span>
              <span className="value">{formatIqd(matchingPreview.adjustmentsAmount)}</span>
            </div>
            <div className="metric-box">
              <span className="label">الإجمالي التجريبي</span>
              <span className="value">{formatIqd(matchingPreview.totalAmount)}</span>
            </div>
          </div>

          {matchingPreview.warnings.length > 0 && (
            <div className="alert warn" role="status">
              <ul style={{ margin: 0, paddingInlineStart: '1.2rem' }}>
                {matchingPreview.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="muted">
          {loading ? 'جاري تحميل معاينة الراتب للخيار المحدد...' : 'لم يتم تحميل معاينة الراتب للخيار المحدد بعد.'}
        </p>
      )}
    </section>
  );
}
