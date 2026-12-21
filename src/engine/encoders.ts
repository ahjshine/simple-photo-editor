export const tiff = 'image/tiff';
export const psd = 'image/vnd.adobe.photoshop';
export function extension(type: string) {
  return type === tiff
    ? '.tif'
    : type === psd
      ? '.psd'
      : type === 'image/png'
        ? '.png'
        : type === 'image/webp'
          ? '.webp'
          : '.jpg';
}
export async function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  if (type !== psd && type !== tiff)
    return new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, quality / 100));
  const { width: w, height: h } = canvas;
  const pixel = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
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
