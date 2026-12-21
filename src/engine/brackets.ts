export function linear(x: number) {
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}
const table = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255));
export function accumulate(sum: Float32Array, data: Uint8ClampedArray, ev: number) {
  if (
    data.length !== sum.length ||
    !data.length ||
    data.length % 4 ||
    !Number.isFinite(ev) ||
    Math.abs(ev) > 16
  )
    throw Error('Invalid bracket');
  const gain = 2 ** -ev;
  for (let j = 0; j < data.length; j += 4) {
    const peak = Math.max(data[j], data[j + 1], data[j + 2]);
    const weight = ((0.001 + Math.min(peak, 255 - peak) / 127) ** 2 * data[j + 3]) / 255;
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
