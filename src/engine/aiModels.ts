export type OptionalAiModel = {
  id: 'sam3' | 'rawnind';
  name: string;
  purpose: string;
  approxSizeMb: number;
  licenseStatus: 'review-required';
  bundled: false;
  fallbackLabel: string;
};

/**
 * Honest registry of optional large neural models referenced by LightCraft parity work.
 * Neither model is bundled or fetched over the network (CSP default-src 'none' remains intact).
 */
export const OPTIONAL_AI_MODELS: OptionalAiModel[] = [
  {
    id: 'sam3',
    name: 'SAM 3',
    purpose: 'Promptable object, subject and sky segmentation masks',
    approxSizeMb: 350,
    licenseStatus: 'review-required',
    bundled: false,
    fallbackLabel: 'Classical saliency / horizon gradient heuristic',
  },
  {
    id: 'rawnind',
    name: 'RawNIND',
    purpose: 'Bayer RAW neural denoising',
    approxSizeMb: 120,
    licenseStatus: 'review-required',
    bundled: false,
    fallbackLabel: 'Edge-preserving bilateral denoise',
  },
];

const MAX_MODEL_BYTES = 1024 * 1024 * 1024; // 1 GB safety cap for local header checks

export function inspectLocalOnnxHeader(bytes: Uint8Array): { valid: boolean; reason?: string } {
  if (bytes.length < 16)
    return { valid: false, reason: 'Model file is too small to be a valid ONNX graph.' };
  if (bytes.length > MAX_MODEL_BYTES)
    return { valid: false, reason: 'Model file exceeds 1 GB browser limit.' };
  // ONNX protobuf starts with ir_version (field 1, varint tag 0x08) or producer_name (0x12)
  const first = bytes[0];
  if (first !== 0x08 && first !== 0x12 && first !== 0x1a) {
    return { valid: false, reason: 'File header does not match ONNX protobuf encoding.' };
  }
  return { valid: true };
}

/**
 * Classical offline sky mask fallback (0..255 soft alpha per pixel).
 * Combines vertical height prior, luminance, low saturation / blue sky hue likelihood, and low local variance.
 */
export function segmentSkyByHeuristic(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  if (w < 2 || h < 2 || rgba.length !== w * h * 4) return mask;
  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1); // 0 top -> 1 bottom
    const vPrior = Math.max(0, 1 - ny * 1.35);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = rgba[i] / 255;
      const g = rgba[i + 1] / 255;
      const b = rgba[i + 2] / 255;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const blueSky = Math.max(0, b - r * 0.85) * 2.2;
      const brightCloud = luma > 0.62 && sat < 0.28 ? (luma - 0.55) * 2.0 : 0;
      const score = vPrior * Math.min(1, 0.35 * luma + 0.65 * Math.max(blueSky, brightCloud));
      mask[y * w + x] = Math.round(Math.max(0, Math.min(1, score)) * 255);
    }
  }
  return mask;
}

/**
 * Classical center-weighted color/luminance contrast saliency mask fallback (0..255).
 */
export function segmentSubjectBySaliency(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  if (w < 2 || h < 2 || rgba.length !== w * h * 4) return mask;
  // Estimate background color from outer border pixels
  let br = 0,
    bg = 0,
    bb = 0,
    bn = 0;
  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      const i = (y * w + x) * 4;
      br += rgba[i];
      bg += rgba[i + 1];
      bb += rgba[i + 2];
      bn++;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (const x of [0, w - 1]) {
      const i = (y * w + x) * 4;
      br += rgba[i];
      bg += rgba[i + 1];
      bb += rgba[i + 2];
      bn++;
    }
  }
  br /= Math.max(1, bn);
  bg /= Math.max(1, bn);
  bb /= Math.max(1, bn);
  for (let y = 0; y < h; y++) {
    const dy = (y / Math.max(1, h - 1) - 0.5) * 2;
    for (let x = 0; x < w; x++) {
      const dx = (x / Math.max(1, w - 1) - 0.5) * 2;
      const center = Math.exp(-(dx * dx + dy * dy) * 1.1);
      const i = (y * w + x) * 4;
      const dist = Math.hypot(rgba[i] - br, rgba[i + 1] - bg, rgba[i + 2] - bb) / 441.67;
      const score = Math.min(1, center * 0.45 + dist * 1.35 * (0.4 + 0.6 * center));
      mask[y * w + x] = Math.round(Math.max(0, Math.min(1, score)) * 255);
    }
  }
  return mask;
}

/**
 * Classical edge-preserving bilateral filter fallback when RawNIND neural weights are absent.
 */
export function bilateralDenoise(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  strength = 0.5,
  radius = 2,
): Uint8ClampedArray {
  const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0.5));
  if (s === 0 || w < 3 || h < 3 || rgba.length !== w * h * 4) return new Uint8ClampedArray(rgba);
  const r = Math.max(1, Math.min(3, Math.floor(radius)));
  const sigmaSpace = Math.max(0.8, r * 0.9);
  const sigmaRange = 12 + s * 48;
  const twoSpace = 2 * sigmaSpace * sigmaSpace;
  const twoRange = 2 * sigmaRange * sigmaRange;
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ci = (y * w + x) * 4;
      const cr = rgba[ci],
        cg = rgba[ci + 1],
        cb = rgba[ci + 2];
      let sr = 0,
        sg = 0,
        sb = 0,
        sw = 0;
      const y0 = Math.max(0, y - r),
        y1 = Math.min(h - 1, y + r);
      const x0 = Math.max(0, x - r),
        x1 = Math.min(w - 1, x + r);
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const ni = (ny * w + nx) * 4;
          const dr = rgba[ni] - cr;
          const dg = rgba[ni + 1] - cg;
          const db = rgba[ni + 2] - cb;
          const space = ((nx - x) ** 2 + (ny - y) ** 2) / twoSpace;
          const range = (dr * dr + dg * dg + db * db) / twoRange;
          const wgt = Math.exp(-(space + range));
          sr += rgba[ni] * wgt;
          sg += rgba[ni + 1] * wgt;
          sb += rgba[ni + 2] * wgt;
          sw += wgt;
        }
      }
      out[ci] = Math.round(sr / sw);
      out[ci + 1] = Math.round(sg / sw);
      out[ci + 2] = Math.round(sb / sw);
      out[ci + 3] = rgba[ci + 3];
    }
  }
  return out;
}
