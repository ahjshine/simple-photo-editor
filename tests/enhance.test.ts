import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWbFromNeutralRgb,
  detectAutoStraightenAngle,
  visualizeSpotsPixels,
  formatExportTemplate,
  scalePresetSettings,
  parseGpxTrack,
  matchGpxPosition,
  filterDevelopByGroups,
} from '../src/engine/enhance';
import { toXmpSidecar, fromXmpDetailed } from '../src/engine/presetFiles';

test('white balance eyedropper neutralizes casts and bounds output', () => {
  const neutral = computeWbFromNeutralRgb(140, 140, 140);
  assert.equal(neutral.temp, 6500);
  assert.equal(neutral.tint, 0);

  const cool = computeWbFromNeutralRgb(100, 120, 180);
  assert.ok(cool.temp > 6500, 'blue cast should raise Kelvin');

  const green = computeWbFromNeutralRgb(110, 180, 110);
  assert.ok(green.tint > 0, 'green cast should add magenta tint');

  const zero = computeWbFromNeutralRgb(0, 0, 0);
  assert.ok(zero.temp >= 2000 && zero.temp <= 20000);
  assert.ok(zero.tint >= -100 && zero.tint <= 100);
});

test('auto-straighten detects tilted horizon and leaves level image at 0', () => {
  const w = 120,
    h = 80;
  const drawHorizon = (deg: number) => {
    const rgba = new Uint8ClampedArray(w * h * 4);
    const rad = (deg * Math.PI) / 180;
    const slope = Math.tan(rad);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const lineY = h / 2 + (x - w / 2) * slope;
        const v = y < lineY ? 220 : 30;
        const j = (y * w + x) * 4;
        rgba[j] = v;
        rgba[j + 1] = v;
        rgba[j + 2] = v;
        rgba[j + 3] = 255;
      }
    }
    return rgba;
  };
  assert.equal(detectAutoStraightenAngle(drawHorizon(0), w, h), 0);
  const corr = detectAutoStraightenAngle(drawHorizon(6), w, h);
  assert.ok(corr <= -4 && corr >= -8, `Expected ~-6 deg correction, got ${corr}`);
});

test('visualize spots highlights isolated dust speck on flat field', () => {
  const w = 16,
    h = 16;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src.set([128, 128, 128, 255], i * 4);
  }
  // Dust speck at (8, 8)
  src.set([30, 30, 30, 255], (8 * w + 8) * 4);
  const out = visualizeSpotsPixels(src, w, h, 18);
  assert.equal(out[0], 0);
  assert.ok(out[(8 * w + 8) * 4] > 200);
  assert.equal(out[(8 * w + 8) * 4 + 3], 255);
});

test('export template expands tokens and preset scaling respects 0-200% and bounds', () => {
  assert.equal(
    formatExportTemplate('{date}_{name}_{filter}_{index}', {
      name: 'trip.dng',
      date: '2026-12-21',
      filter: 'Dune Look!',
      index: 7,
    }),
    '2026-12-21_trip_dune-look-_007',
  );
  const defaults = {
    'light.exposure': { defaultValue: 0, min: -5, max: 5 },
    'detail.sharpen_radius': { defaultValue: 1, min: 0.5, max: 3 },
  };
  assert.deepEqual(
    scalePresetSettings({ 'light.exposure': 2, 'detail.sharpen_radius': 2 }, defaults, 0),
    { 'light.exposure': 0, 'detail.sharpen_radius': 1 },
  );
  assert.deepEqual(
    scalePresetSettings({ 'light.exposure': 3, 'detail.sharpen_radius': 2.5 }, defaults, 200),
    { 'light.exposure': 5, 'detail.sharpen_radius': 3 },
  );
});

test('XMP sidecar export round-trips cleanly and escapes XML characters', () => {
  const xml = toXmpSidecar(
    {
      'light.exposure': 0.75,
      'calibration.shadows_tint': -12,
      'detail.nr_detail': 44,
      treatment: 'bw',
      'curve.master': [
        { x: 0, y: 0.05 },
        { x: 0.5, y: 0.6 },
        { x: 1, y: 1 },
      ],
    },
    'Look <A & "B">',
  );
  assert.ok(xml.includes('&lt;A &amp; &quot;B&quot;&gt;'));
  assert.ok(xml.includes('crs:Exposure2012="0.75"'));
  assert.ok(xml.includes('crs:ShadowTint="-12"'));
  assert.ok(xml.includes('crs:LuminanceNoiseReductionDetail="44"'));
  assert.ok(xml.includes('crs:ConvertToGrayscale="True"'));
  assert.ok(xml.includes('<crs:ToneCurvePV2012>'));
  // Ensure DOCTYPE rejection stays intact
  assert.throws(() => fromXmpDetailed('<!DOCTYPE x>' + xml));
});

test('GPX parser interpolates coordinates and rejects XML declarations', () => {
  assert.throws(() => parseGpxTrack('<!DOCTYPE gpx><gpx/>'));
  const gpx = `
    <gpx version="1.1"><trk><trkseg>
      <trkpt lat="40.0000" lon="-74.0000"><time>2026-12-21T10:00:00Z</time></trkpt>
      <trkpt lat="40.0100" lon="-73.9900"><time>2026-12-21T10:10:00Z</time></trkpt>
    </trkseg></trk></gpx>`;
  const track = parseGpxTrack(gpx);
  assert.equal(track.length, 2);
  const mid = matchGpxPosition(track, Date.parse('2026-12-21T10:05:00Z'));
  assert.ok(mid && Math.abs(mid.lat - 40.005) < 1e-5 && Math.abs(mid.lon - -73.995) < 1e-5);
  assert.equal(matchGpxPosition(track, Date.parse('2026-12-22T10:00:00Z')), null);
});

test('selective sync filter copies only chosen groups and deep-clones nested arrays', () => {
  const src = {
    'light.exposure': 1,
    'wb.temp': 5000,
    'detail.sharpen_amount': 30,
    masks: [{ id: 1, name: 'Sky' }],
  };
  const out = filterDevelopByGroups(src, new Set(['tone', 'mask']));
  assert.equal(out['light.exposure'], 1);
  assert.equal('wb.temp' in out, false);
  assert.equal('detail.sharpen_amount' in out, false);
  (out.masks as { name: string }[])[0].name = 'Changed';
  assert.equal(src.masks[0].name, 'Sky');
});
