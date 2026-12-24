import { cameraSize } from './dimensions';
import { develop, otherFormats } from './develop';
import type { PhotoMeta } from '../types/editor';

export const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ACCEPTED_EXT = /\.(jpe?g|png|webp)$/i;

export class PhotoLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoLoadError';
  }
}

export function validatePhotoFile(file: File): void {
  const mime = file.type.toLowerCase();
  const isAcceptedMime = ACCEPTED_TYPES.has(mime);
  const isAcceptedExt = ACCEPTED_EXT.test(file.name);
  if (!isAcceptedMime && !isAcceptedExt && !otherFormats.test(file.name)) {
    throw new PhotoLoadError(
      "This file type isn't supported. Choose a JPEG, PNG, WebP, TIFF or supported RAW file.",
    );
  }
  if (file.size === 0) {
    throw new PhotoLoadError('This file appears to be empty. Choose a different photo.');
  }
}

export function inferMimeType(file: File): string {
  const mime = file.type.toLowerCase();
  if (ACCEPTED_TYPES.has(mime)) return mime;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
  if (lower.endsWith('.dng')) return 'image/x-adobe-dng';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.jxl')) return 'image/jxl';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (/\.(cr2|cr3|arw|nef|nrw|raf|rw2|orf|pef|srw)$/i.test(lower))
    return 'application/octet-stream';
  if (mime) return mime;
  return 'image/jpeg';
}

function detectTransparency(bitmap: ImageBitmap, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') return false;
  const sampleW = Math.min(200, bitmap.width);
  const sampleH = Math.min(200, bitmap.height);
  const c = document.createElement('canvas');
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(bitmap, 0, 0, sampleW, sampleH);
  try {
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function createScaledBitmapCanvas(
  bitmap: ImageBitmap,
  maxLongEdge: number,
): HTMLCanvasElement {
  const longEdge = Math.max(bitmap.width, bitmap.height);
  const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
  }
  return canvas;
}

export async function decodePhotoBlob(
  blob: Blob,
  name: string,
  mimeType: string,
): Promise<{
  bitmap: ImageBitmap;
  meta: PhotoMeta;
  previewSource: HTMLCanvasElement;
  thumbDataUrl: string;
}> {
  let bitmap: ImageBitmap;
  const native = otherFormats.test(name) ? await cameraSize(blob) : null;
  if (otherFormats.test(name)) {
    try {
      bitmap = await createImageBitmap(
        await develop(
          blob,
          name,
          {},
          native ? Math.min(2048, Math.max(native.width, native.height)) : 2560,
          false,
        ),
      );
    } catch {
      throw new PhotoLoadError(
        'Could not decode this format or camera file. Try JPEG, PNG or WebP.',
      );
    }
  } else
    try {
      // Apply camera EXIF orientation automatically when opening
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      // Fallback for browsers that reject options on createImageBitmap
      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        throw new PhotoLoadError(
          "Couldn't open this photo. The file may be corrupted or unreadable.",
        );
      }
    }

  if (bitmap.width <= 0 || bitmap.height <= 0) {
    bitmap.close();
    throw new PhotoLoadError("Couldn't open this photo. Its dimensions appear invalid.");
  }

  const hasTransparency = detectTransparency(bitmap, mimeType);
  const previewSource = createScaledBitmapCanvas(bitmap, 2048);

  // Small thumbnail for left panel file header
  const thumbCanvas = createScaledBitmapCanvas(bitmap, 112);
  const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);

  const edge = native
    ? Math.max(native.width, native.height)
    : Math.max(bitmap.width, bitmap.height);
  const ratio = edge / Math.max(bitmap.width, bitmap.height);
  const meta: PhotoMeta = {
    name,
    mimeType,
    width: Math.max(1, Math.round(bitmap.width * ratio)),
    height: Math.max(1, Math.round(bitmap.height * ratio)),
    hasTransparency,
    sizeBytes: blob.size,
  };

  return { bitmap, meta, previewSource, thumbDataUrl };
}

export async function loadPhotoFile(file: File) {
  validatePhotoFile(file);
  const mimeType = inferMimeType(file);
  return decodePhotoBlob(file, file.name, mimeType);
}

export function formatDimensions(w: number, h: number): string {
  return `${Math.round(w)} × ${Math.round(h)}`;
}

export function getSuggestedExportName(originalName: string, mimeType: string): string {
  const base = originalName.replace(/\.[^/.]+$/, '').trim() || 'photo';
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  return `${base}-edited.${ext}`;
}
