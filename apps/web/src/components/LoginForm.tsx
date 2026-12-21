import { FormEvent, useState } from 'react';
import { MESSAGES, Messages } from '../ui/i18n';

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
  messages?: Messages;
  onSubmit: (username: string, password: string) => Promise<void>;
  onRetrySessionCheck?: () => Promise<void>;
}

export function LoginForm({
  loading,
  isOnline,
  error,
  notice,
  messages = MESSAGES.ar,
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
      setValidationError(messages.loginValidationRequired);
      return;
    }
    await onSubmit(trimmedUser, password);
  }

  const displayError = validationError
    ? { kind: 'invalid' as const, message: validationError }
    : error;

  return (
    <div className="dawam-stitch-login">
      <div className="dawam-login-identity">
        <div className="dawam-login-brand">
          <span className="dawam-login-mark" aria-hidden="true">د</span>
          <div>
            <strong>{messages.appWordmark}</strong>
            <span>DAWAM WORKFORCE</span>
          </div>
        </div>
        <h2>{messages.loginBrandHeadline}</h2>
        <p>{messages.loginBrandDescription}</p>
        <div className="dawam-login-environment">
          <strong>{messages.appSubtitleUnauth}</strong>
        </div>
      </div>
      <section
        className="card dawam-login-card"
        aria-labelledby="login-title"
      >
        <div className="card-header">
          <h2 id="login-title">{messages.loginTitle}</h2>
        </div>

        <p className="muted">{messages.loginIntro}</p>

        {notice && (
          <div className="alert warn" role="status" aria-live="polite">
            <span>{notice}</span>
          </div>
        )}

        {!isOnline && (
          <div className="alert err" role="alert">
            <div className="alert-body">
              <strong>{messages.loginOfflinePrefix} </strong>
              <span>{messages.loginOfflineBody}</span>
            </div>
            {onRetrySessionCheck && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={() => void onRetrySessionCheck()}
              >
                {messages.loginRetryCheckBtn}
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
            <div className="alert-body">
              <strong>
                {displayError.kind === 'locked'
                  ? `${messages.loginErrLockedPrefix} `
                  : displayError.kind === 'network' || displayError.kind === 'offline_cold_load'
                    ? `${messages.loginErrNetworkPrefix} `
                    : displayError.kind === 'session_expired'
                      ? `${messages.loginErrSessionExpiredPrefix} `
                      : `${messages.loginErrInvalidPrefix} `}
              </strong>
              <span>{displayError.message}</span>
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="dawam-login-form">
          <div className="field">
            <label htmlFor="login-username">{messages.loginUsernameLabel}</label>
            <input
              id="login-username"
              name="username"
              type="text"
              dir="ltr"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={loading}
              placeholder={messages.loginUsernamePlaceholder}
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">{messages.loginPasswordLabel}</label>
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
            >
              {loading ? messages.loginSubmitBusy : messages.loginSubmitBtn}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
