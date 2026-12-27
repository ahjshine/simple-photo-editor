import { useRef, useState } from 'react';
import { useEditorStore as store } from '../store/useEditorStore';
import { change } from '../engine/developHelpers';
import { computeWbFromNeutralRgb } from '../engine/enhance';
import { useUiExtras } from '../store/useUiExtras';
import { draw, type Point, sampleRgbPatch, retouch, apply } from './localTools';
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
