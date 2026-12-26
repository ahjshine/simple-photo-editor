import { useEffect, type RefObject } from 'react';
import { ImagePlus } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

export function usePinchZoom(viewportRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let initial = 0;
    let scale = 1;
    const distance = (e: TouchEvent) =>
      Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      initial = distance(e);
      const current = useEditorStore.getState().zoom;
      scale = current === 'fit' ? 1 : current;
    };
    const move = (e: TouchEvent) => {
      if (!initial || e.touches.length !== 2) return;
      e.preventDefault();
      useEditorStore
        .getState()
        .setZoom(Math.min(3, Math.max(0.25, (scale * distance(e)) / initial)));
    };
    const end = () => {
      initial = 0;
    };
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
  }, [viewportRef]);
}

export function CanvasEmptyState({ onOpenPhoto }: { onOpenPhoto: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        <ImagePlus size={24} strokeWidth={1.75} />
      </div>
      <h2 className="empty-title">Drop a photo here</h2>
      <button type="button" className="btn-primary" onClick={onOpenPhoto}>
        Open photo
      </button>
      <p className="empty-hint">JPEG, PNG, WebP, TIFF or RAW. Your photo stays on this device.</p>
    </div>
  );
}
