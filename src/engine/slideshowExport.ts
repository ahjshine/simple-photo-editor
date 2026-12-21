export const SLIDESHOW_CODEC_CANDIDATES = [
  'video/webm;codecs=av01.0.05M.08',
  'video/webm;codecs=av1',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export function pickSlideshowMime(
  isSupported: (mime: string) => boolean = (m) =>
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? MediaRecorder.isTypeSupported(m)
      : false,
): string | null {
  for (const candidate of SLIDESHOW_CODEC_CANDIDATES) {
    try {
      if (isSupported(candidate)) return candidate;
    } catch {
      // keep probing fallback codecs
    }
  }
  return null;
}

export function codecLabel(mime: string): string {
  if (/av01|av1/i.test(mime)) return 'AV1';
  if (/vp9/i.test(mime)) return 'VP9';
  if (/vp8/i.test(mime)) return 'VP8';
  return 'WebM';
}

export type SlideshowExportOptions = {
  width?: number;
  height?: number;
  slideMs?: number;
  fadeMs?: number;
  fps?: number;
  onProgress?: (msg: string) => void;
  signal?: AbortSignal;
};

/**
 * Exports canvases as a WebM slideshow video preferring AV1, falling back cleanly to VP9/VP8/WebM.
 * Pure browser APIs (`canvas.captureStream` + `MediaRecorder`), zero external deps.
 */
export async function exportSlideshowVideo(
  renderSlide: (index: number) => Promise<HTMLCanvasElement>,
  slideCount: number,
  options: SlideshowExportOptions = {},
): Promise<{ blob: Blob; mime: string; codec: string }> {
  if (slideCount < 1) throw Error('Add at least one photo to export a slideshow.');
  const mime = pickSlideshowMime();
  if (!mime) throw Error('This browser does not support WebM video recording.');
  if (typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
    throw Error('Canvas video capture is unavailable in this browser.');
  }

  const width = Math.max(320, Math.min(1920, options.width ?? 1280));
  const height = Math.max(240, Math.min(1080, options.height ?? 720));
  const fps = Math.max(10, Math.min(60, options.fps ?? 30));
  const slideMs = Math.max(600, Math.min(10000, options.slideMs ?? 2000));
  const fadeMs = Math.max(0, Math.min(Math.floor(slideMs * 0.4), options.fadeMs ?? 450));

  const stage = document.createElement('canvas');
  stage.width = width;
  stage.height = height;
  const ctx = stage.getContext('2d')!;
  const drawFit = (src: HTMLCanvasElement, alpha = 1) => {
    const scale = Math.min(width / src.width, height / src.height);
    const dw = src.width * scale;
    const dh = src.height * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(src, (width - dw) / 2, (height - dh) / 2, dw, dh);
    ctx.restore();
  };

  const stream = stage.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    recorder.onerror = (ev) => reject(ev instanceof Error ? ev : Error('Video recording failed.'));
  });

  const abort = () => {
    if (recorder.state !== 'inactive') recorder.stop();
  };
  options.signal?.addEventListener('abort', abort, { once: true });

  const frameWait = Math.round(1000 / fps);
  const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
  recorder.start(200);
  try {
    let prev: HTMLCanvasElement | null = null;
    for (let i = 0; i < slideCount; i++) {
      if (options.signal?.aborted) throw Error('Slideshow export cancelled.');
      options.onProgress?.(`Rendering slide ${i + 1} of ${slideCount} (${codecLabel(mime)})`);
      const curr = await renderSlide(i);
      const fadeFrames = prev && fadeMs > 0 ? Math.max(2, Math.round(fadeMs / frameWait)) : 0;
      for (let f = 1; f <= fadeFrames; f++) {
        if (options.signal?.aborted) throw Error('Slideshow export cancelled.');
        ctx.fillStyle = '#0e0f12';
        ctx.fillRect(0, 0, width, height);
        drawFit(prev!, 1);
        drawFit(curr, f / fadeFrames);
        await sleep(frameWait);
      }
      ctx.fillStyle = '#0e0f12';
      ctx.fillRect(0, 0, width, height);
      drawFit(curr, 1);
      const holdMs = Math.max(frameWait, slideMs - fadeMs);
      const steps = Math.max(1, Math.round(holdMs / frameWait));
      for (let s = 0; s < steps; s++) {
        if (options.signal?.aborted) throw Error('Slideshow export cancelled.');
        await sleep(frameWait);
      }
      prev = curr;
    }
    if (recorder.state !== 'inactive') recorder.stop();
    const blob = await stopped;
    return { blob, mime, codec: codecLabel(mime) };
  } finally {
    options.signal?.removeEventListener('abort', abort);
    for (const track of stream.getTracks()) track.stop();
  }
}
