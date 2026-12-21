import { FormEvent, useState } from 'react';
import { EmployeeSummary, PayrollPolicy, PayrollPreview, Role, SalaryAdvance } from '../api/types';
import { formatIqd, formatMinutesAsHours } from '../utils/format';

interface PayrollPanelProps {
  role: Role;
  employees: EmployeeSummary[];
  selectedEmployeeId: string;
  month: string;
  preview: PayrollPreview | null;
  advances?: SalaryAdvance[];
  loading: boolean;
  savingAdvance?: boolean;
  onChangeEmployee: (employeeId: string) => void;
  onChangeMonth: (month: string) => void;
  onRefresh: () => Promise<void>;
  onAddAdvance?: (input: { amount: number; note: string | null }) => Promise<boolean>;
}

const YEAR_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function policyLabel(policy: PayrollPolicy): string {
  switch (policy) {
    case 'monthly':
      return 'شهري';
    case 'daily':
      return 'يومي';
    case 'hourly':
      return 'بالساعة';
  }
}

export function PayrollPanel({
  role,
  employees,
  selectedEmployeeId,
  month,
  preview,
  advances = [],
  loading,
  savingAdvance = false,
  onChangeEmployee,
  onChangeMonth,
  onRefresh,
  onAddAdvance,
}: PayrollPanelProps) {
  const canSelectEmployee = role === 'admin' || role === 'accountant';
  const canAddAdvance = canSelectEmployee && Boolean(onAddAdvance);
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

  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceNote, setAdvanceNote] = useState('');
  const [advanceError, setAdvanceError] = useState<string | null>(null);

  const scopedAdvances = advances.filter(
    (item) => item.employeeId === selectedEmployeeId && item.month === month,
  );
  const advancesTotal =
    matchingPreview?.advancesAmount ??
    scopedAdvances.reduce((sum, item) => sum + item.amount, 0);

  async function handleAddAdvance(e: FormEvent) {
    e.preventDefault();
    if (!onAddAdvance || !selectedEmployeeId || !hasValidMonth || savingAdvance) return;
    setAdvanceError(null);
    const trimmedAmount = advanceAmount.trim();
    const parsed = Number(trimmedAmount);
    if (!/^[1-9]\d*$/.test(trimmedAmount) || !Number.isSafeInteger(parsed) || parsed > 1_000_000_000) {
      setAdvanceError('أدخل مبلغ سلفة صحيحاً بالدينار العراقي (عدد صحيح موجب).');
      return;
    }
    const trimmedNote = advanceNote.trim();
    if ([...trimmedNote].length > 200) {
      setAdvanceError('يجب ألا تتجاوز الملاحظة 200 حرف.');
      return;
    }
    const ok = await onAddAdvance({
      amount: parsed,
      note: trimmedNote.length > 0 ? trimmedNote : null,
    });
    if (ok) {
      setAdvanceAmount('');
      setAdvanceNote('');
    }
  }

  return (
    <section className="card card-full" aria-labelledby="payroll-title">
      <div className="card-header">
        <div className="status-bar">
          <h2 id="payroll-title">معاينة الرواتب التجريبية (IQD — أرقام اصطناعية)</h2>
          <span className="pill neutral">معاينة فقط</span>
        </div>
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
            {matchingPreview.timezone ? (
              <>
                {' '}· المنطقة الزمنية: <span className="mono">{matchingPreview.timezone}</span>
              </>
            ) : null}
          </p>

          <div className="metrics-grid">
            <div className="metric-box">
              <span className="label">السياسة التجريبية</span>
              <span className="value">{policyLabel(matchingPreview.policy)}</span>
            </div>
            <div className="metric-box">
              <span className="label">أيام العمل المحتسبة</span>
              <span className="value">{matchingPreview.workedDays ?? 0}</span>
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
              <span className="label">السلف المخصومة</span>
              <span className="value">{formatIqd(advancesTotal)}</span>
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

      {selectedEmployeeId && hasValidMonth && (
        <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-subtle, #d8dde6)', paddingTop: '0.9rem' }}>
          <h3 style={{ margin: '0 0 0.6rem' }}>السلف المسجلة للشهر ({scopedAdvances.length})</h3>

          {canAddAdvance && (
            <form onSubmit={(e) => void handleAddAdvance(e)} className="controls-grid" style={{ marginBottom: '0.75rem' }}>
              <div className="field">
                <label htmlFor="advance-amount">مبلغ السلفة (IQD)</label>
                <input
                  id="advance-amount"
                  type="number"
                  min={1}
                  max={1000000000}
                  step={1}
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  disabled={savingAdvance || loading}
                  placeholder="مثال: 50000"
                />
              </div>
              <div className="field">
                <label htmlFor="advance-note">ملاحظة (اختياري)</label>
                <input
                  id="advance-note"
                  type="text"
                  maxLength={200}
                  value={advanceNote}
                  onChange={(e) => setAdvanceNote(e.target.value)}
                  disabled={savingAdvance || loading}
                  placeholder="مثال: سلفة منتصف الشهر"
                />
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingAdvance || loading || !advanceAmount.trim()}
                >
                  {savingAdvance ? 'جاري التسجيل...' : 'تسجيل سلفة'}
                </button>
              </div>
            </form>
          )}

          {advanceError && (
            <div className="alert err" role="alert">
              <span>{advanceError}</span>
            </div>
          )}

          {scopedAdvances.length === 0 ? (
            <p className="muted">لا توجد سلف مسجلة لهذا الموظف في الشهر المحدد.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>المبلغ</th>
                    <th>الملاحظة</th>
                    <th>بواسطة</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedAdvances.map((adv) => (
                    <tr key={adv.id}>
                      <td>{formatIqd(adv.amount)}</td>
                      <td>{adv.note ?? '—'}</td>
                      <td className="mono">{adv.createdBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
