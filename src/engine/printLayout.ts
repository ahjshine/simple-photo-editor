export type PaperKey = 'a4' | 'letter' | 'a3' | 'a5' | '4x6' | '5x7' | '8x10';
export type PrintStyle = 'contact' | 'picturePackage' | 'single';
export type PrintOrientation = 'portrait' | 'landscape';
export type PrintFillMode = 'fit' | 'fill';

export type PrintOptions = {
  paper?: PaperKey;
  orientation?: PrintOrientation;
  style?: PrintStyle;
  columns?: number;
  borderPt?: number;
  showCaptions?: boolean;
  headerTitle?: string;
  pageNumbers?: boolean;
  fillMode?: PrintFillMode;
};

export type PrintCell = {
  x: number;
  y: number;
  w: number;
  h: number;
  photoIndex: number;
};

export type PaperSizePt = { w: number; h: number };

const PAPER_PT: Record<PaperKey, PaperSizePt> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
  a3: { w: 841.89, h: 1190.55 },
  a5: { w: 419.53, h: 595.28 },
  '4x6': { w: 288, h: 432 },
  '5x7': { w: 360, h: 504 },
  '8x10': { w: 576, h: 720 },
};

export const PAPER_LABELS: Array<{ id: PaperKey; label: string }> = [
  { id: 'a4', label: 'A4' },
  { id: 'letter', label: 'Letter' },
  { id: 'a3', label: 'A3' },
  { id: 'a5', label: 'A5' },
  { id: '4x6', label: '4×6 in' },
  { id: '5x7', label: '5×7 in' },
  { id: '8x10', label: '8×10 in' },
];

export function getPaperSizePt(
  paper: PaperKey = 'a4',
  orientation: PrintOrientation = 'portrait',
): PaperSizePt {
  const base = PAPER_PT[paper] ?? PAPER_PT.a4;
  return orientation === 'landscape' ? { w: base.h, h: base.w } : { w: base.w, h: base.h };
}

/**
 * Pure page layout engine producing non-overlapping print cells in PDF points.
 * - `contact`: uniform grid (`columns` x `rows`)
 * - `single`: single centered framed print per page
 * - `picturePackage`: 1 large hero slot + 2 medium slots + 4 wallet slots repeating the selected photo(s)
 */
export function buildPrintPages(photoCount: number, options: PrintOptions = {}): PrintCell[][] {
  if (!Number.isFinite(photoCount) || photoCount <= 0) return [];
  const count = Math.floor(photoCount);
  const paper = getPaperSizePt(options.paper, options.orientation);
  const style = options.style ?? 'contact';
  const margin = Math.max(
    12,
    Math.min(96, Number.isFinite(options.borderPt) ? options.borderPt! : 28),
  );
  const headerReserve = options.headerTitle?.trim() ? 24 : 0;
  const footerReserve = options.pageNumbers ? 20 : 0;
  const innerX = margin;
  const innerY = margin + headerReserve;
  const innerW = Math.max(24, paper.w - margin * 2);
  const innerH = Math.max(24, paper.h - margin * 2 - headerReserve - footerReserve);
  const gap = Math.max(6, Math.min(20, margin * 0.4));

  if (style === 'single') {
    return Array.from({ length: count }, (_, idx) => [
      { x: innerX, y: innerY, w: innerW, h: innerH, photoIndex: idx },
    ]);
  }

  if (style === 'picturePackage') {
    // 1 large (top 58%), 2 medium (middle 24%), 4 wallet (bottom 18%)
    const heroH = Math.max(16, (innerH - gap * 2) * 0.56);
    const medH = Math.max(12, (innerH - gap * 2) * 0.25);
    const walH = Math.max(10, innerH - gap * 2 - heroH - medH);
    const medW = Math.max(10, (innerW - gap) / 2);
    const walW = Math.max(8, (innerW - gap * 3) / 4);
    return Array.from({ length: count }, (_, idx) => [
      { x: innerX, y: innerY, w: innerW, h: heroH, photoIndex: idx },
      { x: innerX, y: innerY + heroH + gap, w: medW, h: medH, photoIndex: idx },
      { x: innerX + medW + gap, y: innerY + heroH + gap, w: medW, h: medH, photoIndex: idx },
      { x: innerX, y: innerY + heroH + gap + medH + gap, w: walW, h: walH, photoIndex: idx },
      {
        x: innerX + walW + gap,
        y: innerY + heroH + gap + medH + gap,
        w: walW,
        h: walH,
        photoIndex: idx,
      },
      {
        x: innerX + (walW + gap) * 2,
        y: innerY + heroH + gap + medH + gap,
        w: walW,
        h: walH,
        photoIndex: idx,
      },
      {
        x: innerX + (walW + gap) * 3,
        y: innerY + heroH + gap + medH + gap,
        w: walW,
        h: walH,
        photoIndex: idx,
      },
    ]);
  }

  const cols = Math.max(1, Math.min(8, Math.floor(options.columns ?? 3)));
  const rows = cols === 1 ? 1 : cols + 1;
  const perPage = cols * rows;
  const cellW = Math.max(8, (innerW - gap * (cols - 1)) / cols);
  const cellH = Math.max(8, (innerH - gap * (rows - 1)) / rows);
  const pages: PrintCell[][] = [];
  for (let start = 0; start < count; start += perPage) {
    const page: PrintCell[] = [];
    for (let offset = 0; offset < perPage && start + offset < count; offset++) {
      const col = offset % cols;
      const row = Math.floor(offset / cols);
      page.push({
        x: innerX + col * (cellW + gap),
        y: innerY + row * (cellH + gap),
        w: cellW,
        h: cellH,
        photoIndex: start + offset,
      });
    }
    pages.push(page);
  }
  return pages;
}

export function fitRect(
  srcW: number,
  srcH: number,
  boxW: number,
  boxH: number,
  mode: PrintFillMode = 'fit',
): {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
} {
  if (srcW <= 0 || srcH <= 0 || boxW <= 0 || boxH <= 0) {
    return { dx: 0, dy: 0, dw: 0, dh: 0, sx: 0, sy: 0, sw: 0, sh: 0 };
  }
  const srcRatio = srcW / srcH;
  const boxRatio = boxW / boxH;
  if (mode === 'fill') {
    if (srcRatio > boxRatio) {
      const sw = srcH * boxRatio;
      return { dx: 0, dy: 0, dw: boxW, dh: boxH, sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
    }
    const sh = srcW / boxRatio;
    return { dx: 0, dy: 0, dw: boxW, dh: boxH, sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
  }
  if (srcRatio > boxRatio) {
    const dh = boxW / srcRatio;
    return { dx: 0, dy: (boxH - dh) / 2, dw: boxW, dh, sx: 0, sy: 0, sw: srcW, sh: srcH };
  }
  const dw = boxH * srcRatio;
  return { dx: (boxW - dw) / 2, dy: 0, dw, dh: boxH, sx: 0, sy: 0, sw: srcW, sh: srcH };
}
