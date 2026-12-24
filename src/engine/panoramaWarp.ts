export type PanoramaProjection = 'planar' | 'cylindrical' | 'spherical' | 'perspective';
export type PanoramaOptions = {
  projection?: PanoramaProjection;
  hfovDeg?: number;
  boundaryWarp?: number; // 0..100
  autoCrop?: boolean;
  multiRow?: boolean;
};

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

export function warpPanoramaCanvas(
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
