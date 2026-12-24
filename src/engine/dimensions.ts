// Camera TIFFs often put a small JPEG preview in IFD0 and the sensor in a
// SubIFD. Read only integer width, height and directory pointers, with bounds.
export async function cameraSize(blob: Blob) {
  const v = new DataView(await blob.slice(0, 4 * 1024 * 1024).arrayBuffer());
  if (v.byteLength < 8 || ![0x4949, 0x4d4d].includes(v.getUint16(0))) return null;
  const le = v.getUint16(0) === 0x4949;
  const u16 = (at: number) => v.getUint16(at, le),
    u32 = (at: number) => v.getUint32(at, le);
  const queue = [u32(4)],
    seen = new Set<number>();
  let best: { width: number; height: number } | null = null;
  while (queue.length && seen.size < 40) {
    const offset = queue.shift()!;
    if (!offset || offset + 2 > v.byteLength || seen.has(offset)) continue;
    seen.add(offset);
    const count = u16(offset),
      tail = offset + 2 + count * 12;
    if (count > 2048 || tail + 4 > v.byteLength) continue;
    let width = 0,
      height = 0,
      orientation = 1;
    for (let p = offset + 2; p < tail; p += 12) {
      const key = u16(p),
        type = u16(p + 2),
        n = u32(p + 4),
        value = type === 3 ? u16(p + 8) : u32(p + 8);
      if (key === 330 && n > 1 && n <= 32 && value + 4 * n <= v.byteLength)
        for (let j = 0; j < n; j++) queue.push(u32(value + j * 4));
      if (n !== 1) continue;
      if (key === 256 || key === 40962) width = value;
      if (key === 257 || key === 40963) height = value;
      if (key === 274) orientation = value;
      if (key === 330 || key === 34665) queue.push(value);
    }
    queue.push(u32(tail));
    if (
      width > 0 &&
      height > 0 &&
      width <= 65535 &&
      height <= 65535 &&
      width * height > (best ? best.width * best.height : 0)
    )
      best =
        orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
  }
  return best;
}
