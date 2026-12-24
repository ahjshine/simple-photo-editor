import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import {
  avif,
  dng,
  encodeHdrBytes,
  encodeLinearDngBytes,
  encodeTiff16Bytes,
  encodeTiff32fBytes,
  extension,
  hdrMime,
  tiff,
  tiff16,
  tiff32f,
} from '../src/engine/encoders';
import { warpPanoramaPixels } from '../src/engine/collection';
import { BUILTIN_CITIES, parseGeoNamesTsv, reverseGeocode } from '../src/engine/geocode';
import { buildPrintPages, fitRect, getPaperSizePt, PAPER_LABELS } from '../src/engine/printLayout';
import { codecLabel, pickSlideshowMime } from '../src/engine/slideshowExport';
import { isWatchedImageFile, scanDirectoryOnce, watchKey } from '../src/engine/watchedFolder';
import {
  executeCommand,
  listCommands,
  runJsonlBatch,
  type CommandContext,
} from '../src/engine/commandRegistry';
import { createDefaultEditState } from '../src/types/editor';

type IfdEntry = { tag: number; type: number; count: number; valueOffset: number };

function parseLeTiff(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(v.getUint16(0, true), 0x4949, 'must be little-endian II');
  assert.equal(v.getUint16(2, true), 42, 'must have TIFF magic 42');
  const ifdOff = v.getUint32(4, true);
  const count = v.getUint16(ifdOff, true);
  const entries: IfdEntry[] = [];
  for (let i = 0; i < count; i++) {
    const p = ifdOff + 2 + i * 12;
    entries.push({
      tag: v.getUint16(p, true),
      type: v.getUint16(p + 2, true),
      count: v.getUint32(p + 4, true),
      valueOffset: v.getUint32(p + 8, true),
    });
  }
  for (let i = 1; i < entries.length; i++) {
    assert.ok(
      entries[i].tag > entries[i - 1].tag,
      `IFD tags must be strictly ascending: ${entries[i - 1].tag} vs ${entries[i].tag}`,
    );
  }
  const byTag = new Map(entries.map((e) => [e.tag, e]));
  return { v, entries, byTag, ifdEnd: ifdOff + 2 + count * 12 + 4 };
}

test('encoder extension mapping covers all new formats', () => {
  assert.equal(extension(tiff), '.tif');
  assert.equal(extension(tiff16), '.tif');
  assert.equal(extension(tiff32f), '.tif');
  assert.equal(extension(dng), '.dng');
  assert.equal(extension(hdrMime), '.hdr');
  assert.equal(extension(avif), '.avif');
});

test('16-bit TIFF writer produces valid ascending IFD and exact uint16 pixels', () => {
  const rgba = new Uint8ClampedArray([
    0, 128, 255, 255, 255, 0, 127, 128, 10, 20, 30, 40, 200, 210, 220, 255,
  ]);
  const bytes = encodeTiff16Bytes(rgba, 2, 2);
  const { v, byTag, ifdEnd } = parseLeTiff(bytes);
  assert.equal(byTag.get(256)?.valueOffset, 2);
  assert.equal(byTag.get(257)?.valueOffset, 2);
  assert.equal(byTag.get(277)?.valueOffset, 4);
  const bpsOff = byTag.get(258)!.valueOffset;
  const sfOff = byTag.get(339)!.valueOffset;
  const dataOff = byTag.get(273)!.valueOffset;
  assert.ok(bpsOff >= ifdEnd, 'BitsPerSample must not overlap IFD');
  assert.ok(dataOff >= sfOff + 8, 'pixel data must not overlap SampleFormat');
  for (let i = 0; i < 4; i++) {
    assert.equal(v.getUint16(bpsOff + i * 2, true), 16);
    assert.equal(v.getUint16(sfOff + i * 2, true), 1);
  }
  const samples = new Uint16Array(bytes.buffer, bytes.byteOffset + dataOff, 16);
  assert.equal(samples[0], 0);
  assert.equal(samples[2], 65535);
  assert.equal(samples[1], 128 * 257);
  assert.equal(samples[7], 128 * 257);
});

test('32-bit float TIFF writer produces IEEE float linear values', () => {
  const rgba = new Uint8ClampedArray([0, 128, 255, 128, 255, 255, 255, 255]);
  const bytes = encodeTiff32fBytes(rgba, 2, 1);
  const { v, byTag } = parseLeTiff(bytes);
  const bpsOff = byTag.get(258)!.valueOffset;
  const sfOff = byTag.get(339)!.valueOffset;
  const dataOff = byTag.get(273)!.valueOffset;
  for (let i = 0; i < 4; i++) {
    assert.equal(v.getUint16(bpsOff + i * 2, true), 32);
    assert.equal(v.getUint16(sfOff + i * 2, true), 3);
  }
  const f32 = new Float32Array(bytes.buffer, bytes.byteOffset + dataOff, 8);
  assert.equal(f32[0], 0);
  assert.ok(f32[1] > 0.2 && f32[1] < 0.23, `mid-gray linear should be ~0.216, got ${f32[1]}`);
  assert.ok(Math.abs(f32[2] - 1) < 1e-5);
  assert.ok(Math.abs(f32[3] - 128 / 255) < 1e-5);
});

test('16-bit Linear DNG writer satisfies DNG 1.4 tags without overlapping sections', () => {
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255, 255, 255, 255, 255, 128, 64, 32, 255, 10, 200, 100, 255,
  ]);
  const bytes = encodeLinearDngBytes(rgba, 2, 2);
  const { v, byTag, ifdEnd } = parseLeTiff(bytes);
  assert.equal(byTag.get(262)?.valueOffset, 34892, 'PhotometricInterpretation must be LinearRaw');
  assert.equal(byTag.get(277)?.valueOffset, 3, 'SamplesPerPixel must be 3');
  assert.equal(byTag.get(50778)?.valueOffset, 21, 'CalibrationIlluminant1 must be D65');
  // Inline 4-byte BYTE[4] tag DNGVersion stored at IFD entry valueOffset in LE order
  const verVal = byTag.get(50706)!.valueOffset;
  assert.deepEqual(
    [verVal & 0xff, (verVal >>> 8) & 0xff, (verVal >>> 16) & 0xff, (verVal >>> 24) & 0xff],
    [1, 4, 0, 0],
    'DNGVersion must be 1.4.0.0',
  );
  const bpsOff = byTag.get(258)!.valueOffset;
  const modelOff = byTag.get(50708)!.valueOffset;
  const cmOff = byTag.get(50721)!.valueOffset;
  const neutralOff = byTag.get(50728)!.valueOffset;
  const dataOff = byTag.get(273)!.valueOffset;
  assert.ok(bpsOff >= ifdEnd);
  assert.ok(modelOff >= bpsOff + 6);
  assert.ok(cmOff >= modelOff + 18);
  assert.ok(neutralOff >= cmOff + 72);
  assert.ok(dataOff >= neutralOff + 24);
  assert.equal(bytes.byteLength, dataOff + 2 * 2 * 3 * 2);
  const model = new TextDecoder().decode(bytes.subarray(modelOff, modelOff + 17));
  assert.equal(model, 'SimplePhotoEditor');
  assert.equal(v.getInt32(cmOff, true), 32406, 'ColorMatrix1[0] XYZ->sRGB');
  assert.equal(v.getUint32(neutralOff, true), 1);
  const rgb = new Uint16Array(bytes.buffer, bytes.byteOffset + dataOff, 12);
  assert.equal(rgb[0], 0);
  assert.equal(rgb[3], 65535);
});

test('single-photo Radiance HDR writer emits valid header and guards w < 8', () => {
  const w = 16;
  const h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 180;
    rgba[i + 1] = 120;
    rgba[i + 2] = 60;
    rgba[i + 3] = 255;
  }
  const hdr = encodeHdrBytes(rgba, w, h);
  const text = new TextDecoder('latin1').decode(hdr.subarray(0, 120));
  assert.match(text, /^#\?RADIANCE\n/);
  assert.match(text, /FORMAT=32-bit_rle_rgbe/);
  assert.match(text, /-Y 4 \+X 16\n/);
  assert.throws(() => encodeHdrBytes(new Uint8ClampedArray(4 * 2 * 4), 4, 2));
});

test('panorama warp handles all 4 projections, boundary warp, and auto-crop cleanly', () => {
  const w = 64;
  const h = 32;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      src[i] = Math.round((x / (w - 1)) * 255);
      src[i + 1] = Math.round((y / (h - 1)) * 255);
      src[i + 2] = 140;
      src[i + 3] = 255;
    }
  }
  const planar = warpPanoramaPixels(src, w, h, { projection: 'planar' });
  assert.equal(planar.width, w);
  assert.deepEqual(planar.data, src);

  for (const projection of ['cylindrical', 'spherical', 'perspective'] as const) {
    const warped = warpPanoramaPixels(src, w, h, { projection, hfovDeg: 95 });
    assert.equal(warped.width, w);
    assert.equal(warped.height, h);
    const centerIdx = ((h >> 1) * w + (w >> 1)) * 4;
    assert.equal(warped.data[centerIdx + 3], 255, `${projection} center must remain opaque`);

    const filled = warpPanoramaPixels(src, w, h, { projection, hfovDeg: 95, boundaryWarp: 80 });
    assert.equal(filled.data[3], 255, `${projection} boundary warp should keep corner opaque`);

    const cropped = warpPanoramaPixels(src, w, h, { projection, hfovDeg: 110, autoCrop: true });
    assert.ok(cropped.width >= 4 && cropped.height >= 4);
    assert.ok(cropped.width <= w && cropped.height <= h);
  }
});

test('offline reverse geocoder and GeoNames TSV parser validate inputs and bounds', () => {
  assert.ok(BUILTIN_CITIES.length >= 90);
  const tokyo = reverseGeocode({ lat: 35.68, lon: 139.65 });
  assert.equal(tokyo?.name, 'Tokyo');
  assert.equal(tokyo?.country, 'JP');
  assert.equal(tokyo?.source, 'builtin');
  assert.ok((tokyo?.distanceKm ?? 999) < 2);

  const ny = reverseGeocode({ lat: 40.71, lon: -74.01 });
  assert.equal(ny?.name, 'New York');
  assert.equal(reverseGeocode({ lat: 95, lon: 0 }), null);

  const tsv = [
    '# comment',
    '100\tCustom Village\tCustom\t\t12.345\t67.890\tP\tPPL\tZZ\t',
    'bad\trow',
    '200\tOut Of Range\tOOR\t\t999\t0\tP\tPPL\tZZ\t',
  ].join('\n');
  const parsed = parseGeoNamesTsv(tsv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Custom Village');
  const customHit = reverseGeocode({ lat: 12.345, lon: 67.89 }, parsed);
  assert.equal(customHit?.source, 'geonames');
  assert.equal(customHit?.name, 'Custom Village');
});

test('print layout generator covers all paper sizes, orientations, and non-overlapping picture packages', () => {
  for (const paper of PAPER_LABELS) {
    const p = getPaperSizePt(paper.id, 'portrait');
    const l = getPaperSizePt(paper.id, 'landscape');
    assert.equal(p.w, l.h);
    assert.equal(p.h, l.w);

    const pkg = buildPrintPages(2, {
      paper: paper.id,
      orientation: 'portrait',
      style: 'picturePackage',
      headerTitle: 'Proof Sheet',
      pageNumbers: true,
    });
    assert.equal(pkg.length, 2);
    for (const page of pkg) {
      assert.equal(page.length, 7); // 1 hero + 2 medium + 4 wallet
      for (const c of page) {
        assert.ok(c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0);
        assert.ok(c.x + c.w <= p.w + 0.01 && c.y + c.h <= p.h + 0.01);
      }
      // Verify pairwise non-overlap
      for (let i = 0; i < page.length; i++) {
        for (let j = i + 1; j < page.length; j++) {
          const a = page[i];
          const b = page[j];
          const overlap =
            Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 &&
            Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
          assert.equal(overlap, false, `${paper.id} package cells ${i} and ${j} overlap`);
        }
      }
    }
  }
  const fit = fitRect(2000, 1000, 100, 100, 'fit');
  assert.equal(fit.dw, 100);
  assert.equal(fit.dh, 50);
  const fill = fitRect(2000, 1000, 100, 100, 'fill');
  assert.equal(fill.sw, 1000);
  assert.equal(fill.dx, 0);
  assert.deepEqual(buildPrintPages(0), []);
});

test('slideshow codec picker prioritizes AV1 then VP9 then VP8 then WebM', () => {
  assert.equal(
    pickSlideshowMime((m) => m.includes('vp9') || m.includes('vp8')),
    'video/webm;codecs=vp9',
  );
  assert.equal(
    pickSlideshowMime((m) => m.includes('av01') || m.includes('vp9')),
    'video/webm;codecs=av01.0.05M.08',
  );
  assert.equal(
    pickSlideshowMime((m) => m === 'video/webm;codecs=vp8'),
    'video/webm;codecs=vp8',
  );
  assert.equal(
    pickSlideshowMime(() => false),
    null,
  );
  assert.equal(codecLabel('video/webm;codecs=av01.0.05M.08'), 'AV1');
  assert.equal(codecLabel('video/webm;codecs=vp9'), 'VP9');
});

test('watched folder filters image types and deduplicates by name/size/mtime', async () => {
  assert.equal(isWatchedImageFile('shot.CR3'), true);
  assert.equal(isWatchedImageFile('notes.txt'), false);
  const f1 = new File(['abc'], 'one.jpg', { type: 'image/jpeg', lastModified: 100 });
  const f2 = new File(['xyz'], 'readme.md', { type: 'text/plain', lastModified: 200 });
  const seen = new Set<string>();
  const mockDir = {
    async *values() {
      yield { kind: 'file' as const, name: f1.name, getFile: async () => f1 };
      yield { kind: 'file' as const, name: f2.name, getFile: async () => f2 };
      yield { kind: 'directory' as const, name: 'sub' };
    },
  };
  const first = await scanDirectoryOnce(mockDir, seen);
  assert.equal(first.length, 1);
  assert.equal(first[0].name, 'one.jpg');
  assert.ok(seen.has(watchKey(f1)));
  const second = await scanDirectoryOnce(mockDir, seen);
  assert.equal(second.length, 0);
});

test('command registry enforces allowlist, rejects prototype keys, and executes edits/undo/redo', () => {
  let state = createDefaultEditState();
  const stack: (typeof state)[] = [];
  let tool = 'filters';
  let view = {};
  const ctx: CommandContext = {
    getPhotoMeta: () => ({ name: 'test.png', width: 100, height: 80, mimeType: 'image/png' }),
    getEditState: () => state,
    listControls: () => [{ path: 'light.exposure', label: 'Exposure', group: 'Light' }],
    listPresets: () => [{ id: 'warm-glow', name: 'Warm Glow', group: 'Color' }],
    applyEdit: (patch) => {
      stack.push(structuredClone(state));
      state = structuredClone(state);
      if (patch.adjust) Object.assign(state.adjust, patch.adjust);
      if (patch.develop) Object.assign(state.develop, patch.develop);
      if (patch.rotation !== undefined) state.rotation = patch.rotation;
      if (patch.straighten !== undefined) state.straighten = patch.straighten;
    },
    setFilter: (id, intensity = 100) => {
      state = { ...state, filter: id ? { id, intensity } : null };
    },
    setTool: (t) => {
      tool = t;
    },
    setView: (v) => {
      view = { ...view, ...v };
    },
    undo: () => {
      const prev = stack.pop();
      if (prev) state = prev;
    },
    redo: () => {},
    reset: () => {
      state = createDefaultEditState();
    },
  };
  assert.ok(listCommands().length >= 12);
  assert.equal(
    executeCommand('edit.set', JSON.parse('{"__proto__":{"polluted":true}}'), ctx).ok,
    false,
  );
  assert.equal(executeCommand('edit.set', { develop: { 'evil.key': 1 } }, ctx).ok, false);
  assert.equal(executeCommand('edit.set', { adjust: { exposure: 999 } }, ctx).ok, false);
  assert.equal(
    executeCommand(
      'edit.set',
      { adjust: { exposure: 20 }, develop: { 'light.exposure': 1.2 }, rotation: 90 },
      ctx,
    ).ok,
    true,
  );
  assert.equal(state.adjust.exposure, 20);
  assert.equal(state.develop['light.exposure'], 1.2);
  assert.equal(state.rotation, 90);
  assert.equal(executeCommand('history.undo', {}, ctx).ok, true);
  assert.equal(state.adjust.exposure, 0);
  assert.equal(executeCommand('tool.set', { tool: 'tone' }, ctx).ok, true);
  assert.equal(tool, 'tone');
  assert.equal(executeCommand('view.set', { zoom: 2, sideBySide: true }, ctx).ok, true);
  assert.deepEqual(view, { zoom: 2, sideBySide: true });
  const batch = runJsonlBatch('{"cmd":"photo.get"}\nnot json\n{"cmd":"unknown.op"}', ctx);
  assert.equal(batch.length, 3);
  assert.equal(batch[0].ok, true);
  assert.equal(batch[1].ok, false);
  assert.equal(batch[2].ok, false);
});

test('Node CLI subcommands and stdio MCP JSON-RPC server work end-to-end offline', () => {
  const cli = (args: string[], input?: string) =>
    spawnSync(process.execPath, ['scripts/cli.mjs', ...args], {
      cwd: process.cwd(),
      input,
      encoding: 'utf8',
    });

  const presets = JSON.parse(cli(['presets']).stdout);
  assert.ok(presets.count >= 200);
  const controls = JSON.parse(cli(['controls', 'exposure']).stdout);
  assert.ok(controls.count >= 1);
  const looks = JSON.parse(cli(['looks']).stdout);
  assert.ok(looks.presetCount >= 10);
  const dist = JSON.parse(cli(['distance', '40.7128', '-74.006', '51.5074', '-0.1278']).stdout);
  assert.ok(dist.distanceKm > 5500 && dist.distanceKm < 5600);
  const geo = JSON.parse(cli(['reverse-geocode', '28.61', '77.21']).stdout);
  assert.equal(geo.name, 'Delhi');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spe-cli-'));
  try {
    const presetFile = path.join(tmp, 'p.json');
    fs.writeFileSync(
      presetFile,
      JSON.stringify({ name: 'Test', settings: { light: { exposure: 0.5 }, bogus: { x: 1 } } }),
    );
    const report = JSON.parse(cli(['validate-preset', presetFile]).stdout);
    assert.equal(report[0].acceptedCount, 1);
    assert.equal(report[0].rejectedCount, 1);

    const xmpOut = cli(['xmp-export', presetFile]).stdout;
    assert.match(xmpOut, /crs:Exposure2012="0.5"/);

    const gpxFile = path.join(tmp, 'track.gpx');
    fs.writeFileSync(
      gpxFile,
      '<gpx><trk><trkseg><trkpt lat="48.8566" lon="2.3522"><time>2026-06-01T12:00:00Z</time></trkpt></trkseg></trk></gpx>',
    );
    const matched = JSON.parse(cli(['gpx-match', gpxFile, '2026-06-01T12:02:00Z']).stdout);
    assert.equal(matched.lat, 48.8566);
    assert.equal(matched.deltaSeconds, 120);

    // Reject DOCTYPE in GPX
    const badGpx = path.join(tmp, 'bad.gpx');
    fs.writeFileSync(badGpx, '<!DOCTYPE foo><gpx></gpx>');
    assert.notEqual(cli(['gpx-match', badGpx, '2026-06-01T12:00:00Z']).status, 0);

    // Verify backup ZIP checker
    const zipPath = path.join(tmp, 'bk.zip');
    fs.writeFileSync(
      zipPath,
      zipSync({
        'manifest.json': new TextEncoder().encode(
          JSON.stringify({ version: 1, entries: [{ imagePath: 'img/a.png' }] }),
        ),
        'img/a.png': new Uint8Array([1, 2, 3]),
      }),
    );
    const bkOk = JSON.parse(cli(['verify-backup', zipPath]).stdout);
    assert.equal(bkOk.ok, true);
    assert.equal(bkOk.entryCount, 1);

    // JSONL batch
    const jsonlRes = cli(['run-jsonl'], '{"cmd":"looks"}\n{"cmd":"bogus"}\n')
      .stdout.trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(jsonlRes[0].ok, true);
    assert.equal(jsonlRes[1].ok, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Stdio MCP server round-trip
  const mcpInput = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'reverse_geocode', arguments: { lat: 51.5, lon: -0.12 } },
    }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'no_such_tool', arguments: {} },
    }),
    '{broken json',
    JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'no_such_method' }),
  ].join('\n');
  const mcp = spawnSync(process.execPath, ['scripts/mcp-server.mjs'], {
    cwd: process.cwd(),
    input: `${mcpInput}\n`,
    encoding: 'utf8',
  });
  assert.equal(mcp.status, 0, mcp.stderr);
  const replies = mcp.stdout
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(replies.length, 6);
  assert.equal(replies[0].result.protocolVersion, '2024-11-05');
  assert.equal(replies[1].result.tools.length, 6);
  assert.equal(JSON.parse(replies[2].result.content[0].text).name, 'London');
  assert.equal(replies[3].error.code, -32602);
  assert.equal(replies[4].error.code, -32700);
  assert.equal(replies[5].error.code, -32601);
});
