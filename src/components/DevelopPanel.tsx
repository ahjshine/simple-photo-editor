import { X, Pipette, Trash2 } from 'lucide-react';
import { useClipping } from '../engine/clipping';
import { profiles, presets } from '../data/looks.json';
import { flatten } from '../engine/presetFiles';
import { scalePresetSettings } from '../engine/enhance';
import { useUiExtras } from '../store/useUiExtras';
import { useState, useEffect, useRef } from 'react';
import { useEditorStore as store } from '../store/useEditorStore';
import specs from '../data/controls.json';
import { AdjustmentSlider } from './AdjustmentSlider';
import { LocalPanel } from './Local';
import { Versions } from './Library';
import type { Settings } from '../engine/develop';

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
const colors = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];
const titles: Record<string, string> = {
  'Tone curve': 'curve',
  'HDR rendition': 'hdr',
  Negative: 'negative',
  Light: 'light',
  'White balance': 'wb',
  'Color mixer': 'mixer',
  'Color grading': 'grading',
  'B&W mixer': 'bw_mix',
  'Channel mixer': 'channel_mixer',
  Profiles: 'profile',
  Sharpening: 'detail.sharpen',
  'Noise reduction': 'detail.nr',
  'Lens corrections': 'optics',
  Defringe: 'optics.defringe',
  'Focus blur': 'lens_blur',
};
function Chart() {
  const { shadows, highlights } = useClipping();
  const [rgb, toggle] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const { editState, developed } = store();
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const src = document.querySelector<HTMLCanvasElement>('.photo-stage>canvas'),
        out = ref.current;
      if (!src || !out || !src.width) return;
      const c = out.getContext('2d', { willReadFrequently: true })!;
      const { width: w, height: h } = out;
      c.clearRect(0, 0, w, h);
      c.drawImage(src, 0, 0, w, h);
      const d = c.getImageData(0, 0, w, h).data;
      c.clearRect(0, 0, w, h);
      const bins = Array.from({ length: rgb ? 3 : 1 }, () => new Uint32Array(128));
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3]) {
          if (rgb) {
            for (let j = 0; j < 3; j++) bins[j][d[i + j] >> 1]++;
          } else bins[0][Math.floor((d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) / 2)]++;
        }
      const peak = Math.max(1, ...bins.flatMap((b) => Array.from(b)));
      bins.forEach((bin, j) => {
        c.fillStyle = rgb ? ['#d8374e88', '#20895e88', '#2563eb88'][j] : '#686c79';
        bin.forEach((n, i) => c.fillRect(i * 3, h, 3, -Math.sqrt(n / peak) * h));
      });
    });
    return () => cancelAnimationFrame(id);
  }, [editState, developed, rgb]);
  return (
    <>
      <canvas
        className="histogram"
        aria-label={rgb ? 'RGB histogram' : 'Luminance histogram'}
        width="384"
        height="112"
        ref={ref}
      />
      <div className="chart-actions">
        <button
          aria-pressed={shadows}
          title="Show pure black in blue"
          onClick={() => useClipping.setState({ shadows: !shadows })}
        >
          Blacks
        </button>
        <button className="channel" aria-pressed={rgb} onClick={() => toggle(!rgb)}>
          RGB
        </button>
        <button
          aria-pressed={highlights}
          title="Show clipped highlights in red"
          onClick={() => useClipping.setState({ highlights: !highlights })}
        >
          Highlights
        </button>
      </div>
    </>
  );
}
function Curve() {
  const [channel, set] = useState('master');
  const key = 'curve.' + channel;
  const data = store((s) => s.editState.develop[key]) as { x: number; y: number }[] | undefined;
  const points = data ?? [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];
  const [drag, select] = useState(-1);
  function move(e: React.PointerEvent<SVGSVGElement>, start = false) {
    if (!start && drag < 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.001, Math.min(0.999, (e.clientX - box.left) / box.width)),
      y = Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height));
    const next = points.slice();
    let i = drag;
    if (start) {
      e.currentTarget.setPointerCapture(e.pointerId);
      i = next.findIndex((p) => Math.abs(p.x - x) < 0.045);
      if (i < 0) {
        i = next.findIndex((p) => p.x > x);
        next.splice(i, 0, { x, y });
      }
      select(i);
    }
    if (!next[i]) return;
    next[i] = {
      x:
        i === 0 || i === next.length - 1
          ? next[i].x
          : Math.max(next[i - 1].x + 0.001, Math.min(x, next[i + 1].x - 0.001)),
      y,
    };
    change({ [key]: next });
  }
  return (
    <div className="curve">
      <select aria-label="Curve channel" value={channel} onChange={(e) => set(e.target.value)}>
        {['master', 'red', 'green', 'blue'].map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <svg
        viewBox="0 0 200 200"
        onPointerDown={(e) => move(e, true)}
        onPointerMove={(e) => move(e)}
        onLostPointerCapture={() => {
          select(-1);
          store.getState().commitAdjust('Point curve');
        }}
        onDoubleClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - box.left) / box.width;
          const y = 1 - (e.clientY - box.top) / box.height;
          const i = points.findIndex(
            (p, idx) => idx > 0 && idx < points.length - 1 && Math.hypot(p.x - x, p.y - y) < 0.075,
          );
          if (i > 0 && i < points.length - 1) {
            const next = points.filter((_, j) => j !== i);
            select(-1);
            change({ [key]: next }, 'Remove curve point');
          }
        }}
      >
        <polyline
          points={points.map((p) => p.x * 200 + ',' + (1 - p.y) * 200).join(' ')}
          stroke="var(--accent)"
          fill="none"
          strokeWidth={2}
        />
        {points.map((p, i) => (
          <circle
            key={i}
            cx={200 * p.x}
            cy={200 * (1 - p.y)}
            r={5}
            fill="var(--accent)"
          >
            <title>{i === 0 || i === points.length - 1 ? 'Endpoint' : 'Double-click to remove point'}</title>
          </circle>
        ))}
      </svg>
      <button
        className="btn-ghost"
        disabled={!data}
        onClick={() => change({ [key]: undefined }, 'Reset curve')}
      >
        Reset channel
      </button>
    </div>
  );
}
function Wheel({ band }: { band: string }) {
  const hue = 'grading.' + band + '.hue',
    sat = 'grading.' + band + '.sat';
  const d = store((s) => s.editState.develop);
  const angle = (Number(d[hue] ?? 0) * Math.PI) / 180,
    r = Number(d[sat] ?? 0) / 2;
  function pick(e: React.PointerEvent<HTMLDivElement>) {
    const b = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width - 0.5,
      y = (e.clientY - b.top) / b.height - 0.5;
    change({
      [hue]: Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360),
      [sat]: Math.min(100, Math.round(Math.hypot(x, y) * 200)),
    });
  }
  return (
    <div
      className="wheel"
      title="Drag to set hue and saturation"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
      }}
      onLostPointerCapture={() => store.getState().commitAdjust('Color grading')}
    >
      <i style={{ left: 50 + r * Math.cos(angle) + '%', top: 50 + r * Math.sin(angle) + '%' }} />
    </div>
  );
}
const specDefaults = Object.fromEntries(
  specs.map((s) => [s.path, { defaultValue: s.defaultValue, min: s.min, max: s.max }]),
);
type UserPreset = { id: string; name: string; settings: Settings };
function readUserPresets(): UserPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem('luma-user-presets') || '[]');
    return Array.isArray(raw) ? raw.filter((x) => x && typeof x.name === 'string' && x.settings) : [];
  } catch {
    return [];
  }
}
function Controls({ name }: { name: string }) {
  const [band, setBand] = useState(0);
  const [customName, setCustomName] = useState('');
  const [userPresets, setUserPresets] = useState<UserPreset[]>(readUserPresets);
  const presetAmount = useUiExtras((s) => s.presetAmount);
  const setPresetAmount = useUiExtras((s) => s.setPresetAmount);
  const wbPickerActive = useUiExtras((s) => s.wbPickerActive);
  const setWbPickerActive = useUiExtras((s) => s.setWbPickerActive);
  const d = store((s) => s.editState.develop);
  const prefix = titles[name] ?? name.toLowerCase();
  const bands =
    prefix === 'grading'
      ? ['Shadows', 'Midtones', 'Highlights', 'Global']
      : prefix === 'mixer'
        ? colors
        : prefix === 'channel_mixer'
          ? colors.filter((_, i) => [0, 3, 5].includes(i))
          : [];
  const controls = specs
    .filter(
      (c) =>
        c.path.startsWith(prefix + '.') ||
        c.path.startsWith(prefix + '_') ||
        (prefix === 'profile' && c.path.startsWith('color.')),
    )
    .filter(
      (c) =>
        !(prefix === 'optics' && c.path.includes('defringe')) &&
        (!bands.length ||
          c.path.split('.').length < 3 ||
          c.path.split('.')[1] === bands[band].toLowerCase()),
    );
  function check(path: string, label: string, initial = false) {
    return (
      <label className="toggle">
        <input
          type="checkbox"
          checked={Boolean(d[path] ?? initial)}
          onChange={(e) =>
            change({ [path]: e.target.checked === initial ? undefined : e.target.checked }, label)
          }
        />
        {label}
      </label>
    );
  }
  function select(path: string, label: string, values: string[]) {
    return (
      <label className="field">
        {label}
        <select
          value={String(d[path] ?? values[0])}
          onChange={(e) =>
            change({ [path]: e.target.value === values[0] ? undefined : e.target.value }, label)
          }
        >
          {values.map((v) => (
            <option key={v} value={v}>
              {profiles[v as keyof typeof profiles] ?? v.replace(/([A-Z])/g, ' $1')}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <>
      {name === 'Presets' && (
        <>
          <AdjustmentSlider
            id="preset-amount"
            label="Amount"
            min={0}
            max={200}
            defaultValue={100}
            unit="%"
            value={presetAmount}
            onChange={setPresetAmount}
            onCommit={() => {}}
            onReset={() => setPresetAmount(100)}
          />
          <div className="user-preset-save">
            <input
              aria-label="Custom preset name"
              placeholder="Save current as preset…"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
            <button
              className="btn-secondary"
              disabled={!customName.trim() || !Object.keys(d).length}
              onClick={() => {
                const next = [
                  ...userPresets,
                  { id: 'u-' + Date.now().toString(36), name: customName.trim(), settings: structuredClone(d) },
                ];
                setUserPresets(next);
                try {
                  localStorage.setItem('luma-user-presets', JSON.stringify(next));
                } catch {
                  /* private mode */
                }
                setCustomName('');
                store.getState().showToast('Custom preset saved');
              }}
            >
              Save
            </button>
          </div>
          {userPresets.map((p) => (
            <div className="user-preset-row" key={p.id}>
              <button
                className="btn-secondary"
                onClick={() =>
                  change(scalePresetSettings(p.settings, specDefaults, presetAmount), p.name)
                }
              >
                {p.name}
              </button>
              <button
                className="tb-btn"
                aria-label={`Delete preset ${p.name}`}
                onClick={() => {
                  const next = userPresets.filter((x) => x.id !== p.id);
                  setUserPresets(next);
                  try {
                    localStorage.setItem('luma-user-presets', JSON.stringify(next));
                  } catch {
                    /* ignore */
                  }
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <p className="inspector-hint">
            Apply a LightCraft preset scaled by Amount. Undo to compare.
          </p>
          {presets.map((p) => (
            <button
              key={p.id}
              className="btn-secondary"
              onClick={() =>
                change(scalePresetSettings(flatten(p.settings), specDefaults, presetAmount), p.name)
              }
            >
              {p.name}
            </button>
          ))}
        </>
      )}
      {prefix === 'profile' && (
        <>
          {select('profile.id', 'Profile', Object.keys(profiles))}
          {select('treatment', 'Treatment', ['color', 'bw'])}
          {check('profile.camera_local_tone', 'Camera tone map')}
        </>
      )}
      {prefix === 'wb' && (
        <>
          {select('wb.mode', 'White balance', [
            'asShot',
            'auto',
            'daylight',
            'cloudy',
            'shade',
            'tungsten',
            'fluorescent',
            'flash',
            'custom',
          ])}
          <button
            type="button"
            className="btn-secondary"
            aria-pressed={wbPickerActive}
            onClick={() => setWbPickerActive(!wbPickerActive)}
          >
            <Pipette size={15} strokeWidth={1.75} />
            <span>{wbPickerActive ? 'Click neutral area…' : 'Pick neutral (WB)'}</span>
          </button>
        </>
      )}
      {prefix === 'curve' && <Curve />}
      {prefix === 'negative' && (
        <>
          {check('negative.enabled', 'Invert film negative')}
          {check('negative.advanced', 'Advanced toning')}
        </>
      )}
      {prefix === 'vignette' &&
        select('vignette.style', 'Style', ['highlightPriority', 'colorPriority', 'paintOverlay'])}
      {prefix === 'lens_blur' && (
        <>
          {check('lens_blur.enabled', 'Enable focus blur')}
          {select('lens_blur.shape', 'Focus area', ['auto', 'round', 'wide', 'tall'])}
        </>
      )}
      {prefix === 'hdr' && (
        <>
          {check('hdr.enabled', 'HDR processing')}
          <p className="inspector-hint">Preview and export use the SDR rendition.</p>
        </>
      )}
      {prefix === 'detail.nr' && check('detail.nr_outliers', 'Remove hot pixels')}
      {prefix === 'optics' && (
        <>
          {check('optics.remove_ca', 'Chromatic aberration')}
          {check('optics.lens_profile', 'Embedded lens profile')}
          <p className="inspector-hint">Profile controls require matching lens data.</p>
        </>
      )}
      {prefix === 'geometry' && check('geometry.constrain_crop', 'Constrain crop')}
      {prefix === 'bw_mix' && (
        <label className="toggle">
          <input
            type="checkbox"
            checked={d.treatment === 'bw'}
            onChange={(e) => change({ treatment: e.target.checked ? 'bw' : undefined }, 'Monochrome')}
          />
          Black and white
        </label>
      )}
      {bands.length > 0 && (
        <div className="band">
          {bands.map((b, i) => (
            <button
              className="btn-ghost"
              aria-label={b}
              title={b}
              key={b}
              aria-pressed={band === i}
              onClick={() => setBand(i)}
            >
              {prefix === 'mixer' ? (
                <span
                  style={{
                    background: [
                      '#cd3838',
                      '#f68937',
                      '#f2d143',
                      '#47ac56',
                      '#51c7c8',
                      '#3477e0',
                      '#894bc8',
                      '#cc56aa',
                    ][i],
                  }}
                />
              ) : (
                b
              )}
            </button>
          ))}
        </div>
      )}
      {prefix === 'grading' && <Wheel band={bands[band].toLowerCase()} />}
      {controls.map(({ path, label, defaultValue, step, min, max }) => (
        <AdjustmentSlider
          key={path}
          id={path}
          label={label}
          min={min}
          max={max}
          step={step}
          defaultValue={defaultValue}
          value={Number(d[path] ?? defaultValue)}
          onChange={(v) =>
            change({
              [path]: v === defaultValue ? undefined : v,
              ...(prefix === 'wb' ? { 'wb.mode': 'custom' } : {}),
            })
          }
          onCommit={() => store.getState().commitAdjust(label)}
        />
      ))}
    </>
  );
}
export function DevelopPanel({ tool }: { tool: Panel }) {
  const [name, set] = useState(sections[tool][0]);
  const { editState, meta, mobileSheetOpen, setMobileSheetOpen } = store();
  const keys = Object.keys(editState.develop).filter((k) => belongs(tool, k));
  const title = {
    tone: 'Tone',
    color: 'Color',
    detail: 'Detail',
    optics: 'Optics',
    mask: 'Masks',
    repair: 'Retouch',
    versions: 'Versions',
  }[tool];
  return (
    <aside
      className={`panel right-panel${mobileSheetOpen ? ' sheet-open' : ''} dev-panel`}
      aria-label={title + ' inspector'}
    >
      <div className="inspector-header">
        <h2 className="inspector-title">{title}</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {tool !== 'versions' && (
            <button
              className="btn-ghost"
              disabled={!keys.length}
              onClick={() => change(Object.fromEntries(keys.map((k) => [k, undefined])), 'Reset ' + title)}
            >
              Reset
            </button>
          )}
          <button
            type="button"
            className="btn-ghost mobile-sheet-close"
            aria-label="Close panel"
            onClick={() => setMobileSheetOpen(false)}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>
      </div>
      {!meta ? (
        <p className="inspector-hint">Open a photo to use {title.toLowerCase()}.</p>
      ) : (
        <>
          {sections[tool].length > 1 && (
            <>
              <Chart />
              <select
                className="group-select"
                aria-label={title + ' section'}
                value={name}
                onChange={(e) => set(e.target.value)}
              >
                {sections[tool].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </>
          )}
          <div className="inspector-scroll" key={name}>
            {tool === 'versions' ? (
              <Versions />
            ) : tool === 'mask' || tool === 'repair' || name === 'Point color' ? (
              <LocalPanel />
            ) : (
              <Controls name={name} />
            )}
          </div>
        </>
      )}
    </aside>
  );
}
