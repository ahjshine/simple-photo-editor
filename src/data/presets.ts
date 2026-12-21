import { completePreset } from './interpretations';

import type { Preset, Tier2Demo } from '../types/editor';

export const ALL_TIER1_PRESETS: Preset[] = [];
export const TIER2_DEMOS: Tier2Demo[] = [];
const presetMap = new Map<string, Preset>();
let loading: Promise<void> | undefined;
export function loadCatalogue() {
  return (loading ??= import('./presets.json')
    .then(({ default: data }) => {
      const raw = data as { tier1: Preset[]; tier2: Tier2Demo[] };
      const presets = raw.tier1.map(completePreset);
      ALL_TIER1_PRESETS.push(...presets);
      TIER2_DEMOS.push(...raw.tier2);
      for (const p of presets) presetMap.set(p.id, p);
    })
    .catch((e) => {
      loading = undefined;
      throw e;
    }));
}
export function getPresetById(id: string | null | undefined): Preset | null {
  if (!id) return null;
  return presetMap.get(id) ?? null;
}

export function formatViews(views: number): string {
  if (views >= 1_000_000) {
    return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M plays`;
  }
  if (views >= 1_000) {
    return `${Math.round(views / 1_000)}k plays`;
  }
  return `${views} plays`;
}

export function formatPresetValues(preset: Preset): Array<{ label: string; value: string }> {
  if (!preset.values) return [];
  const order: Array<[keyof NonNullable<Preset['values']>, string, boolean]> = [
    ['exposure', 'Exposure', true],
    ['contrast', 'Contrast', false],
    ['highlights', 'Highlights', false],
    ['shadows', 'Shadows', false],
    ['whites', 'Whites', false],
    ['blacks', 'Blacks', false],
    ['temp', 'Temp', false],
    ['tint', 'Tint', false],
    ['vibrance', 'Vibrance', false],
    ['saturation', 'Saturation', false],
    ['texture', 'Texture', false],
    ['clarity', 'Clarity', false],
    ['dehaze', 'Dehaze', false],
    ['grain', 'Grain', false],
    ['vignette', 'Vignette', false],
  ];

  const out: Array<{ label: string; value: string }> = [];
  for (const [key, label, isEv] of order) {
    const val = preset.values[key];
    if (val === undefined) continue;
    if (isEv) {
      out.push({ label, value: `${val >= 0 ? '+' : ''}${val.toFixed(2)}` });
    } else if (key === 'grain') {
      out.push({ label, value: `${Math.round(val)}` });
    } else {
      out.push({ label, value: `${val > 0 ? '+' : ''}${Math.round(val)}` });
    }
  }
  return out;
}
