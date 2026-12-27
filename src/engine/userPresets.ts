import specs from '../data/controls.json';
import type { Settings } from '../engine/develop';

export const specDefaults = Object.fromEntries(
  specs.map((s) => [s.path, { defaultValue: s.defaultValue, min: s.min, max: s.max }]),
);

export type UserPreset = { id: string; name: string; settings: Settings };

export function readUserPresets(): UserPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem('luma-user-presets') || '[]');
    return Array.isArray(raw)
      ? raw.filter((x) => x && typeof x.name === 'string' && x.settings)
      : [];
  } catch {
    return [];
  }
}
