import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLightCraftPresets,
  fromXmpDetailed,
} from '../src/engine/presetFiles';
import {
  estimateOffset,
  shiftImageData,
  accumulate,
  linear,
} from '../src/engine/brackets';
import {
  validateBackupManifest,
  buildSafeBackupPath,
  isQuotaError,
} from '../src/engine/backup';
import { clusterFaces, faceSimilarity } from '../src/engine/people';
import { clampSeamGain } from '../src/engine/collection';
import { develop } from '../src/engine/develop';

test('multi-preset LightCraft import reports unsupported keys and filters invalid entries', () => {
  const reports = parseLightCraftPresets({
    format: 'lightcraft.preset',
    version: 1,
    presets: [
      {
        name: 'Warm Day',
        settings: {
          light: { exposure: 0.45, contrast: 12 },
          unknownPanel: { magic: 99 },
        },
      },
      {
        name: 'Cool Night',
        settings: {
          wb: { temp: 4200, tint: -8, mode: 'custom' },
          light: { exposure: 99 }, // out of range -> reported as unsupported
        },
      },
      {
        name: 'Empty',
        settings: { nope: { x: 1 } },
      },
    ],
  });
  assert.equal(reports.length, 2);
  assert.equal(reports[0].name, 'Warm Day');
  assert.equal(reports[0].settings['light.exposure'], 0.45);
  assert.deepEqual(reports[0].unsupported, ['unknownPanel.magic']);
  assert.equal(reports[1].name, 'Cool Night');
  assert.equal(reports[1].settings['wb.temp'], 4200);
  assert.deepEqual(reports[1].unsupported, ['light.exposure']);
  assert.throws(() => parseLightCraftPresets({ presets: [] }));
  assert.throws(() => parseLightCraftPresets({}));
});

test('extended XMP parser extracts curves, flags and unsupported keys', () => {
  // Minimal DOMParser polyfill for Node environment
  const prev = (globalThis as { DOMParser?: unknown }).DOMParser;
  class MiniNode {
    localName: string;
    prefix: string;
    textContent: string;
    attributes: MiniNode[] = [];
    children: MiniNode[] = [];
    constructor(name: string, text = '', attrs: MiniNode[] = []) {
      const idx = name.indexOf(':');
      this.prefix = idx > 0 ? name.slice(0, idx) : '';
      this.localName = idx > 0 ? name.slice(idx + 1) : name;
      this.textContent = text;
      this.attributes = attrs;
    }
    getElementsByTagName(tag: string): MiniNode[] {
      const out: MiniNode[] = [];
      const walk = (n: MiniNode) => {
        for (const c of n.children) {
          if (tag === '*' || c.localName === tag) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
  }
  const curve = new MiniNode('crs:ToneCurvePV2012');
  curve.children = [
    new MiniNode('rdf:li', '0, 12'),
    new MiniNode('rdf:li', '128, 140'),
    new MiniNode('rdf:li', '255, 248'),
  ];
  const desc = new MiniNode('rdf:Description', '', [
    new MiniNode('crs:Exposure2012', '0.5'),
    new MiniNode('crs:ConvertToGrayscale', 'True'),
    new MiniNode('crs:MysteryControl', '42'),
    new MiniNode('crs:SplitToningShadowHue', '210'),
    new MiniNode('crs:SplitToningShadowSaturation', '20'),
  ]);
  desc.children = [curve];
  const root = new MiniNode('x:xmpmeta');
  root.children = [desc];
  (globalThis as { DOMParser: unknown }).DOMParser = class {
    parseFromString() {
      return root;
    }
  };
  try {
    const report = fromXmpDetailed('<xmp/>');
    assert.equal(report.settings['light.exposure'], 0.5);
    assert.equal(report.settings.treatment, 'bw');
    assert.equal(report.settings['grading.shadows.hue'], 210);
    assert.equal(report.settings['grading.shadows.sat'], 20);
    assert.ok(Array.isArray(report.settings['curve.master']));
    const pts = report.settings['curve.master'] as { x: number; y: number }[];
    assert.equal(pts.length, 3);
    assert.equal(pts[0].x, 0);
    assert.equal(pts[2].x, 1);
    assert.deepEqual(report.unsupported, ['MysteryControl']);
  } finally {
    (globalThis as { DOMParser?: unknown }).DOMParser = prev;
  }
});

test('HDR translational alignment and motion deghosting suppress shifted and moving pixels', () => {
  const w = 48,
    h = 48;
  const makePattern = (ox: number, oy: number, gain: number) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        const sx = x - ox;
        const sy = y - oy;
        const box = sx >= 14 && sx < 28 && sy >= 12 && sy < 30 ? 180 : 30;
        const stripe = ((sx + sy) & 4) ? 25 : 0;
        const v = Math.min(255, Math.round((box + stripe) * gain));
        buf[j] = v;
        buf[j + 1] = v;
        buf[j + 2] = v;
        buf[j + 3] = 255;
      }
    }
    return buf;
  };
  const ref = makePattern(0, 0, 1.0);
  const shifted = makePattern(4, -3, 0.7);
  const offset = estimateOffset(ref, shifted, w, h, 10);
  assert.deepEqual(offset, { dx: -4, dy: 3 });

  const aligned = shiftImageData(shifted, w, h, offset.dx, offset.dy);
  assert.equal(aligned[(18 * w + 20) * 4], shifted[((18 - 3) * w + (20 + 4)) * 4]);

  // Deghosting check: a moving bright pixel in a secondary frame should receive lower weight
  const refPx = new Uint8ClampedArray([100, 100, 100, 255]);
  const ghostPx = new Uint8ClampedArray([230, 230, 230, 255]);
  const sumRaw = new Float32Array(4);
  const sumDeg = new Float32Array(4);
  accumulate(sumRaw, refPx, 0);
  accumulate(sumRaw, ghostPx, 0);
  accumulate(sumDeg, refPx, 0);
  accumulate(sumDeg, ghostPx, 0, { data: refPx, ev: 0, strength: 0.9 });
  const rawMean = sumRaw[0] / sumRaw[3];
  const degMean = sumDeg[0] / sumDeg[3];
  assert.ok(Math.abs(degMean - linear(100 / 255)) < Math.abs(rawMean - linear(100 / 255)));
});

test('backup manifest validation rejects traversal and detects quota errors', () => {
  assert.equal(buildSafeBackupPath('../evil', 'my/photo?.jpg'), 'files/evil-my_photo_.jpg');
  assert.equal(isQuotaError({ name: 'QuotaExceededError' }), true);
  assert.equal(isQuotaError(new Error('Storage quota reached')), true);
  assert.equal(isQuotaError(new Error('Network offline')), false);

  const manifest = validateBackupManifest({
    format: 'simple-photo-editor.library',
    version: 1,
    createdAt: 123,
    entries: [
      {
        id: 'ok-1',
        fileName: 'a.jpg',
        filePath: 'files/ok-1-a.jpg',
        rating: 9,
        point: { lat: 12.34, lon: 56.78 },
      },
      {
        id: 'bad-path',
        fileName: 'b.jpg',
        filePath: '../outside.jpg',
      },
      {
        id: 'bad-coords',
        fileName: 'c.jpg',
        filePath: 'files/bad-coords-c.jpg',
        point: { lat: 999, lon: 0 },
      },
    ],
  });
  assert.equal(manifest.entries.length, 2);
  assert.equal(manifest.entries[0].rating, 5);
  assert.deepEqual(manifest.entries[0].point, { lat: 12.34, lon: 56.78 });
  assert.equal(manifest.entries[1].point, undefined);
  assert.throws(() => validateBackupManifest({ format: 'wrong', version: 1, entries: [] }));
});

test('panorama seam gain clamps extreme exposure ratios safely', () => {
  assert.equal(clampSeamGain(10), 1.5);
  assert.equal(clampSeamGain(0.1), 0.65);
  assert.equal(clampSeamGain(NaN), 1);
  assert.equal(clampSeamGain(0), 1);
  assert.equal(clampSeamGain(1.12), 1.12);
});

test('face clustering groups matching descriptors transitively and bounds similarity', () => {
  const mk = (v: number) => {
    const a = new Float32Array(128);
    a[0] = v;
    return a;
  };
  const groups = clusterFaces([
    { id: 'p1', descriptors: [mk(0.0)] },
    { id: 'p2', descriptors: [mk(0.3)] },
    { id: 'p3', descriptors: [mk(0.6)] }, // links to p2, not directly to p1
    { id: 'p4', descriptors: [mk(3.0)] },
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].sort(), ['p1', 'p2', 'p3']);
  assert.deepEqual(groups[1], ['p4']);
  assert.equal(faceSimilarity(mk(0), mk(0)), 1);
  assert.equal(faceSimilarity(mk(0), mk(3)), 0);
});

test('obsolete develop jobs abort cleanly without touching worker', async () => {
  await assert.rejects(
    () => develop(new Blob(['x']), 'a.png', {}, 64, false, undefined, () => true),
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
  );
});
