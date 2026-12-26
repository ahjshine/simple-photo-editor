import { create } from 'zustand';
import { createLogger } from './logger';
import { randomUuid } from './validate';

const log = createLogger('customFonts');

const FONT_DB_NAME = 'simple-photo-editor-fonts-v1';
const FONT_STORE_NAME = 'fonts';

export const ALLOWED_FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'] as const;
export const MAX_FONT_BYTES = 16 * 1024 * 1024; // 16 MB
export const MAX_CUSTOM_FONTS = 30;

export const BUILTIN_FONTS = new Set(['inter', 'georgia', 'courier new', 'impact', 'system-ui']);

export type CustomFontRecord = {
  id: string;
  name: string;
  fileName: string;
  bytes: ArrayBuffer;
  addedAt: number;
};

export type CustomFontMeta = Omit<CustomFontRecord, 'bytes'>;

export function hasAllowedFontExtension(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return ALLOWED_FONT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function validateFontFile(
  file: { name: string; size: number },
  existingCount: number,
): string | null {
  if (existingCount >= MAX_CUSTOM_FONTS) {
    return `You can add up to ${MAX_CUSTOM_FONTS} custom fonts. Remove one to add another.`;
  }
  if (!hasAllowedFontExtension(file.name)) {
    return 'Choose a .ttf, .otf, .woff, or .woff2 font file.';
  }
  if (file.size <= 0) {
    return 'This font file is empty.';
  }
  if (file.size > MAX_FONT_BYTES) {
    return 'Font file exceeds the 16 MB limit.';
  }
  return null;
}

/**
 * Produces a CSS-safe font-family name from a filename without quotes, control characters,
 * or syntax tokens, avoiding collisions with built-in or already-added font families.
 */
export function deriveFontFamilyName(fileName: string, existingNames: Iterable<string>): string {
  const withoutExt = fileName.replace(/\.(ttf|otf|woff2?)$/i, '');
  let cleaned = '';
  for (let i = 0; i < withoutExt.length; i++) {
    const code = withoutExt.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) continue;
    const ch = withoutExt[i];
    if ('"\'\\;{}()<>'.includes(ch)) continue;
    cleaned += ch === '_' || ch === '-' ? ' ' : ch;
  }
  const base = cleaned.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Custom Font';

  const taken = new Set<string>(BUILTIN_FONTS);
  for (const name of existingNames) {
    taken.add(name.trim().toLowerCase());
  }
  if (!taken.has(base.toLowerCase())) return base;

  for (let n = 2; n < 1000; n++) {
    const candidate = `${base} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now().toString(36)}`;
}

export function formatCanvasFontFamily(font: string): string {
  if (font === 'system-ui') return 'system-ui, sans-serif';
  const safe = font.replace(/["'\\;{}()<>]/g, '').trim() || 'Inter';
  return `"${safe}", system-ui, sans-serif`;
}

function openFontDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FONT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FONT_STORE_NAME)) {
        db.createObjectStore(FONT_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putFontRecord(record: CustomFontRecord): Promise<void> {
  const db = await openFontDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FONT_STORE_NAME, 'readwrite');
      tx.objectStore(FONT_STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function readAllFontRecords(): Promise<CustomFontRecord[]> {
  const db = await openFontDb();
  try {
    return await new Promise<CustomFontRecord[]>((resolve, reject) => {
      const tx = db.transaction(FONT_STORE_NAME, 'readonly');
      const req = tx.objectStore(FONT_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as CustomFontRecord[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function deleteFontRecord(id: string): Promise<void> {
  const db = await openFontDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FONT_STORE_NAME, 'readwrite');
      tx.objectStore(FONT_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const loadedFaces = new Map<string, FontFace>();

async function registerFontFace(id: string, name: string, bytes: ArrayBuffer): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
    throw new Error('Custom fonts are not supported in this browser.');
  }
  const face = new FontFace(name, bytes.slice(0));
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFaces.set(id, loaded);
}

type CustomFontStore = {
  fonts: CustomFontMeta[];
  loaded: boolean;
  version: number;
};

export const useCustomFontStore = create<CustomFontStore>(() => ({
  fonts: [],
  loaded: false,
  version: 0,
}));

let loadPromise: Promise<void> | null = null;

export function loadSavedCustomFonts(): Promise<void> {
  if (useCustomFontStore.getState().loaded) return Promise.resolve();
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    if (typeof indexedDB === 'undefined') {
      useCustomFontStore.setState({ loaded: true });
      return;
    }
    try {
      const records = await readAllFontRecords();
      const restored: CustomFontMeta[] = [];
      for (const rec of records.sort((a, b) => a.addedAt - b.addedAt)) {
        if (!rec?.id || !rec?.name || !(rec.bytes instanceof ArrayBuffer)) continue;
        try {
          await registerFontFace(rec.id, rec.name, rec.bytes);
          restored.push({
            id: rec.id,
            name: rec.name,
            fileName: rec.fileName,
            addedAt: rec.addedAt,
          });
        } catch (err) {
          log.warn('Skipped unreadable saved custom font', { name: rec.name, err });
        }
      }
      useCustomFontStore.setState((s) => ({
        fonts: restored,
        loaded: true,
        version: restored.length ? s.version + 1 : s.version,
      }));
    } catch (err) {
      log.warn('Could not load saved custom fonts', { err });
      useCustomFontStore.setState({ loaded: true });
    } finally {
      loadPromise = null;
    }
  })();
  return loadPromise;
}

export async function addCustomFontFile(file: File): Promise<CustomFontMeta> {
  await loadSavedCustomFonts();
  const current = useCustomFontStore.getState().fonts;
  const validationError = validateFontFile(file, current.length);
  if (validationError) throw new Error(validationError);

  const bytes = await file.arrayBuffer();
  const name = deriveFontFamilyName(
    file.name,
    current.map((f) => f.name),
  );
  const id = randomUuid();
  try {
    await registerFontFace(id, name, bytes);
  } catch {
    throw new Error(`Could not load "${file.name}". Make sure it is a valid font file.`);
  }

  const record: CustomFontRecord = {
    id,
    name,
    fileName: file.name,
    bytes,
    addedAt: Date.now(),
  };
  try {
    await putFontRecord(record);
  } catch (err) {
    // Keep font usable for this session even if storage is blocked/full.
    log.warn('Loaded custom font in memory only (IndexedDB unavailable)', { name, err });
  }

  const meta: CustomFontMeta = {
    id: record.id,
    name: record.name,
    fileName: record.fileName,
    addedAt: record.addedAt,
  };
  useCustomFontStore.setState((s) => ({
    fonts: [...s.fonts, meta],
    version: s.version + 1,
  }));
  return meta;
}

export async function removeCustomFont(id: string): Promise<CustomFontMeta | null> {
  const existing = useCustomFontStore.getState().fonts.find((f) => f.id === id) ?? null;
  if (!existing) return null;

  const face = loadedFaces.get(id);
  if (face && typeof document !== 'undefined' && document.fonts) {
    document.fonts.delete(face);
    loadedFaces.delete(id);
  }
  try {
    await deleteFontRecord(id);
  } catch (err) {
    log.warn('Failed to delete custom font from IndexedDB', { id, err });
  }
  useCustomFontStore.setState((s) => ({
    fonts: s.fonts.filter((f) => f.id !== id),
    version: s.version + 1,
  }));
  return existing;
}
