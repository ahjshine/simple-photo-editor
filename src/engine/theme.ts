export type ThemeMode = 'light' | 'dark';
export type ThemePreference = ThemeMode | 'system';

export const THEME_STORAGE_KEY = 'theme';
export const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#F2F3F7',
  dark: '#000000',
};

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function parseStoredTheme(raw: unknown): ThemeMode | null {
  return raw === 'light' || raw === 'dark' ? raw : null;
}

export function resolveEffectiveTheme(stored: ThemeMode | null, prefersDark: boolean): ThemeMode {
  return stored ?? (prefersDark ? 'dark' : 'light');
}

export function getStoredTheme(storage?: ThemeStorage | null): ThemeMode | null {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!target) return null;
  try {
    return parseStoredTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function setStoredTheme(mode: ThemeMode | null, storage?: ThemeStorage | null): void {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!target) return;
  try {
    if (mode === null) target.removeItem(THEME_STORAGE_KEY);
    else target.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(mode: ThemeMode, explicitOverride: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (explicitOverride) {
    root.dataset.theme = mode;
  } else {
    delete root.dataset.theme;
  }
  root.style.colorScheme = mode;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = THEME_COLORS[mode];
  }
}

export function initTheme(): ThemeMode {
  const stored = getStoredTheme();
  const mode = resolveEffectiveTheme(stored, systemPrefersDark());
  applyTheme(mode, stored !== null);
  return mode;
}

export function getCurrentTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = parseStoredTheme(document.documentElement.dataset.theme);
    if (attr) return attr;
  }
  return resolveEffectiveTheme(getStoredTheme(), systemPrefersDark());
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = getCurrentTheme() === 'dark' ? 'light' : 'dark';
  setStoredTheme(next);
  applyTheme(next, true);
  return next;
}

export function subscribeSystemTheme(onChange: (mode: ThemeMode) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (event: MediaQueryListEvent) => {
    if (getStoredTheme() !== null) return;
    const mode: ThemeMode = event.matches ? 'dark' : 'light';
    applyTheme(mode, false);
    onChange(mode);
  };
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
