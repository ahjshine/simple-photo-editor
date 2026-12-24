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
      {
        name: 'Photo settings',
        id: 'photo-settings',
        group: 'User',
        settings: expand(state.develop),
      },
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
  PostCropVignetteMidpoint: 'vignette.midpoint',
  PostCropVignetteRoundness: 'vignette.roundness',
  PostCropVignetteFeather: 'vignette.feather',
  PostCropVignetteHighlightContrast: 'vignette.highlights',
  PerspectiveVertical: 'geometry.vertical',
  PerspectiveHorizontal: 'geometry.horizontal',
  PerspectiveRotate: 'geometry.rotate',
  PerspectiveScale: 'geometry.scale',
  PerspectiveAspect: 'geometry.aspect',
  PerspectiveX: 'geometry.offset_x',
  PerspectiveY: 'geometry.offset_y',
  SharpenRadius: 'detail.sharpen_radius',
  SharpenDetail: 'detail.sharpen_detail',
  SharpenEdgeMasking: 'detail.sharpen_masking',
  LuminanceNoiseReductionDetail: 'detail.nr_detail',
  LuminanceNoiseReductionContrast: 'detail.nr_contrast',
  ColorNoiseReductionDetail: 'detail.nr_color_detail',
  ColorNoiseReductionSmoothness: 'detail.nr_color_smoothness',
  ShadowTint: 'calibration.shadows_tint',
  RedHue: 'calibration.red_hue',
  RedSaturation: 'calibration.red_sat',
  GreenHue: 'calibration.green_hue',
  GreenSaturation: 'calibration.green_sat',
  BlueHue: 'calibration.blue_hue',
  BlueSaturation: 'calibration.blue_sat',
  SplitToningShadowHue: 'grading.shadows.hue',
  SplitToningShadowSaturation: 'grading.shadows.sat',
  SplitToningHighlightHue: 'grading.highlights.hue',
  SplitToningHighlightSaturation: 'grading.highlights.sat',
  SplitToningBalance: 'grading.balance',
  ColorGradeMidtoneHue: 'grading.midtones.hue',
  ColorGradeMidtoneSat: 'grading.midtones.sat',
  ColorGradeGlobalHue: 'grading.global.hue',
  ColorGradeGlobalSat: 'grading.global.sat',
  ColorGradeBlending: 'grading.blending',
  ColorGradeShadowLum: 'grading.shadows.lum',
  ColorGradeMidtoneLum: 'grading.midtones.lum',
  ColorGradeHighlightLum: 'grading.highlights.lum',
  ColorGradeGlobalLum: 'grading.global.lum',
  ParametricShadows: 'curve.shadows',
  ParametricDarks: 'curve.darks',
  ParametricLights: 'curve.lights',
  ParametricHighlights: 'curve.highlights',
  DefringePurpleAmount: 'optics.defringe_purple_amount',
  DefringeGreenAmount: 'optics.defringe_green_amount',
};
for (const b of ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta']) {
  fields['GrayMixer' + b] = 'bw_mix.' + b.toLowerCase();
  for (const k of ['Hue', 'Saturation', 'Luminance'])
    fields[k + 'Adjustment' + b] = 'mixer.' + b.toLowerCase() + '.' + k.toLowerCase().slice(0, 3);
}
const XMP_BOOL_FIELDS: Record<string, string> = {
  AutoLateralCA: 'optics.remove_ca',
  LensProfileEnable: 'optics.lens_profile',
  ConvertToGrayscale: 'treatment',
  ConstrainCrop: 'geometry.constrain_crop',
};
const XMP_CURVE_FIELDS: Record<string, string> = {
  ToneCurvePV2012: 'curve.master',
  ToneCurvePV2012Red: 'curve.red',
  ToneCurvePV2012Green: 'curve.green',
  ToneCurvePV2012Blue: 'curve.blue',
};
const XMP_META_IGNORE = new Set([
  'RDF',
  'Description',
  'xmpmeta',
  'Seq',
  'li',
  'Bag',
  'Alt',
  'Look',
  'Name',
  'Group',
  'CRS',
  'About',
  'Version',
  'ProcessVersion',
  'PresetType',
  'Cluster',
  'UUID',
  'SupportsAmount',
  'SupportsAmount2',
  'SupportsColor',
  'SupportsMonochrome',
  'SupportsHighDynamicRange',
  'SupportsNormalDynamicRange',
  'SupportsSceneReferred',
  'SupportsOutputReferred',
  'RequiresRGBTables',
  'CameraModelRestriction',
  'Copyright',
  'ContactInfo',
  'Parameters',
  'ShortName',
  'SortName',
  'HasSettings',
  'CreatorTool',
  'about',
  'crs',
  'rdf',
  'x',
  'xmptk',
  'xmlns',
]);
export type PresetImportReport = {
  name: string;
  settings: Settings;
  unsupported: string[];
};
function parseToneCurveSeq(el: Element): { x: number; y: number }[] | null {
  const pts: { x: number; y: number }[] = [];
  for (const li of Array.from(el.getElementsByTagName('*'))) {
    if (li.localName !== 'li') continue;
    const parts = (li.textContent ?? '').split(',').map((s) => Number(s.trim()));
    if (parts.length !== 2 || !parts.every(Number.isFinite)) continue;
    pts.push({
      x: Math.max(0, Math.min(1, parts[0] / 255)),
      y: Math.max(0, Math.min(1, parts[1] / 255)),
    });
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.x - b.x);
  const clean: { x: number; y: number }[] = [];
  for (const p of pts) {
    if (clean.length && p.x <= clean[clean.length - 1].x) continue;
    clean.push(p);
  }
  if (clean.length < 2) return null;
  clean[0] = { x: 0, y: clean[0].y };
  clean[clean.length - 1] = { x: 1, y: clean[clean.length - 1].y };
  return clean;
}
export function fromXmpDetailed(text: string): PresetImportReport {
  if (text.length > 512_000) throw Error('XMP file is too large.');
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text)) throw Error('Unsupported XML declarations in XMP.');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.getElementsByTagName('parsererror').length > 0) throw Error('Invalid XMP XML');
  const elements = Array.from(xml.getElementsByTagName('*'));
  if (elements.length > 4000) throw Error('XMP file is too complex.');
  const settings: Settings = {};
  const unsupported = new Set<string>();
  let name = 'XMP preset';
  for (const el of elements) {
    if (el.localName === 'Name' && el.textContent?.trim()) name = el.textContent.trim();
    if (el.localName in XMP_CURVE_FIELDS) {
      const pts = parseToneCurveSeq(el);
      if (pts) settings[XMP_CURVE_FIELDS[el.localName]] = pts;
      else unsupported.add(el.localName);
      continue;
    }
    for (const node of [el, ...Array.from(el.attributes)]) {
      const ln = node.localName;
      if (!ln || XMP_META_IGNORE.has(ln) || ln.startsWith('xmlns') || ln in XMP_CURVE_FIELDS)
        continue;
      if (ln in XMP_BOOL_FIELDS) {
        const raw = node.textContent?.trim().toLowerCase();
        if (!raw) continue;
        const on = raw === 'true' || raw === '1';
        if (ln === 'ConvertToGrayscale') settings.treatment = on ? 'bw' : 'color';
        else settings[XMP_BOOL_FIELDS[ln]] = on;
        continue;
      }
      const key = fields[ln];
      const spec = specs.find((s) => s.path === key);
      if (spec && node.textContent?.trim() && Number.isFinite(Number(node.textContent))) {
        settings[key] = Math.max(spec.min, Math.min(spec.max, Number(node.textContent)));
      } else if (
        node.prefix === 'crs' &&
        !XMP_META_IGNORE.has(ln) &&
        !(ln in fields) &&
        node.textContent?.trim()
      ) {
        unsupported.add(ln);
      }
    }
  }
  if (!Object.keys(settings).length) throw Error('Unsupported XMP');
  if ('wb.temp' in settings || 'wb.tint' in settings) settings['wb.mode'] = 'custom';
  return { name, settings, unsupported: [...unsupported] };
}
export function fromXmp(text: string) {
  return fromXmpDetailed(text).settings;
}
const reverseFields: Record<string, string> = Object.fromEntries(
  Object.entries(fields).map(([xmpKey, devPath]) => [devPath, xmpKey]),
);
function xmlEscape(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
/**
 * Generates an Adobe Camera Raw-compatible XMP sidecar from LightCraft develop settings.
 */
export function toXmpSidecar(develop: Settings, title?: string): string {
  const attrs: string[] = ['xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"'];
  const children: string[] = [];
  if (title) attrs.push(`crs:Name="${xmlEscape(title)}"`);
  attrs.push('crs:ProcessVersion="11.0"');
  for (const [k, v] of Object.entries(develop)) {
    if (k === 'treatment' && (v === 'bw' || v === 'color')) {
      attrs.push(`crs:ConvertToGrayscale="${v === 'bw' ? 'True' : 'False'}"`);
      continue;
    }
    if (k === 'optics.remove_ca' && typeof v === 'boolean') {
      attrs.push(`crs:AutoLateralCA="${v ? '1' : '0'}"`);
      continue;
    }
    if (k === 'optics.lens_profile' && typeof v === 'boolean') {
      attrs.push(`crs:LensProfileEnable="${v ? '1' : '0'}"`);
      continue;
    }
    if (k === 'geometry.constrain_crop' && typeof v === 'boolean') {
      attrs.push(`crs:ConstrainCrop="${v ? 'True' : 'False'}"`);
      continue;
    }
    const curveTag = Object.entries(XMP_CURVE_FIELDS).find(([, path]) => path === k)?.[0];
    if (curveTag && Array.isArray(v)) {
      const items = (v as { x: number; y: number }[])
        .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => `          <rdf:li>${Math.round(p.x * 255)}, ${Math.round(p.y * 255)}</rdf:li>`)
        .join('\n');
      if (items) {
        children.push(
          `      <crs:${curveTag}>\n        <rdf:Seq>\n${items}\n        </rdf:Seq>\n      </crs:${curveTag}>`,
        );
      }
      continue;
    }
    const xmpKey = reverseFields[k];
    if (xmpKey && typeof v === 'number' && Number.isFinite(v)) {
      attrs.push(`crs:${xmpKey}="${Number(v.toFixed(4))}"`);
    }
  }
  const attrStr = attrs.map((a) => `      ${a}`).join('\n');
  const body = children.length ? `>\n${children.join('\n')}\n    </rdf:Description>` : ' />';
  return `<?xml version="1.0" encoding="UTF-8"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
${attrStr}${body}
  </rdf:RDF>
</x:xmpmeta>
`;
}
function flattenSafe(obj: Settings, prefix = ''): { flat: Settings; skipped: string[] } {
  const flat: Settings = {};
  const skipped: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (!/^\w+$/.test(k) || k in Object.prototype) {
      skipped.push(prefix + k);
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = flattenSafe(v as Settings, prefix + k + '.');
      Object.assign(flat, sub.flat);
      skipped.push(...sub.skipped);
    } else if (v !== null) {
      flat[prefix + k] = v;
    }
  }
  return { flat, skipped };
}
export function parseLightCraftPresets(data: unknown): PresetImportReport[] {
  if (!record(data)) invalid();
  const list = Array.isArray(data.presets) ? data.presets : record(data.settings) ? [data] : null;
  if (!list || !list.length) invalid();
  const out: PresetImportReport[] = [];
  for (const raw of list) {
    if (!record(raw) || !record(raw.settings)) continue;
    const { flat, skipped } = flattenSafe(raw.settings);
    const valid: Settings = {};
    const unsupported: string[] = [...skipped];
    for (const [k, v] of Object.entries(flat)) {
      try {
        Object.assign(valid, checked({ [k]: v }));
      } catch {
        unsupported.push(k);
      }
    }
    if (Object.keys(valid).length > 0) {
      out.push({
        name:
          typeof raw.name === 'string' && raw.name.trim()
            ? raw.name.trim()
            : `Preset ${out.length + 1}`,
        settings: valid,
        unsupported,
      });
    }
  }
  if (!out.length) invalid();
  return out;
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
          (p, i) =>
            !within(p.x, 0, 1) || !within(p.y, 0, 1) || (i > 0 && p.x <= Number(v[i - 1].x)),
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
