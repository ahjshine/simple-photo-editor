import { useEditorStore as store } from '../store/useEditorStore';
import type { Settings } from './develop';

export const sections = {
  tone: ['Tone curve', 'Light', 'HDR rendition', 'Negative', 'Presets'],
  color: [
    'Profiles',
    'White balance',
    'Color mixer',
    'Color grading',
    'Point color',
    'B&W mixer',
    'Calibration',
    'Channel mixer',
  ],
  detail: ['Sharpening', 'Noise reduction', 'Effects', 'Vignette', 'Grain', 'Focus blur'],
  optics: ['Geometry', 'Lens corrections', 'Defringe'],
  mask: ['Masks'],
  repair: ['Retouch'],
  versions: ['Versions'],
};
export type Panel = keyof typeof sections;

const prefixes: Record<Panel, string[]> = {
  tone: ['light', 'hdr', 'curve', 'negative'],
  color: [
    'wb',
    'color',
    'grading',
    'profile',
    'mixer',
    'point_colors',
    'bw_mix',
    'channel_mixer',
    'treatment',
    'calibration',
  ],
  detail: ['effects', 'vignette', 'grain', 'detail', 'lens_blur'],
  optics: ['geometry', 'optics'],
  mask: ['masks'],
  repair: ['spots', 'red_eye'],
  versions: [],
};

export function belongs(tool: Panel, key: string) {
  return prefixes[tool].includes(key.split('.')[0]);
}

export function change(patch: Settings, label?: string) {
  const state = store.getState(),
    develop = { ...state.editState.develop, ...patch };
  for (const k of Object.keys(develop)) if (develop[k] === undefined) delete develop[k];
  const next = { ...state.editState, develop };
  if (label) state.commitState(next, label);
  else store.setState({ editState: next });
}
