import { ReactNode, useEffect, useId, useRef } from 'react';

export type PillVariant = 'ok' | 'warn' | 'err' | 'neutral' | 'accent';

const PILL_GLYPHS: Record<PillVariant, string> = {
  ok: '●',
  warn: '▲',
  err: '■',
  neutral: '○',
  accent: '◆',
};

export function StatusPill({
  variant = 'neutral',
  children,
  className = '',
}: {
  variant?: PillVariant;
  children: ReactNode;
  className?: string;
}) {
  const variantClass =
    variant === 'ok'
      ? 'ok'
      : variant === 'warn'
        ? 'warn'
        : variant === 'err'
          ? 'err'
          : variant === 'accent'
            ? 'accent'
            : '';
  return (
    <span className={`pill ${variantClass} ${className}`.trim()}>
      <span className="status-glyph" aria-hidden="true">
        {PILL_GLYPHS[variant]}
      </span>
      <span>{children}</span>
    </span>
  );
}

export function Card({
  title,
  titleId,
  badge,
  actions,
  fullWidth = false,
  glass = false,
  children,
  ariaLabel,
}: {
  title?: ReactNode;
  titleId?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  fullWidth?: boolean;
  glass?: boolean;
  children: ReactNode;
  ariaLabel?: string;
}) {
  const autoId = useId();
  const headingId = title ? (titleId ?? autoId) : undefined;
  return (
    <section
      className={`card ${fullWidth ? 'card-full' : ''} ${glass ? 'glass-surface' : ''}`.trim()}
      aria-labelledby={headingId}
      aria-label={!headingId ? ariaLabel : undefined}
    >
      {(title || badge || actions) && (
        <div className="card-header">
          {title && <h2 id={headingId}>{title}</h2>}
          {(badge || actions) && (
            <div className="status-bar">
              {badge}
              {actions}
            </div>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export type AlertVariant = 'err' | 'warn' | 'ok';

export function AlertBanner({
  variant,
  title,
  children,
  action,
  role,
  dataErrorKind,
}: {
  variant: AlertVariant;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
  dataErrorKind?: string;
}) {
  const resolvedRole = role ?? (variant === 'err' ? 'alert' : 'status');
  const glyph = variant === 'err' ? '■' : variant === 'warn' ? '▲' : '●';
  return (
    <div
      className={`alert ${variant}`}
      role={resolvedRole}
      aria-live={resolvedRole === 'status' ? 'polite' : undefined}
      data-error-kind={dataErrorKind}
    >
      <div className="alert-body">
        <span className="status-glyph" aria-hidden="true">
          {glyph}
        </span>{' '}
        {title && <strong>{title} </strong>}
        <span>{children}</span>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <p className="empty-state-title">{title}</p>
      {description && <p className="muted">{description}</p>}
      {action && <div className="btn-row">{action}</div>}
    </div>
  );
}

export interface ModalProps {
  open: boolean;
  title: string;
  closeLabel: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ open, title, closeLabel, busy = false, onClose, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  busyRef.current = busy;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialogEl = dialogRef.current;
    if (dialogEl) {
      const focusables = dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        dialogEl.focus();
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (!busyRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="dawam-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="dawam-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="dawam-modal-header">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onClose}
            aria-label={closeLabel}
          >
            {closeLabel}
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
