#!/usr/bin/env node
/**
 * Zero-new-dependency Node CLI for Simple Photo Editor.
 * Reuses repository JSON data and pure algorithms offline (no network access).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function readTextSafe(filePath) {
  const st = fs.statSync(filePath);
  if (st.size > MAX_INPUT_BYTES) throw Error(`Input exceeds ${MAX_INPUT_BYTES} byte limit.`);
  return fs.readFileSync(filePath, 'utf8');
}

export function loadRepoData() {
  return {
    controls: readJson('src/data/controls.json'),
    looks: readJson('src/data/looks.json'),
    presets: readJson('src/data/presets.json'),
  };
}

export function haversineKm(a, b) {
  if (![a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) throw Error('Invalid coordinates.');
  if (Math.abs(a.lat) > 90 || Math.abs(b.lat) > 90 || Math.abs(a.lon) > 180 || Math.abs(b.lon) > 180) {
    throw Error('Latitude must be -90..90 and longitude -180..180.');
  }
  const r = Math.PI / 180;
  const s =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return Number((12742 * Math.asin(Math.min(1, Math.sqrt(s)))).toFixed(3));
}

// Mirrors src/engine/geocode.ts core entries for standalone plain-Node usage
const CITIES = [
  ['New York', 'US', 40.7128, -74.006],
  ['Los Angeles', 'US', 34.0522, -118.2437],
  ['Chicago', 'US', 41.8781, -87.6298],
  ['San Francisco', 'US', 37.7749, -122.4194],
  ['Toronto', 'CA', 43.6532, -79.3832],
  ['Mexico City', 'MX', 19.4326, -99.1332],
  ['Sao Paulo', 'BR', -23.5505, -46.6333],
  ['Buenos Aires', 'AR', -34.6037, -58.3816],
  ['London', 'GB', 51.5074, -0.1278],
  ['Paris', 'FR', 48.8566, 2.3522],
  ['Berlin', 'DE', 52.52, 13.405],
  ['Madrid', 'ES', 40.4168, -3.7038],
  ['Rome', 'IT', 41.9028, 12.4964],
  ['Amsterdam', 'NL', 52.3676, 4.9041],
  ['Istanbul', 'TR', 41.0082, 28.9784],
  ['Cairo', 'EG', 30.0444, 31.2357],
  ['Lagos', 'NG', 6.5244, 3.3792],
  ['Nairobi', 'KE', -1.2921, 36.8219],
  ['Cape Town', 'ZA', -33.9249, 18.4241],
  ['Dubai', 'AE', 25.2048, 55.2708],
  ['Delhi', 'IN', 28.6139, 77.209],
  ['Mumbai', 'IN', 19.076, 72.8777],
  ['Bengaluru', 'IN', 12.9716, 77.5946],
  ['Bangkok', 'TH', 13.7563, 100.5018],
  ['Singapore', 'SG', 1.3521, 103.8198],
  ['Hong Kong', 'HK', 22.3193, 114.1694],
  ['Seoul', 'KR', 37.5665, 126.978],
  ['Tokyo', 'JP', 35.6762, 139.6503],
  ['Sydney', 'AU', -33.8688, 151.2093],
  ['Auckland', 'NZ', -36.8485, 174.7633],
];

export function reverseGeocodeOffline(lat, lon) {
  const pos = { lat: Number(lat), lon: Number(lon) };
  if (!Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) throw Error('Invalid lat/lon.');
  let best = null;
  let bestDist = Infinity;
  for (const [name, country, clat, clon] of CITIES) {
    const d = haversineKm(pos, { lat: clat, lon: clon });
    if (d < bestDist) {
      bestDist = d;
      best = { name, country, distanceKm: Number(d.toFixed(1)) };
    }
  }
  return best;
}

function flattenSettings(obj, prefix = '', out = {}) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(k) || !/^\w+$/.test(k)) throw Error(`Invalid preset key: ${k}`);
    if (v && typeof v === 'object' && !Array.isArray(v)) flattenSettings(v, `${prefix}${k}.`, out);
    else if (v !== null) out[`${prefix}${k}`] = v;
  }
  return out;
}

export function validatePresetObject(raw) {
  const { controls } = loadRepoData();
  const byPath = new Map(controls.map((c) => [c.path, c]));
  const items = Array.isArray(raw?.presets) ? raw.presets : [raw];
  const reports = items.map((entry, idx) => {
    const name = typeof entry?.name === 'string' ? entry.name : `Preset ${idx + 1}`;
    const flat = flattenSettings(entry?.settings ?? entry ?? {});
    const accepted = [];
    const rejected = [];
    for (const [k, v] of Object.entries(flat)) {
      const spec = byPath.get(k);
      if (!spec) {
        rejected.push({ key: k, reason: 'unknown control' });
      } else if (typeof v === 'number' && !Number.isFinite(v)) {
        rejected.push({ key: k, reason: 'non-finite number' });
      } else {
        accepted.push({ key: k, value: v });
      }
    }
    return { name, acceptedCount: accepted.length, rejectedCount: rejected.length, rejected };
  });
  return reports;
}

const XMP_MAP = {
  'light.exposure': 'Exposure2012',
  'light.contrast': 'Contrast2012',
  'light.highlights': 'Highlights2012',
  'light.shadows': 'Shadows2012',
  'light.whites': 'Whites2012',
  'light.blacks': 'Blacks2012',
  'wb.temp': 'Temperature',
  'wb.tint': 'Tint',
  'color.saturation': 'Saturation',
  'color.vibrance': 'Vibrance',
  'effects.dehaze': 'Dehaze',
  'effects.clarity': 'Clarity2012',
  'effects.texture': 'Texture',
  'grain.amount': 'GrainAmount',
  'grain.size': 'GrainSize',
  'grain.roughness': 'GrainFrequency',
  'detail.sharpen_amount': 'Sharpness',
  'detail.nr_luminance': 'LuminanceSmoothing',
  'detail.nr_color': 'ColorNoiseReduction',
  'vignette.amount': 'PostCropVignetteAmount',
};

export function exportXmpFromSettings(settings) {
  const flat = flattenSettings(settings ?? {});
  const attrs = [];
  for (const [k, v] of Object.entries(flat)) {
    const xmpName = XMP_MAP[k];
    if (!xmpName || typeof v !== 'number' || !Number.isFinite(v)) continue;
    attrs.push(`   crs:${xmpName}="${String(v)}"`);
  }
  return [
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    ' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '  <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"',
    ...attrs,
    '  />',
    ' </rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('\n');
}

export function parseGpx(xml) {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) throw Error('GPX DOCTYPE/ENTITY declarations are rejected.');
  const pts = [];
  const re = /<trkpt\b[^>]*\blat=["']([^"']+)["'][^>]*\blon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/trkpt>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    const tm = /<time>([^<]+)<\/time>/i.exec(m[3]);
    const ts = tm ? Date.parse(tm[1].trim()) : NaN;
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Number.isFinite(ts)) {
      pts.push({ lat, lon, time: ts });
    }
  }
  return pts.sort((a, b) => a.time - b.time);
}

export function matchGpx(pts, timestampMs, maxDiffMs = 30 * 60 * 1000) {
  let best = null;
  let bestDiff = Infinity;
  for (const p of pts) {
    const d = Math.abs(p.time - timestampMs);
    if (d < bestDiff) {
      bestDiff = d;
      best = p;
    }
  }
  if (!best || bestDiff > maxDiffMs) return null;
  return { lat: best.lat, lon: best.lon, deltaSeconds: Math.round(bestDiff / 1000) };
}

export async function verifyBackupZip(filePath) {
  const st = fs.statSync(filePath);
  if (st.size > 512 * 1024 * 1024) throw Error('Backup archive exceeds 512 MB safety cap.');
  const buf = new Uint8Array(fs.readFileSync(filePath));
  const { unzipSync } = await import('fflate');
  const files = unzipSync(buf);
  const manifestBytes = files['manifest.json'];
  if (!manifestBytes) throw Error('Backup ZIP missing manifest.json.');
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  const entries = Array.isArray(manifest?.entries) ? manifest.entries : [];
  const missing = [];
  for (const e of entries) {
    if (e?.imagePath && !files[e.imagePath]) missing.push(e.imagePath);
  }
  return {
    ok: missing.length === 0,
    version: manifest?.version ?? null,
    entryCount: entries.length,
    fileCount: Object.keys(files).length,
    missingFiles: missing,
  };
}

export function runJsonlCommand(line) {
  const msg = JSON.parse(line);
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) throw Error('Expected JSON object.');
  const cmd = msg.cmd ?? msg.command;
  const p = msg.params ?? {};
  const data = loadRepoData();
  switch (cmd) {
    case 'presets':
      return { ok: true, count: data.presets.tier1.length, presets: data.presets.tier1.slice(0, p.limit ?? 209).map((x) => ({ id: x.id, name: x.name, category: x.category })) };
    case 'controls':
      return { ok: true, count: data.controls.length, controls: data.controls.filter((c) => !p.query || c.path.includes(p.query) || c.label.toLowerCase().includes(String(p.query).toLowerCase())) };
    case 'looks':
      return { ok: true, profiles: Object.keys(data.looks.profiles).length, presets: data.looks.presets.length };
    case 'distance':
      return { ok: true, distanceKm: haversineKm(p.a, p.b) };
    case 'reverse-geocode':
      return { ok: true, result: reverseGeocodeOffline(p.lat, p.lon) };
    case 'validate-preset':
      return { ok: true, report: validatePresetObject(p.preset) };
    case 'xmp-export':
      return { ok: true, xmp: exportXmpFromSettings(p.settings) };
    default:
      throw Error(`Unknown command: ${String(cmd)}`);
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      'Usage: node scripts/cli.mjs <presets|controls|looks|validate-preset|xmp-export|gpx-match|distance|reverse-geocode|verify-backup|run-jsonl> [args]',
    );
    return;
  }
  const data = loadRepoData();
  if (cmd === 'presets') {
    const q = (args[0] ?? '').toLowerCase();
    const list = data.presets.tier1.filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
    console.log(JSON.stringify({ count: list.length, presets: list.map((p) => ({ id: p.id, name: p.name, category: p.category, runnable: p.runnable })) }, null, 2));
  } else if (cmd === 'controls') {
    const q = (args[0] ?? '').toLowerCase();
    const list = data.controls.filter((c) => !q || c.path.toLowerCase().includes(q) || c.label.toLowerCase().includes(q));
    console.log(JSON.stringify({ count: list.length, controls: list }, null, 2));
  } else if (cmd === 'looks') {
    console.log(JSON.stringify({ profiles: data.looks.profiles, presetCount: data.looks.presets.length, presets: data.looks.presets.map((p) => ({ id: p.id, name: p.name, group: p.group })) }, null, 2));
  } else if (cmd === 'validate-preset') {
    if (!args[0]) throw Error('Provide preset JSON file path.');
    const raw = JSON.parse(readTextSafe(args[0]));
    console.log(JSON.stringify(validatePresetObject(raw), null, 2));
  } else if (cmd === 'xmp-export') {
    if (!args[0]) throw Error('Provide settings JSON file path.');
    const raw = JSON.parse(readTextSafe(args[0]));
    console.log(exportXmpFromSettings(raw.settings ?? raw));
  } else if (cmd === 'gpx-match') {
    if (args.length < 2) throw Error('Usage: gpx-match <file.gpx> <iso-timestamp>');
    const pts = parseGpx(readTextSafe(args[0]));
    const ts = Date.parse(args[1]);
    if (!Number.isFinite(ts)) throw Error('Invalid timestamp.');
    console.log(JSON.stringify(matchGpx(pts, ts), null, 2));
  } else if (cmd === 'distance') {
    if (args.length < 4) throw Error('Usage: distance <lat1> <lon1> <lat2> <lon2>');
    console.log(JSON.stringify({ distanceKm: haversineKm({ lat: +args[0], lon: +args[1] }, { lat: +args[2], lon: +args[3] }) }, null, 2));
  } else if (cmd === 'reverse-geocode') {
    if (args.length < 2) throw Error('Usage: reverse-geocode <lat> <lon>');
    console.log(JSON.stringify(reverseGeocodeOffline(args[0], args[1]), null, 2));
  } else if (cmd === 'verify-backup') {
    if (!args[0]) throw Error('Provide backup ZIP path.');
    console.log(JSON.stringify(await verifyBackupZip(args[0]), null, 2));
  } else if (cmd === 'run-jsonl') {
    const raw = args[0] ? readTextSafe(args[0]) : fs.readFileSync(0, 'utf8');
    if (raw.length > MAX_INPUT_BYTES) throw Error('JSONL input too large.');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      try {
        console.log(JSON.stringify(runJsonlCommand(trimmed)));
      } catch (e) {
        console.log(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      }
    }
  } else {
    throw Error(`Unknown subcommand: ${cmd}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
