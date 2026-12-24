import { useRef, useState } from 'react';
import { create } from 'zustand';
import { useEditorStore as store } from '../store/useEditorStore';
import { change } from '../engine/developHelpers';
import { getRotatedSize, getStraightenCoverScale } from '../engine/geometry';
import { computeWbFromNeutralRgb } from '../engine/enhance';
import { useUiExtras } from '../store/useUiExtras';
export type Point = { x: number; y: number };
export type Mask = {
  id: number;
  name: string;
  visible: boolean;
  invert: boolean;
  components: Record<string, unknown>[];
  adjust: Record<string, number>;
};
export const draw = create(() => ({
  enabled: false,
  mode: 'Brush',
  size: 5,
  feather: 60,
  index: 0,
  op: 'New',
  sample: null as Point | null,
}));
export const masks = [
  'Brush',
  'Radial',
  'Linear',
  'Color range',
  'Luminance range',
  'Sky',
  'Subject',
  'Background',
];
export const retouch = ['Heal', 'Remove', 'Clone', 'Fill', 'Red eye', 'Pet eye'];
export const patch = draw.setState;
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
export function sample(p: Point) {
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
export function addShape(shape: Record<string, unknown>) {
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
