export function linear(x: number) {
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}
const table = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255));
export function estimateOffset(
  ref: Uint8ClampedArray,
  target: Uint8ClampedArray,
  w: number,
  h: number,
  maxShift = 16,
): { dx: number; dy: number } {
  if (w <= 0 || h <= 0 || ref.length !== w * h * 4 || target.length !== w * h * 4) {
    return { dx: 0, dy: 0 };
  }
  const stride = Math.max(1, Math.floor(Math.min(w, h) / 64));
  const limit = Math.max(0, Math.min(maxShift, Math.floor(Math.min(w, h) / 4)));
  let bestScore = -Infinity;
  let bestDx = 0;
  let bestDy = 0;
  // Normalize brightness via luminance gradient sign/mean-centered correlation for exposure invariance
  const refL = new Float32Array(w * h);
  const tgtL = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    refL[i] = ref[j] * 0.2126 + ref[j + 1] * 0.7152 + ref[j + 2] * 0.0722;
    tgtL[i] = target[j] * 0.2126 + target[j + 1] * 0.7152 + target[j + 2] * 0.0722;
  }
  const search = (cx: number, cy: number, radius: number, step: number) => {
    for (let dy = cy - radius; dy <= cy + radius; dy += step) {
      if (Math.abs(dy) > limit) continue;
      for (let dx = cx - radius; dx <= cx + radius; dx += step) {
        if (Math.abs(dx) > limit) continue;
        let sx = 0,
          sy = 0,
          xx = 0,
          yy = 0,
          xy = 0,
          n = 0;
        const y0 = Math.max(0, dy);
        const y1 = Math.min(h, h + dy);
        const x0 = Math.max(0, dx);
        const x1 = Math.min(w, w + dx);
        for (let y = y0; y < y1; y += stride) {
          for (let x = x0; x < x1; x += stride) {
            const a = refL[y * w + x];
            const b = tgtL[(y - dy) * w + (x - dx)];
            sx += a;
            sy += b;
            xx += a * a;
            yy += b * b;
            xy += a * b;
            n++;
          }
        }
        if (n < 16) continue;
        const denom = Math.sqrt(Math.max(0, (n * xx - sx * sx) * (n * yy - sy * sy))) + 1e-6;
        const score = (n * xy - sx * sy) / denom;
        if (score > bestScore) {
          bestScore = score;
          bestDx = dx;
          bestDy = dy;
        }
      }
    }
  };
  search(0, 0, limit, Math.max(1, Math.floor(limit / 4)));
  search(bestDx, bestDy, 4, 1);
  return bestScore > 0.2 ? { dx: bestDx, dy: bestDy } : { dx: 0, dy: 0 };
}
export function shiftImageData(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  dx: number,
  dy: number,
): Uint8ClampedArray {
  if (dx === 0 && dy === 0) return data;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= w) continue;
      const dst = (y * w + x) * 4;
      const src = (sy * w + sx) * 4;
      out[dst] = data[src];
      out[dst + 1] = data[src + 1];
      out[dst + 2] = data[src + 2];
      out[dst + 3] = data[src + 3];
    }
  }
  return out;
}
export function accumulate(
  sum: Float32Array,
  data: Uint8ClampedArray,
  ev: number,
  reference?: { data: Uint8ClampedArray; ev: number; strength?: number },
) {
  if (
    data.length !== sum.length ||
    !data.length ||
    data.length % 4 ||
    !Number.isFinite(ev) ||
    Math.abs(ev) > 16
  )
    throw Error('Invalid bracket');
  const gain = 2 ** -ev;
  const refGain = reference ? 2 ** -reference.ev : 1;
  const deghostStrength = reference ? (reference.strength ?? 0.65) : 0;
  for (let j = 0; j < data.length; j += 4) {
    const peak = Math.max(data[j], data[j + 1], data[j + 2]);
    let weight = ((0.001 + Math.min(peak, 255 - peak) / 127) ** 2 * data[j + 3]) / 255;
    if (reference && deghostStrength > 0) {
      const refPeak = Math.max(reference.data[j], reference.data[j + 1], reference.data[j + 2]);
      // Only compare where neither frame is heavily clipped
      if (peak > 8 && peak < 247 && refPeak > 8 && refPeak < 247) {
        const l1 =
          gain *
          (0.2126 * table[data[j]] + 0.7152 * table[data[j + 1]] + 0.0722 * table[data[j + 2]]);
        const l0 =
          refGain *
          (0.2126 * table[reference.data[j]] +
            0.7152 * table[reference.data[j + 1]] +
            0.0722 * table[reference.data[j + 2]]);
        const relDiff = Math.abs(l1 - l0) / Math.max(l0, l1, 0.02);
        if (relDiff > 0.45) {
          weight *= Math.max(0.02, 1 - deghostStrength * Math.min(1, (relDiff - 0.45) / 0.55));
        }
      }
    }
    for (let c = 0; c < 3; c++) sum[j + c] += weight * gain * table[data[j + c]];
    sum[j + 3] += weight;
  }
}
// Radiance scanlines use four separate channels and literal packets of at most 128 samples.
export function radiance(sum: Float32Array, w: number, h: number) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 8 ||
    w > 32767 ||
    h < 1 ||
    w * h * 4 !== sum.length
  )
    throw Error('Invalid HDR dimensions');
  const header = new TextEncoder().encode(
    '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ' + h + ' +X ' + w + '\n',
  );
  const bytes = new Uint8Array(header.length + h * (4 + 4 * (w + Math.ceil(w / 128))));
  bytes.set(header);
  let pos = header.length;
  const row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    bytes.set([2, 2, w >> 8, w & 255], pos);
    pos += 4;
    for (let x = 0; x < w; x++) {
      const j = 4 * (y * w + x),
        a = sum[j + 3] || 1;
      const peak = Math.max(sum[j], sum[j + 1], sum[j + 2]) / a;
      if (!Number.isFinite(peak) || peak < 0) throw Error('Invalid radiance');
      const e = peak > 1e-32 ? Math.floor(Math.log2(peak)) + 1 : 0;
      const factor = 2 ** (8 - e) / a;
      for (let k = 0; k < 3; k++) row[k * w + x] = Math.min(255, sum[j + k] * factor);
      row[3 * w + x] = peak > 1e-32 ? e + 128 : 0;
    }
    for (let k = 0; k < 4; k++)
      for (let x = 0; x < w; x += 128) {
        const n = Math.min(w - x, 128);
        bytes[pos++] = n;
        bytes.set(row.subarray(k * w + x, k * w + x + n), pos);
        pos += n;
      }
  }
  return bytes;
}
