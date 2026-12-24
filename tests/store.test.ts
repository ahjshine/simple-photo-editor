import test from 'node:test';
import assert from 'node:assert/strict';
import { useEditorStore } from '../src/store/useEditorStore.ts';
import { useUiExtras } from '../src/store/useUiExtras.ts';
import { createDefaultEditState } from '../src/types/editor.ts';
import { createDefaultTextItem } from '../src/store/editorStoreTypes.ts';
import { change } from '../src/engine/developHelpers.ts';

function resetStore() {
  const initial = createDefaultEditState();
  useEditorStore.setState({
    photoBlob: null,
    bitmap: null,
    previewSource: null,
    meta: null,
    editState: initial,
    history: [{ label: 'Original', state: initial, timestamp: Date.now() }],
    historyIndex: 0,
    hasUnsavedChanges: false,
    cropDraft: null,
    selectedTextId: null,
    toasts: [],
    activeTool: 'adjust',
    zoom: 'fit',
    comparing: false,
    exportOpen: false,
    historyOpen: false,
    helpOpen: false,
    catalogueOpen: false,
    filterQuery: '',
    filterSort: 'new',
    filterCategory: 'all',
  });
}

test('useEditorStore handles adjust, filter, crop draft, text, and modal actions', () => {
  resetStore();
  const s = useEditorStore.getState();

  s.previewAdjust('exposure', 25);
  assert.equal(useEditorStore.getState().editState.adjust.exposure, 25);
  s.commitAdjust('Exposure');
  assert.equal(useEditorStore.getState().historyIndex, 1);
  assert.equal(useEditorStore.getState().hasUnsavedChanges, true);

  s.resetAdjust();
  assert.equal(useEditorStore.getState().editState.adjust.exposure, 0);

  s.setFilter('warm-01', 'Warm');
  assert.equal(useEditorStore.getState().editState.filter?.id, 'warm-01');
  s.previewFilterIntensity(60);
  assert.equal(useEditorStore.getState().editState.filter?.intensity, 60);
  s.commitFilterIntensity();
  s.resetFilters();
  assert.equal(useEditorStore.getState().editState.filter, null);

  s.initCropDraft();
  assert.ok(useEditorStore.getState().cropDraft);
  s.updateCropDraft({ rotation: 90, straighten: 2 });
  s.applyCropDraft();
  assert.equal(useEditorStore.getState().editState.rotation, 90);
  assert.equal(useEditorStore.getState().editState.straighten, 2);
  assert.equal(useEditorStore.getState().cropDraft, null);
  s.resetCrop();
  assert.equal(useEditorStore.getState().editState.rotation, 0);

  s.initCropDraft();
  s.cancelCropDraft();
  assert.equal(useEditorStore.getState().cropDraft, null);

  const sampleText = createDefaultTextItem();
  assert.equal(sampleText.font, 'Inter');
  s.addText();
  const tid = useEditorStore.getState().selectedTextId!;
  assert.ok(tid);
  s.updateText(tid, { text: 'Hello' }, true, 'Rename text');
  assert.equal(useEditorStore.getState().editState.texts[0].text, 'Hello');
  s.deleteText(tid);
  assert.equal(useEditorStore.getState().editState.texts.length, 0);
  assert.equal(useEditorStore.getState().selectedTextId, null);

  change({ 'light.exposure': 0.5 }, 'Light exposure');
  assert.equal(useEditorStore.getState().editState.develop['light.exposure'], 0.5);
  change({ 'light.exposure': undefined }, 'Clear exposure');
  assert.equal('light.exposure' in useEditorStore.getState().editState.develop, false);

  s.setZoom(2);
  assert.equal(useEditorStore.getState().zoom, 2);
  s.setComparing(true);
  assert.equal(useEditorStore.getState().comparing, true);
  s.setExportOpen(true);
  assert.equal(useEditorStore.getState().exportOpen, true);
  s.markExported();
  assert.equal(useEditorStore.getState().hasUnsavedChanges, false);

  s.setFilterQuery('vintage');
  s.setFilterSort('az');
  s.setFilterCategory('film');
  assert.equal(useEditorStore.getState().filterQuery, 'vintage');
  assert.equal(useEditorStore.getState().filterSort, 'az');
  assert.equal(useEditorStore.getState().filterCategory, 'film');

  useEditorStore.setState({ toasts: [] });
  s.showToast('Saved', 'info');
  const toastId = useEditorStore.getState().toasts[0]?.id;
  assert.ok(toastId);
  s.dismissToast(toastId);
  assert.equal(useEditorStore.getState().toasts.length, 0);
});

test('useUiExtras updates all UI extra flags and slider values cleanly', () => {
  const u = useUiExtras.getState();
  u.setCropOverlay('golden');
  u.setVisualizeSpots(true);
  u.setWbPickerActive(true);
  u.setSideBySide(true);
  u.setCommandOpen(true);
  u.setBrushFlow(45);
  u.setBrushDensity(70);
  u.setBrushErase(true);
  u.setPresetAmount(140);

  const after = useUiExtras.getState();
  assert.equal(after.cropOverlay, 'golden');
  assert.equal(after.visualizeSpots, true);
  assert.equal(after.wbPickerActive, true);
  assert.equal(after.sideBySide, true);
  assert.equal(after.commandOpen, true);
  assert.equal(after.brushFlow, 45);
  assert.equal(after.brushDensity, 70);
  assert.equal(after.brushErase, true);
  assert.equal(after.presetAmount, 140);
});
