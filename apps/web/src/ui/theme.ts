export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type AccentPreset = 'blue' | 'teal' | 'purple' | 'amber';

export const THEME_STORAGE_KEY = 'dawam_v4_theme';
export const DEFAULT_THEME_MODE: ThemeMode = 'system';
export const DEFAULT_ACCENT_PRESET = null;

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'] as const;
export const ACCENT_PRESETS: readonly AccentPreset[] = ['blue', 'teal', 'purple', 'amber'] as const;

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

export function isAccentPreset(value: unknown): value is AccentPreset {
  return typeof value === 'string' && (ACCENT_PRESETS as readonly string[]).includes(value);
}

export function readStoredThemeMode(): ThemeMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (isThemeMode(raw)) {
        return raw;
      }
    }
  } catch {
    // Ignore storage read failures; fall back to system default.
  }
  return DEFAULT_THEME_MODE;
}

export function writeStoredThemeMode(mode: ThemeMode): boolean {
  if (!isThemeMode(mode)) return false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
      return true;
    }
  } catch {
    // Ignore storage write failures cleanly.
  }
  return false;
}

export function detectSystemTheme(): ResolvedTheme {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Fallback to light when matchMedia is unavailable.
  }
  return 'light';
}

export function resolveTheme(mode: ThemeMode, systemTheme: ResolvedTheme): ResolvedTheme {
  return mode === 'system' ? systemTheme : mode;
}

export function applyDocumentTheme(resolved: ResolvedTheme, accent: AccentPreset | null): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.dataset.theme = resolved;
  if (isAccentPreset(accent)) {
    document.documentElement.dataset.accent = accent;
  } else {
    delete document.documentElement.dataset.accent;
  }
}
