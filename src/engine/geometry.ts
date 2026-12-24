export type Rect = { x: number; y: number; width: number; height: number };

export function getRotatedSize(
  width: number,
  height: number,
  rotation: 0 | 90 | 180 | 270,
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Scale factor that guarantees a rotated rectangle completely covers the
 * original aspect-ratio box with zero empty corner gaps.
 */
export function getStraightenCoverScale(width: number, height: number, angleDeg: number): number {
  const rad = Math.abs(angleDeg) * (Math.PI / 180);
  if (rad === 0 || width <= 0 || height <= 0) return 1;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const scaleX = (width * c + height * s) / width;
  const scaleY = (width * s + height * c) / height;
  return Math.max(scaleX, scaleY);
}

export function getCroppedSize(
  baseWidth: number,
  baseHeight: number,
  crop: Rect | null,
): { width: number; height: number } {
  if (!crop) {
    return {
      width: Math.max(1, Math.round(baseWidth)),
      height: Math.max(1, Math.round(baseHeight)),
    };
  }
  return {
    width: Math.max(1, Math.round(baseWidth * crop.width)),
    height: Math.max(1, Math.round(baseHeight * crop.height)),
  };
}

export function clampCropRect(crop: Rect): Rect {
  if (![crop.width, crop.height, crop.x, crop.y].every(Number.isFinite))
    throw RangeError('Invalid crop');
  const minSize = 0.05;
  const width = Math.max(minSize, Math.min(1, crop.width));
  const height = Math.max(minSize, Math.min(1, crop.height));
  const x = Math.max(0, Math.min(1 - width, crop.x));
  const y = Math.max(0, Math.min(1 - height, crop.y));
  return { x, y, width, height };
}

/**
 * Computes the largest centered crop rectangle matching targetAspect (w/h)
 * inside the normalized [0,1]×[0,1] space of an image with pixel aspect imgW/imgH.
 */
export function fitAspectCrop(imgW: number, imgH: number, targetAspect: number): Rect {
  if (![imgW, imgH, targetAspect].every((v) => Number.isFinite(v) && v > 0))
    throw RangeError('Invalid aspect');
  const imgAspect = imgW / Math.max(1, imgH);
  let width = 1;
  let height = 1;
  if (targetAspect > imgAspect) {
    height = imgAspect / targetAspect;
  } else {
    width = targetAspect / imgAspect;
  }
  return clampCropRect({
    x: (1 - width) / 2,
    y: (1 - height) / 2,
    width,
    height,
  });
}

export function drawOrientedFrame(
  ctx: CanvasRenderingContext2D,
  source: ImageBitmap | HTMLCanvasElement,
  rotation: 0 | 90 | 180 | 270,
  straightenDeg: number,
  flip: { x: boolean; y: boolean },
  crop: Rect | null,
  targetWidth: number,
  targetHeight: number,
  fillBackground?: string,
): void {
  const srcW = source.width;
  const srcH = source.height;
  const rotated = getRotatedSize(srcW, srcH, rotation);
  const fullCrop = crop ?? { x: 0, y: 0, width: 1, height: 1 };

  ctx.save();
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  if (fillBackground) {
    ctx.fillStyle = fillBackground;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  // Scale so the selected normalized crop region maps exactly to [0..targetWidth, 0..targetHeight]
  const scaleToTargetX = targetWidth / (rotated.width * fullCrop.width);
  const scaleToTargetY = targetHeight / (rotated.height * fullCrop.height);

  // Move origin to the top-left of the full rotated frame relative to the crop origin
  ctx.scale(scaleToTargetX, scaleToTargetY);
  ctx.translate(-fullCrop.x * rotated.width, -fullCrop.y * rotated.height);

  // Move to center of the rotated frame
  ctx.translate(rotated.width / 2, rotated.height / 2);

  // Apply straighten with cover scale so no blank corners ever appear
  const coverScale = getStraightenCoverScale(rotated.width, rotated.height, straightenDeg);
  if (Math.abs(straightenDeg) > 1e-4) {
    ctx.rotate((straightenDeg * Math.PI) / 180);
    ctx.scale(coverScale, coverScale);
  }

  // Apply 90° step rotation and flips
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  if (flip.x || flip.y) {
    ctx.scale(flip.x ? -1 : 1, flip.y ? -1 : 1);
  }

  ctx.drawImage(source, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();
}
