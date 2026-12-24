import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { zipSync } from 'fflate';
import {
  applyHdrTransfer,
  buildGainMapPixels,
  buildSrgbIccProfile,
  embedIccIntoPdfBytes,
  encodeGainMapJpegBytes,
  hlgToLinear,
  linearToHlg,
  linearToPq,
  pqToLinear,
  validateIccProfile,
} from '../src/engine/colorOutput';
import { extension, gainMapJpeg, jxl } from '../src/engine/encoders';
import { solvePanoramaGrid } from '../src/engine/collection';
import { accumulate, estimateOffset, radiance, shiftImageData } from '../src/engine/brackets';
import {
  bilateralDenoise,
  inspectLocalOnnxHeader,
  OPTIONAL_AI_MODELS,
  segmentSkyByHeuristic,
  segmentSubjectBySaliency,
} from '../src/engine/aiModels';
import {
  latLonToTile,
  loadTileArchiveFromZip,
  parseTileArchivePath,
  tileToLatLon,
} from '../src/engine/offlineTiles';
import { evaluateFaceClustering } from '../src/engine/people';
import { completePreset } from '../src/data/interpretations';

function makeMinimalJpeg(tagByte: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, tagByte, 0xff, 0xd9]);
}

test('PQ and HLG transfer functions round-trip accurately and apply to pixel buffers', () => {
  for (const v of [0, 0.001, 0.02, 0.1, 0.5, 1]) {
    assert.ok(Math.abs(pqToLinear(linearToPq(v)) - v) < 1e-5, `PQ round-trip failed for ${v}`);
    assert.ok(Math.abs(hlgToLinear(linearToHlg(v)) - v) < 1e-5, `HLG round-trip failed for ${v}`);
  }
  const rgba = new Uint8ClampedArray([0, 128, 255, 255]);
  const pq = applyHdrTransfer(rgba, 'pq');
  const hlg = applyHdrTransfer(rgba, 'hlg');
  assert.equal(pq[0], 0);
  assert.equal(pq[3], 255);
  assert.ok(pq[2] > 100 && pq[2] < 200); // 203 nits diffuse white in 10,000-nit PQ
  assert.equal(hlg[0], 0);
  assert.equal(hlg[2], 255);
  assert.equal(extension(jxl), '.jxl');
  assert.equal(extension(gainMapJpeg), '.jpg');
});

test('ISO 21496-1 gain-map JPEG embeds XMP, ISO APP2, and MPF pointing to secondary JPEG', () => {
  const sdr = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) {
    const v = i % 256;
    sdr[i * 4] = v;
    sdr[i * 4 + 1] = v;
    sdr[i * 4 + 2] = v;
    sdr[i * 4 + 3] = 255;
  }
  const gm = buildGainMapPixels(sdr, 16, 16, 2.5);
  assert.ok(gm.maxLog2 > gm.minLog2);
  assert.equal(gm.pixels.length, 16 * 16 * 4);

  const primary = makeMinimalJpeg(0x11);
  const secondary = makeMinimalJpeg(0x22);
  const merged = encodeGainMapJpegBytes(primary, secondary, gm.minLog2, gm.maxLog2);
  assert.equal(merged[0], 0xff);
  assert.equal(merged[1], 0xd8);
  const latin = new TextDecoder('latin1').decode(merged);
  assert.match(latin, /hdrgm:Version="1\.0"/);
  assert.match(latin, /urn:iso:std:iso:ts:21496:-1/);
  const mpfIdx = latin.indexOf('MPF\0');
  assert.ok(mpfIdx > 0);
  const tiffStart = mpfIdx + 4;
  const view = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);
  const entry1OffsetPos = tiffStart + 50 + 16 + 8;
  const relOff = view.getUint32(entry1OffsetPos, false);
  const absOff = tiffStart + relOff;
  assert.equal(merged[absOff], 0xff);
  assert.equal(merged[absOff + 1], 0xd8);
  assert.equal(merged[absOff + 7], 0x22);
  assert.equal(merged[merged.length - 2], 0xff);
  assert.equal(merged[merged.length - 1], 0xd9);
});

test('ICC v2.4 profile validates and embeds incrementally into PDF bytes', () => {
  const icc = buildSrgbIccProfile();
  const info = validateIccProfile(icc);
  assert.equal(info.valid, true);
  assert.equal(info.colorSpace, 'RGB');
  assert.equal(info.channels, 3);
  assert.throws(() => validateIccProfile(new Uint8Array(64)), /between 128/);
  const bad = new Uint8Array(icc);
  bad[36] = 0;
  assert.throws(() => validateIccProfile(bad), /acsp/);

  const minimalPdf = new TextEncoder().encode(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\nxref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \ntrailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n116\n%%EOF\n',
  );
  const tagged = embedIccIntoPdfBytes(minimalPdf, icc, 'Printer Profile (Test)');
  const text = new TextDecoder('latin1').decode(tagged);
  assert.match(text, /\/OutputIntents \[4 0 R\]/);
  assert.match(text, /\/S \/GTS_PDFX/);
  assert.match(text, /\/DestOutputProfile 3 0 R/);
  assert.match(text, /\/Prev 116/);
  assert.match(text, /acsp/);
  assert.match(text, /\/Size 5/);
});

test('multi-row panorama grid solver handles 2x2 snake grids, best-score edges, and disconnects', () => {
  const grid = solvePanoramaGrid(4, [
    { from: 0, to: 1, dx: 100, dy: 0, score: 0.9 },
    { from: 1, to: 2, dx: 0, dy: 80, score: 0.85 },
    { from: 2, to: 3, dx: -100, dy: 0, score: 0.88 },
    { from: 0, to: 3, dx: 9, dy: 80, score: 0.6 }, // weaker noisy link should be skipped
  ]);
  assert.equal(
    grid.every((g) => g.connected),
    true,
  );
  assert.deepEqual(
    grid.map((g) => [g.x, g.y]),
    [
      [0, 0],
      [100, 0],
      [100, 80],
      [0, 80],
    ],
  );
  const disconnected = solvePanoramaGrid(3, [{ from: 0, to: 1, dx: 50, dy: 0, score: 0.9 }]);
  assert.equal(disconnected[2].connected, false);
});

test('HDR merge handles uneven exposure spacing and synthetic handheld shake with moving subject', () => {
  const w = 64;
  const h = 48;
  const baseScene = (x: number, y: number) => {
    const grad = 0.08 + 0.65 * (x / w) + 0.12 * Math.sin(y * 0.45);
    const bar = Math.abs(x - 32) < 6 && Math.abs(y - 24) < 10 ? 0.5 : 0;
    return Math.min(2.5, grad + bar);
  };
  const toSrgb = (lin: number) => {
    const c = Math.max(0, Math.min(1, lin));
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(s * 255);
  };
  const renderEv = (ev: number, dx = 0, dy = 0, ghost = false) => {
    const data = new Uint8ClampedArray(w * h * 4);
    const gain = 2 ** ev;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = Math.max(0, Math.min(w - 1, x - dx));
        const sy = Math.max(0, Math.min(h - 1, y - dy));
        let lum = baseScene(sx, sy);
        if (ghost && sx >= 10 && sx <= 18 && sy >= 10 && sy <= 18) lum = 0.95;
        const v = toSrgb(lum * gain);
        const i = (y * w + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    return data;
  };
  const evs = [-3.0, -0.7, 0.2, 2.5]; // uneven spacing!
  const ref = renderEv(0.2);
  const shakenGhost = renderEv(-0.7, 5, -3, true);
  const off = estimateOffset(ref, shakenGhost, w, h, 12);
  assert.equal(off.dx, -5);
  assert.equal(off.dy, 3);
  const aligned = shiftImageData(shakenGhost, w, h, off.dx, off.dy);

  const sumNoDeghost = new Float32Array(w * h * 4);
  const sumDeghost = new Float32Array(w * h * 4);
  for (let idx = 0; idx < evs.length; idx++) {
    const ev = evs[idx];
    const buf = idx === 1 ? aligned : idx === 2 ? ref : renderEv(ev);
    accumulate(sumNoDeghost, buf, ev);
    accumulate(sumDeghost, buf, ev, idx === 2 ? undefined : { data: ref, ev: 0.2, strength: 0.9 });
  }
  const ghostIdx = (14 * w + 14) * 4;
  const ghostNo = sumNoDeghost[ghostIdx] / sumNoDeghost[ghostIdx + 3];
  const ghostYes = sumDeghost[ghostIdx] / sumDeghost[ghostIdx + 3];
  assert.ok(
    ghostYes < ghostNo,
    `expected deghosting to reduce ghost radiance (${ghostYes} < ${ghostNo})`,
  );
  const rgbe = radiance(sumDeghost, w, h);
  assert.match(new TextDecoder('ascii').decode(rgbe.subarray(0, 48)), /#?RADIANCE/);
});

test('AI model hooks stay honest and classical offline fallbacks behave deterministically', () => {
  assert.equal(
    OPTIONAL_AI_MODELS.every((m) => !m.bundled && m.licenseStatus === 'review-required'),
    true,
  );
  assert.equal(inspectLocalOnnxHeader(new Uint8Array(4)).valid, false);
  assert.equal(inspectLocalOnnxHeader(new Uint8Array(32).fill(0xff)).valid, false);
  const validHead = new Uint8Array(32);
  validHead[0] = 0x08;
  assert.equal(inspectLocalOnnxHeader(validHead).valid, true);

  const w = 16,
    h = 16;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (y < 6) {
        img[i] = 110;
        img[i + 1] = 170;
        img[i + 2] = 245;
        img[i + 3] = 255; // blue sky top
      } else if (x >= 6 && x <= 9 && y >= 7 && y <= 11) {
        img[i] = 230;
        img[i + 1] = 60;
        img[i + 2] = 40;
        img[i + 3] = 255; // salient red subject
      } else {
        img[i] = 45;
        img[i + 1] = 60;
        img[i + 2] = 35;
        img[i + 3] = 255; // dark background
      }
    }
  }
  const sky = segmentSkyByHeuristic(img, w, h);
  assert.ok(sky[2 * w + 8] > sky[14 * w + 8]);
  const subj = segmentSubjectBySaliency(img, w, h);
  assert.ok(subj[9 * w + 8] > subj[15 * w + 0]);

  const denoised = bilateralDenoise(img, w, h, 0.7, 1);
  assert.equal(denoised.length, img.length);
  // Sharp red subject stays distinctly red after edge-preserving bilateral filter
  assert.ok(denoised[(9 * w + 8) * 4] > denoised[(9 * w + 2) * 4] + 80);
});

test('offline tile basemap math, traversal guard, and ZIP loading work end-to-end', async () => {
  const t = latLonToTile(37.7749, -122.4194, 4);
  const back = tileToLatLon(4, t.x + 0.5, t.y + 0.5);
  assert.ok(Math.abs(back.lat - 37.7749) < 12);
  assert.ok(Math.abs(back.lon - -122.4194) < 15);
  assert.equal(parseTileArchivePath('../0/0/0.png'), null);
  assert.equal(parseTileArchivePath('2/9/0.png'), null); // x out of range for z=2
  assert.deepEqual(parseTileArchivePath('tiles/2/1/3.png'), { z: 2, x: 1, y: 3 });

  const zipBytes = zipSync({
    '0/0/0.png': new Uint8Array([137, 80, 78, 71]),
    '1/0/1.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    '../evil/0/0/0.png': new Uint8Array([1, 2, 3]),
  });
  const archive = await loadTileArchiveFromZip(zipBytes);
  assert.equal(archive.count, 2);
  assert.equal(archive.rejected, 1);
  assert.equal(archive.minZoom, 0);
  assert.equal(archive.maxZoom, 1);
});

test('face clustering evaluation computes exact precision, recall, and F1', () => {
  const res = evaluateFaceClustering({ a: 'Alice', b: 'Alice', c: 'Bob', d: 'Bob' }, [
    ['a', 'b', 'c'],
    ['d'],
  ]);
  // pairs: (a,b) TP, (a,c) FP, (b,c) FP, (c,d) FN -> P=1/3, R=1/2, F1=0.4
  assert.equal(res.tp, 1);
  assert.equal(res.fp, 2);
  assert.equal(res.fn, 1);
  assert.ok(Math.abs(res.f1 - 0.4) < 1e-6);
});

test('catalogue integrity: 111 runnable, 98 complete interpretations, 17 tier2 demos', () => {
  const raw = JSON.parse(fs.readFileSync('src/data/presets.json', 'utf8')) as {
    tier1: Array<{
      id: string;
      runnable: boolean;
      values: Record<string, number> | null;
      hsl: unknown;
    }>;
    tier2: Array<{ date: string; reelUrl: string; caption: string }>;
  };
  const runnable = raw.tier1.filter((p) => p.runnable);
  const nonRunnable = raw.tier1.filter((p) => !p.runnable);
  assert.equal(runnable.length, 111);
  assert.equal(nonRunnable.length, 98);
  assert.equal(raw.tier2.length, 17);
  for (const p of runnable) {
    assert.ok(
      (p.values && Object.keys(p.values).length > 0) || Boolean(p.hsl),
      `Runnable preset ${p.id} has neither values nor HSL`,
    );
    for (const [k, v] of Object.entries(p.values ?? {})) {
      const cap = k === 'exposure' ? 5 : 100;
      assert.ok(Number.isFinite(v) && Math.abs(v) <= cap, `Out-of-range ${p.id}.${k}=${v}`);
    }
  }
  for (const p of nonRunnable) {
    const done = completePreset(p as never);
    assert.ok(
      done.values && Object.keys(done.values).length === 8,
      `Missing interpretation for ${p.id}`,
    );
  }
});
