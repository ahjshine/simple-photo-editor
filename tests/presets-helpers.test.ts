import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TIER1_PRESETS,
  formatPresetValues,
  formatViews,
  getPresetById,
  loadCatalogue,
} from '../src/data/presets.ts';
import { belongs, sections } from '../src/engine/developHelpers.ts';
import { useClipping } from '../src/engine/clipping.ts';

test('preset formatting helpers format views and ordered slider values', async () => {
  await loadCatalogue();
  assert.ok(ALL_TIER1_PRESETS.length > 0);
  const first = ALL_TIER1_PRESETS[0];
  assert.equal(getPresetById(first.id)?.id, first.id);
  assert.equal(getPresetById(null), null);
  assert.equal(getPresetById('does-not-exist'), null);

  assert.equal(formatViews(420), '420 plays');
  assert.equal(formatViews(1500), '2k plays');
  assert.equal(formatViews(2_000_000), '2M plays');
  assert.equal(formatViews(2_400_000), '2.4M plays');

  const formatted = formatPresetValues({
    ...first,
    values: {
      exposure: 0.5,
      contrast: 12,
      grain: 25.4,
      vignette: -15,
    },
  });
  assert.deepEqual(formatted, [
    { label: 'Exposure', value: '+0.50' },
    { label: 'Contrast', value: '+12' },
    { label: 'Grain', value: '25' },
    { label: 'Vignette', value: '-15' },
  ]);
  assert.deepEqual(formatPresetValues({ ...first, values: undefined }), []);
});

test('developHelpers classifies control prefixes and exposes section metadata', () => {
  assert.ok(sections.tone.includes('Light'));
  assert.ok(sections.color.includes('Color grading'));
  assert.equal(belongs('tone', 'light.exposure'), true);
  assert.equal(belongs('tone', 'wb.temp'), false);
  assert.equal(belongs('color', 'grading.midtones.sat'), true);
  assert.equal(belongs('detail', 'detail.sharpen.amount'), true);
  assert.equal(belongs('optics', 'geometry.vertical'), true);
  assert.equal(belongs('mask', 'masks.0.amount'), true);
  assert.equal(belongs('repair', 'spots.0.radius'), true);
  assert.equal(belongs('versions', 'light.exposure'), false);
});

test('clipping store toggles shadow and highlight overlays independently', () => {
  useClipping.setState({ shadows: false, highlights: false });
  useClipping.setState({ shadows: true });
  assert.equal(useClipping.getState().shadows, true);
  assert.equal(useClipping.getState().highlights, false);
  useClipping.setState({ highlights: true });
  assert.equal(useClipping.getState().highlights, true);
  useClipping.setState({ shadows: false, highlights: false });
});
