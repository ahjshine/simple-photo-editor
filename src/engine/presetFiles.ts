import { expand, type Settings } from './develop';
import specs from '../data/controls.json';
import type { EditState } from '../types/editor';
export function flatten(obj: Settings, prefix = ''): Settings {
  const result: Settings = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!/^\w+$/.test(k) || k in Object.prototype) throw Error('Invalid key');
    if (v && typeof v === 'object' && !Array.isArray(v))
      Object.assign(result, flatten(v as Settings, prefix + k + '.'));
    else if (v !== null) result[prefix + k] = v;
  }
  return result;
}
export function saveFile(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function saveDevelopPreset(state: EditState) {
  const json = {
    format: 'lightcraft.preset',
    version: 1,
    presets: [
      { name: 'Photo settings', id: 'photo-settings', group: 'User', settings: expand(state.develop) },
    ],
  };
  saveFile(new Blob([JSON.stringify(json, null, 2)]), 'photo-settings.lcpreset');
}
const fields: Record<string, string> = {
  Exposure2012: 'light.exposure',
  Contrast2012: 'light.contrast',
  Shadows2012: 'light.shadows',
  Highlights2012: 'light.highlights',
  Whites2012: 'light.whites',
  Blacks2012: 'light.blacks',
  Temperature: 'wb.temp',
  Tint: 'wb.tint',
  Saturation: 'color.saturation',
  Vibrance: 'color.vibrance',
  Dehaze: 'effects.dehaze',
  Clarity2012: 'effects.clarity',
  Texture: 'effects.texture',
  GrainAmount: 'grain.amount',
  GrainSize: 'grain.size',
  GrainFrequency: 'grain.roughness',
  Sharpness: 'detail.sharpen_amount',
  LuminanceSmoothing: 'detail.nr_luminance',
  ColorNoiseReduction: 'detail.nr_color',
  PostCropVignetteAmount: 'vignette.amount',
  PerspectiveVertical: 'geometry.vertical',
  PerspectiveHorizontal: 'geometry.horizontal',
};
for (const b of ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'])
  for (const k of ['Hue', 'Saturation', 'Luminance'])
    fields[k + 'Adjustment' + b] = 'mixer.' + b.toLowerCase() + '.' + k.toLowerCase().slice(0, 3);
export function fromXmp(text: string) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const settings: Settings = {};
  for (const el of Array.from(xml.getElementsByTagName('*'))) {
    for (const node of [el, ...Array.from(el.attributes)]) {
      const key = fields[node.localName];
      const spec = specs.find((s) => s.path === key);
      if (!spec || !node.textContent?.trim() || !Number.isFinite(Number(node.textContent))) continue;
      settings[key] = Math.max(spec.min, Math.min(spec.max, Number(node.textContent)));
    }
  }
  if (!Object.keys(settings).length) throw Error('Unsupported XMP');
  if ('wb.temp' in settings || 'wb.tint' in settings) settings['wb.mode'] = 'custom';
  return settings;
}

import { DEFAULT_ADJUST } from '../types/editor';
import { getPresetById } from '../data/presets';
import { profiles } from '../data/looks.json';
const choices: Record<string, string[]> = {
  'profile.id': Object.keys(profiles),
  treatment: ['color', 'bw'],
  'wb.mode': [
    'asShot',
    'auto',
    'daylight',
    'cloudy',
    'shade',
    'tungsten',
    'fluorescent',
    'flash',
    'custom',
  ],
  'vignette.style': ['highlightPriority', 'colorPriority', 'paintOverlay'],
  'lens_blur.shape': ['auto', 'round', 'wide', 'tall'],
};
const flags =
  'profile.camera_local_tone negative.enabled negative.advanced lens_blur.enabled hdr.enabled detail.nr_outliers optics.remove_ca optics.lens_profile geometry.constrain_crop'.split(
    ' ',
  );
function invalid(): never {
  throw Error('Invalid settings');
}
function record(x: unknown): x is Settings {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
function within(x: unknown, min: number, max: number): x is number {
  return typeof x === 'number' && x >= min && x <= max;
}
export function checked(d: Settings) {
  if (!record(d)) invalid();
  for (const [key, v] of Object.entries(d)) {
    const spec = specs.find((s) => s.path === key);
    if (spec) {
      if (!within(v, spec.min, spec.max)) invalid();
      continue;
    }
    if (Object.hasOwn(choices, key)) {
      if (typeof v !== 'string' || !choices[key].includes(v)) invalid();
      continue;
    }
    if (flags.includes(key)) {
      if (typeof v !== 'boolean') invalid();
      continue;
    }
    if (key === 'process' && Number.isInteger(v) && within(v, 1, 19)) continue;
    if (!Array.isArray(v) || v.length > 2048 || !v.every(record)) invalid();
    if (/^curve\.(master|red|green|blue)$/.test(key)) {
      if (
        v.length < 2 ||
        v[0].x !== 0 ||
        v[v.length - 1].x !== 1 ||
        v.some(
          (p, i) => !within(p.x, 0, 1) || !within(p.y, 0, 1) || (i > 0 && p.x <= Number(v[i - 1].x)),
        )
      )
        invalid();
    } else if (key === 'masks') {
      if (
        v.some(
          (m) =>
            typeof m.name !== 'string' ||
            !Number.isInteger(m.id) ||
            !record(m.adjust) ||
            !Object.values(m.adjust).every(Number.isFinite) ||
            !Array.isArray(m.components) ||
            !m.components.length ||
            !m.components.every(
              (c: unknown) => record(c) && record(c.shape) && typeof c.shape.kind === 'string',
            ),
        )
      )
        invalid();
    } else if (key === 'point_colors') {
      if (
        v.length > 8 ||
        v.some((p) => !Object.values(p).every(Number.isFinite) || !Number.isFinite(p.hue))
      )
        invalid();
    } else if (key === 'spots') {
      if (v.some((p) => typeof p.mode !== 'string' || !Array.isArray(p.points) || !p.points.length))
        invalid();
    } else if (key === 'red_eye') {
      if (v.some((p) => !record(p.center) || !Number.isFinite(p.rx) || !Number.isFinite(p.ry)))
        invalid();
    } else invalid();
  }
  return d;
}
export function validatePreset(p: unknown) {
  if (!record(p) || p.version !== 1 || !record(p.develop) || !record(p.adjust)) invalid();
  checked(p.develop);
  const a = p.adjust;
  if (!Number.isInteger(a.aperture) || !within(a.aperture, 0, 5)) invalid();
  if (
    Object.keys(a).length !== Object.keys(DEFAULT_ADJUST).length ||
    Object.keys(DEFAULT_ADJUST).some(
      (k) => !within(a[k], ['grain', 'blur', 'aperture'].includes(k) ? 0 : -100, 100),
    )
  )
    invalid();
  if (
    p.filter != null &&
    (!record(p.filter) ||
      typeof p.filter.id !== 'string' ||
      !getPresetById(p.filter.id) ||
      !within(p.filter.intensity, 0, 100))
  )
    invalid();
}
