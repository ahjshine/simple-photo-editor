import { loadPhotoFile } from './imageLoader';
async function init() {
  const url = '/models/face-api.esm.js';
  const api: typeof import('@vladmandic/face-api') = await import(/* @vite-ignore */ url);
  const tf = api.tf as unknown as {
    setBackend: (s: string) => Promise<boolean>;
    ready: () => Promise<void>;
  };
  await tf.setBackend('cpu');
  await tf.ready();
  await Promise.all(
    [api.nets.tinyFaceDetector, api.nets.faceLandmark68TinyNet, api.nets.faceRecognitionNet].map((n) =>
      n.loadFromUri('/models'),
    ),
  );
  return api;
}
let ready: ReturnType<typeof init> | undefined;
export async function faces(file: File) {
  const api = await (ready ??= init().catch((e) => {
    ready = undefined;
    throw e;
  }));
  const { bitmap } = await loadPhotoFile(file);
  try {
    const c = document.createElement('canvas'),
      scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
    const found = await api
      .detectAllFaces(c, new api.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 }))
      .withFaceLandmarks(true)
      .withFaceDescriptors();
    return found.map((f) => f.descriptor);
  } finally {
    bitmap.close();
  }
}
export function matches(a: Float32Array, b: Float32Array) {
  if (a.length !== 128 || b.length !== 128) throw Error('Invalid face vector');
  let d = 0;
  for (let i = 0; i < a.length; i++) d += (a[i] - b[i]) ** 2;
  return d < 0.52 ** 2;
}
export function faceSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== 128 || b.length !== 128) throw Error('Invalid face vector');
  let d = 0;
  for (let i = 0; i < a.length; i++) d += (a[i] - b[i]) ** 2;
  return Math.max(0, Math.min(1, 1 - Math.sqrt(d) / 1.2));
}
export function clusterFaces(items: { id: string; descriptors: Float32Array[] }[]): string[][] {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const p = parent.get(id) ?? id;
    if (p === id) return id;
    const root = find(p);
    parent.set(id, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const item of items) parent.set(item.id, item.id);
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].descriptors.some((a) => items[j].descriptors.some((b) => matches(a, b)))) {
        union(items[i].id, items[j].id);
      }
    }
  }
  const groups = new Map<string, string[]>();
  for (const item of items) {
    const root = find(item.id);
    const bucket = groups.get(root) ?? [];
    bucket.push(item.id);
    groups.set(root, bucket);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}
