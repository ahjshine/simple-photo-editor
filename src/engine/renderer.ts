import { DEFAULT_ADJUST } from '../types/editor';
import { lensBlur } from './blur';
import type { AdjustValues, EditState, TextItem } from '../types/editor';
import { getPresetById } from '../data/presets';
import { drawOrientedFrame } from './geometry';
import { getGlBundle, packHslUniform, type Grade } from './webglShaders';

export { getMaxExportLongEdge } from './webglShaders';
function applyPixelsWebGL(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  adjust: AdjustValues,
  preset: Grade | null,
  filterMix: number,
): boolean {
  const bundle = getGlBundle();
  if (!bundle || bundle.gl.isContextLost()) return false;
  const { gl, canvas: glCanvas, program, texture, uniforms } = bundle;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  if (w > bundle.maxTexSize || h > bundle.maxTexSize) return false;

  if (glCanvas.width !== w || glCanvas.height !== h) {
    glCanvas.width = w;
    glCanvas.height = h;
  }

  gl.viewport(0, 0, w, h);
  gl.useProgram(program);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

  gl.uniform1i(uniforms['u_tex'], 0);
  gl.uniform2f(uniforms['u_texelSize'], 1 / Math.max(1, w), 1 / Math.max(1, h));

  // User Adjustments
  gl.uniform1f(uniforms['u_adjExposure'], (adjust.exposure / 100) * 1.8);
  gl.uniform1f(uniforms['u_adjBrightness'], adjust.brightness / 100);
  gl.uniform1f(uniforms['u_adjContrast'], adjust.contrast / 100);
  gl.uniform1f(uniforms['u_adjHighlights'], adjust.highlights / 100);
  gl.uniform1f(uniforms['u_adjShadows'], adjust.shadows / 100);
  gl.uniform1f(uniforms['u_adjSaturation'], adjust.saturation / 100);
  gl.uniform1f(uniforms['u_adjWarmth'], adjust.warmth / 100);
  gl.uniform1f(uniforms['u_adjTint'], adjust.tint / 100);
  gl.uniform1f(uniforms['u_adjSharpness'], adjust.sharpness / 100);
  gl.uniform1f(uniforms['u_adjVignette'], adjust.vignette / 100);

  // Preset
  const v = preset?.values;
  gl.uniform1f(uniforms['u_filterMix'], preset ? filterMix : 0);
  gl.uniform1f(uniforms['u_fExposure'], v?.exposure ?? 0);
  gl.uniform1f(uniforms['u_fContrast'], (v?.contrast ?? 0) / 100);
  gl.uniform1f(uniforms['u_fHighlights'], (v?.highlights ?? 0) / 100);
  gl.uniform1f(uniforms['u_fShadows'], (v?.shadows ?? 0) / 100);
  gl.uniform1f(uniforms['u_fWhites'], (v?.whites ?? 0) / 100);
  gl.uniform1f(uniforms['u_fBlacks'], (v?.blacks ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTemp'], (v?.temp ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTint'], (v?.tint ?? 0) / 100);
  gl.uniform1f(uniforms['u_fVibrance'], (v?.vibrance ?? 0) / 100);
  gl.uniform1f(uniforms['u_fSaturation'], (v?.saturation ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTexture'], (v?.texture ?? 0) / 100);
  gl.uniform1f(uniforms['u_fClarity'], (v?.clarity ?? 0) / 100);
  gl.uniform1f(uniforms['u_fDehaze'], (v?.dehaze ?? 0) / 100);
  gl.uniform1f(uniforms['u_fGrain'], (v?.grain ?? 0) / 100);
  gl.uniform1f(uniforms['u_fVignette'], (v?.vignette ?? 0) / 100);
  gl.uniform1f(uniforms['u_fLiftedBlacks'], preset?.curve?.liftedBlacks ? 1 : 0);
  gl.uniform1f(uniforms['u_fSCurve'], preset?.curve?.sCurve ? 1 : 0);
  gl.uniform3fv(uniforms['u_hsl[0]'], packHslUniform(preset));

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(glCanvas, 0, 0, w, h);
  return true;
}

// Approximate CPU fallback in case WebGL is unavailable
function applyPixelsFallback(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  adjust: AdjustValues,
  preset: Grade | null,
  filterMix: number,
): void {
  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !srcCtx) return;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const img = srcCtx.getImageData(0, 0, w, h);
  const d = img.data;

  const v = preset?.values ?? {};
  const unit = (x = 0) => (x / 100) * filterMix;
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  const ev = adjust.exposure * 0.018 + (v.exposure ?? 0) * filterMix;
  const gain = 2 ** (ev / 2.2),
    gamma = 2 ** (-adjust.brightness * 0.0065);
  const contrast = 1 + (adjust.contrast / 100 + unit(v.contrast)) * 0.55;
  const temp = adjust.warmth / 100 + unit(v.temp),
    tint = adjust.tint / 100 + unit(v.tint);
  const haze = unit(v.dehaze),
    sat = 1 + adjust.saturation / 100 + unit(v.saturation) + haze * 0.2;
  const shadows = adjust.shadows / 100 + unit(v.shadows),
    highlights = adjust.highlights / 100 + unit(v.highlights);
  const detail = adjust.sharpness * 0.0115 + unit(v.texture) * 0.75 + unit(v.clarity) * 0.55;
  const original = detail ? d.slice() : d;
  const channels = packHslUniform(preset);
  const centers = [0, 0.075, 0.16, 0.33, 0.5, 0.63, 0.77, 0.89];
  function tone(x: number) {
    let y = (x / 255) ** gamma * gain;
    if (ev > 0 && y > 0.78) y = 0.78 + (y - 0.78) / (1 + (y - 0.78) * 3 * Math.min(ev, 1));
    return y;
  }
  for (let i = 0; i < d.length; i += 4) {
    const x = (i / 4) % w,
      y = Math.floor(i / 4 / w);
    const radius = Math.hypot(x / w - 0.5, y / h - 0.5);
    const edge = clamp((radius * 1.15 - 0.32) / 0.6);
    const vignette =
      1 + edge * edge * (3 - 2 * edge) * (unit(v.vignette) * 0.85 - adjust.vignette * 0.0072);
    const lum = clamp(((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * gain);
    const shift =
      shadows * 0.28 * clamp(1 - lum / 0.68) ** 2 +
      highlights * 0.28 * clamp((lum - 0.32) / 0.68) ** 2 +
      unit(v.whites) * 0.22 * clamp((lum - 0.55) / 0.45) +
      unit(v.blacks) * 0.2 * clamp(1 - lum / 0.42);
    let r = tone(d[i]),
      g = tone(d[i + 1]),
      b = tone(d[i + 2]);
    const mid = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const intensity = sat * (1 + unit(v.vibrance) * (1 - clamp(spread)) * 0.75);
    r = (mid + (r - mid) * intensity + shift) * (1 + temp * 0.22 + tint * 0.08);
    g = (mid + (g - mid) * intensity + shift) * (1 - tint * 0.14);
    b = (mid + (b - mid) * intensity + shift) * (1 - temp * 0.22 + tint * 0.08);
    if (preset?.hsl && spread > 0.01) {
      const hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        delta = hi - lo;
      const hue =
        ((hi === r ? (g - b) / delta : hi === g ? 2 + (b - r) / delta : 4 + (r - g) / delta) / 6 +
          1) %
        1;
      let dh = 0,
        ds = 0,
        dl = 0;
      for (let j = 0; j < 8; j++) {
        const dist = Math.abs(hue - centers[j]),
          weight = clamp(1 - Math.min(dist, 1 - dist) / 0.11) * filterMix;
        dh += weight * channels[j * 3];
        ds += weight * channels[j * 3 + 1];
        dl += weight * channels[j * 3 + 2];
      }
      const light = (hi + lo) / 2 + dl * 0.25 * delta;
      const component = (offset: number) =>
        light +
        (clamp(Math.abs(((hue + dh * 0.09 + offset + 1) % 1) * 6 - 3) - 1) - 0.5) *
          delta *
          (1 + ds);
      r = component(0);
      g = component(2 / 3);
      b = component(1 / 3);
    }
    const noise = ((Math.sin(i * 17.13) * 43758.5453) % 1) * unit(v.grain) * 0.07;
    for (let j = 0; j < 3; j++) {
      const k = i + j;
      let col = j === 0 ? r : j === 1 ? g : b;
      if (detail && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        col +=
          (detail *
            (original[k] -
              (original[k - 4] + original[k + 4] + original[k - w * 4] + original[k + w * 4]) *
                0.25)) /
          255;
      }
      col = (col - 0.5) * contrast + 0.5 + haze * (col * 0.18 - 0.14);
      if (preset?.curve?.sCurve) col += filterMix * 0.38 * (col * col * (3 - 2 * col) - col);
      if (preset?.curve?.liftedBlacks) col += filterMix * (0.065 - col * 0.09);
      d[k] = 255 * (col * vignette + noise);
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function drawTextItems(
  ctx: CanvasRenderingContext2D,
  texts: TextItem[],
  width: number,
  height: number,
): void {
  if (!texts.length) return;
  for (const item of texts) {
    if (!item.text.trim()) continue;
    const fontSize = Math.max(10, (item.size / 100) * height);
    const lineHeight = fontSize * 1.2;
    const lines = item.text.split('\n');

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity / 100));
    const fontFamily =
      item.font === 'system-ui' ? 'system-ui, sans-serif' : `"${item.font}", system-ui, sans-serif`;
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = item.color;
    ctx.textAlign = item.align;
    ctx.textBaseline = 'middle';

    // Subtle readability shadow only when drawn on the photo
    ctx.shadowColor = 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = Math.max(2, fontSize * 0.14);
    ctx.shadowOffsetY = Math.max(1, fontSize * 0.04);

    const cx = item.x * width;
    const cy = item.y * height;
    const totalH = (lines.length - 1) * lineHeight;
    lines.forEach((line, idx) => {
      ctx.fillText(line, cx, cy - totalH / 2 + idx * lineHeight);
    });
    ctx.restore();
  }
}

export type RenderOptions = {
  source: ImageBitmap | HTMLCanvasElement;
  target: HTMLCanvasElement;
  editState: EditState;
  width: number;
  height: number;
  showOriginal?: boolean;
  includeCrop?: boolean;
  includeText?: boolean;
  fillBackground?: string;
};

let scratchCanvas: HTMLCanvasElement | null = null;
function getScratchCanvas(): HTMLCanvasElement {
  return (scratchCanvas ??= document.createElement('canvas'));
}

/**
 * Unified non-destructive render pipeline.
 * Render order: orientation -> straighten -> crop -> adjustments -> filter -> vignette -> text
 */
export function renderPhoto(opts: RenderOptions): void {
  const {
    source,
    target,
    editState,
    width,
    height,
    showOriginal = false,
    includeCrop = true,
    includeText = true,
    fillBackground,
  } = opts;

  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));

  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }

  if (showOriginal) {
    const ctx = target.getContext('2d');
    if (!ctx) return;
    drawOrientedFrame(ctx, source, 0, 0, { x: false, y: false }, null, w, h, fillBackground);
    return;
  }

  const scratch = getScratchCanvas();
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const sCtx = scratch.getContext('2d');
  if (!sCtx) return;

  // Step 1–3: Orientation -> Straighten -> Crop
  drawOrientedFrame(
    sCtx,
    source,
    editState.rotation,
    editState.straighten,
    editState.flip,
    includeCrop ? editState.crop : null,
    w,
    h,
  );

  lensBlur(scratch, editState.adjust);
  // Reuse the same effects pipeline for manual controls and catalogue looks.
  const { whites, blacks, vibrance, texture, clarity, dehaze, grain } = editState.adjust;
  const manual = { whites, blacks, vibrance, texture, clarity, dehaze, grain };
  if (Object.values(manual).some(Boolean)) {
    const { vignette: _vignette, ...rest } = editState.adjust;
    const base = { ...rest, vignette: 0 };
    const effect = { values: manual };
    if (!applyPixelsWebGL(scratch, target, base, effect, 1))
      applyPixelsFallback(scratch, target, base, effect, 1);
    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(target, 0, 0);
  }
  const adjust = Object.values(manual).some(Boolean)
    ? { ...DEFAULT_ADJUST, vignette: editState.adjust.vignette }
    : editState.adjust;
  // Step 4–6: Adjustments -> Filter -> Vignette
  const preset = editState.filter ? getPresetById(editState.filter.id) : null;
  const filterMix = editState.filter ? editState.filter.intensity / 100 : 0;

  const usedWebGL = applyPixelsWebGL(scratch, target, adjust, preset, filterMix);
  if (!usedWebGL) {
    applyPixelsFallback(scratch, target, adjust, preset, filterMix);
  }

  // Fill background behind transparent regions (e.g. JPEG export)
  if (fillBackground) {
    const tCtx = target.getContext('2d');
    if (tCtx) {
      tCtx.save();
      tCtx.globalCompositeOperation = 'destination-over';
      tCtx.fillStyle = fillBackground;
      tCtx.fillRect(0, 0, w, h);
      tCtx.restore();
    }
  }

  // Step 7: Text overlay
  if (includeText && editState.texts.length > 0) {
    const tCtx = target.getContext('2d');
    if (tCtx) {
      drawTextItems(tCtx, editState.texts, w, h);
    }
  }
}

/**
 * Generates a small filter thumbnail preview data URL for the Filter strip.
 */
export function renderFilterThumbnail(
  source: HTMLCanvasElement,
  presetId: string | null,
  adjust: AdjustValues,
): string {
  const thumbW = 360;
  const aspect = source.width / Math.max(1, source.height);
  const w = aspect >= 1 ? thumbW : Math.max(48, Math.round(thumbW * aspect));
  const h = aspect >= 1 ? Math.max(48, Math.round(thumbW / aspect)) : thumbW;

  const tmpSrc = document.createElement('canvas');
  tmpSrc.width = w;
  tmpSrc.height = h;
  const sCtx = tmpSrc.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(source, 0, 0, w, h);
  }

  const tmpOut = document.createElement('canvas');
  tmpOut.width = w;
  tmpOut.height = h;
  const preset = presetId ? getPresetById(presetId) : null;
  const ok = applyPixelsWebGL(tmpSrc, tmpOut, adjust, preset, preset ? 1 : 0);
  if (!ok) {
    applyPixelsFallback(tmpSrc, tmpOut, adjust, preset, preset ? 1 : 0);
  }
  return tmpOut.toDataURL('image/jpeg', 0.9);
}
