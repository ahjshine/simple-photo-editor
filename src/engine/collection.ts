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

import {
  clampSeamGain,
  solvePanoramaGrid,
  warpPanoramaPixels,
  panoramaWithDeps,
  type PanoramaProjection,
  type PanoramaOptions,
  type GridEdge,
} from './panorama';

export {
  clampSeamGain,
  solvePanoramaGrid,
  warpPanoramaPixels,
  type PanoramaProjection,
  type PanoramaOptions,
  type GridEdge,
};

export function panorama(photos: Photo[], options: PanoramaOptions = {}) {
  return panoramaWithDeps(photos, renderEntry, png, options);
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
