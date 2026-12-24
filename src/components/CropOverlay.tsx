import React, { useCallback, useMemo, useRef } from 'react';
import { clampCropRect, type Rect } from '../engine/geometry';
import type { CropOverlay as CropOverlayMode } from '../store/useUiExtras';

export type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

const RATIO_VALUE: Record<string, number | null> = {
  free: null,
  original: null,
  '1:1': 1,
  '4:5': 4 / 5,
  '5:7': 5 / 7,
  '2:3': 2 / 3,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  '16:10': 16 / 10,
};

type CropOverlayProps = {
  cropDraft: { crop: Rect | null; ratio: string };
  frameSize: { width: number; height: number };
  cropOverlay: CropOverlayMode;
  stageRef: React.RefObject<HTMLDivElement | null>;
  updateCropDraft: (patch: { crop: Rect }) => void;
};

export function CropOverlay({
  cropDraft,
  frameSize,
  cropOverlay,
  stageRef,
  updateCropDraft,
}: CropOverlayProps) {
  const activeCrop: Rect = useMemo(
    () => cropDraft.crop ?? { x: 0, y: 0, width: 1, height: 1 },
    [cropDraft.crop],
  );
  const cropDragRef = useRef<{
    dir: HandleDir;
    startX: number;
    startY: number;
    startRect: Rect;
  } | null>(null);

  const startCropDrag = useCallback(
    (dir: HandleDir, e: React.PointerEvent) => {
      if (!stageRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      cropDragRef.current = {
        dir,
        startX: e.clientX,
        startY: e.clientY,
        startRect: { ...activeCrop },
      };
    },
    [stageRef, activeCrop],
  );

  const moveCropDrag = useCallback(
    (e: React.PointerEvent) => {
      const drag = cropDragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dx = (e.clientX - drag.startX) / rect.width;
      const dy = (e.clientY - drag.startY) / rect.height;
      const s = drag.startRect;
      let next: Rect = { ...s };

      if (drag.dir === 'move') {
        next.x = Math.max(0, Math.min(1 - s.width, s.x + dx));
        next.y = Math.max(0, Math.min(1 - s.height, s.y + dy));
      } else {
        let left = s.x;
        let top = s.y;
        let right = s.x + s.width;
        let bottom = s.y + s.height;
        const minSize = 0.08;

        if (drag.dir.includes('w')) left = Math.max(0, Math.min(right - minSize, s.x + dx));
        if (drag.dir.includes('e'))
          right = Math.min(1, Math.max(left + minSize, s.x + s.width + dx));
        if (drag.dir.includes('n')) top = Math.max(0, Math.min(bottom - minSize, s.y + dy));
        if (drag.dir.includes('s'))
          bottom = Math.min(1, Math.max(top + minSize, s.y + s.height + dy));

        next = { x: left, y: top, width: right - left, height: bottom - top };

        const targetAspect =
          cropDraft.ratio === 'original'
            ? frameSize.width / Math.max(1, frameSize.height)
            : RATIO_VALUE[cropDraft.ratio];

        if (targetAspect) {
          const imgAspect = frameSize.width / Math.max(1, frameSize.height);
          const normAspect = targetAspect / imgAspect;
          if (drag.dir === 'n' || drag.dir === 's') {
            let newW = next.height * normAspect;
            if (newW > 1) {
              newW = 1;
              next.height = newW / normAspect;
            }
            const cx = s.x + s.width / 2;
            next.width = newW;
            next.x = Math.max(0, Math.min(1 - newW, cx - newW / 2));
          } else {
            let newH = next.width / normAspect;
            if (newH > 1) {
              newH = 1;
              next.width = newH * normAspect;
            }
            next.height = newH;
            if (drag.dir.includes('n')) {
              next.y = Math.max(0, bottom - newH);
            }
            if (drag.dir.includes('w')) {
              next.x = Math.max(0, right - next.width);
            }
          }
        }
      }

      updateCropDraft({ crop: clampCropRect(next) });
    },
    [cropDraft.ratio, frameSize, stageRef, updateCropDraft],
  );

  const endCropDrag = useCallback(() => {
    cropDragRef.current = null;
  }, []);

  const handleCropKey = useCallback(
    (dir: HandleDir, e: React.KeyboardEvent) => {
      const step = e.shiftKey ? 0.05 : 0.01;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      e.stopPropagation();

      const next = { ...activeCrop };
      if (dir === 'move') {
        next.x = Math.max(0, Math.min(1 - next.width, next.x + dx));
        next.y = Math.max(0, Math.min(1 - next.height, next.y + dy));
      } else {
        const right = next.x + next.width;
        const bottom = next.y + next.height;
        const minSize = 0.05;
        if (dir.includes('w')) {
          next.x = Math.max(0, Math.min(right - minSize, next.x + dx));
          next.width = right - next.x;
        }
        if (dir.includes('e')) {
          next.width = Math.max(minSize, Math.min(1 - next.x, next.width + dx));
        }
        if (dir.includes('n')) {
          next.y = Math.max(0, Math.min(bottom - minSize, next.y + dy));
          next.height = bottom - next.y;
        }
        if (dir.includes('s')) {
          next.height = Math.max(minSize, Math.min(1 - next.y, next.height + dy));
        }
      }
      updateCropDraft({ crop: clampCropRect(next) });
    },
    [activeCrop, updateCropDraft],
  );

  return (
    <div
      className="crop-overlay"
      onPointerMove={moveCropDrag}
      onPointerUp={endCropDrag}
      onPointerCancel={endCropDrag}
    >
      <div
        className="crop-box"
        role="region"
        aria-label="Crop area. Use arrow keys to move."
        tabIndex={0}
        style={{
          left: `${activeCrop.x * 100}%`,
          top: `${activeCrop.y * 100}%`,
          width: `${activeCrop.width * 100}%`,
          height: `${activeCrop.height * 100}%`,
        }}
        onPointerDown={(e) => startCropDrag('move', e)}
        onKeyDown={(e) => handleCropKey('move', e)}
      >
        <div className="crop-grid" aria-hidden="true">
          {cropOverlay === 'thirds' && (
            <>
              <span className="crop-grid-v1" />
              <span className="crop-grid-v2" />
              <span className="crop-grid-h1" />
              <span className="crop-grid-h2" />
            </>
          )}
          {cropOverlay === 'golden' && (
            <>
              <span className="crop-grid-v1" style={{ left: '38.2%' }} />
              <span className="crop-grid-v2" style={{ left: '61.8%' }} />
              <span className="crop-grid-h1" style={{ top: '38.2%' }} />
              <span className="crop-grid-h2" style={{ top: '61.8%' }} />
            </>
          )}
          {cropOverlay === 'grid' && (
            <>
              <span className="crop-grid-v1" style={{ left: '20%' }} />
              <span className="crop-grid-v2" style={{ left: '40%' }} />
              <span className="crop-grid-v1" style={{ left: '60%' }} />
              <span className="crop-grid-v2" style={{ left: '80%' }} />
              <span className="crop-grid-h1" style={{ top: '20%' }} />
              <span className="crop-grid-h2" style={{ top: '40%' }} />
              <span className="crop-grid-h1" style={{ top: '60%' }} />
              <span className="crop-grid-h2" style={{ top: '80%' }} />
            </>
          )}
          {cropOverlay === 'diagonal' && (
            <svg className="crop-diag" viewBox="0 0 100 100" preserveAspectRatio="none">
              <line
                x1="0"
                y1="0"
                x2="100"
                y2="100"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="0.6"
              />
              <line
                x1="100"
                y1="0"
                x2="0"
                y2="100"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="0.6"
              />
            </svg>
          )}
        </div>
        {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((dir) => (
          <button
            key={dir}
            type="button"
            className={`crop-handle ${dir}`}
            aria-label={`Resize crop ${dir.toUpperCase()}`}
            onPointerDown={(e) => startCropDrag(dir, e)}
            onKeyDown={(e) => handleCropKey(dir, e)}
          />
        ))}
      </div>
    </div>
  );
}
