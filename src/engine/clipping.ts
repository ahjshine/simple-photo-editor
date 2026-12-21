import { create } from 'zustand';
export const useClipping = create(() => ({ shadows: false, highlights: false }));
export function markClipped(pixels: Uint8ClampedArray, shadows: boolean, highlights: boolean) {
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const peak = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (shadows && peak === 0) {
      pixels[i] = 37;
      pixels[i + 1] = 99;
      pixels[i + 2] = 235;
    } else if (highlights && peak === 255) {
      pixels[i] = 230;
      pixels[i + 1] = 43;
      pixels[i + 2] = 55;
    } else pixels[i + 3] = 0;
  }
}
