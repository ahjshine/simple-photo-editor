import { ImagePlus } from 'lucide-react';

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
