import assert from 'node:assert/strict';
import test from 'node:test';
import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  getStoredTheme,
  parseStoredTheme,
  resolveEffectiveTheme,
  setStoredTheme,
  type ThemeStorage,
} from '../src/engine/theme.ts';

function memoryStorage(initial: Record<string, string> = {}): ThemeStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

test('theme tokens match light and design.dark theme-color values', () => {
  assert.equal(THEME_COLORS.light, '#F2F3F7');
  assert.equal(THEME_COLORS.dark, '#0B0B0F');
  assert.equal(THEME_STORAGE_KEY, 'theme');
});

test('parseStoredTheme accepts only light or dark', () => {
  assert.equal(parseStoredTheme('dark'), 'dark');
  assert.equal(parseStoredTheme('light'), 'light');
  assert.equal(parseStoredTheme('system'), null);
  assert.equal(parseStoredTheme(''), null);
  assert.equal(parseStoredTheme(null), null);
  assert.equal(parseStoredTheme(42), null);
});

test('resolveEffectiveTheme lets manual override win over prefers-color-scheme', () => {
  assert.equal(resolveEffectiveTheme(null, false), 'light');
  assert.equal(resolveEffectiveTheme(null, true), 'dark');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
});

test('getStoredTheme and setStoredTheme round-trip and tolerate storage errors', () => {
  const store = memoryStorage();
  assert.equal(getStoredTheme(store), null);

  setStoredTheme('dark', store);
  assert.equal(getStoredTheme(store), 'dark');

  setStoredTheme('light', store);
  assert.equal(getStoredTheme(store), 'light');

  setStoredTheme(null, store);
  assert.equal(getStoredTheme(store), null);

  store.setItem(THEME_STORAGE_KEY, 'neon-purple');
  assert.equal(getStoredTheme(store), null);

  const throwing: ThemeStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(getStoredTheme(throwing), null);
  assert.doesNotThrow(() => setStoredTheme('dark', throwing));
  assert.doesNotThrow(() => setStoredTheme(null, throwing));
});
