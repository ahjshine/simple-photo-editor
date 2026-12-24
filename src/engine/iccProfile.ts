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
