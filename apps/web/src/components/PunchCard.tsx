import { useEffect, useState } from 'react';
import {
  AttendanceKind,
  AttendanceSource,
  AttendanceVerification,
  EmployeeSummary,
  expectedVerificationForSource,
  isCompatibleVerification,
} from '../api/types';

export interface PunchSubmission {
  employeeId: string;
  kind: AttendanceKind;
  source: AttendanceSource;
  verification: AttendanceVerification;
}

interface PunchCardProps {
  mode: 'employee' | 'kiosk';
  employees: EmployeeSummary[];
  fixedEmployeeId?: string;
  busy?: boolean;
  onSubmitPunch: (submission: PunchSubmission) => Promise<void>;
}

export function PunchCard({
  mode,
  employees,
  fixedEmployeeId,
  busy = false,
  onSubmitPunch,
}: PunchCardProps) {
  const source: AttendanceSource = mode === 'kiosk' ? 'KIOSK' : 'PHONE';
  const requiredVerification = expectedVerificationForSource(source);
  const defaultDemoCode = requiredVerification === 'DEMO_PIN' ? '0000' : 'DEMO-QR';

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    fixedEmployeeId ?? employees[0]?.id ?? '',
  );
  const [verification, setVerification] = useState<AttendanceVerification>(requiredVerification);
  const [demoCode, setDemoCode] = useState<string>(defaultDemoCode);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setVerification(requiredVerification);
    setDemoCode(defaultDemoCode);
    setFormError(null);
  }, [requiredVerification, defaultDemoCode, fixedEmployeeId]);

  const effectiveEmployeeId =
    mode === 'employee'
      ? (fixedEmployeeId ?? employees[0]?.id ?? '')
      : employees.some((e) => e.id === selectedEmployeeId)
        ? selectedEmployeeId
        : (employees[0]?.id ?? '');

  async function handlePunch(kind: AttendanceKind) {
    setFormError(null);
    if (!effectiveEmployeeId.trim()) {
      setFormError('لا يوجد موظف محدد لتسجيل الحضور.');
      return;
    }
    if (!demoCode.trim()) {
      setFormError('يرجى إدخال رمز تجريبي غير فارغ (للعرض التجريبي فقط).');
      return;
    }
    if (!isCompatibleVerification(source, verification)) {
      setFormError('طريقة التحقق غير متوافقة مع مصدر التسجيل.');
      return;
    }
    await onSubmitPunch({
      employeeId: effectiveEmployeeId,
      kind,
      source,
      verification,
    });
  }

  return (
    <section className="card" aria-labelledby="punch-card-title">
      <div className="card-header">
        <h2 id="punch-card-title">
          {mode === 'kiosk' ? 'كشك الفرع — تسجيل حضور اصطناعي' : 'تسجيل الحضور والانصراف (هاتف تجريبي)'}
        </h2>
        <span className="pill warn">DEMO — تحقق تجريبي فقط</span>
      </div>

      <p className="muted">
        التسجيل يُحفظ أولاً في صندوق الصادر المحلي (<span className="mono">IndexedDB</span>) ثم يُرسل للخادم عند توفر الاتصال.
        لا يتم جمع موقع جغرافي أو بصمة حيوية.
      </p>

      {mode === 'kiosk' ? (
        <div className="field">
          <label htmlFor="kiosk-employee-select">الموظف التجريبي في الفرع</label>
          <select
            id="kiosk-employee-select"
            value={effectiveEmployeeId}
            onChange={(e) => setSelectedEmployeeId(e.target.value)}
            disabled={busy || employees.length === 0}
          >
            {employees.length === 0 ? (
              <option value="">لا يوجد موظفون متاحون في هذا الفرع</option>
            ) : (
              employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.displayName} ({emp.id})
                </option>
              ))
            )}
          </select>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="employee-id-display">الموظف الحالي</label>
          <input
            id="employee-id-display"
            type="text"
            readOnly
            value={
              employees.find((e) => e.id === effectiveEmployeeId)?.displayName ??
              effectiveEmployeeId
            }
          />
        </div>
      )}

      <div className="controls-grid">
        <div className="field">
          <label htmlFor="verification-method">طريقة التحقق التجريبية (DEMO)</label>
          <select
            id="verification-method"
            value={verification}
            onChange={(e) => setVerification(e.target.value as AttendanceVerification)}
            disabled={busy}
          >
            {source === 'KIOSK' ? (
              <option value="DEMO_PIN">رمز PIN تجريبي (DEMO_PIN)</option>
            ) : (
              <option value="DEMO_QR">رمز QR تجريبي (DEMO_QR)</option>
            )}
          </select>
        </div>

        <div className="field">
          <label htmlFor="demo-code-input">
            {verification === 'DEMO_PIN' ? 'رمز PIN تجريبي (مثال: 0000)' : 'نص QR تجريبي (مثال: DEMO-QR)'}
          </label>
          <input
            id="demo-code-input"
            type="text"
            value={demoCode}
            onChange={(e) => setDemoCode(e.target.value)}
            disabled={busy}
            autoComplete="off"
          />
        </div>
      </div>

      {formError && (
        <div className="alert err" role="alert">
          <span>{formError}</span>
        </div>
      )}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !effectiveEmployeeId}
          onClick={() => handlePunch('IN')}
        >
          تسجيل دخول (IN)
        </button>
        <button
          type="button"
          className="btn btn-accent"
          disabled={busy || !effectiveEmployeeId}
          onClick={() => handlePunch('OUT')}
        >
          تسجيل خروج (OUT)
        </button>
      </div>
    </section>
  );
}
