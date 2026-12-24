import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getRotatedSize,
  clampCropRect,
  fitAspectCrop,
  getStraightenCoverScale,
  getCroppedSize,
} from '../src/engine/geometry';
import { linear, accumulate, radiance } from '../src/engine/brackets';
import { distance, position } from '../src/engine/location';
import { matches } from '../src/engine/people';
import { checked, flatten, validatePreset } from '../src/engine/presetFiles';
import { expand } from '../src/engine/develop';
import { validatePhotoFile } from '../src/engine/imageLoader';
import { cameraSize } from '../src/engine/dimensions';
import { cloneEditState, createDefaultEditState } from '../src/types/editor';
import { useEditorStore } from '../src/store/useEditorStore';
import { ALL_TIER1_PRESETS, loadCatalogue } from '../src/data/presets';
import specs from '../src/data/controls.json';
import looks from '../src/data/looks.json';
await loadCatalogue();
const near = (a: number, b: number, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) <= eps, a + ' != ' + b);
test('5000 seeded crops, rotations, inverse corner containment and minimum scale', () => {
  let seed = 47;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  for (let i = 0; i < 5000; i++) {
    const w = 80 + Math.floor(random() * 400),
      h = 80 + Math.floor(random() * 400),
      a = random() * 90 - 45,
      t = (a * Math.PI) / 180;
    const s = getStraightenCoverScale(w, h, a);
    near(s, getStraightenCoverScale(w, h, -a));
    let bound = 0;
    for (const x of [-w, w])
      for (const y of [-h, h]) {
        const rx = Math.abs((x * Math.cos(t) + y * Math.sin(t)) / w),
          ry = Math.abs((y * Math.cos(t) - x * Math.sin(t)) / h);
        assert.ok(rx <= s + 1e-10 && ry <= s + 1e-10);
        bound = Math.max(bound, rx, ry);
      }
    near(s, bound);
    const f = () => 3 * random() - 1,
      c = clampCropRect({ x: f(), y: f(), width: f(), height: f() });
    assert.ok(
      c.x >= 0 &&
        c.y >= 0 &&
        c.width >= 0.05 &&
        c.height >= 0.05 &&
        c.width + c.x <= 1 &&
        c.height + c.y <= 1,
    );
    assert.deepEqual(clampCropRect(c), c);
    const ratio = 0.5 + random() * 1.5,
      r = fitAspectCrop(w, h, ratio);
    near((r.width * w) / (r.height * h), ratio);
    near(2 * r.x + r.width, 1);
    near(2 * r.y + r.height, 1);
    assert.deepEqual(getCroppedSize(w, h, r), {
      width: Math.round(r.width * w),
      height: Math.round(r.height * h),
    });
    for (const angle of [90, 270] as const)
      assert.deepEqual(getRotatedSize(w, h, angle), { width: h, height: w });
  }
  assert.throws(() => fitAspectCrop(0, 1, 2));
  assert.throws(() => clampCropRect({ x: NaN, y: 0, width: 1, height: 1 }));
});
test('inverse sRGB + EV radiometry and independent RLE decoding across packet boundaries', () => {
  near(linear(0), 0);
  near(linear(1), 1);
  near(linear(0.5), 0.214041140482);
  near(linear(0.02), 0.001547987616);
  for (let i = 1; i <= 255; i++) assert.ok(linear(i / 255) > linear((i - 1) / 255));
  for (const w of [8, 127, 128, 129, 256, 513]) {
    const sum = new Float32Array(w * 4),
      pixels = new Uint8ClampedArray(w * 4);
    for (let i = 0; i < w; i++) pixels.set([188, 128, 0, 255], i * 4);
    accumulate(sum, pixels, -2);
    const bytes = Buffer.from(radiance(sum, w, 1));
    let p = bytes.indexOf('\n', bytes.indexOf('-Y')) + 1;
    assert.deepEqual([...bytes.subarray(p, p + 4)], [2, 2, w >> 8, w & 255]);
    p += 4;
    const channels = [];
    for (let k = 0; k < 4; k++) {
      const values = [];
      while (values.length < w) {
        let n = bytes[p++];
        assert.ok(n >= 1 && n <= 128);
        while (n--) values.push(bytes[p++]);
      }
      assert.equal(values.length, w);
      channels.push(values);
    }
    assert.equal(p, bytes.length);
    for (let i = 0; i < w; i++) {
      const unit = 2 ** (channels[3][i] - 136);
      near(channels[0][i] * unit, 2.0115458, unit);
      near(channels[1][i] * unit, 0.863442, unit);
      near(channels[2][i], 0);
    }
  }
  assert.throws(() => radiance(new Float32Array(3), 10, 1));
  assert.throws(() => accumulate(new Float32Array(4), new Uint8ClampedArray(4), Infinity));
  assert.throws(() => accumulate(new Float32Array(4), new Uint8ClampedArray(8), 0));
});
test('great circle antipodes and dateline, invalid coordinates, face distance threshold', () => {
  const a = position('0', '179'),
    b = position('0', '-179');
  near(distance(a, a), 0);
  near(distance(a, b), 222.38985329, 0.00001);
  near(distance(a, b), distance(b, a));
  near(distance({ lat: 90, lon: 0 }, { lat: -90, lon: 0 }), Math.PI * 6371);
  for (const x of ['', ' ', 'Infinity', '-91', '90.01', '0x10'])
    assert.throws(() => position(x, '0'));
  assert.throws(() => position('0', '181'));
  const x = new Float32Array(128),
    y = x.slice();
  y[0] = 0.51;
  assert.ok(matches(x, y));
  y[0] = 0.53;
  assert.ok(!matches(x, y));
  assert.throws(() => matches(x, new Float32Array()));
});
test('all slider endpoints, out-of-range rejection, settings round trips and built-in recipes', () => {
  assert.equal(new Set(ALL_TIER1_PRESETS.map((x) => x.id)).size, 209);
  assert.equal(specs.length, 145);
  for (const s of specs) {
    for (const v of [s.min, s.defaultValue, s.max]) {
      const d = { [s.path]: v };
      assert.deepEqual(checked(flatten(expand(d))), { process: 19, ...d });
    }
    for (const v of [NaN, Infinity, s.min - 0.001, s.max + 0.001, '0', null])
      assert.throws(() => checked({ [s.path]: v }));
  }
  for (const p of looks.presets) checked(flatten(p.settings));
  const good = { version: 1, ...createDefaultEditState() };
  validatePreset(good);
  for (const d of [
    [],
    null,
    { 'curve.master': [null] },
    { masks: [{}] },
    { masks: [null] },
    { point_colors: [null] },
    { spots: [{}] },
    { unknown: 3 },
  ])
    assert.throws(() => validatePreset({ ...good, develop: d }));
  for (const filter of [
    { id: 'unknown', intensity: 5 },
    { id: ALL_TIER1_PRESETS[0].id, intensity: 101 },
  ])
    assert.throws(() => validatePreset({ ...good, filter }));
  assert.throws(() => validatePreset({ ...good, adjust: { ...good.adjust, blur: -1 } }));
  assert.throws(() => expand({ 'constructor.name': 1 }));
});
test('history bounded, drag coalescing, branching, snapshot isolation', () => {
  const s = useEditorStore.getState;
  const a = createDefaultEditState();
  a.develop = { masks: [{ name: 'A' }] };
  const b = cloneEditState(a);
  b.develop.masks[0].name = 'B';
  assert.equal(a.develop.masks[0].name, 'A');
  for (let i = 1; i <= 80; i++) {
    s().previewAdjust('brightness', -i);
    s().previewAdjust('brightness', i);
    s().commitAdjust();
  }
  assert.equal(s().history.length, 60);
  s().undo();
  assert.equal(s().editState.adjust.brightness, 79);
  s().redo();
  assert.equal(s().editState.adjust.brightness, 80);
  s().undo();
  s().resetAdjust();
  s().redo();
  assert.equal(s().editState.adjust.brightness, 0);
});
test('invalid input and truncated TIFF directories', async () => {
  assert.throws(() => validatePhotoFile(new File([], 'a.jpg')));
  assert.throws(() => validatePhotoFile(new File(['abc'], 'a.txt')));
  for (let n = 0; n < 256; n++) {
    const bytes = new Uint8Array(n).fill(255);
    bytes.fill(73, 0, 2);
    assert.equal(await cameraSize(new Blob([bytes])), null);
  }
});
import { markClipped } from '../src/engine/clipping';
test('clipping only warns at black or channel saturation and respects alpha', () => {
  const d = new Uint8ClampedArray([
    0, 0, 0, 255, 1, 1, 1, 255, 254, 254, 254, 255, 0, 255, 0, 200, 255, 255, 255, 0,
  ]);
  markClipped(d, true, true);
  assert.deepEqual(
    [...d],
    [37, 99, 235, 255, 1, 1, 1, 0, 254, 254, 254, 0, 230, 43, 55, 200, 255, 255, 255, 0],
  );
});
import { searchPhotos, sortPhotos } from '../src/engine/catalog';
test('structured search, quoted phrases, missing EXIF, numeric boundaries and sort', () => {
  const a = {
    file: new File(['abc'], 'trip.jpg'),
    id: 'a',
    iso: 800,
    captured: '2025-04-05',
    rating: 4,
    album: 'Travel/Bali',
    flag: 'Pick',
    people: 'Jane Doe',
    label: 'Red',
    camera: 'Canon 7D',
    tags: 'Mountains',
  };
  assert.ok(
    searchPhotos(
      'person:"Jane Doe" camera:canon rating:>3 iso:>=800 flag:pick date:2025-04 keyword:mountains label:red',
    )(a),
  );
  for (const q of ['iso:>800', 'rating:>=5', 'iso:bad', 'person:"Jane Smith"', 'flag:reject'])
    assert.ok(!searchPhotos(q)(a));
  assert.ok(!searchPhotos('iso:<10')({ ...a, iso: undefined }));
  assert.ok(sortPhotos('Rating')(a, { ...a, rating: 2 }) < 0);
});
