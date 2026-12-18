import { FormEvent, useState } from 'react';

export type LoginErrorKind = 'invalid' | 'locked' | 'network' | 'offline_cold_load' | 'session_expired';

export interface LoginErrorState {
  kind: LoginErrorKind;
  message: string;
}

interface LoginFormProps {
  loading: boolean;
  isOnline: boolean;
  error: LoginErrorState | null;
  notice?: string | null;
  onSubmit: (username: string, password: string) => Promise<void>;
  onRetrySessionCheck?: () => Promise<void>;
}

export function LoginForm({
  loading,
  isOnline,
  error,
  notice,
  onSubmit,
  onRetrySessionCheck,
}: LoginFormProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setValidationError(null);
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setValidationError('يرجى إدخال اسم المستخدم وكلمة المرور.');
      return;
    }
    await onSubmit(trimmedUser, password);
  }

  const displayError = validationError
    ? { kind: 'invalid' as const, message: validationError }
    : error;

  return (
    <section className="card" aria-labelledby="login-title" style={{ maxWidth: '480px', margin: '1rem auto', width: '100%' }}>
      <div className="card-header">
        <h2 id="login-title">تسجيل الدخول إلى دوام</h2>
        <span className={`pill ${isOnline ? 'ok' : 'warn'}`}>
          {isOnline ? 'الشبكة متصلة' : 'غير متصل بالشبكة'}
        </span>
      </div>

      <p className="muted">
        بيئة تجريبية محلية ببيانات اصطناعية فقط. يجب التحقق من الجلسة عبر الخادم قبل عرض أي بيانات محمية أو تسجيل الحضور.
      </p>

      {notice && (
        <div className="alert warn" role="status" aria-live="polite">
          <span>{notice}</span>
        </div>
      )}

      {!isOnline && (
        <div className="alert err" role="alert">
          <div>
            <strong>وضع عدم الاتصال: </strong>
            <span>يتعذر تسجيل الدخول أو بدء جلسة جديدة بدون اتصال بالخادم (فشل مغلق).</span>
          </div>
          {onRetrySessionCheck && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loading}
              onClick={() => void onRetrySessionCheck()}
            >
              إعادة فحص الجلسة
            </button>
          )}
        </div>
      )}

      {displayError && (
        <div
          className={`alert ${displayError.kind === 'locked' ? 'warn' : 'err'}`}
          role="alert"
          data-error-kind={displayError.kind}
        >
          <div>
            <strong>
              {displayError.kind === 'locked'
                ? 'الحساب مقيد مؤقتاً: '
                : displayError.kind === 'network' || displayError.kind === 'offline_cold_load'
                  ? 'تعذر الاتصال بالخادم: '
                  : displayError.kind === 'session_expired'
                    ? 'انتهت الجلسة: '
                    : 'فشل تسجيل الدخول: '}
            </strong>
            <span>{displayError.message}</span>
          </div>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div className="field">
          <label htmlFor="login-username">اسم المستخدم</label>
          <input
            id="login-username"
            name="username"
            type="text"
            dir="ltr"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={loading}
            placeholder="مثال: employee-1"
          />
        </div>

        <div className="field">
          <label htmlFor="login-password">كلمة المرور</label>
          <input
            id="login-password"
            name="password"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
          />
        </div>

        <div className="btn-row">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !isOnline}
            style={{ width: '100%' }}
          >
            {loading ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول'}
          </button>
        </div>
      </form>
    </section>
  );
}
