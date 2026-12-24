import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useEditorStore } from '../src/store/useEditorStore';
import { createDefaultEditState, editStatesEqual } from '../src/types/editor';
import { clampCropRect, fitAspectCrop, getStraightenCoverScale } from '../src/engine/geometry';
import { extension } from '../src/engine/encoders';
import { validateBackupManifest, readLibraryBackup } from '../src/engine/backup';
import { fromXmpDetailed, parseLightCraftPresets } from '../src/engine/presetFiles';
import { inferMimeType } from '../src/engine/imageLoader';
import { zipSync, strToU8 } from 'fflate';
import specs from '../src/data/controls.json';

test('regression SEC-XML & SEC-ZIP: blocks XXE/DOCTYPE/oversized XMP and empty backup ZIP', async () => {
  assert.throws(() => fromXmpDetailed('<!DOCTYPE foo [<!ENTITY xxe "boom">]><x/>'));
  assert.throws(() => fromXmpDetailed('<!ENTITY lol "a"><x/>'));
  assert.throws(() => fromXmpDetailed('a'.repeat(513_000)));
  await assert.rejects(() => readLibraryBackup(new File([], 'empty.zip'), new Set()));
  // Filter skips entries outside files/ and manifest.json
  const z = zipSync({
    'manifest.json': strToU8(
      JSON.stringify({
        format: 'simple-photo-editor.library',
        version: 1,
        createdAt: 1,
        entries: [],
      }),
    ),
    '../../etc/passwd': new Uint8Array([1, 2, 3]),
  });
  const out = await readLibraryBackup(new File([new Uint8Array(z)], 'ok.zip'), new Set());
  assert.equal(out.imported.length, 0);
});

test('model: editor history state machine invariants across 400 random transitions', () => {
  let seed = 1337;
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  const s = useEditorStore.getState;

  // Reset store cleanly
  useEditorStore.setState({
    editState: createDefaultEditState(),
    history: [{ label: 'Original', state: createDefaultEditState(), timestamp: 1 }],
    historyIndex: 0,
    hasUnsavedChanges: false,
    selectedTextId: null,
  });

  for (let step = 0; step < 400; step++) {
    const r = rnd();
    if (r < 0.2) {
      s().previewAdjust('exposure', Math.round(rnd() * 200 - 100));
      s().commitAdjust('exp');
    } else if (r < 0.35) {
      s().addText();
    } else if (r < 0.45) {
      const texts = s().editState.texts;
      if (texts.length) s().deleteText(texts[Math.floor(rnd() * texts.length)].id);
    } else if (r < 0.6) {
      s().undo();
    } else if (r < 0.72) {
      s().redo();
    } else if (r < 0.85) {
      const len = s().history.length;
      s().jumpToHistory(Math.floor(rnd() * len));
    } else if (r < 0.93) {
      s().setFilter(rnd() < 0.5 ? null : 'dune', 'Dune');
    } else {
      s().resetAdjust();
    }

    const cur = s();
    // INV-1: history bounds
    assert.ok(cur.history.length >= 1 && cur.history.length <= 60);
    assert.ok(cur.historyIndex >= 0 && cur.historyIndex < cur.history.length);
    // INV-2: no dangling selectedTextId
    assert.ok(
      cur.selectedTextId === null || cur.editState.texts.some((t) => t.id === cur.selectedTextId),
      `Dangling selectedTextId=${cur.selectedTextId} at step ${step}`,
    );
    // INV-3: current editState matches active history snapshot
    assert.ok(editStatesEqual(cur.editState, cur.history[cur.historyIndex].state));
    // INV-4: unsaved flag reflects diff from default
    assert.equal(cur.hasUnsavedChanges, !editStatesEqual(cur.editState, createDefaultEditState()));
  }
});

test('model: crop geometry invariants under arbitrary sequences', () => {
  let seed = 9001;
  const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  for (let i = 0; i < 1000; i++) {
    const w = 100 + Math.floor(rnd() * 1000);
    const h = 100 + Math.floor(rnd() * 1000);
    const deg = rnd() * 90 - 45;
    assert.ok(getStraightenCoverScale(w, h, deg) >= 1 - 1e-12);
    const c = clampCropRect(fitAspectCrop(w, h, 0.25 + rnd() * 3.5));
    assert.ok(c.x >= 0 && c.y >= 0 && c.width >= 0.05 && c.height >= 0.05);
    assert.ok(c.x + c.width <= 1 + 1e-9 && c.y + c.height <= 1 + 1e-9);
  }
});

test('regression BUG-01: format extension helper produces single dot filenames', () => {
  for (const mime of [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/tiff',
    'image/vnd.adobe.photoshop',
  ]) {
    const ext = extension(mime);
    assert.ok(ext.startsWith('.') && !ext.startsWith('..'));
    const next = 'photo-edited'.replace(/\.[^/.]+$/, '') + ext;
    assert.ok(!next.includes('..'), `Bad filename ${next}`);
  }
});

test('regression BUG-12: RAW/TIFF/AVIF/JXL files do not infer image/jpeg MIME type', () => {
  assert.equal(inferMimeType(new File(['x'], 'shot.dng', { type: '' })), 'image/x-adobe-dng');
  assert.equal(inferMimeType(new File(['x'], 'shot.tiff', { type: '' })), 'image/tiff');
  assert.equal(inferMimeType(new File(['x'], 'shot.avif', { type: '' })), 'image/avif');
  assert.equal(inferMimeType(new File(['x'], 'shot.jxl', { type: '' })), 'image/jxl');
  assert.equal(inferMimeType(new File(['x'], 'shot.png', { type: '' })), 'image/png');
});

test('regression BUG-13: backup restore deduplicates IDs and validates version states', async () => {
  const manifest = validateBackupManifest({
    format: 'simple-photo-editor.library',
    version: 1,
    createdAt: 1,
    entries: [
      {
        id: 'same',
        fileName: 'a.png',
        filePath: 'files/same-a.png',
        versions: [
          { name: 'bad', state: { develop: { unknown: 123 } } },
          { name: 'ok', state: createDefaultEditState() },
        ],
      },
      {
        id: 'same',
        fileName: 'a-dup.png',
        filePath: 'files/same-a.png',
      },
    ],
  });
  assert.equal(manifest.entries.length, 1);
  assert.equal(manifest.entries[0].versions.length, 1);
  assert.equal(manifest.entries[0].versions[0].name, 'ok');

  const buf = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'files/same-a.png': new Uint8Array([1, 2, 3]),
  });
  const res = await readLibraryBackup(new File([new Uint8Array(buf)], 'b.zip'), new Set());
  assert.equal(res.imported.length, 1);
});

test('regression BUG-16: XMP field paths resolve against controls.json and non-word JSON keys report unsupported', () => {
  const specSet = new Set(specs.map((x) => x.path));
  const reports = parseLightCraftPresets({
    format: 'lightcraft.preset',
    version: 1,
    presets: [
      {
        name: 'Custom',
        settings: {
          light: { exposure: 0.25 },
          'vendor-meta': { 'x-tag': 1 },
        },
      },
    ],
  });
  assert.equal(reports[0].settings['light.exposure'], 0.25);
  assert.ok(reports[0].unsupported.some((k) => k.includes('vendor-meta')));

  // Verify ShadowTint & LuminanceNoiseReductionDetail & Contrast parse properly
  const prev = (globalThis as { DOMParser?: unknown }).DOMParser;
  class Mini {
    localName: string;
    prefix: string;
    textContent: string;
    attributes: Mini[] = [];
    children: Mini[] = [];
    constructor(n: string, t = '', a: Mini[] = []) {
      const i = n.indexOf(':');
      this.prefix = i > 0 ? n.slice(0, i) : '';
      this.localName = i > 0 ? n.slice(i + 1) : n;
      this.textContent = t;
      this.attributes = a;
    }
    getElementsByTagName(tag: string): Mini[] {
      const o: Mini[] = [];
      const w = (x: Mini) => {
        for (const c of x.children) {
          if (tag === '*' || c.localName === tag) o.push(c);
          w(c);
        }
      };
      w(this);
      return o;
    }
  }
  const desc = new Mini('rdf:Description', '', [
    new Mini('crs:ShadowTint', '15'),
    new Mini('crs:LuminanceNoiseReductionDetail', '62'),
    new Mini('crs:LuminanceNoiseReductionContrast', '31'),
  ]);
  const root = new Mini('x:xmpmeta');
  root.children = [desc];
  (globalThis as { DOMParser: unknown }).DOMParser = class {
    parseFromString() {
      return root;
    }
  };
  try {
    const xmp = fromXmpDetailed('<x/>');
    assert.equal(xmp.settings['calibration.shadows_tint'], 15);
    assert.equal(xmp.settings['detail.nr_detail'], 62);
    assert.equal(xmp.settings['detail.nr_contrast'], 31);
    for (const k of Object.keys(xmp.settings)) {
      if (k !== 'wb.mode' && k !== 'treatment') assert.ok(specSet.has(k), `Invalid path ${k}`);
    }
  } finally {
    (globalThis as { DOMParser?: unknown }).DOMParser = prev;
  }
});
