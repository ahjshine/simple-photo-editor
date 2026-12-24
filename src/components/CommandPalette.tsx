import { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { createDefaultEditState } from '../types/editor';
import { useUiExtras } from '../store/useUiExtras';
import { ALL_TIER1_PRESETS, loadCatalogue } from '../data/presets';
import { presets as lcPresets } from '../data/looks.json';
import controlSpecs from '../data/controls.json';
import { flatten } from '../engine/presetFiles';
import { runJsonlBatch, type CommandContext } from '../engine/commandRegistry';
import { change } from '../engine/developHelpers';
import { TOOLS } from './LeftPanel';
import { useDialogA11y } from './useDialogA11y';

type CommandItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function CommandPalette({
  onOpenPhoto,
  onLibrary,
  onToggleSplit,
}: {
  onOpenPhoto: () => void;
  onLibrary: () => void;
  onToggleSplit: () => void;
}) {
  const open = useUiExtras((s) => s.commandOpen);
  const setOpen = useUiExtras((s) => s.setCommandOpen);
  const sideBySide = useUiExtras((s) => s.sideBySide);
  const setSideBySide = useUiExtras((s) => s.setSideBySide);
  const meta = useEditorStore((s) => s.meta);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);
  const setHistoryOpen = useEditorStore((s) => s.setHistoryOpen);
  const setHelpOpen = useEditorStore((s) => s.setHelpOpen);
  const setFilter = useEditorStore((s) => s.setFilter);
  const setZoom = useEditorStore((s) => s.setZoom);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const showToast = useEditorStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [jsonlInput, setJsonlInput] = useState('{"cmd":"command.list"}\n{"cmd":"photo.get"}');
  const [jsonlOut, setJsonlOut] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(open, dialogRef, () => {
    setQuery('');
    setConsoleOpen(false);
    setOpen(false);
  });

  const runConsole = async () => {
    await loadCatalogue();
    const ctx: CommandContext = {
      getPhotoMeta: () => {
        const m = useEditorStore.getState().meta;
        return m ? { name: m.name, width: m.width, height: m.height, mimeType: m.mimeType } : null;
      },
      getEditState: () => useEditorStore.getState().editState,
      listControls: () =>
        controlSpecs.map((c) => ({ path: c.path, label: c.label, group: c.group })),
      listPresets: () => lcPresets.map((p) => ({ id: p.id, name: p.name, group: p.group })),
      applyEdit: (patch, label) => {
        const s = useEditorStore.getState();
        const next = structuredClone(s.editState);
        if (patch.adjust) Object.assign(next.adjust, patch.adjust);
        if (patch.develop) Object.assign(next.develop, patch.develop);
        if (patch.rotation !== undefined) next.rotation = patch.rotation;
        if (patch.straighten !== undefined) next.straighten = patch.straighten;
        s.commitState(next, label);
      },
      setFilter: (id, intensity = 100) => {
        const s = useEditorStore.getState();
        if (!id) {
          s.setFilter(null);
          return;
        }
        const match = ALL_TIER1_PRESETS.find((p) => p.id === id);
        if (match) {
          s.setFilter(match.id, match.name);
          if (intensity !== 100) {
            s.previewFilterIntensity(intensity);
            s.commitFilterIntensity();
          }
        }
      },
      setTool: (tool) => useEditorStore.getState().setActiveTool(tool),
      setView: (view) => {
        if (view.zoom !== undefined) useEditorStore.getState().setZoom(view.zoom);
        if (view.sideBySide !== undefined) useUiExtras.getState().setSideBySide(view.sideBySide);
        if (view.split !== undefined) {
          onToggleSplit();
        }
      },
      undo: () => useEditorStore.getState().undo(),
      redo: () => useEditorStore.getState().redo(),
      reset: () => useEditorStore.getState().commitState(createDefaultEditState(), 'Reset edits'),
    };
    const results = runJsonlBatch(jsonlInput, ctx);
    setJsonlOut(results.map((r) => JSON.stringify(r)).join('\n'));
  };

  const items = useMemo<CommandItem[]>(() => {
    if (!open) return [];
    const base: CommandItem[] = [
      {
        id: 'jsonl',
        group: 'Automation',
        label: 'Open JSONL command console',
        hint: 'JSONL',
        run: () => setConsoleOpen(true),
      },
      { id: 'open', group: 'File', label: 'Open photo', hint: '⌘/Ctrl+O', run: onOpenPhoto },
      { id: 'lib', group: 'File', label: 'Open library', run: onLibrary },
      ...(meta
        ? [
            {
              id: 'export',
              group: 'File',
              label: 'Export photo',
              hint: '⌘/Ctrl+S',
              run: () => setExportOpen(true),
            },
            { id: 'undo', group: 'Edit', label: 'Undo', hint: '⌘/Ctrl+Z', run: undo },
            { id: 'redo', group: 'Edit', label: 'Redo', hint: '⌘/Ctrl+Shift+Z', run: redo },
            {
              id: 'bw',
              group: 'Edit',
              label: 'Toggle Black & White',
              run: () => {
                const s = useEditorStore.getState();
                s.previewAdjust('saturation', s.editState.adjust.saturation === -100 ? 0 : -100);
                s.commitAdjust('Black and white');
              },
            },
            {
              id: 'side',
              group: 'View',
              label: 'Toggle side-by-side Before/After',
              hint: 'Y',
              run: () => setSideBySide(!sideBySide),
            },
            {
              id: 'split',
              group: 'View',
              label: 'Toggle split view divider',
              hint: 'Shift+Y',
              run: onToggleSplit,
            },
            {
              id: 'fit',
              group: 'View',
              label: 'Fit photo to screen',
              hint: '0',
              run: () => setZoom('fit'),
            },
          ]
        : []),
      ...TOOLS.map((t) => ({
        id: 'tool-' + t.id,
        group: 'Tools',
        label: t.label,
        hint: t.shortcut,
        run: () => setActiveTool(t.id),
      })),
      { id: 'history', group: 'View', label: 'History', run: () => setHistoryOpen(true) },
      { id: 'help', group: 'View', label: 'Help & shortcuts', run: () => setHelpOpen(true) },
      ...(meta
        ? lcPresets.map((p) => ({
            id: 'lc-' + p.id,
            group: 'LightCraft presets',
            label: p.name,
            run: () => {
              change(flatten(p.settings), p.name);
              showToast('Applied ' + p.name);
            },
          }))
        : []),
      ...(meta
        ? ALL_TIER1_PRESETS.slice(0, 209).map((p) => ({
            id: 'flt-' + p.id,
            group: 'Filters',
            label: p.name,
            hint: p.runnable ? p.category : 'Interpretation',
            run: () => {
              setFilter(p.id, p.name);
              setActiveTool('filters');
            },
          }))
        : []),
    ];
    return base;
  }, [
    open,
    meta,
    sideBySide,
    onOpenPhoto,
    onLibrary,
    onToggleSplit,
    setExportOpen,
    setHistoryOpen,
    setHelpOpen,
    setActiveTool,
    setFilter,
    setZoom,
    setSideBySide,
    undo,
    redo,
    showToast,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 28);
    return items
      .filter((it) => it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q))
      .slice(0, 40);
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setQuery('');
          setOpen(false);
        }
      }}
    >
      <div className="modal command-modal" ref={dialogRef}>
        {consoleOpen ? (
          <div className="jsonl-console">
            <div className="modal-header">
              <h2 className="modal-title">JSONL command console</h2>
              <button
                type="button"
                className="tb-btn"
                aria-label="Close command console"
                onClick={() => setConsoleOpen(false)}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
            <div className="modal-body">
              <label className="form-field">
                <span className="form-label">Commands (one JSON object per line)</span>
                <textarea
                  className="jsonl-textarea"
                  rows={5}
                  aria-label="JSONL commands"
                  value={jsonlInput}
                  onChange={(e) => setJsonlInput(e.target.value)}
                />
              </label>
              <div className="action-row">
                <button type="button" className="btn-primary" onClick={() => void runConsole()}>
                  Run batch
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setConsoleOpen(false)}
                >
                  Back to palette
                </button>
              </div>
              {jsonlOut && (
                <pre className="jsonl-output" role="status" aria-label="JSONL output">
                  {jsonlOut}
                </pre>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="command-head">
              <Search size={16} strokeWidth={1.75} aria-hidden="true" />
              <input
                type="search"
                className="command-input"
                placeholder="Jump to tool, preset, filter, or action…"
                aria-label="Search commands"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filtered[0]) {
                    e.preventDefault();
                    void loadCatalogue().finally(() => {
                      const target = filtered[0];
                      target.run();
                      if (target.id !== 'jsonl') {
                        setQuery('');
                        setOpen(false);
                      }
                    });
                  }
                }}
              />
              <button
                type="button"
                className="tb-btn"
                aria-label="Close command palette"
                onClick={() => {
                  setQuery('');
                  setConsoleOpen(false);
                  setOpen(false);
                }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
            <div className="command-list" role="listbox" aria-label="Matching commands">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="command-row"
                  onClick={() => {
                    item.run();
                    if (item.id !== 'jsonl') {
                      setQuery('');
                      setOpen(false);
                    }
                  }}
                >
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.group}</small>
                  </span>
                  {item.hint && <span className="kbd">{item.hint}</span>}
                </button>
              ))}
              {!filtered.length && <p className="inspector-hint">No matching commands.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
