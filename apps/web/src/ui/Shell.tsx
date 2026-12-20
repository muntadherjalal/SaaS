import { ReactNode } from 'react';
import { BootstrapActor, Role } from '../api/types';
import { Locale, Messages } from './i18n';
import { StatusPill } from './primitives';
import { ThemeMode } from './theme';

export type WorkspaceSection = 'overview' | 'people' | 'organization' | 'attendance' | 'company';
export type EmployeeSection = 'attendance' | 'profile';

const workspaceNavGlyphs: Record<WorkspaceSection, string> = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',
  organization: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4m-6 4v-4h12v4',
  attendance: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
  company: 'M3 21h18M5 21V4h14v17M9 8h1m4 0h1m-6 4h1m4 0h1m-4 9v-5h2v5',
};

export interface ShellProps {
  messages: Messages;
  locale: Locale;
  themeMode: ThemeMode;
  isOnline: boolean;
  sessionActor: BootstrapActor | null;
  companyDisplayName: string | null;
  branchDisplayName: string | null;
  authBusy: boolean;
  workspaceSection: WorkspaceSection;
  employeeSection: EmployeeSection;
  onChangeLocale: (locale: Locale) => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onSelectWorkspaceSection: (section: WorkspaceSection) => void;
  onSelectEmployeeSection: (section: EmployeeSection) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function roleLabel(role: Role, m: Messages): string {
  switch (role) {
    case 'admin':
      return m.roleAdmin;
    case 'accountant':
      return m.roleAccountant;
    case 'employee':
      return m.roleEmployee;
    case 'kiosk':
      return m.roleKiosk;
  }
}

function getWordmarkInitial(companyDisplayName: string | null, fallback: string): string {
  const source = (companyDisplayName ?? fallback).trim();
  const chars = [...source];
  return chars[0] ?? 'د';
}

function PreferenceControls({
  messages,
  locale,
  themeMode,
  onChangeLocale,
  onChangeThemeMode,
}: {
  messages: Messages;
  locale: Locale;
  themeMode: ThemeMode;
  onChangeLocale: (locale: Locale) => void;
  onChangeThemeMode: (mode: ThemeMode) => void;
}) {
  return (
    <>
      <label className="sr-only" htmlFor="dawam-locale-select">
        {messages.localeLabel}
      </label>
      <select
        id="dawam-locale-select"
        aria-label={messages.localeLabel}
        className="dawam-select-compact"
        value={locale}
        onChange={(e) => onChangeLocale(e.target.value as Locale)}
      >
        <option value="ar">{messages.localeAr}</option>
        <option value="en">{messages.localeEn}</option>
      </select>

      <label className="sr-only" htmlFor="dawam-theme-select">
        {messages.themeLabel}
      </label>
      <select
        id="dawam-theme-select"
        aria-label={messages.themeLabel}
        className="dawam-select-compact"
        value={themeMode}
        onChange={(e) => onChangeThemeMode(e.target.value as ThemeMode)}
      >
        <option value="system">{messages.themeSystem}</option>
        <option value="light">{messages.themeLight}</option>
        <option value="dark">{messages.themeDark}</option>
      </select>
    </>
  );
}

export function AppShell({
  messages,
  locale,
  themeMode,
  isOnline,
  sessionActor,
  companyDisplayName,
  branchDisplayName,
  authBusy,
  workspaceSection,
  employeeSection,
  onChangeLocale,
  onChangeThemeMode,
  onSelectWorkspaceSection,
  onSelectEmployeeSection,
  onLogout,
  children,
}: ShellProps) {
  const role = sessionActor?.role ?? null;
  const isWorkspaceRole = role === 'admin' || role === 'accountant';
  const brandTitle = companyDisplayName
    ? `${messages.appWordmark} — ${companyDisplayName}`
    : messages.appWordmark;
  const avatarInitial = getWordmarkInitial(companyDisplayName, messages.appWordmark);

  const ribbon = (
    <div className="demo-ribbon" role="banner">
      <span>
        <strong>{messages.demoRibbonBadge}</strong> — {messages.demoRibbonNotice}
      </span>
      <span>
        {sessionActor
          ? `${messages.authenticatedSessionLabel}: ${sessionActor.id} · ${sessionActor.companyId}`
          : messages.unauthenticatedLabel}
      </span>
    </div>
  );

  const utilityBar = (
    <header className="dawam-utility-bar glass-surface">
      <div className="status-bar">
        <StatusPill variant={isOnline ? 'ok' : 'warn'}>
          {isOnline ? messages.onlineStatus : messages.offlineStatus}
        </StatusPill>
        {sessionActor && (
          <StatusPill variant="ok">
            {`${messages.verifiedSessionPrefix} (${sessionActor.role})`}
          </StatusPill>
        )}
      </div>
      <div className="dawam-utility-controls">
        <PreferenceControls
          messages={messages}
          locale={locale}
          themeMode={themeMode}
          onChangeLocale={onChangeLocale}
          onChangeThemeMode={onChangeThemeMode}
        />
        {sessionActor && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={authBusy}
            onClick={onLogout}
          >
            {authBusy ? messages.logoutBusy : messages.logoutAction}
          </button>
        )}
      </div>
    </header>
  );

  const footer = <footer className="footer-note">{messages.footerNote}</footer>;

  if (isWorkspaceRole && sessionActor) {
    const navItems: Array<{ id: WorkspaceSection; label: string }> = [
      { id: 'overview', label: messages.navOverview },
      { id: 'people', label: messages.navPeople },
      { id: 'organization', label: messages.navOrganization },
      { id: 'attendance', label: messages.navAttendance },
      { id: 'company', label: messages.navCompany },
    ];

    return (
      <>
        {ribbon}
        <div className="dawam-workspace" data-shell="workspace">
          <aside className="dawam-sidebar glass-surface" aria-label={messages.navWorkspaceLabel}>
            <div className="dawam-brand-mark">
              <div className="dawam-brand-avatar" aria-hidden="true">
                {avatarInitial}
              </div>
              <div className="dawam-brand-text">
                <h1>{brandTitle}</h1>
                <p>{`${branchDisplayName ?? messages.defaultBranchFallback} · ${roleLabel(sessionActor.role, messages)}`}</p>
              </div>
            </div>

            <nav aria-label={messages.navWorkspaceLabel}>
              <ul className="dawam-nav-list">
                {navItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="dawam-nav-btn"
                      aria-current={workspaceSection === item.id ? 'page' : undefined}
                      onClick={() => onSelectWorkspaceSection(item.id)}
                    >
                      <svg
                        className="dawam-nav-glyph"
                        aria-hidden="true"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d={workspaceNavGlyphs[item.id]} />
                      </svg>
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="dawam-nav-future" aria-label={messages.navFutureGroupTitle}>
              <p className="dawam-nav-future-title">{messages.navFutureGroupTitle}</p>
              {[
                messages.navFutureLeave,
                messages.navFutureScheduling,
                messages.navFutureRules,
                messages.navFutureReports,
              ].map((label) => (
                <div key={label} className="dawam-future-item" aria-disabled="true">
                  <span>{label}</span>
                  <span>{messages.futureNotAvailableBadge}</span>
                </div>
              ))}
            </div>
          </aside>

          <div className="dawam-main-col">
            {utilityBar}
            {children}
            {footer}
          </div>
        </div>
      </>
    );
  }

  // Focused shell for Employee, Kiosk, and Unauthenticated / Checking / Locked states
  return (
    <>
      {ribbon}
      <div
        className="dawam-focused-shell"
        data-shell={role ?? 'auth'}
      >
        <header className="topbar glass-surface">
          <div className="dawam-brand-mark">
            <div className="dawam-brand-avatar" aria-hidden="true">
              {avatarInitial}
            </div>
            <div className="dawam-brand-text">
              <h1>{brandTitle}</h1>
              <p>
                {sessionActor
                  ? `${branchDisplayName ?? messages.defaultBranchFallback} · ${roleLabel(sessionActor.role, messages)}`
                  : messages.appSubtitleUnauth}
              </p>
              <div className="status-bar">
                <StatusPill variant={isOnline ? 'ok' : 'warn'}>
                  {isOnline ? messages.onlineStatus : messages.offlineStatus}
                </StatusPill>
                {sessionActor && (
                  <StatusPill variant="ok">
                    {`${messages.verifiedSessionPrefix} (${sessionActor.role})`}
                  </StatusPill>
                )}
              </div>
            </div>
          </div>

          <div className="dawam-utility-controls">
            <PreferenceControls
              messages={messages}
              locale={locale}
              themeMode={themeMode}
              onChangeLocale={onChangeLocale}
              onChangeThemeMode={onChangeThemeMode}
            />
            {sessionActor && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={authBusy}
                onClick={onLogout}
              >
                {authBusy ? messages.logoutBusy : messages.logoutAction}
              </button>
            )}
          </div>
        </header>

        {role === 'employee' && sessionActor && (
          <nav
            className="dawam-employee-tabs glass-surface"
            aria-label={messages.navEmployeeLabel}
          >
            <button
              type="button"
              className="dawam-tab-btn"
              aria-current={employeeSection === 'attendance' ? 'page' : undefined}
              onClick={() => onSelectEmployeeSection('attendance')}
            >
              {messages.navAttendance}
            </button>
            <button
              type="button"
              className="dawam-tab-btn"
              aria-current={employeeSection === 'profile' ? 'page' : undefined}
              onClick={() => onSelectEmployeeSection('profile')}
            >
              {messages.navMyProfile}
            </button>
          </nav>
        )}

        {children}
        {footer}
      </div>
    </>
  );
}
