import {
  Undo2,
  Redo2,
  Eye,
  Columns2,
  LayoutGrid,
  ZoomOut,
  ZoomIn,
  Download,
  Search,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { useUiExtras } from '../store/useUiExtras';
import { loadCatalogue } from '../data/presets';

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];

export function Toolbar({ split, toggle }: { split: boolean; toggle: () => void }) {
  const crop = useEditorStore((s) => s.activeTool === 'crop');
  const sideBySide = useUiExtras((s) => s.sideBySide);
  const setSideBySide = useUiExtras((s) => s.setSideBySide);
  const setCommandOpen = useUiExtras((s) => s.setCommandOpen);
  const meta = useEditorStore((s) => s.meta);
  const historyIndex = useEditorStore((s) => s.historyIndex);
  const historyLength = useEditorStore((s) => s.history.length);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const zoom = useEditorStore((s) => s.zoom);
  const setZoom = useEditorStore((s) => s.setZoom);
  const comparing = useEditorStore((s) => s.comparing);
  const setComparing = useEditorStore((s) => s.setComparing);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);

  const canUndo = Boolean(meta) && historyIndex > 0;
  const canRedo = Boolean(meta) && historyIndex < historyLength - 1;
  const zoomNumeric = zoom === 'fit' ? 1 : zoom;

  const handleZoomOut = () => {
    const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoomNumeric - 0.01);
    setZoom(prev ?? 0.25);
  };

  const handleZoomIn = () => {
    const next = ZOOM_STEPS.find((z) => z > zoomNumeric + 0.01);
    setZoom(next ?? 3);
  };

  const zoomText = zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`;

  return (
    <div className="toolbar-wrap" role="region" aria-label="Editing actions">
      <div className="toolbar" role="toolbar" aria-label="Editor actions">
        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
            onClick={undo}
          >
            <Undo2 size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tb-btn"
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            onClick={redo}
          >
            <Redo2 size={18} strokeWidth={1.75} />
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            disabled={!meta}
            aria-pressed={comparing}
            aria-label="Hold to compare with original"
            title="Hold to compare (\)"
            onPointerDown={() => meta && setComparing(true)}
            onPointerUp={() => setComparing(false)}
            onBlur={() => setComparing(false)}
            onPointerLeave={() => setComparing(false)}
            onPointerCancel={() => setComparing(false)}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && meta) {
                e.preventDefault();
                setComparing(true);
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                setComparing(false);
              }
            }}
          >
            <Eye size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tb-btn compare"
            title="Split view (Shift+Y)"
            aria-label="Split view"
            disabled={!meta || crop}
            aria-pressed={split}
            onClick={() => {
              if (!split) setSideBySide(false);
              toggle();
            }}
          >
            <Columns2 size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tb-btn compare"
            title="Side-by-side Before/After (Y)"
            aria-label="Side-by-side view"
            disabled={!meta || crop}
            aria-pressed={sideBySide}
            onClick={() => {
              if (!sideBySide && split) toggle();
              setSideBySide(!sideBySide);
            }}
          >
            <LayoutGrid size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tb-btn compare"
            title="Command palette (Ctrl/Cmd+K)"
            aria-label="Command palette"
            onClick={() => {
              void loadCatalogue().finally(() => setCommandOpen(true));
            }}
          >
            <Search size={17} strokeWidth={1.75} />
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <div className="tb-group">
          <button
            type="button"
            className="tb-btn"
            disabled={!meta}
            aria-label="Zoom out"
            title="Zoom out"
            onClick={handleZoomOut}
          >
            <ZoomOut size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="tb-zoom-label"
            disabled={!meta}
            aria-label={`Zoom ${zoomText}. Click to fit photo.`}
            title="Fit to screen (0)"
            onClick={() => setZoom('fit')}
          >
            {zoomText}
          </button>
          <button
            type="button"
            className="tb-btn"
            disabled={!meta}
            aria-label="Zoom in"
            title="Zoom in"
            onClick={handleZoomIn}
          >
            <ZoomIn size={18} strokeWidth={1.75} />
          </button>
        </div>

        <span className="tb-divider" aria-hidden="true" />

        <button
          type="button"
          className="btn-primary"
          disabled={!meta}
          title="Export photo (Ctrl/Cmd+S)"
          aria-label="Export"
          onClick={() => setExportOpen(true)}
        >
          <Download size={16} strokeWidth={2} />
          <span>Export</span>
        </button>
      </div>
    </div>
  );
}
