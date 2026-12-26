import { expand, type Settings } from './develop';
import specs from '../data/controls.json';
import { DEFAULT_ADJUST, type EditState } from '../types/editor';
import { getPresetById } from '../data/presets';
import { profiles } from '../data/looks.json';
import { isForbiddenKey, isRecord } from './validate';
import {
  XMP_BOOL_FIELDS,
  XMP_CURVE_FIELDS,
  XMP_META_IGNORE,
  XMP_NUMERIC_FIELDS,
  XMP_REVERSE_FIELDS,
  xmlEscape,
} from './xmpFields';

const SPEC_BY_PATH = new Map(specs.map((s) => [s.path, s]));

export function flatten(obj: Settings, prefix = ''): Settings {
  const result: Settings = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!/^\w+$/.test(k) || isForbiddenKey(k) || k in Object.prototype) throw Error('Invalid key');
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
      const key = XMP_NUMERIC_FIELDS[ln];
      const spec = key ? SPEC_BY_PATH.get(key) : undefined;
      if (spec && node.textContent?.trim() && Number.isFinite(Number(node.textContent))) {
        settings[key] = Math.max(spec.min, Math.min(spec.max, Number(node.textContent)));
      } else if (
        node.prefix === 'crs' &&
        !XMP_META_IGNORE.has(ln) &&
        !(ln in XMP_NUMERIC_FIELDS) &&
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
    const xmpKey = XMP_REVERSE_FIELDS[k];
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
    if (!/^\w+$/.test(k) || isForbiddenKey(k) || k in Object.prototype) {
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
  if (!isRecord(data)) invalid();
  const list = Array.isArray(data.presets) ? data.presets : isRecord(data.settings) ? [data] : null;
  if (!list || !list.length) invalid();
  const out: PresetImportReport[] = [];
  for (const raw of list) {
    if (!isRecord(raw) || !isRecord(raw.settings)) continue;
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
function within(x: unknown, min: number, max: number): x is number {
  return typeof x === 'number' && x >= min && x <= max;
}
export function checked(d: Settings) {
  if (!isRecord(d)) invalid();
  for (const [key, v] of Object.entries(d)) {
    const spec = SPEC_BY_PATH.get(key);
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
    if (!Array.isArray(v) || v.length > 2048 || !v.every(isRecord)) invalid();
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
            !isRecord(m.adjust) ||
            !Object.values(m.adjust).every(Number.isFinite) ||
            !Array.isArray(m.components) ||
            !m.components.length ||
            !m.components.every(
              (c: unknown) => isRecord(c) && isRecord(c.shape) && typeof c.shape.kind === 'string',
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
      if (v.some((p) => !isRecord(p.center) || !Number.isFinite(p.rx) || !Number.isFinite(p.ry)))
        invalid();
    } else invalid();
  }
  return d;
}
export function validatePreset(p: unknown) {
  if (!isRecord(p) || p.version !== 1 || !isRecord(p.develop) || !isRecord(p.adjust)) invalid();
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
    (!isRecord(p.filter) ||
      typeof p.filter.id !== 'string' ||
      !getPresetById(p.filter.id) ||
      !within(p.filter.intensity, 0, 100))
  )
    invalid();
}
