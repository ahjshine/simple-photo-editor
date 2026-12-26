import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cloneEditState,
  createDefaultEditState,
  editStatesEqual,
  isDefaultEditState,
  isEditStateDirty,
} from '../src/types/editor.ts';

test('isDefaultEditState detects clean vs modified edit states without JSON serialization', () => {
  const fresh = createDefaultEditState();
  assert.equal(isDefaultEditState(fresh), true);
  assert.equal(isEditStateDirty(fresh), false);

  const withAdjust = cloneEditState(fresh);
  withAdjust.adjust.exposure = 5;
  assert.equal(isDefaultEditState(withAdjust), false);
  assert.equal(isEditStateDirty(withAdjust), true);

  const withFilter = cloneEditState(fresh);
  withFilter.filter = { id: 'p1', intensity: 80 };
  assert.equal(isDefaultEditState(withFilter), false);

  const withDevelop = cloneEditState(fresh);
  withDevelop.develop = { 'light.exposure': 0.5 };
  assert.equal(isDefaultEditState(withDevelop), false);
});

test('editStatesEqual handles key order, nested develop arrays, and reference equality', () => {
  const a = createDefaultEditState();
  const b = createDefaultEditState();
  assert.equal(editStatesEqual(a, a), true);
  assert.equal(editStatesEqual(a, b), true);

  a.develop = {
    'curve.master': [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    'light.exposure': 1,
  };
  b.develop = {
    'light.exposure': 1,
    'curve.master': [
      { y: 0, x: 0 },
      { x: 1, y: 1 },
    ],
  };
  assert.equal(editStatesEqual(a, b), true);

  b.develop['light.exposure'] = 1.1;
  assert.equal(editStatesEqual(a, b), false);

  b.develop['light.exposure'] = 1;
  b.crop = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
  assert.equal(editStatesEqual(a, b), false);
});
