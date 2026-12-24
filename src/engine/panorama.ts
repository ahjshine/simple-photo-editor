import type { EditState } from '../types/editor';

export type Photo = { file: File; edits: EditState };
export type RenderPhotoFn = (photo: Photo, limit?: number) => Promise<HTMLCanvasElement>;
export type EncodePngFn = (canvas: HTMLCanvasElement) => Promise<Blob>;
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

import {
  warpPanoramaCanvas,
  warpPanoramaPixels,
  type PanoramaOptions,
  type PanoramaProjection,
} from './panoramaWarp';
export { warpPanoramaPixels, type PanoramaOptions, type PanoramaProjection };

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

export async function panoramaWithDeps(
  photos: Photo[],
  renderEntry: RenderPhotoFn,
  png: EncodePngFn,
  options: PanoramaOptions = {},
) {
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
