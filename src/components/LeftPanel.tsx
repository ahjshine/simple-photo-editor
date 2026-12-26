import { useEffect, useState } from 'react';
import { belongs, sections, type Panel } from '../engine/developHelpers';
import {
  getCurrentTheme,
  subscribeSystemTheme,
  toggleTheme,
  type ThemeMode,
} from '../engine/theme';
import {
  Images,
  Spline,
  Palette,
  Aperture,
  ScanLine,
  ScanEye,
  Bandage,
  Layers,
  Crop,
  SlidersHorizontal,
  Blend,
  Type,
  FolderOpen,
  History,
  HelpCircle,
  Moon,
  Sun,
  Image as ImageIcon,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { DEFAULT_ADJUST, type ToolId } from '../types/editor';
import { formatDimensions } from '../engine/imageLoader';

type LeftPanelProps = {
  onLibrary: () => void;
  onOpenPhoto: () => void;
};

export const TOOLS: Array<{ id: ToolId; label: string; icon: typeof Crop; shortcut: string }> = [
  { id: 'crop', label: 'Crop', icon: Crop, shortcut: 'C' },
  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, shortcut: 'A' },
  { id: 'tone', label: 'Tone', icon: Spline, shortcut: 'Q' },
  { id: 'color', label: 'Color', icon: Palette, shortcut: 'H' },
  { id: 'detail', label: 'Detail', icon: Aperture, shortcut: 'D' },
  { id: 'optics', label: 'Optics', icon: ScanLine, shortcut: 'O' },
  { id: 'mask', label: 'Masks', icon: ScanEye, shortcut: 'M' },
  { id: 'repair', label: 'Retouch', icon: Bandage, shortcut: 'R' },
  { id: 'filters', label: 'Filters', icon: Blend, shortcut: 'F' },
  { id: 'text', label: 'Text', icon: Type, shortcut: 'T' },
  { id: 'versions', label: 'Versions', icon: Layers, shortcut: 'V' },
];

export function LeftPanel({ onOpenPhoto, onLibrary }: LeftPanelProps) {
  const meta = useEditorStore((s) => s.meta);
  const thumbDataUrl = useEditorStore((s) => s.thumbDataUrl);
  const activeTool = useEditorStore((s) => s.activeTool);
  const editState = useEditorStore((s) => s.editState);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setHistoryOpen = useEditorStore((s) => s.setHistoryOpen);
  const setHelpOpen = useEditorStore((s) => s.setHelpOpen);
  const [theme, setTheme] = useState<ThemeMode>(() => getCurrentTheme());

  useEffect(() => subscribeSystemTheme(setTheme), []);

  const hasCropEdits =
    editState.crop !== null ||
    editState.rotation !== 0 ||
    editState.straighten !== 0 ||
    editState.flip.x ||
    editState.flip.y;

  const hasAdjustEdits = Object.keys(DEFAULT_ADJUST).some(
    (k) => editState.adjust[k as keyof typeof DEFAULT_ADJUST] !== 0,
  );

  const hasFilterEdits = editState.filter !== null;
  const hasTextEdits = editState.texts.length > 0;

  const badgeMap: Partial<Record<ToolId, boolean>> = {
    crop: hasCropEdits,
    adjust: hasAdjustEdits,
    filters: hasFilterEdits,
    text: hasTextEdits,
  };

  return (
    <aside className="panel left-panel" aria-label="Tools and file">
      <div className="file-header">
        <div className="file-thumb" aria-hidden="true">
          {thumbDataUrl ? (
            <img src={thumbDataUrl} alt="" />
          ) : (
            <ImageIcon size={18} strokeWidth={1.75} />
          )}
        </div>
        <div className="file-meta">
          <h1 className="file-name" title={meta?.name ?? 'Photo Editor'}>
            {meta ? meta.name : 'Photo Editor'}
          </h1>
          <p className="file-dims">
            {meta ? formatDimensions(meta.width, meta.height) : 'No photo open'}
          </p>
        </div>
      </div>

      <nav className="tool-list" aria-label="Editing tools">
        {TOOLS.map(({ id, label, icon: Icon, shortcut }) => {
          const selected = activeTool === id;
          return (
            <button
              key={id}
              type="button"
              className="tool-row"
              aria-pressed={selected}
              aria-label={label}
              title={`${label} (${shortcut})`}
              onClick={() => setActiveTool(id)}
            >
              <Icon size={18} strokeWidth={1.75} />
              <span className="tool-label">{label}</span>
              {(badgeMap[id] ||
                (id in sections &&
                  Object.keys(editState.develop).some((k) => belongs(id as Panel, k)))) && (
                <span className="tool-badge" aria-label="Edited" />
              )}
            </button>
          );
        })}
      </nav>

      <div className="left-footer">
        {' '}
        <button className="footer-btn" title="Library" aria-label="Library" onClick={onLibrary}>
          <Images size={18} strokeWidth={1.75} />
          <span className="tool-label">Library</span>
        </button>
        <button
          type="button"
          className="footer-btn"
          title="Open photo (Ctrl/Cmd+O)"
          onClick={onOpenPhoto}
        >
          <FolderOpen size={18} strokeWidth={1.75} />
          <span className="tool-label">Open photo</span>
        </button>
        <button
          type="button"
          className="footer-btn"
          title="History"
          onClick={() => setHistoryOpen(true)}
        >
          <History size={18} strokeWidth={1.75} />
          <span className="tool-label">History</span>
        </button>
        <button
          type="button"
          className="footer-btn"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={theme === 'dark'}
          onClick={() => setTheme(toggleTheme())}
        >
          {theme === 'dark' ? (
            <Sun size={18} strokeWidth={1.75} />
          ) : (
            <Moon size={18} strokeWidth={1.75} />
          )}
          <span className="tool-label">{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
        </button>
        <button
          type="button"
          className="footer-btn"
          title="Help and shortcuts"
          onClick={() => setHelpOpen(true)}
        >
          <HelpCircle size={18} strokeWidth={1.75} />
          <span className="tool-label">Help</span>
        </button>
      </div>
    </aside>
  );
}
