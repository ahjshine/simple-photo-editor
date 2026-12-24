import { linear } from './brackets';

export type HdrTransfer = 'srgb' | 'pq' | 'hlg';

export type DisplayHdrCaps = {
  dynamicRangeHigh: boolean;
  gamutP3: boolean;
  gamutRec2020: boolean;
  canvasDisplayP3: boolean;
  summary: string;
};

/**
 * Probes current browser/monitor HDR and wide-gamut capabilities without external requests.
 */
export function detectHdrDisplay(): DisplayHdrCaps {
  const mq = (q: string) =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(q).matches
      : false;
  const dynamicRangeHigh = mq('(dynamic-range: high)');
  const gamutP3 = mq('(color-gamut: p3)');
  const gamutRec2020 = mq('(color-gamut: rec2020)');
  let canvasDisplayP3 = false;
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      const ctx = c.getContext('2d', {
        colorSpace: 'display-p3',
      } as CanvasRenderingContext2DSettings);
      canvasDisplayP3 = Boolean(
        ctx &&
        (ctx.getContextAttributes?.() as { colorSpace?: string } | undefined)?.colorSpace ===
          'display-p3',
      );
    } catch {
      canvasDisplayP3 = false;
    }
  }
  const summary = dynamicRangeHigh
    ? gamutRec2020
      ? 'HDR · Rec.2020 display'
      : gamutP3
        ? 'HDR · Display-P3 display'
        : 'HDR display'
    : gamutP3
      ? 'SDR · Display-P3 display'
      : 'SDR · sRGB fallback';
  return { dynamicRangeHigh, gamutP3, gamutRec2020, canvasDisplayP3, summary };
}

// ITU-R BT.2100 PQ (SMPTE ST 2084) constants
const PQ_M1 = 2610 / 16384;
const PQ_M2 = (2523 / 4096) * 128;
const PQ_C1 = 3424 / 4096;
const PQ_C2 = (2413 / 4096) * 32;
const PQ_C3 = (2392 / 4096) * 32;

/** Maps linear scene luminance (normalized where 1.0 = peak 10000 nits) via ST 2084 PQ OETF. */
export function linearToPq(v: number): number {
  const y = Math.max(0, Math.min(1, v));
  const ym1 = y ** PQ_M1;
  return ((PQ_C1 + PQ_C2 * ym1) / (1 + PQ_C3 * ym1)) ** PQ_M2;
}

/** Inverse ST 2084 PQ EOTF returning normalized linear luminance (0..1 -> 0..10000 nits). */
export function pqToLinear(e: number): number {
  const ep = Math.max(0, Math.min(1, e)) ** (1 / PQ_M2);
  const num = Math.max(0, ep - PQ_C1);
  const den = Math.max(1e-9, PQ_C2 - PQ_C3 * ep);
  return (num / den) ** (1 / PQ_M1);
}

// ITU-R BT.2100 HLG constants
const HLG_A = 0.17883277;
const HLG_B = 1 - 4 * HLG_A;
const HLG_C = 0.5 - HLG_A * Math.log(4 * HLG_A);

/** Maps normalized scene linear light (0..1) via BT.2100 HLG OETF. */
export function linearToHlg(v: number): number {
  const e = Math.max(0, Math.min(1, v));
  return e <= 1 / 12 ? Math.sqrt(3 * e) : HLG_A * Math.log(12 * e - HLG_B) + HLG_C;
}

/** Inverse BT.2100 HLG OETF returning normalized scene linear light (0..1). */
export function hlgToLinear(ep: number): number {
  const e = Math.max(0, Math.min(1, ep));
  return e <= 0.5 ? (e * e) / 3 : (Math.exp((e - HLG_C) / HLG_A) + HLG_B) / 12;
}

/**
 * Applies PQ or HLG transfer encoding to an RGBA pixel buffer (in-place clone).
 * Maps SDR diffuse white (1.0 linear) to 203 nits reference peak when encoding PQ.
 */
export function applyHdrTransfer(
  pixel: Uint8ClampedArray,
  transfer: HdrTransfer,
  diffuseWhiteNits = 203,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixel);
  if (transfer === 'srgb') return out;
  const whiteScale = Math.max(0.001, Math.min(1, diffuseWhiteNits / 10000));
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const lin = linear(i / 255);
    const enc = transfer === 'pq' ? linearToPq(lin * whiteScale) : linearToHlg(lin);
    lut[i] = Math.round(Math.max(0, Math.min(1, enc)) * 255);
  }
  for (let i = 0; i < out.length; i += 4) {
    out[i] = lut[out[i]];
    out[i + 1] = lut[out[i + 1]];
    out[i + 2] = lut[out[i + 2]];
  }
  return out;
}

export type GainMapStats = {
  minLog2: number;
  maxLog2: number;
  pixels: Uint8ClampedArray;
};

/**
 * Computes a single-channel grayscale logarithmic gain map from an SDR RGBA buffer
 * and an optional linear HDR boost factor (> 0 stops above SDR white).
 */
export function buildGainMapPixels(
  sdrRgba: Uint8ClampedArray,
  w: number,
  h: number,
  headroomStops = 2.0,
): GainMapStats {
  const stops = Math.max(0.25, Math.min(6, Number.isFinite(headroomStops) ? headroomStops : 2));
  const eps = 1 / 64;
  const logs = new Float32Array(w * h);
  let minLog2 = Infinity;
  let maxLog2 = -Infinity;
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    const r = linear(sdrRgba[j] / 255);
    const g = linear(sdrRgba[j + 1] / 255);
    const b = linear(sdrRgba[j + 2] / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Highlight recovery curve lifting upper midtones & speculars smoothly toward HDR headroom
    const highlightMask = Math.max(0, Math.min(1, (lum - 0.18) / 0.82)) ** 1.35;
    const hdrLum = lum * 2 ** (stops * highlightMask);
    const gLog = Math.log2((hdrLum + eps) / (lum + eps));
    logs[i] = gLog;
    if (gLog < minLog2) minLog2 = gLog;
    if (gLog > maxLog2) maxLog2 = gLog;
  }
  if (!Number.isFinite(minLog2) || !Number.isFinite(maxLog2) || maxLog2 - minLog2 < 1e-4) {
    minLog2 = 0;
    maxLog2 = stops;
  }
  const span = Math.max(1e-4, maxLog2 - minLog2);
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = Math.round(Math.max(0, Math.min(1, (logs[i] - minLog2) / span)) * 255);
    const j = i * 4;
    pixels[j] = v;
    pixels[j + 1] = v;
    pixels[j + 2] = v;
    pixels[j + 3] = 255;
  }
  return { minLog2, maxLog2, pixels };
}

function be16(buf: Uint8Array, off: number, val: number) {
  buf[off] = (val >>> 8) & 0xff;
  buf[off + 1] = val & 0xff;
}

function be32(buf: Uint8Array, off: number, val: number) {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function makeJpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  if (len > 0xffff) throw Error('JPEG metadata segment exceeds 64 KB limit.');
  const seg = new Uint8Array(2 + len);
  seg[0] = 0xff;
  seg[1] = marker;
  be16(seg, 2, len);
  seg.set(payload, 4);
  return seg;
}

function buildHdrGmXmpApp1(minLog2: number, maxLog2: number, gainMapLength: number): Uint8Array {
  const ns = 'http://ns.adobe.com/xap/1.0/\0';
  const xml =
    `<x:xmpmeta xmlns:x="adobe:ns:meta/">` +
    `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" ` +
    `xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" ` +
    `xmlns:Container="http://ns.google.com/photos/1.0/container/" ` +
    `xmlns:Item="http://ns.google.com/photos/1.0/container/item/" ` +
    `hdrgm:Version="1.0" hdrgm:BaseRenditionIsHDR="False" ` +
    `hdrgm:GainMapMin="${minLog2.toFixed(4)}" hdrgm:GainMapMax="${maxLog2.toFixed(4)}" ` +
    `hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="${maxLog2.toFixed(4)}">` +
    `<Container:Directory><rdf:Seq>` +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/></rdf:li>` +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="GainMap" Item:Mime="image/jpeg" Item:Length="${gainMapLength}"/></rdf:li>` +
    `</rdf:Seq></Container:Directory>` +
    `</rdf:Description></rdf:RDF></x:xmpmeta>`;
  const bytes = new TextEncoder().encode(ns + xml);
  return makeJpegSegment(0xe1, bytes);
}

/**
 * ISO/TS 21496-1 APP2 gain-map parameter block (`urn:iso:std:iso:ts:21496:-1\0`).
 */
function buildIso21496App2(minLog2: number, maxLog2: number): Uint8Array {
  const ns = new TextEncoder().encode('urn:iso:std:iso:ts:21496:-1\0');
  const body = new Uint8Array(ns.length + 4 + 2 + 4 * 8);
  body.set(ns, 0);
  const v = new DataView(body.buffer);
  let p = ns.length;
  v.setUint16(p, 0, false); // min version
  p += 2;
  v.setUint16(p, 0, false); // writer version
  p += 2;
  body[p++] = 0x00; // flags: single-channel, SDR base rendition
  body[p++] = 0; // reserved
  const scale = 10000;
  // baseHdrHeadroom (0..max), alternateHdrHeadroom, gainMapMin, gainMapMax as signed/unsigned rationals
  v.setUint32(p, 0, false);
  v.setUint32(p + 4, scale, false);
  p += 8;
  v.setUint32(p, Math.round(Math.max(0, maxLog2) * scale), false);
  v.setUint32(p + 4, scale, false);
  p += 8;
  v.setInt32(p, Math.round(minLog2 * scale), false);
  v.setUint32(p + 4, scale, false);
  p += 8;
  v.setInt32(p, Math.round(maxLog2 * scale), false);
  v.setUint32(p + 4, scale, false);
  return makeJpegSegment(0xe2, body);
}

/**
 * Builds a big-endian TIFF-inside-APP2 Multi-Picture Format (MPF / CIPA DC-007) segment.
 * Offset of image 2 is measured relative to the 'II'/'MM' TIFF header start (`tiffBase`).
 */
function buildMpfApp2(
  primaryTotalSize: number,
  gainMapSize: number,
  mpfPayloadOffsetFromFileStart: number,
): Uint8Array {
  // Header: "MPF\0" (4) + "MM\0*" (4) + IFD0 offset (4) = 12 bytes
  // IFD0: count=3 (2) + 3*12 entries (36) + nextIFD=0 (4) = 42 bytes
  // MPEntry array: 2 entries * 16 bytes = 32 bytes
  // Total payload: 4 + 8 + 42 + 32 = 86 bytes
  const payload = new Uint8Array(86);
  payload.set([0x4d, 0x50, 0x46, 0x00], 0); // "MPF\0"
  payload.set([0x4d, 0x4d, 0x00, 0x2a], 4); // big-endian TIFF
  be32(payload, 8, 8); // IFD0 starts at byte 8 relative to TIFF start (byte 4 of payload)
  const ifd = 12;
  be16(payload, ifd, 3);
  // Tag 0xB000: MPFVersion (UNDEFINED, 4, "0100")
  be16(payload, ifd + 2, 0xb000);
  be16(payload, ifd + 4, 7);
  be32(payload, ifd + 6, 4);
  payload.set([0x30, 0x31, 0x30, 0x30], ifd + 10);
  // Tag 0xB001: NumberOfImages (LONG, 1, 2)
  be16(payload, ifd + 14, 0xb001);
  be16(payload, ifd + 16, 4);
  be32(payload, ifd + 18, 1);
  be32(payload, ifd + 22, 2);
  // Tag 0xB002: MPEntry (UNDEFINED, 32, offset=50 relative to TIFF header)
  const mpEntryRel = 50;
  be16(payload, ifd + 26, 0xb002);
  be16(payload, ifd + 28, 7);
  be32(payload, ifd + 30, 32);
  be32(payload, ifd + 34, mpEntryRel);
  be32(payload, ifd + 38, 0); // next IFD = 0
  // Entry 0: Primary baseline JPEG (type 0x030000), offset 0
  const e0 = 4 + mpEntryRel;
  be32(payload, e0, 0x00030000);
  be32(payload, e0 + 4, primaryTotalSize);
  be32(payload, e0 + 8, 0);
  // Entry 1: Gain-map secondary JPEG (undefined/dependent type), offset relative to MPF TIFF start
  const tiffStart = mpfPayloadOffsetFromFileStart + 4;
  const gainMapOffsetRel = primaryTotalSize - tiffStart;
  const e1 = e0 + 16;
  be32(payload, e1, 0x00000000);
  be32(payload, e1 + 4, gainMapSize);
  be32(payload, e1 + 8, gainMapOffsetRel);
  return makeJpegSegment(0xe2, payload);
}

/**
 * Embeds XMP hdrgm metadata, ISO 21496-1 APP2 block, and an MPF directory linking the appended
 * secondary gain-map JPEG after the primary JPEG's EOI marker.
 */
export function encodeGainMapJpegBytes(
  primaryJpeg: Uint8Array,
  gainMapJpeg: Uint8Array,
  minLog2: number,
  maxLog2: number,
): Uint8Array {
  if (primaryJpeg.length < 4 || primaryJpeg[0] !== 0xff || primaryJpeg[1] !== 0xd8) {
    throw Error('Primary image is not a valid JPEG.');
  }
  if (gainMapJpeg.length < 4 || gainMapJpeg[0] !== 0xff || gainMapJpeg[1] !== 0xd8) {
    throw Error('Gain map image is not a valid JPEG.');
  }
  const app1 = buildHdrGmXmpApp1(minLog2, maxLog2, gainMapJpeg.length);
  const iso = buildIso21496App2(minLog2, maxLog2);
  // Compute MPF segment payload start right after SOI + APP1 + ISO APP2 + APP2 header (4 bytes)
  const mpfPayloadStart = 2 + app1.length + iso.length + 4;
  const dummyMpf = buildMpfApp2(0, gainMapJpeg.length, mpfPayloadStart);
  const primaryTotal = 2 + app1.length + iso.length + dummyMpf.length + (primaryJpeg.length - 2);
  const mpf = buildMpfApp2(primaryTotal, gainMapJpeg.length, mpfPayloadStart);
  const out = new Uint8Array(primaryTotal + gainMapJpeg.length);
  let pos = 0;
  out.set(primaryJpeg.subarray(0, 2), pos);
  pos += 2;
  out.set(app1, pos);
  pos += app1.length;
  out.set(iso, pos);
  pos += iso.length;
  out.set(mpf, pos);
  pos += mpf.length;
  out.set(primaryJpeg.subarray(2), pos);
  pos += primaryJpeg.length - 2;
  out.set(gainMapJpeg, pos);
  return out;
}

/**
 * Generates a valid binary ICC v2.4 sRGB profile (`acsp` signature, D50 wtpt, RGB XYZ + TRC).
 * Used as the default PDF OutputIntent ICCProfile when no user printer .icc file is attached.
 */
export function buildSrgbIccProfile(): Uint8Array {
  const tags: Array<{ sig: string; data: Uint8Array }> = [];
  const pushTag = (sig: string, data: Uint8Array) => tags.push({ sig, data });
  const asc = (s: string) => new TextEncoder().encode(s);
  const xyzTag = (x: number, y: number, z: number) => {
    const b = new Uint8Array(20);
    b.set(asc('XYZ '), 0);
    const v = new DataView(b.buffer);
    v.setInt32(8, Math.round(x * 65536), false);
    v.setInt32(12, Math.round(y * 65536), false);
    v.setInt32(16, Math.round(z * 65536), false);
    return b;
  };
  const descTag = (text: string) => {
    const t = asc(text + '\0');
    const b = new Uint8Array(12 + t.length);
    b.set(asc('desc'), 0);
    new DataView(b.buffer).setUint32(8, t.length, false);
    b.set(t, 12);
    return b;
  };
  const textTag = (text: string) => {
    const t = asc(text + '\0');
    const b = new Uint8Array(8 + t.length);
    b.set(asc('text'), 0);
    b.set(t, 8);
    return b;
  };
  const curvGamma = (gamma: number) => {
    const b = new Uint8Array(14);
    b.set(asc('curv'), 0);
    const v = new DataView(b.buffer);
    v.setUint32(8, 1, false);
    v.setUint16(12, Math.round(gamma * 256), false);
    return b;
  };

  const trc = curvGamma(2.2);
  pushTag('desc', descTag('sRGB IEC61966-2.1 (Simple Photo Editor)'));
  pushTag('cprt', textTag('No copyright, generated locally'));
  pushTag('wtpt', xyzTag(0.9642, 1.0, 0.8249)); // D50 PCS
  // D50-adapted sRGB primaries
  pushTag('rXYZ', xyzTag(0.4361, 0.2225, 0.0139));
  pushTag('gXYZ', xyzTag(0.3851, 0.7169, 0.0971));
  pushTag('bXYZ', xyzTag(0.1431, 0.0606, 0.7141));
  pushTag('rTRC', trc);
  pushTag('gTRC', trc);
  pushTag('bTRC', trc);

  const tableStart = 128 + 4;
  let dataOffset = tableStart + tags.length * 12;
  const align4 = (n: number) => (n + 3) & ~3;
  const offsets: number[] = [];
  for (const t of tags) {
    dataOffset = align4(dataOffset);
    offsets.push(dataOffset);
    dataOffset += t.data.length;
  }
  const totalSize = align4(dataOffset);
  const out = new Uint8Array(totalSize);
  const v = new DataView(out.buffer);

  v.setUint32(0, totalSize, false);
  v.setUint32(8, 0x02400000, false); // ICC v2.4.0
  out.set(asc('mntr'), 12); // Display device class
  out.set(asc('RGB '), 16); // Color space
  out.set(asc('XYZ '), 20); // PCS
  out.set(asc('acsp'), 36); // Mandatory signature
  // D50 illuminant at 68..80
  v.setInt32(68, Math.round(0.9642 * 65536), false);
  v.setInt32(72, Math.round(1.0 * 65536), false);
  v.setInt32(76, Math.round(0.8249 * 65536), false);

  v.setUint32(128, tags.length, false);
  tags.forEach((t, i) => {
    const p = tableStart + i * 12;
    out.set(asc(t.sig), p);
    v.setUint32(p + 4, offsets[i], false);
    v.setUint32(p + 8, t.data.length, false);
    out.set(t.data, offsets[i]);
  });
  return out;
}

export type IccProfileInfo = {
  valid: boolean;
  colorSpace: 'RGB' | 'CMYK' | 'GRAY' | string;
  channels: 1 | 3 | 4;
  sizeBytes: number;
};

const MAX_ICC_BYTES = 8 * 1024 * 1024;

export function validateIccProfile(bytes: Uint8Array): IccProfileInfo {
  if (bytes.length < 128 || bytes.length > MAX_ICC_BYTES) {
    throw Error('ICC profile must be between 128 bytes and 8 MB.');
  }
  const sig = String.fromCharCode(bytes[36], bytes[37], bytes[38], bytes[39]);
  if (sig !== 'acsp') throw Error('Invalid ICC profile (missing acsp signature).');
  const cs = String.fromCharCode(bytes[16], bytes[17], bytes[18], bytes[19]).trim();
  const channels = cs === 'CMYK' ? 4 : cs === 'GRAY' ? 1 : 3;
  return { valid: true, colorSpace: cs, channels, sizeBytes: bytes.length };
}

/**
 * Performs an incremental PDF update appending a binary ICC profile stream and an
 * `/OutputIntents` GTS_PDFX dictionary referencing it. Preserves every existing page and object.
 */
export function embedIccIntoPdfBytes(
  pdfBytes: Uint8Array,
  iccBytes: Uint8Array,
  conditionName = 'sRGB IEC61966-2.1',
): Uint8Array {
  const info = validateIccProfile(iccBytes);
  const latin = new TextDecoder('latin1');
  const enc = new TextEncoder();
  const pdfText = latin.decode(pdfBytes);
  const xrefMatch = pdfText.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  const sizeMatch = pdfText.match(/\/Size\s+(\d+)/);
  const rootMatch = pdfText.match(/\/Root\s+(\d+)\s+0\s+R/);
  if (!xrefMatch || !sizeMatch || !rootMatch) {
    throw Error('PDF structure could not be updated for ICC embedding.');
  }
  const prevXref = Number(xrefMatch[1]);
  const prevSize = Number(sizeMatch[1]);
  const rootId = Number(rootMatch[1]);
  const iccObjId = prevSize;
  const intentObjId = prevSize + 1;
  const newSize = prevSize + 2;

  const safeName = conditionName.replace(/[()\\]/g, '').slice(0, 64) || 'ICC Profile';
  const iccHead = enc.encode(
    `${iccObjId} 0 obj\n<< /N ${info.channels} /Length ${iccBytes.length} >>\nstream\n`,
  );
  const iccTail = enc.encode(`\nendstream\nendobj\n`);
  const intentObj = enc.encode(
    `${intentObjId} 0 obj\n<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (${safeName}) /Info (${safeName}) /DestOutputProfile ${iccObjId} 0 R >>\nendobj\n`,
  );
  // Extract existing catalog dictionary (preserving /Pages and any keys) and append /OutputIntents
  const catalogRe = new RegExp(`\\b${rootId}\\s+0\\s+obj\\s*<<([\\s\\S]*?)>>\\s*endobj`);
  const catalogMatch = pdfText.match(catalogRe);
  const innerCatalog = catalogMatch
    ? catalogMatch[1].replace(/\/OutputIntents\s*\[[^\]]*\]/g, '').trim()
    : `/Type /Catalog /Pages 2 0 R`;
  const catalogObj = enc.encode(
    `${rootId} 0 obj\n<< ${innerCatalog} /OutputIntents [${intentObjId} 0 R] >>\nendobj\n`,
  );

  const chunks: Uint8Array[] = [];
  let cursor = pdfBytes.length;
  chunks.push(pdfBytes);
  if (pdfBytes[pdfBytes.length - 1] !== 0x0a) {
    chunks.push(enc.encode('\n'));
    cursor += 1;
  }
  const offIcc = cursor;
  chunks.push(iccHead, iccBytes, iccTail);
  cursor += iccHead.length + iccBytes.length + iccTail.length;
  const offIntent = cursor;
  chunks.push(intentObj);
  cursor += intentObj.length;
  const offRoot = cursor;
  chunks.push(catalogObj);
  cursor += catalogObj.length;

  const pad10 = (n: number) => String(n).padStart(10, '0');
  const xrefStart = cursor;
  const xrefStr =
    `xref\n` +
    `${rootId} 1\n${pad10(offRoot)} 00000 n \n` +
    `${iccObjId} 2\n${pad10(offIcc)} 00000 n \n${pad10(offIntent)} 00000 n \n` +
    `trailer\n<< /Size ${newSize} /Root ${rootId} 0 R /Prev ${prevXref} >>\n` +
    `startxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(enc.encode(xrefStr));

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}
