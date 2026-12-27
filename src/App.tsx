import React, { useCallback, useEffect, useRef } from 'react';
import { Images, FolderOpen, Moon, Sun } from 'lucide-react';
import { useDevelop } from './store/useDevelop';
import { sections, type Panel } from './engine/developHelpers';
import { getCurrentTheme, subscribeSystemTheme, toggleTheme, type ThemeMode } from './engine/theme';
import { LeftPanel } from './components/LeftPanel';
import { TOOLS } from './components/tools';
import { FilterStrip } from './components/FilterStrip';
import { Toolbar } from './components/Toolbar';
import { CanvasStage } from './components/CanvasStage';
import { RightPanel } from './components/RightPanel';
import { CatalogueModal, ConfirmReplaceModal, HelpModal, HistoryModal } from './components/Modals';
import { ToastStack } from './components/ToastStack';
import { useEditorStore } from './store/useEditorStore';
import { useUiExtras } from './store/useUiExtras';
import { loadCatalogue } from './data/presets';
import { loadSavedCustomFonts } from './engine/customFonts';

const Library = React.lazy(async () => ({
  default: (await import('./components/Library')).Library,
}));
const DevelopPanel = React.lazy(async () => ({
  default: (await import('./components/DevelopPanel')).DevelopPanel,
}));
const ExportModal = React.lazy(async () => ({
  default: (await import('./components/ExportModal')).ExportModal,
}));
const CommandPalette = React.lazy(async () => ({
  default: (await import('./components/CommandPalette')).CommandPalette,
}));
const DEVELOP_PANELS = new Set(Object.keys(sections));

export function App() {
  useDevelop();
  const exportOpen = useEditorStore((s) => s.exportOpen);
  const [library, setLibrary] = React.useState(false);
  const [theme, setTheme] = React.useState<ThemeMode>(() => getCurrentTheme());
  useEffect(() => subscribeSystemTheme(setTheme), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTool = useEditorStore((s) => s.activeTool);
  const commandOpen = useUiExtras((s) => s.commandOpen);
  const meta = useEditorStore((s) => s.meta);
  const [splitState, setSplitState] = React.useState<{ key: string; value: boolean }>({
    key: '',
    value: false,
  });
  const splitKey = `${meta?.name ?? ''}:${meta?.width ?? 0}:${meta?.height ?? 0}:${activeTool}`;
  const split = splitState.key === splitKey ? splitState.value : false;
  const setSplit = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setSplitState((prev) => {
        const cur = prev.key === splitKey ? prev.value : false;
        return { key: splitKey, value: typeof next === 'function' ? next(cur) : next };
      }),
    [splitKey],
  );
  useEffect(() => {
    const tab = document.querySelector<HTMLElement>('.mobile-tab[aria-pressed=true]');
    if (tab?.offsetWidth) tab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeTool]);
  const hasUnsavedChanges = useEditorStore((s) => s.hasUnsavedChanges);
  const openFile = useEditorStore((s) => s.openFile);
  const restoreSavedSession = useEditorStore((s) => s.restoreSavedSession);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setComparing = useEditorStore((s) => s.setComparing);
  const setExportOpen = useEditorStore((s) => s.setExportOpen);

  // Restore unfinished session and saved custom fonts from IndexedDB on mount
  useEffect(() => {
    void restoreSavedSession();
    void loadSavedCustomFonts();
  }, [restoreSavedSession]);

  // Warn before closing tab with unsaved edits
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const triggerOpen = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void openFile(file);
    }
    e.target.value = '';
  };

  // Global keyboard shortcuts per refuidesign.md §10
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        void loadCatalogue().finally(() => {
          const ui = useUiExtras.getState();
          ui.setCommandOpen(!ui.commandOpen);
        });
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        triggerOpen();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (useEditorStore.getState().meta) {
          setExportOpen(true);
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (isTypingTarget(e.target)) return;

      if (e.key === '\\' && useEditorStore.getState().meta) {
        e.preventDefault();
        setComparing(true);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'y' && !mod && useEditorStore.getState().meta) {
        e.preventDefault();
        if (e.shiftKey) {
          useUiExtras.getState().setSideBySide(false);
          setSplit((v) => !v);
        } else {
          setSplit(false);
          const ui = useUiExtras.getState();
          ui.setSideBySide(!ui.sideBySide);
        }
        return;
      }
      const match = TOOLS.find((t) => t.shortcut.toLowerCase() === lower);
      if (match && !mod) {
        setActiveTool(match.id);
        return;
      }
      if (!mod && e.key === '0') setZoom('fit');
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\') {
        setComparing(false);
      }
    };

    const onBlur = () => setComparing(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [redo, setActiveTool, setComparing, setExportOpen, setSplit, setZoom, undo]);

  return (
    <div className="app" data-tool={activeTool} data-photo={!!meta}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.dng,.cr2,.cr3,.arw,.nef,.raf,.orf,.rw2,.pef,.srw,.tiff,.tif,.jxl"
        hidden
        aria-label="Choose a photo"
        onChange={handleFileChange}
      />

      <LeftPanel onOpenPhoto={triggerOpen} onLibrary={() => setLibrary(true)} />

      <div className="center">
        <Toolbar split={split} toggle={() => setSplit(!split)} />
        <CanvasStage onOpenPhoto={triggerOpen} split={split} />
        {activeTool === 'filters' && meta && <FilterStrip />}
      </div>

      {DEVELOP_PANELS.has(activeTool) ? (
        <React.Suspense fallback={<aside className="inspector" />}>
          <DevelopPanel key={activeTool} tool={activeTool as Panel} />
        </React.Suspense>
      ) : (
        <RightPanel />
      )}

      {/* Mobile bottom tool bar (< 768px) */}
      <nav className="mobile-bottom-bar" aria-label="Editing tools">
        <h1 className="sr-only">Photo editor</h1>
        <button type="button" className="mobile-tab" onClick={triggerOpen}>
          <FolderOpen size={18} strokeWidth={1.75} />
          <span>Open</span>
        </button>
        {[...TOOLS]
          .sort((a, b) => Number(DEVELOP_PANELS.has(a.id)) - Number(DEVELOP_PANELS.has(b.id)))
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="mobile-tab"
              aria-pressed={activeTool === id}
              onClick={() => setActiveTool(id)}
            >
              <Icon size={18} strokeWidth={1.75} />
              <span>{label}</span>
            </button>
          ))}
        <button
          type="button"
          className="mobile-tab"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={theme === 'dark'}
          onClick={() => setTheme(toggleTheme())}
        >
          {theme === 'dark' ? (
            <Sun size={18} strokeWidth={1.75} />
          ) : (
            <Moon size={18} strokeWidth={1.75} />
          )}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
        <button
          className="mobile-tab"
          aria-label="Library"
          title="Library"
          onClick={() => setLibrary(true)}
        >
          <Images size={18} />
          Library
        </button>
      </nav>
      {library && (
        <React.Suspense fallback={null}>
          <Library close={() => setLibrary(false)} />
        </React.Suspense>
      )}

      {exportOpen && (
        <React.Suspense fallback={null}>
          <ExportModal />
        </React.Suspense>
      )}
      <HistoryModal />
      <HelpModal />
      <CatalogueModal />
      <ConfirmReplaceModal />
      {commandOpen && (
        <React.Suspense fallback={null}>
          <CommandPalette
            onOpenPhoto={triggerOpen}
            onLibrary={() => setLibrary(true)}
            onToggleSplit={() => setSplit((v) => !v)}
          />
        </React.Suspense>
      )}
      <ToastStack />
    </div>
  );
}
