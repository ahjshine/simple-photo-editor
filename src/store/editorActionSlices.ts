import {
  DEFAULT_ADJUST,
  cloneEditState,
  createDefaultEditState,
  editStatesEqual,
} from '../types/editor';
import { createDefaultTextItem, scheduleSave, type EditorStore } from './editorStoreTypes';

type StoreSet = (
  partial: Partial<EditorStore> | ((state: EditorStore) => Partial<EditorStore>),
) => void;
type StoreGet = () => EditorStore;

export function createAdjustFilterActions(set: StoreSet, get: StoreGet) {
  return {
    previewAdjust: (key: Parameters<EditorStore['previewAdjust']>[0], value: number) => {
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
    setFilter: (presetId: string | null, name?: string) => {
      const state = get();
      if (!presetId) {
        state.commitState({ ...state.editState, filter: null }, 'Original filter');
        return;
      }
      const currentIntensity = state.editState.filter?.intensity || 100;
      state.commitState(
        { ...state.editState, filter: { id: presetId, intensity: currentIntensity } },
        `Filter: ${name ?? presetId}`,
      );
    },
    previewFilterIntensity: (intensity: number) => {
      const state = get();
      if (!state.editState.filter) return;
      set({ editState: { ...state.editState, filter: { ...state.editState.filter, intensity } } });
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
  };
}

export function createCropTextActions(set: StoreSet, get: StoreGet) {
  return {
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
    updateCropDraft: (patch: Partial<NonNullable<EditorStore['cropDraft']>>) => {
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
    cancelCropDraft: () => set({ cropDraft: null, activeTool: 'adjust' }),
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
    selectText: (id: string | null) => set({ selectedTextId: id }),
    updateText: (
      id: string,
      patch: Parameters<EditorStore['updateText']>[1],
      recordHistory = false,
      label = 'Edit text',
    ) => {
      const state = get();
      const nextTexts = state.editState.texts.map((t) => (t.id === id ? { ...t, ...patch } : t));
      const next = { ...state.editState, texts: nextTexts };
      if (recordHistory) state.commitState(next, label);
      else set({ editState: next });
    },
    commitTextChange: (label = 'Edit text') => {
      const state = get();
      state.commitState(state.editState, label);
    },
    deleteText: (id: string) => {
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
  };
}

export function applyHistoryIndex(set: StoreSet, get: StoreGet, nextIdx: number) {
  const state = get();
  if (nextIdx < 0 || nextIdx >= state.history.length) return;
  const cloned = cloneEditState(state.history[nextIdx].state);
  set({
    historyIndex: nextIdx,
    editState: cloned,
    hasUnsavedChanges: !editStatesEqual(cloned, createDefaultEditState()),
    selectedTextId: cloned.texts.some((t) => t.id === state.selectedTextId)
      ? state.selectedTextId
      : (cloned.texts[0]?.id ?? null),
  });
  scheduleSave(state.photoBlob, state.meta, cloned);
}
