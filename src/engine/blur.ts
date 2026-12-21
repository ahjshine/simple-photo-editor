import type { AdjustValues } from '../types/editor';

// Normalized focus position and radius keep the same framing at export resolution.
// Scatter samples over an aperture on a reduced buffer to bound the cost on large photos.
export function lensBlur(canvas: HTMLCanvasElement, a: AdjustValues) {
  if (!a.blur) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  const scale = Math.min(1, 1200 / Math.max(w, h));
  const work = document.createElement('canvas');
  work.width = Math.max(1, Math.round(w * scale));
  work.height = Math.max(1, Math.round(h * scale));
  const dest = work.getContext('2d');
  if (!dest) return;
  const { width: W, height: H } = work;
  const radius = Math.min(W, H) * a.blur * 0.00048;
  const count = Math.min(96, Math.round(16 + radius * 3));
  dest.globalCompositeOperation = 'source-over';
  for (let i = 0; i < count; i++) {
    dest.globalAlpha = 1 / (i + 1);
    const angle = i * 2.39996322973;
    const t = (i + 0.5) / count;
    let r = Math.sqrt(t);
    switch (a.aperture) {
      case 1:
        r = t ** 0.2;
        break;
      case 2:
        r *= Math.cos(Math.PI / 5) / Math.cos((angle % ((2 * Math.PI) / 5)) - Math.PI / 5);
        break;
      case 3:
        r = 0.89 + 0.11 * t;
        break;
      case 5:
        r *= 1 - 0.42 * Math.abs(Math.cos(angle));
        break;
    }
    const x = radius * r * Math.cos(angle) * (a.aperture === 4 ? 0.55 : 1);
    const y = radius * r * Math.sin(angle);
    dest.drawImage(canvas, x, y, W, H);
  }
  // Use a soft falloff between the chosen focal area and its surroundings.
  const x = (0.5 + a.focusX / 200) * W,
    y = (0.5 + a.focusY / 200) * H;
  const size = Math.max(1, Math.min(W, H) * (0.2 + a.focusSize / 550));
  const mask = dest.createRadialGradient(x, y, size * 0.7, x, y, size + Math.min(W, H) * 0.22);
  mask.addColorStop(0, '#000');
  mask.addColorStop(1, 'transparent');
  dest.globalCompositeOperation = 'destination-out';
  dest.globalAlpha = 1;
  dest.fillStyle = mask;
  dest.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.drawImage(work, 0, 0, w, h);
  ctx.restore();
}
