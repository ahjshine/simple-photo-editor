import { useEffect, useMemo, useState } from 'react';
import { X, ExternalLink } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { ALL_TIER1_PRESETS, TIER2_DEMOS, formatViews } from '../data/presets';

export function HistoryModal() {
  const open = useEditorStore((s) => s.historyOpen);
  const setOpen = useEditorStore((s) => s.setHistoryOpen);
  const history = useEditorStore((s) => s.history);
  const historyIndex = useEditorStore((s) => s.historyIndex);
  const jumpToHistory = useEditorStore((s) => s.jumpToHistory);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-title"
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div className="modal">
        <div className="modal-header">
          <h2 id="history-title" className="modal-title">
            History
          </h2>
          <button
            type="button"
            className="tb-btn"
            aria-label="Close history"
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="modal-body">
          <div className="history-list">
            {history.map((entry, idx) => (
              <button
                key={`${entry.timestamp}-${idx}`}
                type="button"
                className={`history-row${idx > historyIndex ? ' future' : ''}`}
                aria-current={idx === historyIndex ? 'true' : undefined}
                onClick={() => {
                  jumpToHistory(idx);
                  setOpen(false);
                }}
              >
                <span>{entry.label}</span>
                <span className="inspector-hint">{idx === 0 ? 'Start' : `Step ${idx}`}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['Open photo', '⌘ / Ctrl + O'],
  ['Undo', '⌘ / Ctrl + Z'],
  ['Redo', '⌘ / Ctrl + Shift + Z'],
  ['Export', '⌘ / Ctrl + S'],
  ['Crop tool', 'C'],
  ['Adjust tool', 'A'],
  ['Tone tool', 'Q'],
  ['Color tool', 'H'],
  ['Detail tool', 'D'],
  ['Optics tool', 'O'],
  ['Masks tool', 'M'],
  ['Retouch tool', 'R'],
  ['Filters tool', 'F'],
  ['Text tool', 'T'],
  ['Versions tool', 'V'],
  ['Fit photo', '0'],
  ['Compare original', 'Hold \\'],
  ['Reset slider', 'Double-click label'],
  ['Step slider by 10', 'Shift + Arrow'],
];

export function HelpModal() {
  const open = useEditorStore((s) => s.helpOpen);
  const setOpen = useEditorStore((s) => s.setHelpOpen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div className="modal">
        <div className="modal-header">
          <h2 id="help-title" className="modal-title">
            Help & shortcuts
          </h2>
          <button
            type="button"
            className="tb-btn"
            aria-label="Close help"
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="modal-body">
          <p className="inspector-hint" style={{ fontSize: '0.8125rem' }}>
            Every edit runs locally in your browser. Your original file is never changed or uploaded.
            Unfinished sessions are saved on this device until you open a new photo.
          </p>
          <p className="inspector-hint">
            Choose Split view and drag the divider across your photo. Select a filter’s name above
            Intensity to see its settings. The catalogue includes 111 captured recipes and 98
            interpretations based on titles with no recorded values.
          </p>
          <p className="inspector-hint">
            Hold Compare to see the original, or press and hold the backslash key.
          </p>
          <p className="inspector-hint">
            Use Library to organize photos locally. Save named versions or copy edits under Versions.
            LightCraft processes the controls on this canvas. Keep your originals and export before
            clearing site data.
          </p>
          <div className="shortcut-table">
            {SHORTCUTS.map(([label, key]) => (
              <div className="shortcut-row" key={label}>
                <span>{label}</span>
                <span className="kbd">{key}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CatalogueModal() {
  const open = useEditorStore((s) => s.catalogueOpen);
  const setOpen = useEditorStore((s) => s.setCatalogueOpen);
  const setFilter = useEditorStore((s) => s.setFilter);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const meta = useEditorStore((s) => s.meta);
  const showToast = useEditorStore((s) => s.showToast);

  const [tab, setTab] = useState<'runnable' | 'panels' | 'tier2'>('runnable');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'new' | 'views' | 'az'>('new');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const tier1Filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = ALL_TIER1_PRESETS.filter((p) => {
      if (tab === 'runnable' && !p.runnable) return false;
      if (tab === 'panels' && p.runnable) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.rawSettings.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    if (sort === 'views') list = [...list].sort((a, b) => b.views - a.views);
    else if (sort === 'az') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else list = [...list].sort((a, b) => b.date.localeCompare(a.date));
    return list;
  }, [open, tab, query, sort]);

  const tier2Filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TIER2_DEMOS;
    return TIER2_DEMOS.filter((d) => d.caption.toLowerCase().includes(q));
  }, [open, query]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cat-title"
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
    >
      <div className="modal wide">
        <div className="modal-header">
          <h2 id="cat-title" className="modal-title">
            @ayitsphotography preset catalogue
          </h2>
          <button
            type="button"
            className="tb-btn"
            aria-label="Close catalogue"
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body">
          <div className="filter-strip-bar">
            <button
              type="button"
              className="chip"
              aria-pressed={tab === 'runnable'}
              onClick={() => setTab('runnable')}
            >
              Numeric recipes (111)
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={tab === 'panels'}
              onClick={() => setTab('panels')}
            >
              Interpretations (98)
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={tab === 'tier2'}
              onClick={() => setTab('tier2')}
            >
              Tier 2 demos (17)
            </button>
          </div>

          <div className="filter-strip-bar">
            <input
              type="search"
              className="filter-search"
              style={{ maxWidth: 'none' }}
              placeholder="Search looks or settings…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {tab !== 'tier2' && (
              <select
                className="filter-select"
                value={sort}
                onChange={(e) => setSort(e.target.value as 'new' | 'views' | 'az')}
              >
                <option value="new">Newest first</option>
                <option value="views">Most viewed</option>
                <option value="az">Look A–Z</option>
              </select>
            )}
          </div>

          <div className="cat-list">
            {tab === 'tier2'
              ? tier2Filtered.map((demo, idx) => (
                  <div className="cat-row" key={`${demo.reelUrl}-${idx}`}>
                    <div>
                      <p className="cat-name">{demo.date}</p>
                      <p className="cat-settings">{demo.caption}</p>
                    </div>
                    <div className="cat-actions">
                      <a
                        className="inline-link"
                        href={demo.reelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Reel <ExternalLink size={12} strokeWidth={2} />
                      </a>
                    </div>
                  </div>
                ))
              : tier1Filtered.map((p) => (
                  <div className="cat-row" key={p.id}>
                    <div>
                      <p className="cat-name">
                        {p.number}. {p.name}
                      </p>
                      <p className="cat-meta">
                        {p.date} · {formatViews(p.views)}
                      </p>
                      <p className="cat-settings">
                        {!p.runnable && 'Interpretation based on the title. '}
                        {p.rawSettings}
                      </p>
                    </div>
                    <div className="cat-actions">
                      {
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={!meta}
                          onClick={() => {
                            setFilter(p.id, p.name);
                            setActiveTool('filters');
                            setOpen(false);
                            showToast(`Applied ${p.name}`);
                          }}
                        >
                          Apply
                        </button>
                      }
                      <a
                        className="inline-link"
                        href={p.reelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Reel <ExternalLink size={12} strokeWidth={2} />
                      </a>
                    </div>
                  </div>
                ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ConfirmReplaceModal() {
  const file = useEditorStore((s) => s.confirmReplaceFile);
  const confirmReplace = useEditorStore((s) => s.confirmReplace);
  const cancelReplace = useEditorStore((s) => s.cancelReplace);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelReplace();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, cancelReplace]);

  if (!file) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replace-title"
      onClick={(e) => e.target === e.currentTarget && cancelReplace()}
    >
      <div className="modal">
        <div className="modal-header">
          <h2 id="replace-title" className="modal-title">
            Replace current photo?
          </h2>
        </div>
        <div className="modal-body">
          <p className="inspector-hint" style={{ fontSize: '0.875rem', color: 'var(--text)' }}>
            You have unsaved edits. Opening <strong>{file.name}</strong> will discard them unless you
            export first.
          </p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={cancelReplace}>
            Keep editing
          </button>
          <button type="button" className="btn-danger-ghost" onClick={() => void confirmReplace()}>
            Discard & open
          </button>
        </div>
      </div>
    </div>
  );
}
