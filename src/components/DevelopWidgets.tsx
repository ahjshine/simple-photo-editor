import { useState, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useClipping } from '../engine/clipping';
import { useEditorStore as store } from '../store/useEditorStore';
import { change } from '../engine/developHelpers';
import specs from '../data/controls.json';
import type { Settings } from '../engine/develop';
export function Chart() {
  const { shadows, highlights } = useClipping(
    useShallow((s) => ({ shadows: s.shadows, highlights: s.highlights })),
  );
  const [rgb, toggle] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);
  const { editState, developed } = store(
    useShallow((s) => ({ editState: s.editState, developed: s.developed })),
  );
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
      const monoColor = getComputedStyle(out).getPropertyValue('--text-muted').trim() || '#686c79';
      bins.forEach((bin, j) => {
        c.fillStyle = rgb ? ['#d8374e88', '#20895e88', '#2563eb88'][j] : monoColor;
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
export function Curve() {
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
          <circle key={i} cx={200 * p.x} cy={200 * (1 - p.y)} r={5} fill="var(--accent)">
            <title>
              {i === 0 || i === points.length - 1 ? 'Endpoint' : 'Double-click to remove point'}
            </title>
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
export function Wheel({ band }: { band: string }) {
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
