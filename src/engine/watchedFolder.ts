const IMAGE_EXT_RE =
  /\.(?:jpe?g|png|webp|avif|gif|tiff?|bmp|heic|heif|dng|cr2|cr3|nef|arw|raf|orf|rw2)$/i;

export type DirEntryLike = {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
};

export type DirHandleLike = {
  name?: string;
  values: () => AsyncIterable<DirEntryLike>;
};

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).showDirectoryPicker === 'function'
  );
}

export function isWatchedImageFile(name: string): boolean {
  return IMAGE_EXT_RE.test(name.trim());
}

export function watchKey(file: Pick<File, 'name' | 'size' | 'lastModified'>): string {
  return `${file.name}\0${file.size}\0${file.lastModified}`;
}

export async function scanDirectoryOnce(dir: DirHandleLike, seen: Set<string>): Promise<File[]> {
  const incoming: File[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !isWatchedImageFile(entry.name) || !entry.getFile) continue;
    const file = await entry.getFile();
    const key = watchKey(file);
    if (seen.has(key)) continue;
    seen.add(key);
    incoming.push(file);
  }
  return incoming;
}

export type FolderWatcher = {
  folderName: string;
  stop: () => void;
};

/**
 * Starts read-only polling of a user-selected local directory using the File System Access API.
 * Never modifies or deletes source files. Gracefully throws when unsupported.
 */
export async function startWatchedFolder(
  onFiles: (files: File[]) => Promise<void> | void,
  intervalMs = 5000,
): Promise<FolderWatcher> {
  if (!isFileSystemAccessSupported()) {
    throw Error('Watched folders require a Chromium browser with File System Access support.');
  }
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' }) => Promise<DirHandleLike>;
    }
  ).showDirectoryPicker;
  const dir = await picker({ mode: 'read' });
  const seen = new Set<string>();
  let active = true;
  let scanning = false;

  const poll = async () => {
    if (!active || scanning) return;
    scanning = true;
    try {
      const files = await scanDirectoryOnce(dir, seen);
      if (files.length && active) await onFiles(files);
    } finally {
      scanning = false;
    }
  };

  await poll();
  const timer = window.setInterval(
    () => {
      void poll();
    },
    Math.max(1000, intervalMs),
  );

  return {
    folderName: dir.name ?? 'Selected folder',
    stop: () => {
      active = false;
      window.clearInterval(timer);
    },
  };
}
