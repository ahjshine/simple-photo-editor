import { linear, radiance } from './brackets';
import {
  applyHdrTransfer,
  buildGainMapPixels,
  encodeGainMapJpegBytes,
  type HdrTransfer,
} from './colorOutput';

export const tiff = 'image/tiff';
export const tiff16 = 'image/tiff;bits=16';
export const tiff32f = 'image/tiff;bits=32';
export const dng = 'image/x-adobe-dng';
export const hdrMime = 'image/vnd.radiance';
export const avif = 'image/avif';
export const jxl = 'image/jxl';
export const gainMapJpeg = 'image/jpeg;hdr=gainmap';
export const psd = 'image/vnd.adobe.photoshop';

export function extension(type: string) {
  return type === tiff || type === tiff16 || type === tiff32f
    ? '.tif'
    : type === dng
      ? '.dng'
      : type === hdrMime
        ? '.hdr'
        : type === psd
          ? '.psd'
          : type === 'image/png'
            ? '.png'
            : type === 'image/webp'
              ? '.webp'
              : type === avif
                ? '.avif'
                : type === jxl
                  ? '.jxl'
                  : '.jpg';
}

const LINEAR_LUT = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255));

/**
 * Uncompressed little-endian 16-bit RGBA TIFF 6.0 with unassociated alpha.
 */
export function encodeTiff16Bytes(pixel: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const count = w * h * 4;
  const headerSize = 184;
  const out = new Uint8Array(headerSize + count * 2);
  const v = new DataView(out.buffer);
  const u16 = (i: number, x: number) => v.setUint16(i, x, true);
  const u32 = (i: number, x: number) => v.setUint32(i, x, true);
  u16(0, 0x4949);
  u16(2, 42);
  u32(4, 8);
  const tags: Array<[number, number, number, number]> = [
    [256, 4, 1, w],
    [257, 4, 1, h],
    [258, 3, 4, 166],
    [259, 3, 1, 1],
    [262, 3, 1, 2],
    [273, 4, 1, headerSize],
    [277, 3, 1, 4],
    [278, 4, 1, h],
    [279, 4, 1, count * 2],
    [284, 3, 1, 1],
    [338, 3, 1, 2],
    [339, 3, 4, 174], // SampleFormat: uint (1)
  ];
  u16(8, tags.length);
  tags.forEach(([tag, kind, n, val], i) => {
    const p = 10 + 12 * i;
    u16(p, tag);
    u16(p + 2, kind);
    u32(p + 4, n);
    u32(p + 8, val);
  });
  for (let i = 0; i < 4; i++) {
    u16(166 + i * 2, 16);
    u16(174 + i * 2, 1);
  }
  const samples = new Uint16Array(out.buffer, headerSize, count);
  for (let i = 0; i < count; i++) {
    samples[i] = pixel[i] * 257; // exact 0..255 -> 0..65535 expansion
  }
  return out;
}

/**
 * Uncompressed little-endian 32-bit IEEE float linear RGBA TIFF 6.0 (SampleFormat=3).
 */
export function encodeTiff32fBytes(pixel: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const count = w * h * 4;
  const headerSize = 184;
  const out = new Uint8Array(headerSize + count * 4);
  const v = new DataView(out.buffer);
  const u16 = (i: number, x: number) => v.setUint16(i, x, true);
  const u32 = (i: number, x: number) => v.setUint32(i, x, true);
  u16(0, 0x4949);
  u16(2, 42);
  u32(4, 8);
  const tags: Array<[number, number, number, number]> = [
    [256, 4, 1, w],
    [257, 4, 1, h],
    [258, 3, 4, 166],
    [259, 3, 1, 1],
    [262, 3, 1, 2],
    [273, 4, 1, headerSize],
    [277, 3, 1, 4],
    [278, 4, 1, h],
    [279, 4, 1, count * 4],
    [284, 3, 1, 1],
    [338, 3, 1, 2],
    [339, 3, 4, 174], // SampleFormat: IEEE float (3)
  ];
  u16(8, tags.length);
  tags.forEach(([tag, kind, n, val], i) => {
    const p = 10 + 12 * i;
    u16(p, tag);
    u16(p + 2, kind);
    u32(p + 4, n);
    u32(p + 8, val);
  });
  for (let i = 0; i < 4; i++) {
    u16(166 + i * 2, 32);
    u16(174 + i * 2, 3);
  }
  const f32 = new Float32Array(out.buffer, headerSize, count);
  for (let i = 0; i < count; i += 4) {
    f32[i] = LINEAR_LUT[pixel[i]];
    f32[i + 1] = LINEAR_LUT[pixel[i + 1]];
    f32[i + 2] = LINEAR_LUT[pixel[i + 2]];
    f32[i + 3] = pixel[i + 3] / 255;
  }
  return out;
}

/**
 * Uncompressed 16-bit Linear DNG (DNG 1.4, LinearRaw 3-channel RGB, D65 ColorMatrix1).
 */
export function encodeLinearDngBytes(pixel: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const rgbCount = w * h * 3;
  // 17 ascending TIFF/EP + DNG tags: IFD starts at 8, ends at 8 + 2 + 17*12 + 4 = 218.
  const bpsOff = 224; // 3 uint16 = 6 bytes (ends 230)
  const modelOff = 232; // "SimplePhotoEditor\0" = 18 bytes (ends 250)
  const cmOff = 256; // 9 SRATIONAL = 72 bytes (ends 328)
  const neutralOff = 328; // 3 RATIONAL = 24 bytes (ends 352)
  const dataOff = 352;
  const out = new Uint8Array(dataOff + rgbCount * 2);
  const v = new DataView(out.buffer);
  const u16 = (i: number, x: number) => v.setUint16(i, x, true);
  const u32 = (i: number, x: number) => v.setUint32(i, x, true);
  const srational = (i: number, num: number, den: number) => {
    v.setInt32(i, num, true);
    v.setInt32(i + 4, den, true);
  };
  const rational = (i: number, num: number, den: number) => {
    u32(i, num);
    u32(i + 4, den);
  };

  u16(0, 0x4949);
  u16(2, 42);
  u32(4, 8);

  const dngVer = 0x00000401; // bytes [1, 4, 0, 0] little-endian -> DNG 1.4.0.0
  const tags: Array<[number, number, number, number]> = [
    [254, 4, 1, 0], // NewSubfileType: full-res
    [256, 4, 1, w], // ImageWidth
    [257, 4, 1, h], // ImageLength
    [258, 3, 3, bpsOff], // BitsPerSample (16,16,16)
    [259, 3, 1, 1], // Compression: none
    [262, 3, 1, 34892], // PhotometricInterpretation: LinearRaw
    [273, 4, 1, dataOff], // StripOffsets
    [277, 3, 1, 3], // SamplesPerPixel
    [278, 4, 1, h], // RowsPerStrip
    [279, 4, 1, rgbCount * 2], // StripByteCounts
    [284, 3, 1, 1], // PlanarConfiguration: chunky
    [50706, 1, 4, dngVer], // DNGVersion 1.4.0.0
    [50707, 1, 4, dngVer], // DNGBackwardVersion 1.4.0.0
    [50708, 2, 18, modelOff], // UniqueCameraModel
    [50721, 10, 9, cmOff], // ColorMatrix1 (XYZ D65 -> linear sRGB)
    [50728, 5, 3, neutralOff], // AsShotNeutral (1,1,1)
    [50778, 3, 1, 21], // CalibrationIlluminant1: D65
  ];
  u16(8, tags.length);
  tags.forEach(([tag, kind, n, val], i) => {
    const p = 10 + 12 * i;
    u16(p, tag);
    u16(p + 2, kind);
    u32(p + 4, n);
    u32(p + 8, val);
  });
  for (let i = 0; i < 3; i++) u16(bpsOff + i * 2, 16);
  out.set(new TextEncoder().encode('SimplePhotoEditor\0'), modelOff);
  // XYZ D65 -> linear sRGB ColorMatrix1 (scaled by 10000) per DNG 1.4 spec
  const cm = [32406, -15372, -4986, -9689, 18758, 415, 557, -2040, 10570];
  cm.forEach((m, i) => srational(cmOff + i * 8, m, 10000));
  for (let i = 0; i < 3; i++) rational(neutralOff + i * 8, 1, 1);

  const dst = new Uint16Array(out.buffer, dataOff, rgbCount);
  for (let p = 0, q = 0; p < pixel.length; p += 4, q += 3) {
    dst[q] = Math.round(LINEAR_LUT[pixel[p]] * 65535);
    dst[q + 1] = Math.round(LINEAR_LUT[pixel[p + 1]] * 65535);
    dst[q + 2] = Math.round(LINEAR_LUT[pixel[p + 2]] * 65535);
  }
  return out;
}

/**
 * Single-photo linear Radiance RGBE (.hdr) encoder reusing the verified brackets.ts writer.
 */
export function encodeHdrBytes(pixel: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const sum = new Float32Array(w * h * 4);
  for (let i = 0; i < pixel.length; i += 4) {
    sum[i] = LINEAR_LUT[pixel[i]];
    sum[i + 1] = LINEAR_LUT[pixel[i + 1]];
    sum[i + 2] = LINEAR_LUT[pixel[i + 2]];
    sum[i + 3] = 1;
  }
  return radiance(sum, w, h);
}

export async function encode(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
  options?: { transfer?: HdrTransfer; headroomStops?: number },
) {
  let workCanvas = canvas;
  const transfer = options?.transfer ?? 'srgb';
  if (
    transfer !== 'srgb' &&
    type !== dng &&
    type !== hdrMime &&
    type !== tiff32f &&
    type !== gainMapJpeg
  ) {
    workCanvas = document.createElement('canvas');
    workCanvas.width = canvas.width;
    workCanvas.height = canvas.height;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const enc = applyHdrTransfer(img.data, transfer);
    workCanvas
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(enc), canvas.width, canvas.height), 0, 0);
  }
  if (type === gainMapJpeg) {
    const primaryBlob = await new Promise<Blob | null>((ok) =>
      canvas.toBlob(ok, 'image/jpeg', quality / 100),
    );
    if (!primaryBlob) return null;
    const { width: w, height: h } = canvas;
    const sdr = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
    const { minLog2, maxLog2, pixels } = buildGainMapPixels(
      sdr,
      w,
      h,
      options?.headroomStops ?? 2.0,
    );
    const gmCanvas = document.createElement('canvas');
    gmCanvas.width = w;
    gmCanvas.height = h;
    gmCanvas
      .getContext('2d')!
      .putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0);
    const gmBlob = await new Promise<Blob | null>((ok) =>
      gmCanvas.toBlob(ok, 'image/jpeg', Math.min(0.88, Math.max(0.6, quality / 100))),
    );
    if (!gmBlob) return primaryBlob;
    const primaryBytes = new Uint8Array(await primaryBlob.arrayBuffer());
    const gmBytes = new Uint8Array(await gmBlob.arrayBuffer());
    const merged = encodeGainMapJpegBytes(primaryBytes, gmBytes, minLog2, maxLog2);
    return new Blob([new Uint8Array(merged)], { type: 'image/jpeg' });
  }
  if (
    type !== psd &&
    type !== tiff &&
    type !== tiff16 &&
    type !== tiff32f &&
    type !== dng &&
    type !== hdrMime
  )
    return new Promise<Blob | null>((ok) => workCanvas.toBlob(ok, type, quality / 100));
  const { width: w, height: h } = workCanvas;
  const pixel = workCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  if (type === tiff16)
    return new Blob([new Uint8Array(encodeTiff16Bytes(pixel, w, h))], { type: tiff });
  if (type === tiff32f)
    return new Blob([new Uint8Array(encodeTiff32fBytes(pixel, w, h))], { type: tiff });
  if (type === dng)
    return new Blob([new Uint8Array(encodeLinearDngBytes(pixel, w, h))], { type: dng });
  if (type === hdrMime) {
    if (w < 8) return null;
    return new Blob([new Uint8Array(encodeHdrBytes(pixel, w, h))], { type: hdrMime });
  }
  if (type === psd) {
    // Flat eight-bit Photoshop document. One extra channel preserves alpha.
    const bytes = new Uint8Array(40 + pixel.length);
    bytes.set([56, 66, 80, 83, 0, 1]);
    const header = new DataView(bytes.buffer);
    header.setUint16(12, 4);
    header.setUint32(14, h);
    header.setUint32(18, w);
    header.setUint16(22, 8);
    header.setUint16(24, 3);
    for (let c = 0; c < 4; c++)
      for (let i = 0; i < w * h; i++) bytes[40 + c * w * h + i] = pixel[i * 4 + c];
    return new Blob([bytes], { type });
  }
  // Little-endian TIFF, single uncompressed strip, unassociated alpha.
  const header = new ArrayBuffer(160),
    v = new DataView(header);
  const u16 = (i: number, x: number) => v.setUint16(i, x, true);
  const u32 = (i: number, x: number) => v.setUint32(i, x, true);
  u16(0, 0x4949);
  u16(2, 42);
  u32(4, 8);
  u16(8, 11);
  const tags = [
    [256, 4, w],
    [257, 4, h],
    [258, 3, 148],
    [259, 3, 1],
    [262, 3, 2],
    [273, 4, 160],
    [277, 3, 4],
    [278, 4, h],
    [279, 4, pixel.length],
    [284, 3, 1],
    [338, 3, 2],
  ];
  tags.forEach(([tag, kind, val], i) => {
    const p = 10 + 12 * i;
    u16(p, tag);
    u16(p + 2, kind);
    u32(p + 4, tag === 258 ? 4 : 1);
    u32(p + 8, val);
  });
  for (let i = 0; i < 4; i++) u16(148 + i * 2, 8);
  return new Blob([header, pixel], { type });
}

export function watermark(canvas: HTMLCanvasElement, text: string) {
  if (!text.trim()) return;
  const ctx = canvas.getContext('2d')!,
    pad = Math.max(1, canvas.width * 0.025);
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,.86)';
  ctx.shadowBlur = pad * 0.22;
  ctx.shadowColor = '#000';
  ctx.font = '500 ' + Math.max(1, Math.min(canvas.width, canvas.height) * 0.031) + 'px Inter';
  ctx.fillText(text, canvas.width - pad, canvas.height - pad, canvas.width * 0.85);
  ctx.restore();
}
