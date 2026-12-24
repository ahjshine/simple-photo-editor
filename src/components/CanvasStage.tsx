import { markClipped, useClipping } from '../engine/clipping';
import { visualizeSpotsPixels } from '../engine/enhance';
import { useUiExtras } from '../store/useUiExtras';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
const Drawing = React.lazy(async () => ({
  default: (await import('./Local')).Drawing,
}));
import { ChevronsLeftRight, ImagePlus } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { renderPhoto } from '../engine/renderer';
import {
  drawOrientedFrame,
  clampCropRect,
  getCroppedSize,
  getRotatedSize,
  type Rect,
} from '../engine/geometry';

type CanvasStageProps = { split: boolean; onOpenPhoto: () => void };

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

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

export function CanvasStage({ onOpenPhoto, split }: CanvasStageProps) {
  const warning = useRef<HTMLCanvasElement>(null);
  const spotsRef = useRef<HTMLCanvasElement>(null);
  const sideRef = useRef<HTMLCanvasElement>(null);
  const { shadows, highlights } = useClipping();
  const cropOverlay = useUiExtras((s) => s.cropOverlay);
  const visualizeSpots = useUiExtras((s) => s.visualizeSpots);
  const sideBySide = useUiExtras((s) => s.sideBySide);
  const original = useRef<HTMLCanvasElement>(null);
  const [position, setPosition] = useState(50);
  const previewSource = useEditorStore((s) => s.previewSource);
  const developed = useEditorStore((s) => s.developed);
  const developing = useEditorStore((s) => s.developing);
  const meta = useEditorStore((s) => s.meta);
  const editState = useEditorStore((s) => s.editState);
  const activeTool = useEditorStore((s) => s.activeTool);
  const cropDraft = useEditorStore((s) => s.cropDraft);
  const updateCropDraft = useEditorStore((s) => s.updateCropDraft);
  const zoom = useEditorStore((s) => s.zoom);
  const comparing = useEditorStore((s) => s.comparing);
  const loadingText = useEditorStore((s) => s.loadingText);
  const openFile = useEditorStore((s) => s.openFile);
  const selectedTextId = useEditorStore((s) => s.selectedTextId);
  const selectText = useEditorStore((s) => s.selectText);
  const updateText = useEditorStore((s) => s.updateText);
  const commitTextChange = useEditorStore((s) => s.commitTextChange);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 640, height: 480 });
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current!;
    let initial = 0,
      scale = 1;
    function distance(e: TouchEvent) {
      return Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
    }
    function start(e: TouchEvent) {
      if (e.touches.length !== 2) return;
      initial = distance(e);
      const current = useEditorStore.getState().zoom;
      scale = current === 'fit' ? 1 : current;
    }
    function move(e: TouchEvent) {
      if (!initial || e.touches.length !== 2) return;
      e.preventDefault();
      useEditorStore
        .getState()
        .setZoom(Math.min(3, Math.max(0.25, (scale * distance(e)) / initial)));
    }
    function end() {
      initial = 0;
    }
    viewport.addEventListener('touchstart', start);
    viewport.addEventListener('touchmove', move, { passive: false });
    viewport.addEventListener('touchend', end);
    viewport.addEventListener('touchcancel', end);
    return () => {
      viewport.removeEventListener('touchstart', start);
      viewport.removeEventListener('touchmove', move);
      viewport.removeEventListener('touchend', end);
      viewport.removeEventListener('touchcancel', end);
    };
  }, []);
  // Track viewport size for Fit zoom calculation
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      setViewportSize({
        width: Math.max(1, el.clientWidth - 32),
        height: Math.max(1, el.clientHeight - 32),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCropMode = activeTool === 'crop' && Boolean(cropDraft);

  // Determine the effective frame geometry before zoom
  const frameSize = useMemo(() => {
    if (!previewSource) return { width: 0, height: 0 };
    if (comparing) {
      return { width: previewSource.width, height: previewSource.height };
    }
    const rot = isCropMode && cropDraft ? cropDraft.rotation : editState.rotation;
    const rotated = getRotatedSize(previewSource.width, previewSource.height, rot);
    if (isCropMode) {
      return rotated;
    }
    return getCroppedSize(rotated.width, rotated.height, editState.crop);
  }, [previewSource, comparing, isCropMode, cropDraft, editState.rotation, editState.crop]);

  // Display CSS size on screen
  const displaySize = useMemo(() => {
    if (!frameSize.width || !frameSize.height) return { width: 0, height: 0 };
    const fitScale = Math.min(
      viewportSize.width / frameSize.width,
      viewportSize.height / frameSize.height,
      1.5,
    );
    if (zoom === 'fit') {
      return {
        width: Math.max(1, Math.round(frameSize.width * fitScale)),
        height: Math.max(1, Math.round(frameSize.height * fitScale)),
      };
    }
    return {
      width: Math.max(1, Math.round(frameSize.width * fitScale * zoom)),
      height: Math.max(1, Math.round(frameSize.height * fitScale * zoom)),
    };
  }, [frameSize, viewportSize, zoom]);

  // Render preview pixels using the exact shared WebGL pipeline
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !previewSource || !frameSize.width || !frameSize.height) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.min(
      previewSource.width,
      Math.max(1, Math.round(Math.max(displaySize.width, 1) * dpr)),
    );
    const scale = targetW / frameSize.width;
    const renderW = Math.max(1, Math.round(frameSize.width * scale));
    const renderH = Math.max(1, Math.round(frameSize.height * scale));

    const effectiveState =
      isCropMode && cropDraft
        ? {
            ...editState,
            rotation: cropDraft.rotation,
            straighten: cropDraft.straighten,
            flip: cropDraft.flip,
            crop: null,
          }
        : editState;

    renderPhoto({
      source: comparing ? previewSource : (developed ?? previewSource),
      target: canvas,
      editState: effectiveState,
      width: renderW,
      height: renderH,
      showOriginal: comparing,
      includeCrop: !isCropMode && !comparing,
      includeText: !isCropMode && !comparing,
    });
  }, [
    developed,
    previewSource,
    frameSize,
    displaySize,
    editState,
    isCropMode,
    cropDraft,
    comparing,
  ]);
  useEffect(() => {
    const overlay = warning.current,
      source = canvasRef.current;
    if (!overlay || !source || !source.width || !source.height) return;
    overlay.width = source.width;
    overlay.height = source.height;
    const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    markClipped(pixels.data, shadows, highlights);
    overlay.getContext('2d')!.putImageData(pixels, 0, 0);
  }, [
    shadows,
    highlights,
    activeTool,
    developed,
    previewSource,
    frameSize,
    displaySize,
    editState,
    comparing,
  ]);

  useEffect(() => {
    const overlay = spotsRef.current,
      source = canvasRef.current;
    if (!overlay || !source || !source.width || !source.height) return;
    overlay.width = source.width;
    overlay.height = source.height;
    const pixels = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    const vis = visualizeSpotsPixels(pixels.data, source.width, source.height, 18);
    overlay
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(vis), source.width, source.height), 0, 0);
  }, [
    visualizeSpots,
    activeTool,
    developed,
    previewSource,
    frameSize,
    displaySize,
    editState,
    comparing,
  ]);

  useLayoutEffect(() => {
    const canvas = sideRef.current;
    if (!canvas || !previewSource || !frameSize.width || !sideBySide) return;
    const ctx = canvas.getContext('2d');
    if (ctx)
      drawOrientedFrame(
        ctx,
        previewSource,
        editState.rotation,
        editState.straighten,
        editState.flip,
        editState.crop,
        frameSize.width,
        frameSize.height,
      );
  }, [
    previewSource,
    frameSize,
    editState.rotation,
    editState.straighten,
    editState.flip,
    editState.crop,
    sideBySide,
  ]);

  useLayoutEffect(() => {
    const canvas = original.current;
    if (!canvas || !previewSource || !frameSize.width) return;
    const ctx = canvas.getContext('2d');
    if (ctx)
      drawOrientedFrame(
        ctx,
        previewSource,
        editState.rotation,
        editState.straighten,
        editState.flip,
        editState.crop,
        frameSize.width,
        frameSize.height,
      );
  }, [
    previewSource,
    frameSize,
    editState.rotation,
    editState.straighten,
    editState.flip,
    editState.crop,
    split,
    comparing,
  ]);

  // Crop drag handling
  const activeCrop: Rect = cropDraft?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const cropDragRef = useRef<{
    dir: HandleDir;
    startX: number;
    startY: number;
    startRect: Rect;
  } | null>(null);

  const startCropDrag = useCallback(
    (dir: HandleDir, e: React.PointerEvent) => {
      if (!cropDraft || !stageRef.current) return;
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
    [cropDraft, activeCrop],
  );

  const moveCropDrag = useCallback(
    (e: React.PointerEvent) => {
      const drag = cropDragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage || !cropDraft) return;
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
          const normAspect = targetAspect / imgAspect; // width/height in normalized space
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
    [cropDraft, frameSize, updateCropDraft],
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

  // Text drag handling
  const textDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const startTextDrag = (id: string, x: number, y: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    selectText(id);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    textDragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      originX: x,
      originY: y,
    };
  };

  const moveTextDrag = (e: React.PointerEvent) => {
    const drag = textDragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const nx = Math.max(
      0.02,
      Math.min(0.98, drag.originX + (e.clientX - drag.startX) / rect.width),
    );
    const ny = Math.max(
      0.02,
      Math.min(0.98, drag.originY + (e.clientY - drag.startY) / rect.height),
    );
    updateText(drag.id, { x: nx, y: ny }, false);
  };

  const endTextDrag = () => {
    if (textDragRef.current) {
      textDragRef.current = null;
      commitTextChange('Move text');
    }
  };

  const handleTextKey = (id: string, x: number, y: number, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    updateText(
      id,
      {
        x: Math.max(0.02, Math.min(0.98, x + dx)),
        y: Math.max(0.02, Math.min(0.98, y + dy)),
      },
      true,
      'Move text',
    );
  };

  // Drag & Drop file upload
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setDragActive(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void openFile(file);
    }
  };

  return (
    <main
      className={`canvas-shell${dragActive ? ' drag-active' : ''}`}
      aria-label="Photo canvas"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {developing && (
        <div className="render-status" role="status">
          Rendering…
        </div>
      )}
      <div className="canvas-viewport" ref={viewportRef}>
        {!meta ? (
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <ImagePlus size={24} strokeWidth={1.75} />
            </div>
            <h2 className="empty-title">Drop a photo here</h2>
            <button type="button" className="btn-primary" onClick={onOpenPhoto}>
              Open photo
            </button>
            <p className="empty-hint">
              JPEG, PNG, WebP, TIFF or RAW. Your photo stays on this device.
            </p>
          </div>
        ) : (
          <div className={`side-wrap${sideBySide && !comparing && !isCropMode ? ' active' : ''}`}>
            {sideBySide && !comparing && !isCropMode && (
              <div className="side-before">
                <canvas
                  ref={sideRef}
                  width={frameSize.width}
                  height={frameSize.height}
                  style={{ width: displaySize.width, height: displaySize.height }}
                  aria-label="Original before edits"
                />
                <span className="side-tag">Before</span>
              </div>
            )}
            <div
              ref={stageRef}
              className={`photo-stage${meta.hasTransparency ? ' has-alpha' : ''}`}
              style={{ width: displaySize.width, height: displaySize.height }}
            >
              <canvas
                ref={canvasRef}
                style={{ width: displaySize.width, height: displaySize.height }}
                aria-label={`Editing ${meta.name}`}
              />
              {sideBySide && !comparing && !isCropMode && (
                <span className="side-tag right">After</span>
              )}
              {!comparing && activeTool === 'repair' && visualizeSpots && (
                <canvas aria-hidden="true" className="clipping spots-map" ref={spotsRef} />
              )}

              {!comparing &&
                ['tone', 'color', 'detail', 'optics'].includes(activeTool) &&
                (shadows || highlights) && (
                  <canvas aria-hidden="true" className="clipping" ref={warning} />
                )}
              {!split && !comparing && ['mask', 'repair', 'color'].includes(activeTool) && (
                <React.Suspense fallback={null}>
                  <Drawing />
                </React.Suspense>
              )}
              {split && !comparing && !isCropMode && (
                <div className="split">
                  <canvas
                    ref={original}
                    width={frameSize.width}
                    height={frameSize.height}
                    style={{ clipPath: 'inset(0 ' + (100 - position) + '% 0 0)' }}
                  />
                  <span>Before</span>
                  <span>After</span>
                  <div style={{ left: position + '%' }}>
                    <ChevronsLeftRight />
                  </div>
                  <input
                    aria-label="Before and after divider"
                    type="range"
                    value={position}
                    onChange={(e) => setPosition(+e.target.value)}
                  />
                </div>
              )}
              {comparing && <div className="compare-pill">Original</div>}

              {isCropMode && !comparing && (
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
              )}

              {activeTool === 'text' && !split && !comparing && editState.texts.length > 0 && (
                <div
                  className="text-overlay-layer"
                  onPointerMove={moveTextDrag}
                  onPointerUp={endTextDrag}
                  onPointerCancel={endTextDrag}
                >
                  {editState.texts.map((item) => {
                    const estWidth = Math.max(
                      60,
                      item.text.length * ((item.size / 100) * displaySize.height) * 0.56,
                    );
                    const estHeight = Math.max(
                      36,
                      item.text.split('\n').length *
                        ((item.size / 100) * displaySize.height) *
                        1.25,
                    );
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`text-handle-box${selectedTextId === item.id ? ' selected' : ''}`}
                        aria-label={`Move text "${item.text.slice(0, 24)}". Use arrow keys to nudge.`}
                        style={{
                          left: `${item.x * 100}%`,
                          top: `${item.y * 100}%`,
                          width: Math.min(displaySize.width, estWidth + 20),
                          height: Math.min(displaySize.height, estHeight + 12),
                        }}
                        onPointerDown={(e) => startTextDrag(item.id, item.x, item.y, e)}
                        onKeyDown={(e) => handleTextKey(item.id, item.x, item.y, e)}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {loadingText && (
        <div className="loading-overlay" role="status" aria-live="polite">
          {loadingText}
        </div>
      )}
    </main>
  );
}
