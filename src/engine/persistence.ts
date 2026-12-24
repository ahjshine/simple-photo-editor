import type { EditState, PhotoMeta } from '../types/editor';
import { createLogger } from './logger';

const log = createLogger('persistence');

const DB_NAME = 'simple-photo-editor-v1';
const STORE_NAME = 'session';
const SESSION_KEY = 'current';

type SavedSession = {
  blob: Blob;
  meta: PhotoMeta;
  editState: EditState;
  savedAt: number;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSession(
  blob: Blob,
  meta: PhotoMeta,
  editState: EditState,
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const payload: SavedSession = { blob, meta, editState, savedAt: Date.now() };
      tx.objectStore(STORE_NAME).put(payload, SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    log.warn('Failed to save session to IndexedDB', { err });
  }
}

export async function loadSession(): Promise<SavedSession | null> {
  try {
    const db = await openDb();
    const result = await new Promise<SavedSession | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SESSION_KEY);
      req.onsuccess = () => resolve((req.result as SavedSession | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch (err) {
    log.warn('Failed to load session from IndexedDB', { err });
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    log.warn('Failed to clear session from IndexedDB', { err });
  }
}
