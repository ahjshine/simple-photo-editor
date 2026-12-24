import { metadata, type Info } from '../../engine/catalog';
import type { Position } from '../../engine/location';
import type { FaceTag } from '../../engine/people';
import type { SyncGroupKey } from '../../engine/enhance';
import { isQuotaError } from '../../engine/backup';
import { createLogger } from '../../engine/logger';
import { randomUuid } from '../../engine/validate';
import { useEditorStore as store } from '../../store/useEditorStore';
import { cloneEditState, type EditState } from '../../types/editor';

const log = createLogger('library');

export type Entry = Info & {
  id: string;
  file: File;
  thumb: string;
  edits: EditState;
  point?: Position;
  people?: string;
  faceTags?: FaceTag[];
  title?: string;
  caption?: string;
  copyright?: string;
  stackId?: string;
  deleted?: boolean;
  album: string;
  rating: number;
  flag: string;
  tags: string;
  versions: { name: string; state: EditState }[];
};
export const SYNC_GROUPS: Array<{ id: SyncGroupKey; label: string }> = [
  { id: 'tone', label: 'Tone' },
  { id: 'color', label: 'Color' },
  { id: 'detail', label: 'Detail' },
  { id: 'optics', label: 'Optics' },
  { id: 'mask', label: 'Masks' },
  { id: 'repair', label: 'Retouch' },
  { id: 'adjust', label: 'Adjust' },
  { id: 'filter', label: 'Filter' },
];
let active: string | undefined;
export const getActiveLibraryId = () => active;
export const setActiveLibraryId = (id?: string) => {
  active = id;
};
let settings: EditState | undefined;
export const getCopiedSettings = () => settings;
export const setCopiedSettings = (s?: EditState) => {
  settings = s;
};
export const known = new WeakMap<Blob, string>();
export function storage(entry?: Entry | string, refresh = true): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('photo-library-v1', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction('photos', entry ? 'readwrite' : 'readonly');
      const files = t.objectStore('photos');
      if (typeof entry === 'string') files.delete(entry);
      else if (entry) files.put(entry);
      const all = refresh ? files.getAll() : null;
      t.oncomplete = () => {
        r.result.close();
        resolve(all?.result ?? []);
      };
      t.onerror = () => {
        r.result.close();
        reject(t.error);
      };
      t.onabort = () => {
        r.result.close();
        reject(t.error);
      };
    };
  });
}
export function failure(err?: unknown) {
  log.warn('Library persistence operation failed', { err });
  store
    .getState()
    .showToast(
      isQuotaError(err)
        ? 'Browser storage is full. Export a backup or delete unused photos to free space.'
        : 'Could not save the library. Check available browser storage.',
      'error',
    );
}
export function current() {
  const { photoBlob, meta, thumbDataUrl, editState } = store.getState();
  if (!photoBlob || !meta || !thumbDataUrl) return;
  const id = known.get(photoBlob) ?? meta.libraryId ?? randomUuid();
  known.set(photoBlob, id);
  return {
    id,
    file: new File([photoBlob], meta.name, { type: meta.mimeType }),
    thumb: thumbDataUrl,
    edits: cloneEditState(editState),
    album: '',
    tags: '',
    rating: 0,
    flag: 'None',
    versions: [],
  } as Entry;
}
export async function keepCurrent(version?: string) {
  const item = current();
  if (!item) return;
  const old = (await storage()).find((e) => e.id === item.id);
  const next = old
    ? { ...old, edits: item.edits, modified: Date.now() }
    : { ...item, ...(await metadata(item.file)) };
  if (version) next.versions.push({ name: version, state: item.edits });
  await storage(next, false);
  const s = store.getState();
  if (s.meta && known.get(s.photoBlob!) === item.id)
    store.setState({ meta: { ...s.meta, libraryId: item.id } });
  return next;
}
