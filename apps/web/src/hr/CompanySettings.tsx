import { FormEvent, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { Role } from '../api/types';
import { Messages } from '../ui/i18n';
import { AlertBanner, Card, EmptyState, StatusPill } from '../ui/primitives';
import {
  COMMON_TIMEZONES,
  DEFAULT_COMPANY_TIMEZONE,
  DEFAULT_MAX_SHIFT_HOURS,
  HrAccent,
  HrLocale,
  MAX_MAX_SHIFT_HOURS,
  MAX_TEXT_CODE_POINTS,
  MIN_MAX_SHIFT_HOURS,
  TextValidationFailure,
  isValidMaxShiftHours,
  isValidTimeZone,
  validateRequiredText,
} from './types';
import { HrController } from './useHr';

function validationMsg(reason: TextValidationFailure, m: Messages): string {
  switch (reason) {
    case 'required':
      return m.hrValidationRequiredText;
    case 'control_chars':
      return m.hrValidationControlChars;
    case 'max_length':
      return m.hrValidationMaxLength;
  }
}

function accentLabel(accent: HrAccent, m: Messages): string {
  switch (accent) {
    case 'blue':
      return m.companyAccentBlue;
    case 'teal':
      return m.companyAccentTeal;
    case 'purple':
      return m.companyAccentPurple;
    case 'amber':
      return m.companyAccentAmber;
  }
}

export interface CompanySettingsProps {
  messages: Messages;
  role: Role;
  hr: HrController;
  isOnline: boolean;
}

export function CompanySettings({ messages, role, hr, isOnline }: CompanySettingsProps) {
  const canEdit = role === 'admin';
  const locked = !isOnline || hr.connectivityLocked;
  const writeBlocked = locked || hr.hasUnresolvedWrite;

  const [displayName, setDisplayName] = useState('');
  const [preferredLocale, setPreferredLocale] = useState<HrLocale>('ar');
  const [accent, setAccent] = useState<HrAccent>('blue');
  const [timezone, setTimezone] = useState<string>(DEFAULT_COMPANY_TIMEZONE);
  const [maxShiftHours, setMaxShiftHours] = useState<string>(String(DEFAULT_MAX_SHIFT_HOURS));
  const [busy, setBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<ApiClientError | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (locked) return;
    if (!hr.company) {
      void hr.loadCompany();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  useEffect(() => {
    if (!hr.company) return;
    setDisplayName(hr.company.displayName);
    setPreferredLocale(hr.company.preferredLocale);
    setAccent(hr.company.accent);
    setTimezone(hr.company.timezone || DEFAULT_COMPANY_TIMEZONE);
    setMaxShiftHours(String(hr.company.maxShiftHours ?? DEFAULT_MAX_SHIFT_HOURS));
    setFieldError(null);
    setServerError(null);
  }, [hr.company]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || writeBlocked || busy || !hr.company) return;

    setFieldError(null);
    setServerError(null);
    setSavedNotice(null);

    const valid = validateRequiredText(displayName);
    if (!valid.ok) {
      setFieldError(validationMsg(valid.reason, messages));
      return;
    }

    const trimmedTimezone = timezone.trim();
    if (!isValidTimeZone(trimmedTimezone)) {
      setFieldError(messages.companyValidationTimezone);
      return;
    }

    const parsedMaxShift = Number(maxShiftHours);
    if (!/^\d+$/.test(maxShiftHours.trim()) || !isValidMaxShiftHours(parsedMaxShift)) {
      setFieldError(messages.companyValidationMaxShift);
      return;
    }

    setBusy(true);
    try {
      const res = await hr.updateCompany({
        displayName: valid.value,
        preferredLocale,
        accent,
        timezone: trimmedTimezone,
        maxShiftHours: parsedMaxShift,
        version: hr.company.version,
      });
      if (res.ok) {
        setSavedNotice(messages.companySavedNotice);
      } else if (res.error) {
        setServerError(res.error);
      }
    } finally {
      setBusy(false);
    }
  }

  const isVersionConflict =
    serverError?.status === 409 && serverError.code === 'VERSION_CONFLICT';

  return (
    <Card
      title={messages.companyTitle}
      fullWidth
      badge={
        <StatusPill variant={canEdit ? 'accent' : 'neutral'}>
          {canEdit ? messages.hrAdminWriteBadge : messages.hrReadOnlyBadge}
        </StatusPill>
      }
      actions={
        <button
          type="button"
          className="btn btn-secondary"
          disabled={locked || hr.companyLoading}
          onClick={() => void hr.loadCompany()}
        >
          {messages.hrRefreshBtn}
        </button>
      }
    >
      <p className="muted">{messages.companySubtitle}</p>

      {hr.companyError && (
        <AlertBanner variant="err">
          {hr.companyError.status === 403
            ? messages.hrForbiddenBody
            : `${hr.companyError.message} [${hr.companyError.code}]`}
        </AlertBanner>
      )}

      {hr.companyLoading && !hr.company ? (
        <p className="muted" role="status">
          {messages.hrLoading}
        </p>
      ) : !hr.company ? (
        <EmptyState title={messages.hrEmpty} />
      ) : !canEdit ? (
        <dl className="detail-list">
          <div className="detail-item">
            <dt>{messages.companyDisplayNameLabel}</dt>
            <dd>{hr.company.displayName}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.peopleColId}</dt>
            <dd className="mono">{hr.company.id}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.companyPreferredLocaleLabel}</dt>
            <dd>
              {hr.company.preferredLocale === 'ar' ? messages.localeAr : messages.localeEn}
            </dd>
          </div>
          <div className="detail-item">
            <dt>{messages.companyAccentLabel}</dt>
            <dd>{accentLabel(hr.company.accent, messages)}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.companyTimezoneLabel}</dt>
            <dd className="mono">{hr.company.timezone || DEFAULT_COMPANY_TIMEZONE}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.companyMaxShiftHoursLabel}</dt>
            <dd className="tabular-nums">{hr.company.maxShiftHours ?? DEFAULT_MAX_SHIFT_HOURS}</dd>
          </div>
          <div className="detail-item">
            <dt>{messages.hrVersionLabel}</dt>
            <dd className="tabular-nums">v{hr.company.version}</dd>
          </div>
        </dl>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', maxWidth: '560px' }}
        >
          {savedNotice && <AlertBanner variant="ok">{savedNotice}</AlertBanner>}
          {fieldError && <AlertBanner variant="err">{fieldError}</AlertBanner>}
          {serverError && (
            <AlertBanner
              variant={isVersionConflict ? 'warn' : 'err'}
              title={isVersionConflict ? messages.hrVersionConflictTitle : undefined}
              action={
                isVersionConflict ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy || locked}
                    onClick={() => void hr.loadCompany()}
                  >
                    {messages.hrReloadLatestBtn}
                  </button>
                ) : undefined
              }
            >
              {isVersionConflict
                ? messages.hrVersionConflictBody
                : serverError.status === 403
                  ? messages.hrForbiddenBody
                  : `${serverError.message} [${serverError.code}]`}
            </AlertBanner>
          )}

          <div className="field">
            <label htmlFor="hr-company-display-name">{messages.companyDisplayNameLabel}</label>
            <input
              id="hr-company-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={busy || locked}
              maxLength={MAX_TEXT_CODE_POINTS}
            />
          </div>

          <div className="controls-grid">
            <div className="field">
              <label htmlFor="hr-company-locale">{messages.companyPreferredLocaleLabel}</label>
              <select
                id="hr-company-locale"
                value={preferredLocale}
                onChange={(e) => setPreferredLocale(e.target.value as HrLocale)}
                disabled={busy || locked}
              >
                <option value="ar">{messages.localeAr}</option>
                <option value="en">{messages.localeEn}</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="hr-company-accent">{messages.companyAccentLabel}</label>
              <select
                id="hr-company-accent"
                value={accent}
                onChange={(e) => setAccent(e.target.value as HrAccent)}
                disabled={busy || locked}
              >
                <option value="blue">{messages.companyAccentBlue}</option>
                <option value="teal">{messages.companyAccentTeal}</option>
                <option value="purple">{messages.companyAccentPurple}</option>
                <option value="amber">{messages.companyAccentAmber}</option>
              </select>
            </div>
          </div>

          <div className="controls-grid">
            <div className="field">
              <label htmlFor="hr-company-timezone">{messages.companyTimezoneLabel}</label>
              <input
                id="hr-company-timezone"
                type="text"
                list="dawam-common-timezones"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={busy || locked}
                maxLength={64}
              />
              <datalist id="dawam-common-timezones">
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </div>

            <div className="field">
              <label htmlFor="hr-company-max-shift">{messages.companyMaxShiftHoursLabel}</label>
              <input
                id="hr-company-max-shift"
                type="number"
                min={MIN_MAX_SHIFT_HOURS}
                max={MAX_MAX_SHIFT_HOURS}
                step={1}
                value={maxShiftHours}
                onChange={(e) => setMaxShiftHours(e.target.value)}
                disabled={busy || locked}
              />
            </div>
          </div>

          <p className="muted tabular-nums">
            {`${messages.peopleColId}: ${hr.company.id} · ${messages.hrVersionLabel}: v${hr.company.version}`}
          </p>
          <p className="field-hint">{messages.companyPreferencesOnlyHint}</p>
          <p className="field-hint">{messages.companyLogoUnsupportedHint}</p>

          <div className="btn-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || writeBlocked}
            >
              {busy ? messages.hrSavingBtn : messages.hrSaveBtn}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}
