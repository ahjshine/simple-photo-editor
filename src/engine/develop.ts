// LightCraft 0.23.0 WireJob protocol. Only the render worker is loaded.
import type { EditState, PhotoMeta } from '../types/editor';
import { createLogger } from './logger';
import { isForbiddenKey, randomUuid } from './validate';

const log = createLogger('develop');
export const otherFormats =
  /\.(dng|cr2|cr3|arw|nef|nrw|raf|rw2|orf|pef|srw|tiff?|avif|jxl|bmp|heic|heif)$/i;
export type Settings = Record<string, unknown>;
export function expand(flat: Settings) {
  const result: Settings = { process: 19 };
  for (const [path, value] of Object.entries(flat)) {
    const parts = path.split('.');
    if (parts.some((k) => !/^\w+$/.test(k) || isForbiddenKey(k) || k in Object.prototype))
      throw Error('Invalid control');
    const last = parts.pop()!;
    let item = result;
    for (const k of parts) item = (item[k] ??= {}) as Settings;
    item[last] = value;
  }
  return result;
}
let worker: Worker | undefined,
  serial = 0;
let pending: Promise<unknown> = Promise.resolve();
let db: IDBDatabase;
let ready: Promise<void> | undefined;
const ids = new WeakMap<Blob, string>();
function response(w: Worker) {
  return new Promise<MessageEvent['data']>((ok, fail) => {
    const timer = setTimeout(() => {
      stop();
      fail(Error('Rendering timed out. Try a smaller image.'));
    }, 90000);
    function stop() {
      clearTimeout(timer);
      w.onmessage = null;
      w.onerror = null;
    }
    w.onmessage = (e) => {
      stop();
      ok(e.data);
    };
    w.onerror = (e) => {
      stop();
      fail(Error(e.message || 'Could not start the photo engine.'));
    };
  });
}
async function init() {
  const base = import.meta.env.BASE_URL ?? '/';
  const module = await WebAssembly.compileStreaming(
    fetch(`${base}lightcraft/lightcraft_web_bg.wasm`),
  );
  worker = new Worker(`${base}lightcraft/worker.js`, { type: 'module' });
  const wait = response(worker);
  worker.postMessage({ module, store: 'idb' });
  if (!(await wait).ready) throw Error('The photo engine could not start.');
  db = await new Promise<IDBDatabase>((ok, fail) => {
    const req = indexedDB.open('lightcraft', 1);
    req.onerror = () => fail(req.error);
    req.onsuccess = () => ok(req.result);
  });
}
function stage(key: string, bytes?: Uint8Array) {
  return new Promise<void>((ok, fail) => {
    const tx = db.transaction('files', 'readwrite');
    const files = tx.objectStore('files');
    if (bytes) files.put(bytes, key);
    else files.delete(key);
    tx.oncomplete = () => ok();
    tx.onabort = () => fail(tx.error);
  });
}
let cached = '';
async function run(
  blob: Blob,
  name: string,
  settings: Settings,
  edge: number,
  full: boolean,
  alpha?: CanvasImageSource,
) {
  const id = ids.get(blob) ?? 'editor-' + randomUuid();
  ids.set(blob, id);
  const key = 'originals/' + id;
  try {
    await (ready ??= init());
    const w = worker!;
    const cacheKey = JSON.stringify([id, name, edge, settings['detail.nr_outliers']]);
    let staged = false;
    async function upload() {
      await stage(key, new Uint8Array(await blob.arrayBuffer()));
      staged = true;
    }
    if (full || cached !== cacheKey) await upload();
    try {
      const job = {
        level: full ? 'full' : 'preview',
        origin: { type: 'file', path: 'web/' + id + '/' + name },
        max_edge: edge,
        raw: otherFormats.test(name),
        as_shot_temp: 6500,
        as_shot_tint: 0,
        settings: expand(settings),
        max_w: edge,
        max_h: edge,
        draft: false,
        apply_crop: false,
        thumb_cached: false,
        stages: full ? null : 'editor',
      };
      const send = () => {
        const wait = response(w);
        w.postMessage({ id: ++serial, job: JSON.stringify(job) });
        return wait;
      };
      let result = await send();
      if (!staged && !result.ok && String(result.err).includes('original not found')) {
        await upload();
        result = await send();
      }
      cached = full ? '' : cacheKey;
      if (!result.ok) throw Error(result.err || 'Image could not be developed.');
      const canvas = document.createElement('canvas');
      canvas.width = result.w;
      canvas.height = result.h;
      const ctx = canvas.getContext('2d')!;
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(result.rgba.buffer), result.w, result.h),
        0,
        0,
      );
      if (alpha) {
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(alpha, 0, 0, result.w, result.h);
        ctx.globalCompositeOperation = 'source-over';
      }
      return canvas;
    } finally {
      if (staged) await stage(key).catch(() => {});
    }
  } catch (e) {
    log.error('Develop worker job failed; resetting worker', { err: e, name, full });
    cached = '';
    worker?.terminate();
    worker = undefined;
    ready = undefined;
    db?.close();
    throw e;
  }
}
export function develop(
  blob: Blob,
  name: string,
  settings: Settings,
  edge: number,
  full = false,
  alpha?: CanvasImageSource,
  obsolete?: () => boolean,
) {
  const result = pending.then(() => {
    if (obsolete?.()) throw new DOMException('Superseded', 'AbortError');
    return run(blob, name, settings, edge, full, alpha);
  });
  pending = result.catch(() => {});
  return result;
}
export async function exportSource(
  blob: Blob,
  meta: PhotoMeta,
  edits: EditState,
  bitmap: ImageBitmap,
) {
  if (
    !Object.keys(edits.develop).length &&
    meta.width === bitmap.width &&
    meta.height === bitmap.height
  )
    return bitmap;
  return develop(
    blob,
    meta.name,
    edits.develop,
    Math.min(8192, Math.max(meta.width, meta.height)),
    true,
    meta.hasTransparency ? bitmap : undefined,
  );
}
