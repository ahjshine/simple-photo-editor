import { X, Pipette, Trash2 } from 'lucide-react';
import { profiles, presets } from '../data/looks.json';
import { flatten } from '../engine/presetFiles';
import { scalePresetSettings } from '../engine/enhance';
import { useUiExtras } from '../store/useUiExtras';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore as store } from '../store/useEditorStore';
import specs from '../data/controls.json';
import { AdjustmentSlider } from './AdjustmentSlider';
import { LocalPanel } from './Local';
import { Versions } from './Library';

import { belongs, change, sections, type Panel } from '../engine/developHelpers';
export { belongs, change, sections, type Panel };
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
import {
  Chart,
  Curve,
  Wheel,
  specDefaults,
  readUserPresets,
  type UserPreset,
} from './DevelopWidgets';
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
                  {
                    id: 'u-' + Date.now().toString(36),
                    name: customName.trim(),
                    settings: structuredClone(d),
                  },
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
            onChange={(e) =>
              change({ treatment: e.target.checked ? 'bw' : undefined }, 'Monochrome')
            }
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
  const { editState, meta, mobileSheetOpen, setMobileSheetOpen } = store(
    useShallow((s) => ({
      editState: s.editState,
      meta: s.meta,
      mobileSheetOpen: s.mobileSheetOpen,
      setMobileSheetOpen: s.setMobileSheetOpen,
    })),
  );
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
              onClick={() =>
                change(Object.fromEntries(keys.map((k) => [k, undefined])), 'Reset ' + title)
              }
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
