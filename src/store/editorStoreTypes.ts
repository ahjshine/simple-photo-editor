import type { AdjustKey, CropRect, EditState, PhotoMeta, TextItem, ToolId } from '../types/editor';
import { saveSession } from '../engine/persistence';

export type HistoryEntry = {
  label: string;
  state: EditState;
  timestamp: number;
};

export type ToastMessage = {
  id: string;
  text: string;
  kind: 'info' | 'error';
};

export type EditorStore = {
  developed: HTMLCanvasElement | null;
  developing: boolean;
  // Photo
  photoBlob: Blob | null;
  bitmap: ImageBitmap | null;
  previewSource: HTMLCanvasElement | null;
  meta: PhotoMeta | null;
  thumbDataUrl: string | null;
  sessionRestored: boolean;

  // Loading & errors
  loadingText: string | null;
  toasts: ToastMessage[];

  // Editing & history
  activeTool: ToolId;
  editState: EditState;
  history: HistoryEntry[];
  historyIndex: number;
  hasUnsavedChanges: boolean;

  // Crop draft (not committed until Apply)
  cropDraft: {
    crop: CropRect | null;
    rotation: 0 | 90 | 180 | 270;
    straighten: number;
    flip: { x: boolean; y: boolean };
    ratio: 'free' | 'original' | '1:1' | '4:5' | '5:7' | '2:3' | '4:3' | '16:9' | '16:10';
  } | null;

  // View
  zoom: number | 'fit';
  comparing: boolean;
  selectedTextId: string | null;
  mobileSheetOpen: boolean;

  // Modals
  exportOpen: boolean;
  historyOpen: boolean;
  helpOpen: boolean;
  catalogueOpen: boolean;
  confirmReplaceFile: File | null;

  // Filter strip controls
  filterQuery: string;
  filterSort: 'new' | 'views' | 'az';
  filterCategory: 'all' | 'warm' | 'cool' | 'film' | 'vivid' | 'moody' | 'cinematic';

  // Actions
  setActiveTool: (tool: ToolId) => void;
  setMobileSheetOpen: (open: boolean) => void;
  openFile: (file: File, force?: boolean) => Promise<void>;
  confirmReplace: () => Promise<void>;
  cancelReplace: () => void;
  restoreSavedSession: () => Promise<void>;
  discardSession: () => Promise<void>;

  commitState: (next: EditState, label: string) => void;
  previewAdjust: (key: AdjustKey, value: number) => void;
  commitAdjust: (label?: string) => void;
  resetAdjust: () => void;

  setFilter: (presetId: string | null, name?: string) => void;
  previewFilterIntensity: (intensity: number) => void;
  commitFilterIntensity: () => void;
  resetFilters: () => void;

  initCropDraft: () => void;
  updateCropDraft: (patch: Partial<NonNullable<EditorStore['cropDraft']>>) => void;
  applyCropDraft: () => void;
  cancelCropDraft: () => void;
  resetCrop: () => void;

  addText: () => void;
  selectText: (id: string | null) => void;
  updateText: (
    id: string,
    patch: Partial<TextItem>,
    recordHistory?: boolean,
    label?: string,
  ) => void;
  commitTextChange: (label?: string) => void;
  deleteText: (id: string) => void;
  resetTexts: () => void;

  undo: () => void;
  redo: () => void;
  jumpToHistory: (index: number) => void;
  setZoom: (zoom: number | 'fit') => void;
  setComparing: (comparing: boolean) => void;

  setExportOpen: (open: boolean) => void;
  markExported: () => void;
  setHistoryOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  setCatalogueOpen: (open: boolean) => void;

  setFilterQuery: (q: string) => void;
  setFilterSort: (s: 'new' | 'views' | 'az') => void;
  setFilterCategory: (c: EditorStore['filterCategory']) => void;

  showToast: (text: string, kind?: 'info' | 'error') => void;
  dismissToast: (id: string) => void;
};

export function createDefaultTextItem(): TextItem {
  return {
    id: `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text: 'Your text',
    x: 0.5,
    y: 0.5,
    font: 'Inter',
    size: 7,
    color: '#FFFFFF',
    align: 'center',
    opacity: 100,
  };
}

let saveTimer: number | undefined;
export function clearPendingSave() {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
}
export function scheduleSave(blob: Blob | null, meta: PhotoMeta | null, editState: EditState) {
  clearPendingSave();
  if (!blob || !meta) return;
  saveTimer = window.setTimeout(() => {
    void saveSession(blob, meta, editState);
  }, 500);
}
