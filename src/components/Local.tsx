import { useEffect, useState, useRef } from 'react';
import { create } from 'zustand';
import { useEditorStore as store } from '../store/useEditorStore';
import { change } from '../engine/developHelpers';
import { AdjustmentSlider as Slider } from './AdjustmentSlider';
import { getRotatedSize, getStraightenCoverScale } from '../engine/geometry';
import { computeWbFromNeutralRgb } from '../engine/enhance';
import { inspectLocalOnnxHeader, OPTIONAL_AI_MODELS } from '../engine/aiModels';
import { useUiExtras } from '../store/useUiExtras';
type Point = { x: number; y: number };
type Mask = {
  id: number;
  name: string;
  visible: boolean;
  invert: boolean;
  components: Record<string, unknown>[];
  adjust: Record<string, number>;
};
const draw = create(() => ({
  enabled: false,
  mode: 'Brush',
  size: 5,
  feather: 60,
  index: 0,
  op: 'New',
  sample: null as Point | null,
}));
const masks = [
  'Brush',
  'Radial',
  'Linear',
  'Color range',
  'Luminance range',
  'Sky',
  'Subject',
  'Background',
];
const retouch = ['Heal', 'Remove', 'Clone', 'Fill', 'Red eye', 'Pet eye'];
const patch = draw.setState;
function position(p: Point) {
  const { meta, editState: s } = store.getState();
  if (!meta) return p;
  const { width: w, height: h } = meta;
  const { width, height } = getRotatedSize(w, h, s.rotation);
  const scale = getStraightenCoverScale(width, height, s.straighten);
  const c = s.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const u = ((c.x + p.x * c.width - 0.5) * width) / scale,
    v = ((c.y + p.y * c.height - 0.5) * height) / scale;
  const ang = (-(s.rotation + s.straighten) * Math.PI) / 180;
  return {
    x: 0.5 + ((s.flip.x ? -1 : 1) * (u * Math.cos(ang) - v * Math.sin(ang))) / w,
    y: 0.5 + ((s.flip.y ? -1 : 1) * (u * Math.sin(ang) + v * Math.cos(ang))) / h,
  };
}
function sample(p: Point) {
  const canvas = document.querySelector<HTMLCanvasElement>('.photo-stage>canvas');
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return [0.5, 0, 0];
  const sx = Math.max(0, Math.min(canvas.width - 1, Math.floor(p.x * canvas.width)));
  const sy = Math.max(0, Math.min(canvas.height - 1, Math.floor(p.y * canvas.height)));
  const rgb = canvas.getContext('2d')!.getImageData(sx, sy, 1, 1).data;
  const [r, g, b] = Array.from(rgb, (x) => x / 255).map((x) =>
    x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
  );
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b),
    m = Math.cbrt(0.2119035 * r + 0.68069955 * g + 0.10739696 * b),
    s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b);
  return [
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.9779985 * l - 2.4285922 * m + 0.4505937 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
  ];
}
function sampleRgbPatch(p: Point): [number, number, number] {
  const canvas = document.querySelector<HTMLCanvasElement>('.photo-stage>canvas');
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return [128, 128, 128];
  const cx = Math.max(0, Math.min(canvas.width - 1, Math.floor(p.x * canvas.width)));
  const cy = Math.max(0, Math.min(canvas.height - 1, Math.floor(p.y * canvas.height)));
  const x0 = Math.max(0, cx - 2);
  const y0 = Math.max(0, cy - 2);
  const w = Math.min(canvas.width - x0, 5);
  const h = Math.min(canvas.height - y0, 5);
  const d = canvas.getContext('2d')!.getImageData(x0, y0, w, h).data;
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 10) continue;
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
    n++;
  }
  return n ? [r / n, g / n, b / n] : [128, 128, 128];
}
function addShape(shape: Record<string, unknown>) {
  const { mode, index, op } = draw.getState();
  const { brushErase } = useUiExtras.getState();
  const list = structuredClone((store.getState().editState.develop.masks ?? []) as Mask[]);
  if (mode === 'Brush' && brushErase && list[index]) {
    list[index].components.push({ shape, op: 'subtract' });
    change({ masks: list }, 'Erase mask');
    return;
  }
  if (op === 'New' || !list[index]) {
    const id = Math.max(0, ...list.map((m) => m.id)) + 1;
    list.push({
      id,
      name: mode + ' ' + id,
      visible: true,
      invert: false,
      components: [{ shape }],
      adjust: { exposure: 0.35 },
    });
    patch({ index: list.length - 1, op: 'Add' });
  } else list[index].components.push({ shape, op: op.toLowerCase() });
  change({ masks: list }, mode + ' mask');
}
function apply(points: Point[]) {
  const { mode, size, feather, sample: src } = draw.getState();
  const d = store.getState().editState.develop;
  const start = points[0],
    radius = size / 100;
  if (mode === 'Point color' || mode === 'Color range') {
    const [lum, a, b] = sample(start);
    if (mode === 'Color range')
      return addShape({ kind: 'colorRange', samples: [[lum, a, b]], refine: 50 });
    const colors = (d.point_colors ?? []) as object[];
    if (colors.length >= 8)
      return store.getState().showToast('Remove a sample before adding another.');
    patch({ index: colors.length });
    return change(
      {
        point_colors: [
          ...colors,
          { lum, chroma: Math.hypot(a, b), hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 },
        ],
      },
      'Sample point color',
    );
  }
  const path = points.map(position),
    center = path[0],
    last = path[path.length - 1];
  if (mode === 'Brush') {
    const { brushFlow, brushDensity } = useUiExtras.getState();
    return addShape({
      kind: 'brush',
      strokes: [{ size: radius, feather, points: path, flow: brushFlow, density: brushDensity }],
    });
  }
  if (mode === 'Linear')
    return addShape({
      kind: 'linear',
      start: center,
      end: points.length > 1 ? last : { ...center, y: center.y + 0.3 },
    });
  if (mode === 'Radial')
    return addShape({
      kind: 'radial',
      center,
      rx: Math.abs(last.x - center.x) || radius,
      ry: Math.abs(last.y - center.y) || radius,
      angle: 0,
      feather,
      invert: false,
    });
  if (mode.endsWith('eye')) {
    const eyes = (d.red_eye ?? []) as object[];
    return change(
      {
        red_eye: [
          ...eyes,
          { center, rx: radius, ry: radius, pupil_size: 65, darken: 65, pet: mode === 'Pet eye' },
        ],
      },
      mode,
    );
  }
  if (mode === 'Clone' && !src) {
    patch({ sample: center });
    return;
  }
  const spots = (d.spots ?? []) as object[];
  change(
    {
      spots: [
        ...spots,
        {
          mode: mode.toLowerCase(),
          points: path,
          size: radius,
          feather,
          opacity: 100,
          source_offset:
            mode === 'Clone' && src ? { x: src.x - center.x, y: src.y - center.y } : null,
        },
      ],
    },
    mode,
  );
}
export function Drawing() {
  const { enabled, mode, size } = draw();
  const wbPickerActive = useUiExtras((s) => s.wbPickerActive);
  const setWbPickerActive = useUiExtras((s) => s.setWbPickerActive);
  const path = useRef<Point[]>([]);
  const [trail, show] = useState<Point[]>([]);
  const [cursor, move] = useState<Point>();
  if (wbPickerActive) {
    return (
      <svg
        className="drawing"
        role="button"
        tabIndex={0}
        aria-label="Pick neutral white balance point on photo"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setWbPickerActive(false);
        }}
        onPointerDown={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          const pt = {
            x: Math.max(0, Math.min(0.999, (e.clientX - b.left) / b.width)),
            y: Math.max(0, Math.min(0.999, (e.clientY - b.top) / b.height)),
          };
          const [r, g, bl] = sampleRgbPatch(pt);
          const { temp, tint } = computeWbFromNeutralRgb(r, g, bl);
          change(
            { 'wb.mode': 'custom', 'wb.temp': temp, 'wb.tint': tint },
            'White balance eyedropper',
          );
          setWbPickerActive(false);
          store.getState().showToast(`White balance: ${temp}K, tint ${tint > 0 ? '+' : ''}${tint}`);
        }}
      />
    );
  }
  if (
    !enabled ||
    !['Brush', 'Radial', 'Linear', 'Color range', 'Point color', ...retouch].includes(mode)
  )
    return null;
  function read(e: React.PointerEvent) {
    const b = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(0.999, (e.clientX - b.left) / b.width)),
      y: Math.max(0, Math.min(0.999, (e.clientY - b.top) / b.height)),
    };
  }
  const first = trail[0],
    last = trail[trail.length - 1];
  return (
    <svg
      className="drawing"
      role="button"
      tabIndex={0}
      aria-label={mode + ' on photo'}
      onKeyDown={(e) => {
        if (e.key === 'Enter') apply([cursor ?? { x: 0.5, y: 0.5 }]);
        if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          move({
            x: Math.min(
              0.999,
              Math.max(
                0,
                (cursor?.x ?? 0.5) +
                  (e.key === 'ArrowRight' ? 0.01 : e.key === 'ArrowLeft' ? -0.01 : 0),
              ),
            ),
            y: Math.min(
              0.999,
              Math.max(
                0,
                (cursor?.y ?? 0.5) +
                  (e.key === 'ArrowDown' ? 0.01 : e.key === 'ArrowUp' ? -0.01 : 0),
              ),
            ),
          });
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        path.current = [read(e)];
        show(path.current);
      }}
      onPointerMove={(e) => {
        const p = read(e);
        move(p);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          path.current.push(p);
          show([...path.current]);
        }
      }}
      onPointerLeave={() => move(undefined)}
      onPointerCancel={() => show([])}
      onPointerUp={() => {
        if (path.current.length) apply(path.current);
        path.current = [];
        show([]);
      }}
    >
      {cursor && (
        <circle
          cx={cursor.x * 100 + '%'}
          cy={cursor.y * 100 + '%'}
          r={size + '%'}
          stroke="white"
          fill="#2563eb33"
        />
      )}
      {first &&
        (mode === 'Radial' ? (
          <ellipse
            cx={first.x * 100 + '%'}
            cy={first.y * 100 + '%'}
            rx={Math.abs(first.x - last.x) * 100 + '%'}
            ry={Math.abs(first.y - last.y) * 100 + '%'}
            stroke="white"
            fill="#2563eb44"
          />
        ) : mode === 'Linear' ? (
          <line
            x1={first.x * 100 + '%'}
            y1={first.y * 100 + '%'}
            x2={last.x * 100 + '%'}
            y2={last.y * 100 + '%'}
            stroke="white"
            strokeWidth="2"
          />
        ) : (
          <g opacity=".35">
            {trail.map((p, i) => (
              <circle
                key={i}
                cx={p.x * 100 + '%'}
                cy={p.y * 100 + '%'}
                r={size + '%'}
                fill="#2563eb"
              />
            ))}
          </g>
        ))}
    </svg>
  );
}
export function LocalPanel() {
  const [threshold, setThreshold] = useState(50);
  const [modelNote, setModelNote] = useState('');
  const onnxRef = useRef<HTMLInputElement>(null);
  const {
    activeTool: tool,
    editState: { develop: d },
    commitAdjust,
  } = store();
  const { mode, size, feather, index, op, sample } = draw();
  const brushFlow = useUiExtras((s) => s.brushFlow);
  const brushDensity = useUiExtras((s) => s.brushDensity);
  const brushErase = useUiExtras((s) => s.brushErase);
  const visualizeSpots = useUiExtras((s) => s.visualizeSpots);
  const setBrushFlow = useUiExtras((s) => s.setBrushFlow);
  const setBrushDensity = useUiExtras((s) => s.setBrushDensity);
  const setBrushErase = useUiExtras((s) => s.setBrushErase);
  const setVisualizeSpots = useUiExtras((s) => s.setVisualizeSpots);
  const options = tool === 'mask' ? masks : tool === 'repair' ? retouch : ['Point color'];
  useEffect(() => {
    patch({ enabled: true, mode: options[0], index: 0, op: 'New', sample: null });
    setBrushErase(false);
    return () => {
      patch({ enabled: false });
      setVisualizeSpots(false);
    };
  }, [tool]);
  const list = (d.masks ?? []) as Mask[];
  const active = list[index];
  const point = tool === 'color';
  const samples = (d.point_colors ?? []) as Record<string, number>[];
  const values = point ? samples[index] : active?.adjust;
  const auto = ['Sky', 'Subject', 'Background', 'Luminance range'].includes(mode);
  const fields = point
    ? 'hue_shift sat_shift lum_shift variance range hue_range sat_range lum_range'
    : 'exposure contrast highlights shadows whites blacks temp tint texture clarity dehaze hue saturation sharpness noise moire defringe lens_blur';
  function remove(key: string, i: number) {
    const arr = Array.isArray(d[key]) ? (d[key] as object[]) : [];
    const next = arr.filter((_, j) => j !== i);
    patch({ index: Math.max(0, i - 1), op: 'New' });
    change({ [key]: next.length ? next : undefined }, 'Delete correction');
  }
  return (
    <>
      {!point && (
        <select
          aria-label="Method"
          value={mode}
          onChange={(e) => patch({ mode: e.target.value, sample: null, op: 'New' })}
        >
          {options.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      {tool === 'mask' && list.length > 0 && (
        <select
          aria-label="Combine mask"
          value={op}
          onChange={(e) => patch({ op: e.target.value })}
        >
          {['New', 'Add', 'Subtract', 'Intersect'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      {mode === 'Luminance range' && (
        <Slider
          id="threshold"
          label="Minimum luminance"
          min={0}
          defaultValue={50}
          value={threshold}
          onChange={setThreshold}
          onCommit={() => {}}
        />
      )}
      {auto ? (
        <>
          <button
            className="btn-secondary"
            onClick={() =>
              addShape(
                mode === 'Luminance range'
                  ? {
                      kind: 'luminanceRange',
                      lo: threshold / 100,
                      hi: 1,
                      lo_feather: 0.15,
                      hi_feather: 0,
                    }
                  : { kind: mode.toLowerCase() },
              )
            }
          >
            Apply {mode.toLowerCase()}
          </button>
          {mode !== 'Luminance range' && (
            <div className="note-box">
              {OPTIONAL_AI_MODELS[0].name} weights (~{OPTIONAL_AI_MODELS[0].approxSizeMb} MB) are
              not bundled. Using built-in local mask engine; supply a local <code>.onnx</code> to
              inspect compatibility.
              <input
                ref={onnxRef}
                type="file"
                accept=".onnx"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const head = new Uint8Array(await f.slice(0, 64).arrayBuffer());
                  const check = inspectLocalOnnxHeader(head);
                  setModelNote(
                    check.valid
                      ? `Valid ONNX header (${(f.size / 1048576).toFixed(1)} MB). Runtime execution requires WebGPU ONNX backend.`
                      : (check.reason ?? 'Unrecognized model file.'),
                  );
                }}
              />
              <button className="btn-ghost" type="button" onClick={() => onnxRef.current?.click()}>
                Check local .onnx
              </button>
              {modelNote && <small role="status">{modelNote}</small>}
            </div>
          )}
        </>
      ) : (
        <p className="inspector-hint">
          {mode === 'Clone'
            ? sample
              ? 'Paint the destination.'
              : 'Click the source first.'
            : mode === 'Radial'
              ? 'Drag from the center to the edge.'
              : point || mode === 'Color range'
                ? 'Click a color in the photo.'
                : 'Click or drag on the photo.'}
        </p>
      )}
      {mode === 'Clone' && sample && (
        <button className="btn-ghost" onClick={() => patch({ sample: null })}>
          Pick new source
        </button>
      )}
      {tool === 'repair' && (
        <label className="toggle">
          <input
            type="checkbox"
            checked={visualizeSpots}
            onChange={(e) => setVisualizeSpots(e.target.checked)}
          />
          Visualize spots
        </label>
      )}
      {tool === 'mask' && mode === 'Brush' && list.length > 0 && (
        <label className="toggle">
          <input
            type="checkbox"
            checked={brushErase}
            onChange={(e) => setBrushErase(e.target.checked)}
          />
          Erase from active mask
        </label>
      )}
      {!auto && !point && mode !== 'Color range' && mode !== 'Linear' && (
        <>
          <Slider
            id="radius"
            label="Size"
            value={size}
            min={1}
            max={30}
            defaultValue={5}
            onChange={(size) => patch({ size })}
            onCommit={() => {}}
          />
          {!mode.endsWith('eye') && (
            <Slider
              id="feather"
              label="Feather"
              min={0}
              value={feather}
              defaultValue={60}
              onChange={(feather) => patch({ feather })}
              onCommit={() => {}}
            />
          )}
          {tool === 'mask' && mode === 'Brush' && (
            <>
              <Slider
                id="brush-flow"
                label="Flow"
                min={1}
                max={100}
                defaultValue={100}
                unit="%"
                value={brushFlow}
                onChange={setBrushFlow}
                onCommit={() => {}}
              />
              <Slider
                id="brush-density"
                label="Density"
                min={1}
                max={100}
                defaultValue={100}
                unit="%"
                value={brushDensity}
                onChange={setBrushDensity}
                onCommit={() => {}}
              />
            </>
          )}
        </>
      )}
      {tool === 'repair' ? (
        ['spots', 'red_eye'].map((key) =>
          ((d[key] ?? []) as { mode?: string }[]).map((s, i) => (
            <button className="btn-secondary" key={key + i} onClick={() => remove(key, i)}>
              Delete {s.mode ?? 'eye'} {i + 1}
            </button>
          )),
        )
      ) : (
        <>
          {(point ? samples : list).length > 0 && (
            <select
              aria-label="Selection"
              value={index}
              onChange={(e) => patch({ index: +e.target.value })}
            >
              {(point ? samples : list).map((_, i) => (
                <option key={i} value={i}>
                  {point ? 'Sample ' + (i + 1) : list[i].name}
                </option>
              ))}
            </select>
          )}
          {!point && active && (
            <div className="band">
              {(['visible', 'invert'] as const).map((k) => (
                <button
                  className="btn-ghost"
                  key={k}
                  aria-pressed={active[k]}
                  onClick={() => {
                    const next = structuredClone(list);
                    next[index][k] = !active[k];
                    change({ masks: next }, 'Mask ' + k);
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
          {values && (
            <>
              <button
                className="btn-ghost"
                onClick={() => remove(point ? 'point_colors' : 'masks', index)}
              >
                Delete selection
              </button>
              {fields.split(' ').map((key) => {
                const range = key.includes('range'),
                  ev = key === 'exposure',
                  label = key.replaceAll('_', ' ');
                return (
                  <Slider
                    key={key}
                    id={'local-' + key}
                    label={label[0].toUpperCase() + label.slice(1)}
                    min={range || key === 'lens_blur' ? 0 : ev ? -5 : -100}
                    max={ev ? 5 : 100}
                    step={ev ? 0.05 : 1}
                    defaultValue={range ? 50 : 0}
                    value={values[key] ?? (range ? 50 : 0)}
                    onChange={(v) => {
                      if (point) {
                        const next = structuredClone(samples);
                        next[index][key] = v;
                        change({ point_colors: next });
                      } else {
                        const next = structuredClone(list);
                        next[index].adjust[key] = v;
                        change({ masks: next });
                      }
                    }}
                    onCommit={() => commitAdjust('Local ' + label)}
                  />
                );
              })}
            </>
          )}
        </>
      )}
    </>
  );
}
