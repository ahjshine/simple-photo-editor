import type { Position } from './location';

/**
 * Estimates relative Kelvin temperature and green-magenta tint shift to neutralize
 * a sampled RGB patch (values 0..255). Pure math, no DOM dependency.
 */
export function computeWbFromNeutralRgb(
  r: number,
  g: number,
  b: number,
): { temp: number; tint: number } {
  const cr = Math.max(1, r);
  const cg = Math.max(1, g);
  const cb = Math.max(1, b);
  // If sample looks blue-ish (cb > cr), warming (higher K) neutralizes it; if warm (cr > cb), cooling lowers K.
  const rbRatio = Math.log2(cb / cr);
  const temp = Math.round(Math.max(2000, Math.min(20000, 6500 * Math.pow(2, rbRatio * 0.65))));
  // If sample looks greenish (cg > avg(cr,cb)), positive magenta tint neutralizes it.
  const gmRatio = Math.log2(cg / ((cr + cb) * 0.5));
  const tint = Math.round(Math.max(-100, Math.min(100, gmRatio * 80)));
  return { temp, tint };
}

/**
 * Estimates dominant near-horizontal or near-vertical tilt correction in degrees
 * within [-maxDeg, maxDeg] using Sobel edge points + Radon/Hough projection energy.
 * Immune to pixel-staircase quantization on shallow angles (0.5 deg step precision).
 */
export function detectAutoStraightenAngle(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  maxDeg = 15,
): number {
  if (w < 8 || h < 8 || rgba.length !== w * h * 4) return 0;
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    luma[i] = rgba[j] * 0.2126 + rgba[j + 1] * 0.7152 + rgba[j + 2] * 0.0722;
  }

  // Collect strong predominantly horizontal or vertical edge points (strided for speed on larger inputs)
  const stride = Math.max(1, Math.floor(Math.max(w, h) / 160));
  const hEdges: number[] = []; // packed cx, cy, weight
  const vEdges: number[] = [];
  const halfW = w / 2;
  const halfH = h / 2;

  for (let y = 1; y < h - 1; y += stride) {
    for (let x = 1; x < w - 1; x += stride) {
      const i = y * w + x;
      const gx =
        -luma[i - w - 1] +
        luma[i - w + 1] -
        2 * luma[i - 1] +
        2 * luma[i + 1] -
        luma[i + w - 1] +
        luma[i + w + 1];
      const gy =
        -luma[i - w - 1] -
        2 * luma[i - w] -
        luma[i - w + 1] +
        luma[i + w - 1] +
        2 * luma[i + w] +
        luma[i + w + 1];
      const mag = Math.hypot(gx, gy);
      if (mag < 60) continue;
      if (Math.abs(gy) > Math.abs(gx) * 1.5) {
        hEdges.push(x - halfW, y - halfH, mag);
      } else if (Math.abs(gx) > Math.abs(gy) * 1.5) {
        vEdges.push(x - halfW, y - halfH, mag);
      }
    }
  }

  if (hEdges.length < 30 && vEdges.length < 30) return 0;

  const diag = Math.ceil(Math.hypot(w, h)) + 4;
  const offset = Math.floor(diag / 2);
  const bins = new Float64Array(diag);
  let bestAngle = 0;
  let bestScore = -1;
  let zeroScore = -1;

  // Test correction angles in 0.5-degree steps: rotate each edge point by corrDeg
  // so a tilted line collapses sharply into a single row/column bin, maximizing sum(bin^2).
  for (let step = -maxDeg * 2; step <= maxDeg * 2; step++) {
    const corr = step / 2;
    const rad = (corr * Math.PI) / 180;
    const s = Math.sin(rad);
    const c = Math.cos(rad);
    let score = 0;

    if (hEdges.length >= 30) {
      bins.fill(0);
      for (let k = 0; k < hEdges.length; k += 3) {
        const yRot = Math.round(hEdges[k] * s + hEdges[k + 1] * c) + offset;
        if (yRot >= 0 && yRot < diag) bins[yRot] += hEdges[k + 2];
      }
      for (let b = 0; b < diag; b++) score += bins[b] * bins[b];
    }
    if (vEdges.length >= 30) {
      bins.fill(0);
      for (let k = 0; k < vEdges.length; k += 3) {
        const xRot = Math.round(vEdges[k] * c - vEdges[k + 1] * s) + offset;
        if (xRot >= 0 && xRot < diag) bins[xRot] += vEdges[k + 2];
      }
      for (let b = 0; b < diag; b++) score += bins[b] * bins[b];
    }

    if (corr === 0) zeroScore = score;
    if (score > bestScore) {
      bestScore = score;
      bestAngle = corr;
    }
  }

  // Require clear improvement over 0° so already-level images stay cleanly at 0
  if (bestAngle === 0 || (zeroScore > 0 && bestScore < zeroScore * 1.08)) return 0;
  return bestAngle;
}

/**
 * Generates an inverted high-pass edge/residual map to make sensor dust and blemishes
 * pop out clearly during retouching (matches LightCraft's Visualize Spots mode).
 */
export function visualizeSpotsPixels(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  threshold = 18,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const luma = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    luma[i] = src[j] * 0.2126 + src[j + 1] * 0.7152 + src[j + 2] * 0.0722;
  }
  const t = Math.max(4, Math.min(80, threshold));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      const avg =
        (luma[y0 * w + x0] +
          luma[y0 * w + x] +
          luma[y0 * w + x1] +
          luma[y * w + x0] +
          luma[y * w + x1] +
          luma[y1 * w + x0] +
          luma[y1 * w + x] +
          luma[y1 * w + x1]) /
        8;
      const diff = Math.abs(luma[y * w + x] - avg);
      const v = diff > t * 0.3 ? Math.min(255, Math.round(((diff - t * 0.3) / t) * 255)) : 0;
      const j = (y * w + x) * 4;
      out[j] = v;
      out[j + 1] = v;
      out[j + 2] = v;
      out[j + 3] = src[j + 3];
    }
  }
  return out;
}

/**
 * Applies fast 3x3 unsharp mask output sharpening strictly on export canvas.
 */
export function applyOutputSharpening(
  canvas: HTMLCanvasElement,
  level: 'none' | 'low' | 'standard' | 'high',
): void {
  const amount = level === 'low' ? 0.28 : level === 'standard' ? 0.55 : level === 'high' ? 0.9 : 0;
  if (amount <= 0) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  if (w < 3 || h < 3) return;
  const img = ctx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(img.data);
  const dst = img.data;
  const row = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * row + x * 4;
      if (src[i + 3] < 2) continue;
      for (let c = 0; c < 3; c++) {
        const idx = i + c;
        const blur = (src[idx - row] + src[idx + row] + src[idx - 4] + src[idx + 4]) * 0.25;
        const val = src[idx] + (src[idx] - blur) * amount;
        dst[idx] = val < 0 ? 0 : val > 255 ? 255 : val;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Expands export filename naming template tokens: {name}, {date}, {filter}, {index}.
 */
export function formatExportTemplate(
  template: string,
  vars: { name: string; date?: string; filter?: string; index?: number },
): string {
  const date = vars.date ?? new Date().toISOString().slice(0, 10);
  const filter =
    (vars.filter ?? 'original').toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'original';
  const baseName = vars.name.replace(/\.[^/.]+$/, '').trim() || 'photo';
  const index = String(vars.index ?? 1).padStart(3, '0');
  return template
    .replaceAll('{name}', baseName)
    .replaceAll('{date}', date)
    .replaceAll('{filter}', filter)
    .replaceAll('{index}', index);
}

/**
 * Scales numeric preset settings around their control defaults by amountPct (0..200%).
 */
export function scalePresetSettings(
  flat: Record<string, unknown>,
  defaults: Record<string, { defaultValue: number; min: number; max: number }>,
  amountPct: number,
): Record<string, unknown> {
  const factor = Math.max(0, Math.min(2, amountPct / 100));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(flat)) {
    const spec = defaults[key];
    if (typeof val === 'number' && spec) {
      const scaled = spec.defaultValue + (val - spec.defaultValue) * factor;
      const clamped = Math.max(spec.min, Math.min(spec.max, scaled));
      out[key] = Number(clamped.toFixed(4));
    } else if (factor > 0) {
      out[key] = val;
    }
  }
  return out;
}

export type GpxPoint = Position & { timeMs: number };

/**
 * Parses GPX trackpoints (<trkpt lat="..." lon="..."><time>...</time></trkpt>) safely
 * with size & XML declaration limits (zero external network fetches).
 */
export function parseGpxTrack(xmlText: string): GpxPoint[] {
  if (xmlText.length > 5_000_000) throw Error('GPX file is too large.');
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) throw Error('Unsupported XML declarations in GPX.');
  const pts: GpxPoint[] = [];
  const re =
    /<trkpt\b[^>]*?lat=["']([^"']+)["'][^>]*?lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/trkpt>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xmlText)) !== null && pts.length < 50_000) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const tm = /<time>\s*([^<]+?)\s*<\/time>/i.exec(m[3]);
    if (!tm) continue;
    const ms = Date.parse(tm[1]);
    if (!Number.isFinite(ms)) continue;
    pts.push({ lat, lon, timeMs: ms });
  }
  pts.sort((a, b) => a.timeMs - b.timeMs);
  return pts;
}

/**
 * Finds the interpolated GPS position for a capture timestamp if within maxGapMs (default 15 min).
 */
export function matchGpxPosition(
  track: GpxPoint[],
  timestampMs: number,
  maxGapMs = 15 * 60 * 1000,
): Position | null {
  if (!track.length || !Number.isFinite(timestampMs)) return null;
  let lo = 0;
  let hi = track.length - 1;
  if (timestampMs < track[0].timeMs - maxGapMs || timestampMs > track[hi].timeMs + maxGapMs) {
    return null;
  }
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].timeMs < timestampMs) lo = mid + 1;
    else hi = mid;
  }
  const after = track[lo];
  const before = track[Math.max(0, lo - 1)];
  if (Math.abs(after.timeMs - timestampMs) <= 1000) return { lat: after.lat, lon: after.lon };
  if (Math.abs(before.timeMs - timestampMs) <= 1000) return { lat: before.lat, lon: before.lon };
  const gap = after.timeMs - before.timeMs;
  if (
    gap > 0 &&
    timestampMs >= before.timeMs &&
    timestampMs <= after.timeMs &&
    gap <= maxGapMs * 2
  ) {
    const t = (timestampMs - before.timeMs) / gap;
    return {
      lat: Number((before.lat + (after.lat - before.lat) * t).toFixed(6)),
      lon: Number((before.lon + (after.lon - before.lon) * t).toFixed(6)),
    };
  }
  const nearest =
    Math.abs(after.timeMs - timestampMs) < Math.abs(before.timeMs - timestampMs) ? after : before;
  return Math.abs(nearest.timeMs - timestampMs) <= maxGapMs
    ? { lat: nearest.lat, lon: nearest.lon }
    : null;
}

export type SyncGroupKey =
  'tone' | 'color' | 'detail' | 'optics' | 'mask' | 'repair' | 'adjust' | 'filter';

export function filterDevelopByGroups(
  source: Record<string, unknown>,
  groups: Set<SyncGroupKey>,
): Record<string, unknown> {
  const prefixMap: Record<Exclude<SyncGroupKey, 'adjust' | 'filter'>, string[]> = {
    tone: ['light', 'hdr', 'curve', 'negative'],
    color: [
      'wb',
      'color',
      'grading',
      'profile',
      'mixer',
      'point_colors',
      'bw_mix',
      'channel_mixer',
      'treatment',
      'calibration',
    ],
    detail: ['effects', 'vignette', 'grain', 'detail', 'lens_blur'],
    optics: ['geometry', 'optics'],
    mask: ['masks'],
    repair: ['spots', 'red_eye'],
  };
  const allowed = new Set<string>();
  for (const g of groups) {
    if (g === 'adjust' || g === 'filter') continue;
    for (const p of prefixMap[g]) allowed.add(p);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source)) {
    if (allowed.has(k.split('.')[0])) {
      out[k] = structuredClone(v);
    }
  }
  return out;
}
