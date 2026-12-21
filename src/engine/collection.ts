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
export async function contactSheet(photos: Photo[], paper = 'a4', columns = 3) {
  const rows = columns === 1 ? 1 : columns + 1;
  const canvas = document.createElement('canvas');
  canvas.width = 1800;
  canvas.height = paper === 'letter' ? 2329 : 2546;
  const cw = canvas.width / columns,
    ch = canvas.height / rows;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '24px Inter';
  ctx.textAlign = 'center';
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: paper });
  for (const [i, p] of photos.entries()) {
    const offset = i % (columns * rows);
    if (offset === 0) {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const photo = await renderEntry(p, Math.floor(Math.min(cw, ch) - 80));
    const x = ((offset % columns) + 0.5) * cw,
      y = (Math.floor(offset / columns) + 0.5) * ch - 20;
    ctx.drawImage(photo, x - photo.width / 2, y - photo.height / 2);
    ctx.fillStyle = 'black';
    ctx.fillText(p.file.name, x, y + ch / 2 - 3, cw - 32);
    if (offset === columns * rows - 1 || i === photos.length - 1) {
      if (i >= columns * rows) pdf.addPage();
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.94),
        'JPEG',
        0,
        0,
        pdf.internal.pageSize.width,
        pdf.internal.pageSize.height,
      );
    }
  }
  pdf.save('contact-sheet.pdf');
}

// Estimate translation from repeated image content. This stitcher is for a
// level, horizontal sweep, with common exposure and substantial overlap.
function match(left: HTMLCanvasElement, right: HTMLCanvasElement) {
  const h = 112;
  function thumbnail(source: HTMLCanvasElement) {
    const c = document.createElement('canvas');
    c.height = h;
    c.width = Math.min(448, Math.round((source.width * h) / source.height));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(source, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    const luma = new Float32Array(c.width * h);
    for (let i = 0; i < luma.length; i++)
      luma[i] = (pixels[i * 4] + pixels[i * 4 + 1] * 2 + pixels[i * 4 + 2]) / 4;
    return { width: c.width, luma };
  }
  const a = thumbnail(left),
    b = thumbnail(right);
  if (Math.abs(a.width - b.width) > 3 || a.width < 28)
    throw Error('Choose frames with matching aspect ratios.');
  let best = -1,
    x = 0,
    y = 0;
  for (let dx = Math.floor(a.width * 0.16); dx < a.width * 0.86; dx++)
    for (let dy = -18; dy <= 18; dy++) {
      let sx = 0,
        sy = 0,
        xx = 0,
        yy = 0,
        xy = 0,
        n = 0;
      for (let j = 19; j < h - 19; j += 3)
        for (let i = dx + 1; i < a.width - 3; i += 3) {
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
      if (score > best) {
        best = score;
        x = dx;
        y = dy;
      }
    }
  if (best < 0.58)
    throw Error(
      'Could not align this pair. Select overlapping photos and sort them from left to right.',
    );
  return { x: Math.round((x * left.width) / a.width), y: Math.round((y * left.height) / h) };
}
export async function panorama(photos: Photo[]) {
  const frames: HTMLCanvasElement[] = [],
    positions = [{ x: 0, y: 0 }];
  for (const [i, photo] of photos.entries()) {
    const c = await renderEntry(photo, Math.min(2400, Math.floor(12000 / photos.length)));
    if (i) {
      const prev = frames[i - 1];
      if (prev.width !== c.width || prev.height !== c.height)
        throw Error('Choose frames of the same dimensions.');
      const offset = match(prev, c);
      positions.push({ x: positions[i - 1].x + offset.x, y: positions[i - 1].y + offset.y });
    }
    frames.push(c);
  }
  const out = document.createElement('canvas');
  const top = Math.max(...positions.map((p) => p.y));
  out.width = positions[frames.length - 1].x + frames[0].width;
  out.height = frames[0].height + Math.min(...positions.map((p) => p.y)) - top;
  if (out.height < 1) throw Error('The frames have too much vertical drift.');
  const ctx = out.getContext('2d')!;
  frames.forEach((c, i) => {
    const { x, y } = positions[i];
    if (i) {
      const overlap = positions[i - 1].x + c.width - x;
      const g = ctx.createLinearGradient(0, 0, overlap, 0);
      g.addColorStop(0.18, 'transparent');
      g.addColorStop(0.82, 'black');
      const layer = c.getContext('2d')!;
      layer.globalCompositeOperation = 'destination-in';
      layer.fillStyle = g;
      layer.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(c, x, y - top);
  });
  return new File([await png(out)], 'Panorama.png', { type: 'image/png' });
}

import { accumulate, radiance } from './brackets';
export async function hdr(photos: Photo[], step: number) {
  if (photos.length < 2 || photos.length > 9 || ![0.5, 1, 2, 3].includes(step))
    throw Error('Select 2–9 aligned frames.');
  const frames = [];
  for (const p of photos) {
    const c = await renderEntry(p, 64);
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let level = 0;
    for (let j = 0; j < d.length; j += 4) level += d[j] + d[j + 1] + d[j + 2];
    frames.push({ p, level: level / d.length });
  }
  frames.sort((a, b) => a.level - b.level);
  let w = 0,
    h = 0,
    sum = new Float32Array();
  for (const [i, { p, level }] of frames.entries()) {
    const c = await renderEntry(p, 4096);
    if (!i) {
      w = c.width;
      h = c.height;
      sum = new Float32Array(w * h * 4);
    }
    if (c.width !== w || c.height !== h) throw Error('HDR requires matching dimensions.');
    if (i && level === frames[i - 1].level) throw Error('Use distinct exposures for HDR.');
    accumulate(
      sum,
      c.getContext('2d')!.getImageData(0, 0, w, h).data,
      (i - (frames.length - 1) / 2) * step,
    );
  }
  saveFile(new Blob([radiance(sum, w, h)], { type: 'image/vnd.radiance' }), 'bracket.hdr');
}
