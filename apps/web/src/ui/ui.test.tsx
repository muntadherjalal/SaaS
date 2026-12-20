import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { PENDING_LOGOUT_STORAGE_KEY } from '../App';
import { FixtureDawamApi } from '../api/fixtureClient';
import App from '../App';
import { IndexedDbOutbox } from '../outbox/indexedDbOutbox';
import {
  LOCALE_STORAGE_KEY,
  applyDocumentLocale,
  getMessages,
  readStoredLocaleOverride,
  resolveEffectiveLocale,
  writeStoredLocaleOverride,
} from './i18n';
import { Modal, StatusPill } from './primitives';
import {
  THEME_STORAGE_KEY,
  applyDocumentTheme,
  readStoredThemeMode,
  resolveTheme,
  writeStoredThemeMode,
} from './theme';

function freshOutbox(name: string) {
  return new IndexedDbOutbox(`ui_v4_test_${name}_${Date.now()}_${Math.random().toString(16).slice(2)}`);
}

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Modal
      </button>
      <Modal open={open} title="Confirm Action" closeLabel="Close" onClose={() => setOpen(false)}>
        <input aria-label="Sample input" />
        <button type="button" onClick={() => setOpen(false)}>
          Confirm
        </button>
      </Modal>
    </div>
  );
}

describe('V4-002a UI Theme, Locale, Primitives, and Role Shells', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.accent;
  });

  it('uses isolated V4 storage keys and defaults to system theme and Arabic locale without polluting localStorage', () => {
    expect(PENDING_LOGOUT_STORAGE_KEY).toBe('dawam_v4_pending_logout');
    expect(THEME_STORAGE_KEY).toBe('dawam_v4_theme');
    expect(LOCALE_STORAGE_KEY).toBe('dawam_v4_locale');
    expect(readStoredThemeMode()).toBe('system');
    expect(readStoredLocaleOverride()).toBeNull();
    expect(resolveTheme('system', 'dark')).toBe('dark');
    expect(resolveTheme('light', 'dark')).toBe('light');
    expect(localStorage.length).toBe(0);
  });

  it('applies user locale override precedence over company preferred locale and updates document lang/dir', () => {
    expect(resolveEffectiveLocale(null, 'en')).toBe('en');
    expect(resolveEffectiveLocale('ar', 'en')).toBe('ar');
    expect(resolveEffectiveLocale(null, null)).toBe('ar');

    applyDocumentLocale('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');

    applyDocumentLocale('ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('stores only validated enum values for theme and locale and applies approved accent tokens', () => {
    writeStoredThemeMode('dark');
    writeStoredLocaleOverride('en');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');

    applyDocumentTheme('dark', 'teal');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.accent).toBe('teal');

    // Non-enum values are ignored
    localStorage.setItem(THEME_STORAGE_KEY, 'neon-hack');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');
    expect(readStoredThemeMode()).toBe('system');
    expect(readStoredLocaleOverride()).toBeNull();
  });

  it('renders non-color-only StatusPill with glyph and accessible text', () => {
    render(<StatusPill variant="warn">Pending Review</StatusPill>);
    expect(screen.getByText('Pending Review')).toBeInTheDocument();
    expect(screen.getByText('▲')).toHaveAttribute('aria-hidden', 'true');
  });

  it('traps focus inside Modal, closes on Escape, and restores focus to trigger button', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Open Modal' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Confirm Action' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Close button is first focusable inside dialog
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    await user.tab();
    expect(screen.getByLabelText('Sample input')).toHaveFocus();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus();

    // Wraps around back to first focusable inside dialog
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('renders Workspace shell for admin/accountant, Employee shell for employee, and Kiosk shell for kiosk without persona switching', async () => {
    const adminApi = new FixtureDawamApi('admin');
    const { unmount } = render(<App injectedApi={adminApi} injectedOutbox={freshOutbox('shell-admin')} />);
    expect(await screen.findByRole('navigation', { name: getMessages('ar').navWorkspaceLabel })).toBeInTheDocument();
    expect(document.querySelector('[data-shell="workspace"]')).not.toBeNull();
    // Explicit future-module not-available notices shown
    expect(screen.getAllByText(getMessages('ar').futureNotAvailableBadge).length).toBeGreaterThanOrEqual(1);
    unmount();

    const empApi = new FixtureDawamApi('employee-1');
    const { unmount: unmountEmp } = render(
      <App injectedApi={empApi} injectedOutbox={freshOutbox('shell-emp')} />,
    );
    expect(await screen.findByRole('navigation', { name: getMessages('ar').navEmployeeLabel })).toBeInTheDocument();
    expect(document.querySelector('[data-shell="employee"]')).not.toBeNull();
    unmountEmp();

    const kioskApi = new FixtureDawamApi('kiosk');
    render(<App injectedApi={kioskApi} injectedOutbox={freshOutbox('shell-kiosk')} />);
    expect(await screen.findByText(/نطاق الكشك التجريبي/)).toBeInTheDocument();
    expect(document.querySelector('[data-shell="kiosk"]')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: getMessages('ar').navWorkspaceLabel })).not.toBeInTheDocument();
  });

  it('allows switching language (AR/EN) and theme (System/Light/Dark) in shell utility controls', async () => {
    const user = userEvent.setup();
    const api = new FixtureDawamApi('admin');
    render(<App injectedApi={api} injectedOutbox={freshOutbox('locale-theme-switch')} />);

    await screen.findByRole('navigation', { name: getMessages('ar').navWorkspaceLabel });

    const localeSelect = screen.getByLabelText(getMessages('ar').localeLabel);
    await user.selectOptions(localeSelect, 'en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

    const themeSelect = screen.getByLabelText(getMessages('en').themeLabel);
    await user.selectOptions(themeSelect, 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('rejects mismatched bootstrap actor tuple (e.g. role change without actor ID change) and never publishes stale data', async () => {
    const api = new FixtureDawamApi('employee-1');
    vi.spyOn(api, 'bootstrap').mockResolvedValueOnce({
      actor: { id: 'employee-1', role: 'admin', companyId: 'company-1' }, // role mismatch!
      branch: { id: 'branch-1', name: 'الفرع المسرب بدور خاطئ' },
      employees: [{ id: 'employee-1', displayName: 'موظف ١', companyId: 'company-1', branchId: 'branch-1' }],
    });

    render(<App injectedApi={api} injectedOutbox={freshOutbox('tuple-mismatch')} />);

    expect(await screen.findByText(/تم اكتشاف تغير نطاق الجلسة/)).toBeInTheDocument();
    expect(screen.queryByText(/الفرع المسرب بدور خاطئ/)).not.toBeInTheDocument();
  });
});
