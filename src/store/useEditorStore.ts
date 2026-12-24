import { loadCatalogue } from '../data/presets';
import { create } from 'zustand';
import {
  DEFAULT_ADJUST,
  cloneEditState,
  createDefaultEditState,
  editStatesEqual,
} from '../types/editor';
import { decodePhotoBlob, loadPhotoFile, PhotoLoadError } from '../engine/imageLoader';
import { clearSession, loadSession } from '../engine/persistence';
import {
  clearPendingSave,
  createDefaultTextItem,
  scheduleSave,
  type EditorStore,
  type HistoryEntry,
  type ToastMessage,
} from './editorStoreTypes';

export type { HistoryEntry, ToastMessage };

let openSerial = 0;
const MAX_HISTORY = 60;

export const useEditorStore = create<EditorStore>((set, get) => ({
  developed: null,
  developing: false,
  photoBlob: null,
  bitmap: null,
  previewSource: null,
  meta: null,
  thumbDataUrl: null,
  sessionRestored: false,

  loadingText: null,
  toasts: [],

  activeTool: 'filters',
  editState: createDefaultEditState(),
  history: [{ label: 'Original', state: createDefaultEditState(), timestamp: Date.now() }],
  historyIndex: 0,
  hasUnsavedChanges: false,

  cropDraft: null,

  zoom: 'fit',
  comparing: false,
  selectedTextId: null,
  mobileSheetOpen: false,

  exportOpen: false,
  historyOpen: false,
  helpOpen: false,
  catalogueOpen: false,
  confirmReplaceFile: null,

  filterQuery: '',
  filterSort: 'new',
  filterCategory: 'all',

  setActiveTool: (tool) => {
    const state = get();
    if (tool === 'crop' && state.meta && !state.cropDraft) {
      set({
        activeTool: tool,
        mobileSheetOpen: true,
        cropDraft: {
          crop: state.editState.crop ? { ...state.editState.crop } : null,
          rotation: state.editState.rotation,
          straighten: state.editState.straighten,
          flip: { ...state.editState.flip },
          ratio: 'free',
        },
      });
      return;
    }
    if (tool !== 'crop' && state.cropDraft) {
      set({ activeTool: tool, cropDraft: null, mobileSheetOpen: true });
      return;
    }
    set({ activeTool: tool, mobileSheetOpen: true });
  },

  setMobileSheetOpen: (open) => set({ mobileSheetOpen: open }),

  openFile: async (file, force = false) => {
    const current = get();
    if (!force && current.meta && current.hasUnsavedChanges) {
      set({ confirmReplaceFile: file });
      return;
    }
    const reqId = ++openSerial;
    set({ loadingText: 'Opening photo…', confirmReplaceFile: null });
    try {
      const [decoded] = await Promise.all([loadPhotoFile(file), loadCatalogue()]);
      if (reqId !== openSerial) {
        decoded.bitmap.close();
        return;
      }
      const prevBitmap = get().bitmap;
      if (prevBitmap) prevBitmap.close();
      const fresh = createDefaultEditState();
      set({
        developed: null,
        developing: false,
        photoBlob: file,
        bitmap: decoded.bitmap,
        previewSource: decoded.previewSource,
        meta: decoded.meta,
        thumbDataUrl: decoded.thumbDataUrl,
        loadingText: null,
        editState: fresh,
        history: [{ label: 'Original', state: cloneEditState(fresh), timestamp: Date.now() }],
        historyIndex: 0,
        hasUnsavedChanges: false,
        zoom: 'fit',
        comparing: false,
        selectedTextId: null,
        cropDraft:
          get().activeTool === 'crop'
            ? {
                crop: null,
                rotation: 0,
                straighten: 0,
                flip: { x: false, y: false },
                ratio: 'free',
              }
            : null,
        sessionRestored: false,
      });
      scheduleSave(file, decoded.meta, fresh);
    } catch (err) {
      if (reqId !== openSerial) return;
      const msg =
        err instanceof PhotoLoadError
          ? err.message
          : "Couldn't open this photo. Choose a valid JPEG, PNG, WebP, TIFF or supported RAW file.";
      set({ loadingText: null });
      get().showToast(msg, 'error');
    }
  },

  confirmReplace: async () => {
    const file = get().confirmReplaceFile;
    if (!file) return;
    await get().openFile(file, true);
  },

  cancelReplace: () => set({ confirmReplaceFile: null }),

  restoreSavedSession: async () => {
    const saved = await loadSession();
    if (get().meta || get().loadingText) return;
    if (!saved || (saved.meta.sample && editStatesEqual(saved.editState, createDefaultEditState())))
      return;
    try {
      const [decoded] = await Promise.all([
        decodePhotoBlob(saved.blob, saved.meta.name, saved.meta.mimeType),
        loadCatalogue(),
      ]);
      if (get().meta || get().loadingText) {
        decoded.bitmap.close();
        return;
      }
      const restored = cloneEditState(saved.editState);
      const hasEdits = !editStatesEqual(restored, createDefaultEditState());
      set({
        developed: null,
        photoBlob: saved.blob,
        bitmap: decoded.bitmap,
        previewSource: decoded.previewSource,
        meta: { ...saved.meta, width: decoded.meta.width, height: decoded.meta.height },
        thumbDataUrl: decoded.thumbDataUrl,
        editState: restored,
        history: hasEdits
          ? [
              { label: 'Original', state: createDefaultEditState(), timestamp: saved.savedAt - 1 },
              {
                label: 'Restored session',
                state: cloneEditState(restored),
                timestamp: saved.savedAt,
              },
            ]
          : [{ label: 'Original', state: createDefaultEditState(), timestamp: saved.savedAt }],
        historyIndex: hasEdits ? 1 : 0,
        hasUnsavedChanges: hasEdits,
        sessionRestored: true,
      });
      if (hasEdits) {
        get().showToast('Previous session restored');
      }
    } catch {
      get().showToast('Could not restore the previous session. Your saved data was kept.', 'error');
    }
  },

  discardSession: async () => {
    openSerial++;
    clearPendingSave();
    const current = get();
    if (current.bitmap) current.bitmap.close();
    await clearSession();
    const fresh = createDefaultEditState();
    set({
      developed: null,
      developing: false,
      loadingText: null,
      photoBlob: null,
      bitmap: null,
      previewSource: null,
      meta: null,
      thumbDataUrl: null,
      editState: fresh,
      history: [{ label: 'Original', state: fresh, timestamp: Date.now() }],
      historyIndex: 0,
      hasUnsavedChanges: false,
      cropDraft: null,
      selectedTextId: null,
      sessionRestored: false,
    });
  },

  commitState: (next, label) => {
    const state = get();
    const cloned = cloneEditState(next);
    const currentEntry = state.history[state.historyIndex];
    if (currentEntry && editStatesEqual(currentEntry.state, cloned)) {
      set({ editState: cloned });
      return;
    }
    const baseHistory = state.history.slice(0, state.historyIndex + 1);
    baseHistory.push({ label, state: cloneEditState(cloned), timestamp: Date.now() });
    if (baseHistory.length > MAX_HISTORY) {
      baseHistory.shift();
    }
    const nextIdx = baseHistory.length - 1;
    set({
      editState: cloned,
      history: baseHistory,
      historyIndex: nextIdx,
      hasUnsavedChanges: !editStatesEqual(cloned, createDefaultEditState()),
    });
    scheduleSave(state.photoBlob, state.meta, cloned);
  },

  previewAdjust: (key, value) => {
    const state = get();
    set({
      editState: {
        ...state.editState,
        adjust: { ...state.editState.adjust, [key]: value },
      },
    });
  },

  commitAdjust: (label = 'Adjust') => {
    const state = get();
    state.commitState(state.editState, label);
  },

  resetAdjust: () => {
    const state = get();
    state.commitState({ ...state.editState, adjust: { ...DEFAULT_ADJUST } }, 'Reset adjustments');
  },

  setFilter: (presetId, name) => {
    const state = get();
    if (!presetId) {
      state.commitState({ ...state.editState, filter: null }, 'Original filter');
      return;
    }
    const currentIntensity = state.editState.filter?.intensity || 100;
    state.commitState(
      {
        ...state.editState,
        filter: { id: presetId, intensity: currentIntensity },
      },
      `Filter: ${name ?? presetId}`,
    );
  },

  previewFilterIntensity: (intensity) => {
    const state = get();
    if (!state.editState.filter) return;
    set({
      editState: {
        ...state.editState,
        filter: { ...state.editState.filter, intensity },
      },
    });
  },

  commitFilterIntensity: () => {
    const state = get();
    if (!state.editState.filter) return;
    state.commitState(state.editState, 'Filter intensity');
  },

  resetFilters: () => {
    const state = get();
    state.commitState({ ...state.editState, filter: null }, 'Reset filter');
  },

  initCropDraft: () => {
    const state = get();
    set({
      cropDraft: {
        crop: state.editState.crop ? { ...state.editState.crop } : null,
        rotation: state.editState.rotation,
        straighten: state.editState.straighten,
        flip: { ...state.editState.flip },
        ratio: 'free',
      },
    });
  },

  updateCropDraft: (patch) => {
    const state = get();
    const base = state.cropDraft ?? {
      crop: state.editState.crop ? { ...state.editState.crop } : null,
      rotation: state.editState.rotation,
      straighten: state.editState.straighten,
      flip: { ...state.editState.flip },
      ratio: 'free' as const,
    };
    set({ cropDraft: { ...base, ...patch } });
  },

  applyCropDraft: () => {
    const state = get();
    if (!state.cropDraft) return;
    state.commitState(
      {
        ...state.editState,
        crop: state.cropDraft.crop ? { ...state.cropDraft.crop } : null,
        rotation: state.cropDraft.rotation,
        straighten: state.cropDraft.straighten,
        flip: { ...state.cropDraft.flip },
      },
      'Crop & rotate',
    );
    set({ cropDraft: null, activeTool: 'adjust' });
    get().showToast('Crop applied');
  },

  cancelCropDraft: () => {
    set({ cropDraft: null, activeTool: 'adjust' });
  },

  resetCrop: () => {
    const state = get();
    if (state.cropDraft) {
      set({
        cropDraft: {
          crop: null,
          rotation: 0,
          straighten: 0,
          flip: { x: false, y: false },
          ratio: 'free',
        },
      });
    } else {
      state.commitState(
        {
          ...state.editState,
          crop: null,
          rotation: 0,
          straighten: 0,
          flip: { x: false, y: false },
        },
        'Reset crop',
      );
    }
  },

  addText: () => {
    const state = get();
    const newItem = createDefaultTextItem();
    state.commitState(
      { ...state.editState, texts: [...state.editState.texts, newItem] },
      'Add text',
    );
    set({ selectedTextId: newItem.id });
  },

  selectText: (id) => set({ selectedTextId: id }),

  updateText: (id, patch, recordHistory = false, label = 'Edit text') => {
    const state = get();
    const nextTexts = state.editState.texts.map((t) => (t.id === id ? { ...t, ...patch } : t));
    const next = { ...state.editState, texts: nextTexts };
    if (recordHistory) {
      state.commitState(next, label);
    } else {
      set({ editState: next });
    }
  },

  commitTextChange: (label = 'Edit text') => {
    const state = get();
    state.commitState(state.editState, label);
  },

  deleteText: (id) => {
    const state = get();
    const nextTexts = state.editState.texts.filter((t) => t.id !== id);
    state.commitState({ ...state.editState, texts: nextTexts }, 'Delete text');
    set({ selectedTextId: nextTexts.length ? nextTexts[nextTexts.length - 1].id : null });
  },

  resetTexts: () => {
    const state = get();
    state.commitState({ ...state.editState, texts: [] }, 'Clear text');
    set({ selectedTextId: null });
  },

  undo: () => {
    const state = get();
    if (state.historyIndex <= 0) return;
    const nextIdx = state.historyIndex - 1;
    const entry = state.history[nextIdx];
    const cloned = cloneEditState(entry.state);
    set({
      historyIndex: nextIdx,
      editState: cloned,
      hasUnsavedChanges: !editStatesEqual(cloned, createDefaultEditState()),
      selectedTextId: cloned.texts.some((t) => t.id === state.selectedTextId)
        ? state.selectedTextId
        : (cloned.texts[0]?.id ?? null),
    });
    scheduleSave(state.photoBlob, state.meta, cloned);
  },

  redo: () => {
    const state = get();
    if (state.historyIndex >= state.history.length - 1) return;
    const nextIdx = state.historyIndex + 1;
    const entry = state.history[nextIdx];
    const cloned = cloneEditState(entry.state);
    set({
      historyIndex: nextIdx,
      editState: cloned,
      hasUnsavedChanges: !editStatesEqual(cloned, createDefaultEditState()),
      selectedTextId: cloned.texts.some((t) => t.id === state.selectedTextId)
        ? state.selectedTextId
        : (cloned.texts[0]?.id ?? null),
    });
    scheduleSave(state.photoBlob, state.meta, cloned);
  },

  jumpToHistory: (index) => {
    const state = get();
    if (index < 0 || index >= state.history.length) return;
    const cloned = cloneEditState(state.history[index].state);
    set({
      historyIndex: index,
      editState: cloned,
      hasUnsavedChanges: !editStatesEqual(cloned, createDefaultEditState()),
      selectedTextId: cloned.texts.some((t) => t.id === state.selectedTextId)
        ? state.selectedTextId
        : (cloned.texts[0]?.id ?? null),
    });
    scheduleSave(state.photoBlob, state.meta, cloned);
  },

  setZoom: (zoom) => set({ zoom }),
  setComparing: (comparing) => set({ comparing }),

  setExportOpen: (open) => set({ exportOpen: open }),
  markExported: () => set({ hasUnsavedChanges: false }),
  setHistoryOpen: (open) => set({ historyOpen: open }),
  setHelpOpen: (open) => set({ helpOpen: open }),
  setCatalogueOpen: (open) => {
    if (!open) set({ catalogueOpen: false });
    else
      void loadCatalogue()
        .then(() => set({ catalogueOpen: true }))
        .catch(() => get().showToast('Catalogue unavailable', 'error'));
  },

  setFilterQuery: (q) => set({ filterQuery: q }),
  setFilterSort: (s) => set({ filterSort: s }),
  setFilterCategory: (c) => set({ filterCategory: c }),

  showToast: (text, kind = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    if (kind === 'info' && typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 3200);
    }
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
