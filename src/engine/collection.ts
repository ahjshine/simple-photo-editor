import { loadCatalogue } from '../data/presets';

import type { EditState } from '../types/editor';
import { loadPhotoFile } from './imageLoader';
import { exportSource } from './develop';
import { renderPhoto, getMaxExportLongEdge } from './renderer';
import { getCroppedSize, getRotatedSize } from './geometry';
import { saveFile } from './presetFiles';
type Photo = { file: File; edits: EditState };
export async function renderEntry({ file, edits }: Photo, limit = getMaxExportLongEdge()) {
  if (edits.filter) await loadCatalogue();
  const { bitmap, meta } = await loadPhotoFile(file);
  try {
    const size = getRotatedSize(bitmap.width, bitmap.height, edits.rotation);
    const { width, height } = getCroppedSize(size.width, size.height, edits.crop);
    const scale = Math.min(1, limit / Math.max(width, height));
    const target = document.createElement('canvas');
    renderPhoto({
      source: await exportSource(file, meta, edits, bitmap),
      target,
      editState: edits,
      width: Math.max(1, Math.round(scale * width)),
      height: Math.max(1, Math.round(scale * height)),
      includeCrop: true,
      includeText: true,
    });
    return target;
  } finally {
    bitmap.close();
  }
}
async function png(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  if (!blob) throw Error('Could not encode PNG. Reduce the output dimensions.');
  return blob;
}
export async function batch(photos: Photo[], notify: (s: string) => void) {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const [i, p] of photos.entries()) {
    notify('Exporting ' + (i + 1) + ' of ' + photos.length);
    const name = p.file.name.replace(/\.[^.]+$/, '').replace(/[/\\]/g, '-');
    files[i + 1 + '-' + name + '-edited.png'] = new Uint8Array(
      await (await png(await renderEntry(p))).arrayBuffer(),
    );
  }
  saveFile(new Blob([new Uint8Array(zipSync(files, { level: 0 }))]), 'edited-photos.zip');
}
// Multi-exposure fusion for aligned frames. Triangular weights favor unclipped midtones.
export async function blend(photos: Photo[]) {
  const first = await renderEntry(photos[0], 4096);
  const w = first.width,
    h = first.height;
  const sums = new Float32Array(w * h * 4);
  for (const [i, p] of photos.entries()) {
    const c = i === 0 ? first : await renderEntry(p, 4096);
    if (c.width !== w || c.height !== h)
      throw Error('Exposure blending needs matching dimensions and aligned views.');
    const data = c.getContext('2d')!.getImageData(0, 0, w, h).data;
    for (let j = 0; j < data.length; j += 4) {
      const brightness = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
      const weight = ((0.025 + 1 - Math.abs(brightness / 127.5 - 1)) ** 2 * data[j + 3]) / 255;
      for (let k = 0; k < 3; k++) sums[j + k] += data[j + k] * weight;
      sums[j + 3] += weight;
    }
  }
  const ctx = first.getContext('2d')!,
    image = ctx.createImageData(w, h);
  for (let i = 0; i < sums.length; i += 4) {
    if (!sums[i + 3]) continue;
    for (let k = 0; k < 3; k++) image.data[i + k] = sums[i + k] / sums[i + 3];
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return new File([await png(first)], 'Exposure blend.png', { type: 'image/png' });
}
import { buildSrgbIccProfile, embedIccIntoPdfBytes } from './colorOutput';
import {
  buildPrintPages,
  fitRect,
  getPaperSizePt,
  type PaperKey,
  type PrintOptions,
} from './printLayout';
export type { PrintOptions, PaperKey };

export type PdfIccOptions = {
  iccBytes?: Uint8Array;
  iccName?: string;
  embedIcc?: boolean;
};

export async function contactSheet(
  photos: Photo[],
  paperOrOptions: PaperKey | (PrintOptions & PdfIccOptions) | string = 'a4',
  columns = 3,
) {
  const opts: PrintOptions & PdfIccOptions =
    typeof paperOrOptions === 'string'
      ? {
          paper: paperOrOptions as PaperKey,
          columns,
          style: 'contact',
          showCaptions: true,
          embedIcc: true,
        }
      : { showCaptions: true, embedIcc: true, ...paperOrOptions };
  const paperKey = opts.paper ?? 'a4';
  const orientation = opts.orientation ?? 'portrait';
  const sizePt = getPaperSizePt(paperKey, orientation);
  const scale = 3; // crisp ~216 DPI print raster
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sizePt.w * scale);
  canvas.height = Math.round(sizePt.h * scale);
  const ctx = canvas.getContext('2d')!;
  const pages = buildPrintPages(photos.length, opts);
  if (!pages.length) return;
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({
    unit: 'pt',
    orientation,
    format: [sizePt.w, sizePt.h],
  });
  const cache = new Map<number, HTMLCanvasElement>();
  const getPhotoCanvas = async (idx: number, maxDim: number) => {
    const prev = cache.get(idx);
    if (prev && Math.max(prev.width, prev.height) >= maxDim * 0.9) return prev;
    const rendered = await renderEntry(
      photos[idx],
      Math.min(2400, Math.max(320, Math.round(maxDim))),
    );
    cache.set(idx, rendered);
    return rendered;
  };
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (opts.headerTitle?.trim()) {
      ctx.fillStyle = '#111827';
      ctx.font = `600 ${Math.round(13 * scale)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(
        opts.headerTitle.trim(),
        canvas.width / 2,
        Math.round(28 * scale),
        canvas.width - 40 * scale,
      );
    }
    for (const cell of pages[pIdx]) {
      const boxX = cell.x * scale;
      const boxY = cell.y * scale;
      const boxW = cell.w * scale;
      const boxH = cell.h * scale;
      const captionH = opts.showCaptions && opts.style !== 'picturePackage' ? 16 * scale : 0;
      const imgH = Math.max(12, boxH - captionH);
      const rendered = await getPhotoCanvas(cell.photoIndex, Math.max(boxW, imgH));
      const r = fitRect(rendered.width, rendered.height, boxW, imgH, opts.fillMode ?? 'fit');
      ctx.drawImage(rendered, r.sx, r.sy, r.sw, r.sh, boxX + r.dx, boxY + r.dy, r.dw, r.dh);
      if (captionH > 0) {
        ctx.fillStyle = '#111827';
        ctx.font = `${Math.round(9 * scale)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(
          photos[cell.photoIndex].file.name,
          boxX + boxW / 2,
          boxY + boxH - 4 * scale,
          boxW - 8 * scale,
        );
      }
    }
    if (opts.pageNumbers) {
      ctx.fillStyle = '#4b5563';
      ctx.font = `${Math.round(9 * scale)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${pIdx + 1} / ${pages.length}`, canvas.width / 2, canvas.height - 12 * scale);
    }
    if (pIdx > 0) pdf.addPage([sizePt.w, sizePt.h], orientation);
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, sizePt.w, sizePt.h);
  }
  const outName =
    opts.style === 'picturePackage'
      ? 'picture-package.pdf'
      : opts.style === 'single'
        ? 'print-layout.pdf'
        : 'contact-sheet.pdf';
  if (opts.embedIcc !== false) {
    const rawPdf = new Uint8Array(pdf.output('arraybuffer'));
    const icc = opts.iccBytes ?? buildSrgbIccProfile();
    const taggedPdf = embedIccIntoPdfBytes(rawPdf, icc, opts.iccName ?? 'sRGB IEC61966-2.1');
    saveFile(new Blob([new Uint8Array(taggedPdf)], { type: 'application/pdf' }), outName);
  } else {
    pdf.save(outName);
  }
}

export function clampSeamGain(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 0) return 1;
  return Math.max(0.65, Math.min(1.5, gain));
}

function thumbnailLuma(source: HTMLCanvasElement, h = 112) {
  const c = document.createElement('canvas');
  c.height = h;
  c.width = Math.min(448, Math.max(16, Math.round((source.width * h) / source.height)));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
  const luma = new Float32Array(c.width * h);
  for (let i = 0; i < luma.length; i++)
    luma[i] = (pixels[i * 4] + pixels[i * 4 + 1] * 2 + pixels[i * 4 + 2]) / 4;
  return { width: c.width, height: h, luma };
}

// Estimate translation from repeated image content. Supports left-to-right and
// right-to-left horizontal sweeps with exposure matching and cosine seam blending.
function matchPair(
  left: HTMLCanvasElement,
  right: HTMLCanvasElement,
): { x: number; y: number; vertical?: boolean; score: number } {
  const h = 112;
  const a = thumbnailLuma(left, h);
  const b = thumbnailLuma(right, h);
  if (Math.abs(a.width - b.width) > 3 || a.width < 28)
    throw Error('Choose frames with matching aspect ratios.');

  const scanHorizontal = (p: typeof a, q: typeof b) => {
    let best = -1,
      bx = 0,
      by = 0;
    for (let dx = Math.floor(p.width * 0.16); dx < p.width * 0.86; dx++)
      for (let dy = -18; dy <= 18; dy++) {
        let sx = 0,
          sy = 0,
          xx = 0,
          yy = 0,
          xy = 0,
          n = 0;
        for (let j = 19; j < h - 19; j += 3)
          for (let i = dx + 1; i < p.width - 3; i += 3) {
            const l = p.luma[j * p.width + i],
              r = q.luma[(j - dy) * q.width + i - dx];
            sx += l;
            sy += r;
            xx += l * l;
            yy += r * r;
            xy += l * r;
            n++;
          }
        const score = (n * xy - sx * sy) / Math.sqrt((n * xx - sx * sx) * (n * yy - sy * sy) + 1);
        if (score > best) {
          best = score;
          bx = dx;
          by = dy;
        }
      }
    return { best, dx: bx, dy: by };
  };

  const fwd = scanHorizontal(a, b);
  if (fwd.best >= 0.58) {
    return {
      x: Math.round((fwd.dx * left.width) / a.width),
      y: Math.round((fwd.dy * left.height) / h),
      score: fwd.best,
    };
  }
  const rev = scanHorizontal(b, a);
  if (rev.best >= 0.58) {
    return {
      x: -Math.round((rev.dx * left.width) / a.width),
      y: -Math.round((rev.dy * left.height) / h),
      score: rev.best,
    };
  }

  // Vertical fallback for multi-row / vertical sweeps
  let bestV = -1,
    vx = 0,
    vy = 0;
  for (let dy = Math.floor(h * 0.16); dy < h * 0.86; dy++)
    for (let dx = -18; dx <= 18; dx++) {
      let sx = 0,
        sy = 0,
        xx = 0,
        yy = 0,
        xy = 0,
        n = 0;
      for (let j = dy + 1; j < h - 3; j += 3)
        for (let i = 19; i < a.width - 19; i += 3) {
          const l = a.luma[j * a.width + i],
            r = b.luma[(j - dy) * b.width + i - dx];
          sx += l;
          sy += r;
          xx += l * l;
          yy += r * r;
          xy += l * r;
          n++;
        }
      const score = (n * xy - sx * sy) / Math.sqrt((n * xx - sx * sx) * (n * yy - sy * sy) + 1);
      if (score > bestV) {
        bestV = score;
        vx = dx;
        vy = dy;
      }
    }
  if (bestV >= 0.58) {
    return {
      x: Math.round((vx * left.width) / a.width),
      y: Math.round((vy * left.height) / h),
      vertical: true,
      score: bestV,
    };
  }
  throw Error('Could not align this pair. Select overlapping photos taken from the same spot.');
}

function matchSeamExposure(
  prev: HTMLCanvasElement,
  next: HTMLCanvasElement,
  overlapX: number,
  vertical: boolean,
  overlapY: number,
  reverseX = false,
) {
  const pw = prev.width,
    ph = prev.height;
  const pCtx = prev.getContext('2d')!,
    nCtx = next.getContext('2d')!;
  const ovW = vertical ? Math.min(pw, next.width) : Math.max(4, Math.min(overlapX, pw, next.width));
  const ovH = vertical
    ? Math.max(4, Math.min(overlapY, ph, next.height))
    : Math.min(ph, next.height);
  if (ovW < 4 || ovH < 4) return;
  const pX = vertical ? 0 : reverseX ? 0 : pw - ovW;
  const nX = vertical ? 0 : reverseX ? next.width - ovW : 0;
  const pData = pCtx.getImageData(pX, vertical ? ph - ovH : 0, ovW, ovH).data;
  const nData = nCtx.getImageData(nX, 0, ovW, ovH).data;
  let sumP = 0,
    sumN = 0,
    count = 0;
  for (let i = 0; i < pData.length; i += 16) {
    const lp = pData[i] * 0.2126 + pData[i + 1] * 0.7152 + pData[i + 2] * 0.0722;
    const ln = nData[i] * 0.2126 + nData[i + 1] * 0.7152 + nData[i + 2] * 0.0722;
    if (lp > 15 && lp < 240 && ln > 15 && ln < 240) {
      sumP += lp;
      sumN += ln;
      count++;
    }
  }
  if (count < 20 || sumN <= 1) return;
  const gain = clampSeamGain(sumP / sumN);
  if (Math.abs(gain - 1) < 0.02) return;
  const img = nCtx.getImageData(0, 0, next.width, next.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.min(255, d[i] * gain);
    d[i + 1] = Math.min(255, d[i + 1] * gain);
    d[i + 2] = Math.min(255, d[i + 2] * gain);
  }
  nCtx.putImageData(img, 0, 0);
}

export type PanoramaProjection = 'planar' | 'cylindrical' | 'spherical' | 'perspective';
export type PanoramaOptions = {
  projection?: PanoramaProjection;
  hfovDeg?: number;
  boundaryWarp?: number; // 0..100
  autoCrop?: boolean;
  multiRow?: boolean;
};

export type GridEdge = { from: number; to: number; dx: number; dy: number; score: number };

/**
 * Solves 2D positions for arbitrary multi-row panorama grids (e.g. 2x2, 2x3, snake captures)
 * by building a maximum-correlation spanning tree rooted at frame 0.
 */
export function solvePanoramaGrid(
  count: number,
  edges: GridEdge[],
): Array<{ x: number; y: number; connected: boolean }> {
  if (count <= 0) return [];
  const adj: Array<Array<{ to: number; dx: number; dy: number; score: number }>> = Array.from(
    { length: count },
    () => [],
  );
  for (const e of edges) {
    if (e.from < 0 || e.from >= count || e.to < 0 || e.to >= count || e.from === e.to) continue;
    adj[e.from].push({ to: e.to, dx: e.dx, dy: e.dy, score: e.score });
    adj[e.to].push({ to: e.from, dx: -e.dx, dy: -e.dy, score: e.score });
  }
  const positions = Array.from({ length: count }, () => ({ x: 0, y: 0, connected: false }));
  positions[0].connected = true;
  const visited = new Set<number>([0]);
  while (visited.size < count) {
    let best: { to: number; x: number; y: number; score: number } | null = null;
    for (const u of visited) {
      for (const e of adj[u]) {
        if (visited.has(e.to)) continue;
        if (!best || e.score > best.score) {
          best = { to: e.to, x: positions[u].x + e.dx, y: positions[u].y + e.dy, score: e.score };
        }
      }
    }
    if (!best) break;
    positions[best.to] = { x: best.x, y: best.y, connected: true };
    visited.add(best.to);
  }
  return positions;
}

function tryMatchPair(
  left: HTMLCanvasElement,
  right: HTMLCanvasElement,
): { x: number; y: number; vertical: boolean; score: number } | null {
  try {
    const m = matchPair(left, right);
    return { x: m.x, y: m.y, vertical: Boolean(m.vertical), score: m.score };
  } catch {
    return null;
  }
}

function sampleBilinear(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  sx: number,
  sy: number,
  dst: Uint8ClampedArray,
  di: number,
) {
  if (
    !Number.isFinite(sx) ||
    !Number.isFinite(sy) ||
    sx < 0 ||
    sy < 0 ||
    sx > w - 1 ||
    sy > h - 1
  ) {
    dst[di] = 0;
    dst[di + 1] = 0;
    dst[di + 2] = 0;
    dst[di + 3] = 0;
    return;
  }
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  for (let c = 0; c < 4; c++) {
    dst[di + c] = Math.round(
      src[i00 + c] * w00 + src[i10 + c] * w10 + src[i01 + c] * w01 + src[i11 + c] * w11,
    );
  }
}

/**
 * Pure pixel warp supporting planar, cylindrical, spherical, and perspective projections,
 * optional boundary warp (0..100) to pull curved borders out to rectangle edges, and optional
 * inscribed auto-crop removing transparent corners.
 */
export function warpPanoramaPixels(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  options: PanoramaOptions = {},
): { data: Uint8ClampedArray; width: number; height: number } {
  const projection = options.projection ?? 'planar';
  const hfovDeg = Math.max(
    20,
    Math.min(160, Number.isFinite(options.hfovDeg) ? options.hfovDeg! : 75),
  );
  const boundaryWarp =
    Math.max(0, Math.min(100, Number.isFinite(options.boundaryWarp) ? options.boundaryWarp! : 0)) /
    100;
  const autoCrop = Boolean(options.autoCrop);
  if (w < 4 || h < 4 || (projection === 'planar' && boundaryWarp === 0 && !autoCrop)) {
    return { data: new Uint8ClampedArray(src), width: w, height: h };
  }

  const out = new Uint8ClampedArray(w * h * 4);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const halfFov = ((hfovDeg * Math.PI) / 180) * 0.5;
  const focal = cx / Math.max(0.15, Math.tan(halfFov));

  // First pass: map output pixel (x,y) -> unwarped source pixel (sx,sy)
  for (let y = 0; y < h; y++) {
    const ny = (y - cy) / Math.max(1, cy); // -1..1
    for (let x = 0; x < w; x++) {
      const nx = (x - cx) / Math.max(1, cx); // -1..1
      let sx = x;
      let sy = y;

      if (projection === 'cylindrical') {
        const theta = nx * halfFov;
        const c = Math.cos(theta);
        const rawX = cx + Math.tan(theta) * focal;
        const rawY = cy + (y - cy) / Math.max(0.25, c);
        sx = rawX;
        sy = rawY;
      } else if (projection === 'spherical') {
        const theta = nx * halfFov;
        const vHalf = Math.min(1.25, halfFov * (h / Math.max(1, w)));
        const phi = ny * vHalf;
        const denom = Math.max(0.25, Math.cos(theta) * Math.cos(phi));
        sx = cx + Math.tan(theta) * focal;
        sy = cy + (Math.sin(phi) / denom) * focal;
      } else if (projection === 'perspective') {
        // Gentle rectilinear bow-tie expansion so wide stitches straighten verticals
        const r2 = nx * nx + ny * ny;
        const k = 0.14 * Math.tan(halfFov);
        const denom = 1 + k * r2;
        sx = cx + (x - cx) / denom;
        sy = cy + (y - cy) / denom;
      }

      if (boundaryWarp > 0) {
        // Pull warped coordinates inward toward the source bounds smoothly near borders
        const clampedX = Math.max(0, Math.min(w - 1, sx));
        const clampedY = Math.max(0, Math.min(h - 1, sy));
        const pullY =
          projection === 'cylindrical' || projection === 'spherical'
            ? Math.max(0, 1 - Math.abs(nx) * 0.28)
            : 1;
        const edgeScaleX =
          1 / Math.max(0.5, 1 + boundaryWarp * (Math.abs(sx - cx) / Math.max(1, cx) - 1) * 0.75);
        const warpedY = cy + (y - cy) * (1 - boundaryWarp * (1 - pullY));
        sx =
          sx * (1 - boundaryWarp * 0.65) +
          (cx + (clampedX - cx) * edgeScaleX) * (boundaryWarp * 0.65);
        sy = sy * (1 - boundaryWarp * 0.75) + warpedY * (boundaryWarp * 0.75);
        if (sx < 0 || sx > w - 1 || sy < 0 || sy > h - 1) {
          sx = clampedX;
          sy = clampedY;
        }
      }

      sampleBilinear(src, w, h, sx, sy, out, (y * w + x) * 4);
    }
  }

  if (!autoCrop) return { data: out, width: w, height: h };

  // Find tightest inscribed box where all 4 borders are opaque (alpha > 200)
  let top = 0;
  let bottom = h - 1;
  let left = 0;
  let right = w - 1;
  const rowOpaque = (y: number, x0: number, x1: number) => {
    for (let x = x0; x <= x1; x++) if (out[(y * w + x) * 4 + 3] < 200) return false;
    return true;
  };
  const colOpaque = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) if (out[(y * w + x) * 4 + 3] < 200) return false;
    return true;
  };
  for (let iter = 0; iter < Math.max(w, h) && top < bottom && left < right; iter++) {
    let changed = false;
    if (!rowOpaque(top, left, right)) {
      top++;
      changed = true;
    }
    if (top < bottom && !rowOpaque(bottom, left, right)) {
      bottom--;
      changed = true;
    }
    if (left < right && !colOpaque(left, top, bottom)) {
      left++;
      changed = true;
    }
    if (left < right && !colOpaque(right, top, bottom)) {
      right--;
      changed = true;
    }
    if (!changed) break;
  }
  const cw = right - left + 1;
  const ch = bottom - top + 1;
  if (cw < 4 || ch < 4 || (cw === w && ch === h)) return { data: out, width: w, height: h };
  const cropped = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((y + top) * w + left) * 4;
    cropped.set(out.subarray(srcOff, srcOff + cw * 4), y * cw * 4);
  }
  return { data: cropped, width: cw, height: ch };
}

function warpPanoramaCanvas(
  source: HTMLCanvasElement,
  options: PanoramaOptions,
): HTMLCanvasElement {
  if (
    (!options.projection || options.projection === 'planar') &&
    !options.boundaryWarp &&
    !options.autoCrop
  ) {
    return source;
  }
  const ctx = source.getContext('2d')!;
  const img = ctx.getImageData(0, 0, source.width, source.height);
  const warped = warpPanoramaPixels(img.data, source.width, source.height, options);
  const out = document.createElement('canvas');
  out.width = warped.width;
  out.height = warped.height;
  out
    .getContext('2d')!
    .putImageData(
      new ImageData(new Uint8ClampedArray(warped.data), warped.width, warped.height),
      0,
      0,
    );
  return out;
}

export async function panorama(photos: Photo[], options: PanoramaOptions = {}) {
  const frames: HTMLCanvasElement[] = [];
  for (const photo of photos) {
    const c = await renderEntry(photo, Math.min(2400, Math.floor(12000 / photos.length)));
    if (frames.length && (frames[0].width !== c.width || frames[0].height !== c.height)) {
      throw Error('Choose frames of the same dimensions.');
    }
    frames.push(c);
  }
  let positions: Array<{ x: number; y: number }> = [{ x: 0, y: 0 }];
  let isVertical = false;
  let isGrid = false;

  if (options.multiRow && frames.length >= 3 && frames.length <= 12) {
    const edges: GridEdge[] = [];
    for (let i = 0; i < frames.length; i++) {
      for (let j = i + 1; j < frames.length; j++) {
        const m = tryMatchPair(frames[i], frames[j]);
        if (m) edges.push({ from: i, to: j, dx: m.x, dy: m.y, score: m.score });
      }
    }
    const solved = solvePanoramaGrid(frames.length, edges);
    if (solved.some((p) => !p.connected)) {
      throw Error(
        'Could not connect all frames in the panorama grid. Ensure every frame overlaps a neighbor.',
      );
    }
    positions = solved.map(({ x, y }) => ({ x, y }));
    const spanX = Math.max(...positions.map((p) => p.x)) - Math.min(...positions.map((p) => p.x));
    const spanY = Math.max(...positions.map((p) => p.y)) - Math.min(...positions.map((p) => p.y));
    isGrid = spanX > frames[0].width * 0.15 && spanY > frames[0].height * 0.15;
    isVertical = !isGrid && spanY > spanX;
  } else {
    for (let i = 1; i < frames.length; i++) {
      const offset = matchPair(frames[i - 1], frames[i]);
      if (i === 1 && offset.vertical) isVertical = true;
      positions.push({ x: positions[i - 1].x + offset.x, y: positions[i - 1].y + offset.y });
    }
  }

  // Normalize coordinates so every frame starts at >= 0
  const minX = Math.min(...positions.map((p) => p.x));
  const minY = Math.min(...positions.map((p) => p.y));
  const maxX = Math.max(...positions.map((p) => p.x));
  const maxY = Math.max(...positions.map((p) => p.y));
  const out = document.createElement('canvas');
  if (isGrid) {
    out.width = maxX - minX + frames[0].width;
    out.height = maxY - minY + frames[0].height;
  } else if (isVertical) {
    out.width = frames[0].width + minX - maxX;
    out.height = maxY - minY + frames[0].height;
    if (out.width < 1 || out.height < 1) throw Error('The frames have too much horizontal drift.');
  } else {
    out.width = maxX - minX + frames[0].width;
    out.height = frames[0].height + minY - maxY;
    if (out.height < 1 || out.width < 1) throw Error('The frames have too much vertical drift.');
  }
  const ctx = out.getContext('2d')!;
  frames.forEach((c, i) => {
    const x = positions[i].x - (isGrid ? minX : isVertical ? maxX : minX);
    const y = positions[i].y - (isGrid ? minY : isVertical ? minY : maxY);
    if (i) {
      const prev = frames[i - 1];
      const prevX = positions[i - 1].x - (isGrid ? minX : isVertical ? maxX : minX);
      const prevY = positions[i - 1].y - (isGrid ? minY : isVertical ? minY : maxY);
      const overlapX = Math.max(0, Math.min(prevX + prev.width, x + c.width) - Math.max(prevX, x));
      const overlapY = Math.max(
        0,
        Math.min(prevY + prev.height, y + c.height) - Math.max(prevY, y),
      );
      const reverseX = !isVertical && positions[i].x < positions[i - 1].x;
      if (isGrid) {
        // 2D feathered blending for multi-row grids so row & column seams both dissolve smoothly
        const feather = Math.max(8, Math.min(64, Math.floor(Math.min(c.width, c.height) * 0.12)));
        const layer = c.getContext('2d')!;
        layer.globalCompositeOperation = 'destination-in';
        const gx = layer.createLinearGradient(0, 0, c.width, 0);
        gx.addColorStop(0, 'rgba(0,0,0,0.05)');
        gx.addColorStop(feather / c.width, 'rgba(0,0,0,1)');
        gx.addColorStop(1 - feather / c.width, 'rgba(0,0,0,1)');
        gx.addColorStop(1, 'rgba(0,0,0,0.05)');
        layer.fillStyle = gx;
        layer.fillRect(0, 0, c.width, c.height);
        const gy = layer.createLinearGradient(0, 0, 0, c.height);
        gy.addColorStop(0, 'rgba(0,0,0,0.05)');
        gy.addColorStop(feather / c.height, 'rgba(0,0,0,1)');
        gy.addColorStop(1 - feather / c.height, 'rgba(0,0,0,1)');
        gy.addColorStop(1, 'rgba(0,0,0,0.05)');
        layer.fillStyle = gy;
        layer.fillRect(0, 0, c.width, c.height);
      } else {
        matchSeamExposure(prev, c, overlapX, isVertical, overlapY, reverseX);
        const layer = c.getContext('2d')!;
        layer.globalCompositeOperation = 'destination-in';
        const g = isVertical
          ? layer.createLinearGradient(0, 0, 0, Math.max(1, overlapY))
          : positions[i].x >= positions[i - 1].x
            ? layer.createLinearGradient(0, 0, Math.max(1, overlapX), 0)
            : layer.createLinearGradient(c.width, 0, c.width - Math.max(1, overlapX), 0);
        // Smooth cosine-like ramp
        g.addColorStop(0.0, 'rgba(0,0,0,0)');
        g.addColorStop(0.25, 'rgba(0,0,0,0.2)');
        g.addColorStop(0.5, 'rgba(0,0,0,0.5)');
        g.addColorStop(0.75, 'rgba(0,0,0,0.8)');
        g.addColorStop(1.0, 'rgba(0,0,0,1)');
        layer.fillStyle = g;
        layer.fillRect(0, 0, c.width, c.height);
      }
    }
    ctx.drawImage(c, x, y);
  });
  const finalCanvas = warpPanoramaCanvas(out, options);
  return new File([await png(finalCanvas)], 'Panorama.png', { type: 'image/png' });
}

import { accumulate, estimateOffset, radiance, shiftImageData } from './brackets';
export type HdrOptions = {
  align?: boolean;
  deghost?: boolean;
};
async function readExposureMeta(file: File): Promise<number | null> {
  try {
    const { parse } = await import('exifr');
    const data = await parse(file, {
      pick: ['ExposureBiasValue', 'ExposureTime', 'FNumber', 'ISO'],
      reviveValues: false,
      gps: false,
    });
    if (Number.isFinite(data?.ExposureTime) && data.ExposureTime > 0) {
      const f = Number.isFinite(data?.FNumber) && data.FNumber > 0 ? data.FNumber : 1;
      const iso = Number.isFinite(data?.ISO) && data.ISO > 0 ? data.ISO : 100;
      // Relative EV: brighter exposure (longer time / wider aperture / higher ISO) yields higher relative EV
      return Math.log2((data.ExposureTime * iso) / (f * f));
    }
    if (Number.isFinite(data?.ExposureBiasValue)) return Number(data.ExposureBiasValue);
  } catch {
    return null;
  }
  return null;
}
export async function hdr(photos: Photo[], step: number, options: HdrOptions = {}) {
  if (photos.length < 2 || photos.length > 9 || ![0.5, 1, 2, 3].includes(step))
    throw Error('Select 2–9 aligned frames.');
  const frames: Array<{ p: Photo; level: number; relEv: number | null }> = [];
  for (const p of photos) {
    const c = await renderEntry(p, 64);
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let level = 0;
    for (let j = 0; j < d.length; j += 4) level += d[j] + d[j + 1] + d[j + 2];
    const relEv = await readExposureMeta(p.file);
    frames.push({ p, level: level / d.length, relEv });
  }
  const sortedExif = frames.every((f) => f.relEv !== null);
  const exifValues = sortedExif ? frames.map((f) => f.relEv!).sort((a, b) => a - b) : [];
  const hasFullExif = sortedExif && exifValues[exifValues.length - 1] - exifValues[0] >= 0.05;
  frames.sort((a, b) => (hasFullExif ? (a.relEv ?? 0) - (b.relEv ?? 0) : a.level - b.level));
  const midIdx = Math.floor(frames.length / 2);
  const refEvRaw = hasFullExif ? (frames[midIdx].relEv ?? 0) : 0;
  const evs = frames.map((f, i) =>
    hasFullExif ? (f.relEv ?? 0) - refEvRaw : (i - (frames.length - 1) / 2) * step,
  );

  let w = 0,
    h = 0,
    sum = new Float32Array();
  const rendered: Uint8ClampedArray[] = [];
  for (const [i, { p, level }] of frames.entries()) {
    const c = await renderEntry(p, 4096);
    if (!i) {
      w = c.width;
      h = c.height;
      sum = new Float32Array(w * h * 4);
    }
    if (c.width !== w || c.height !== h) throw Error('HDR requires matching dimensions.');
    if (i && !hasFullExif && level === frames[i - 1].level)
      throw Error('Use distinct exposures for HDR.');
    if (i && hasFullExif && Math.abs(evs[i] - evs[i - 1]) < 0.05 && level === frames[i - 1].level)
      throw Error('Use distinct exposures for HDR.');
    rendered.push(c.getContext('2d')!.getImageData(0, 0, w, h).data);
  }

  // Align each frame to the middle exposure when requested
  const refData = rendered[midIdx];
  const refEv = evs[midIdx];
  for (let i = 0; i < rendered.length; i++) {
    let data = rendered[i];
    if (options.align && i !== midIdx) {
      const { dx, dy } = estimateOffset(refData, data, w, h, 24);
      data = shiftImageData(data, w, h, dx, dy);
    }
    accumulate(
      sum,
      data,
      evs[i],
      options.deghost && i !== midIdx ? { data: refData, ev: refEv, strength: 0.7 } : undefined,
    );
  }
  saveFile(new Blob([radiance(sum, w, h)], { type: 'image/vnd.radiance' }), 'bracket.hdr');
}
