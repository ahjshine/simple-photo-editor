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
