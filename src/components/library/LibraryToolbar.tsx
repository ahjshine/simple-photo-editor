import type { RefObject } from 'react';
import type { Position } from '../../engine/location';
import { isQuotaError, readLibraryBackup } from '../../engine/backup';
import { matchGpxPosition, parseGpxTrack } from '../../engine/enhance';
import {
  isFileSystemAccessSupported,
  startWatchedFolder,
  type FolderWatcher,
} from '../../engine/watchedFolder';
import { failure, keepCurrent, storage, type Entry } from './storage';

export type LibraryToolbarProps = {
  trash: boolean;
  busy: boolean;
  items: Entry[];
  near?: Position;
  locate: (p?: Position) => void;
  query: string;
  search: (q: string) => void;
  album: string;
  choose: (a: string) => void;
  rank: number;
  rate: (r: number) => void;
  sort: string;
  order: (s: string) => void;
  smartView: string;
  setSmartView: (v: string) => void;
  autoAdvance: boolean;
  setAutoAdvance: (v: boolean) => void;
  watchingName: string;
  setWatchingName: (v: string) => void;
  watcherRef: RefObject<FolderWatcher | null>;
  importRef: RefObject<HTMLInputElement | null>;
  restoreRef: RefObject<HTMLInputElement | null>;
  gpxRef: RefObject<HTMLInputElement | null>;
  hasMeta: boolean;
  setItems: React.Dispatch<React.SetStateAction<Entry[]>>;
  notify: (msg: string) => void;
  wait: (busy: boolean) => void;
  select: (id?: string) => void;
  add: (files: File[]) => Promise<void>;
  run: (action: string) => Promise<void>;
};

export function LibraryToolbar(props: LibraryToolbarProps) {
  const {
    trash,
    busy,
    items,
    near,
    locate,
    query,
    search,
    album,
    choose,
    rank,
    rate,
    sort,
    order,
    smartView,
    setSmartView,
    autoAdvance,
    setAutoAdvance,
    watchingName,
    setWatchingName,
    watcherRef,
    importRef,
    restoreRef,
    gpxRef,
    hasMeta: meta,
    setItems: set,
    notify,
    wait,
    select,
    add,
    run,
  } = props;
  return (
    <div className="library-actions" hidden={trash} style={{ display: trash ? 'none' : undefined }}>
      {near && (
        <button className="btn-secondary" onClick={() => locate(undefined)}>
          Within 25 km ×
        </button>
      )}
      <button className="btn-secondary" disabled={busy} onClick={() => importRef.current?.click()}>
        {busy ? 'Working…' : 'Import photos'}
      </button>
      <input
        type="file"
        multiple
        hidden
        ref={importRef}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = '';
          void add(list);
        }}
      />
      <input
        type="file"
        accept=".zip,application/zip"
        hidden
        ref={restoreRef}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          wait(true);
          notify('Reading backup…');
          try {
            const existingIds = new Set(items.map((x) => x.id));
            const { imported, skipped, invalid } = await readLibraryBackup(file, existingIds);
            for (const rec of imported) {
              await storage(rec as Entry, false);
            }
            if (imported.length) {
              set((prev) => [...prev, ...(imported as Entry[])]);
            }
            notify(
              `Restored ${imported.length} photo${imported.length === 1 ? '' : 's'}` +
                (skipped ? `, ${skipped} already present` : '') +
                (invalid ? `, ${invalid} skipped` : '') +
                '.',
            );
          } catch (err) {
            notify(
              isQuotaError(err)
                ? 'Browser storage is full. Free space and retry restore.'
                : err instanceof Error
                  ? err.message
                  : 'Could not restore backup ZIP.',
            );
          } finally {
            wait(false);
          }
        }}
      />
      <button
        className="btn-ghost"
        disabled={busy || !items.length}
        onClick={() => void run('backup')}
      >
        Backup library
      </button>
      <button className="btn-ghost" disabled={busy} onClick={() => restoreRef.current?.click()}>
        Restore backup
      </button>
      <button className="btn-ghost" disabled={busy} onClick={() => void run('migrate')}>
        Import legacy LightCraft
      </button>
      <button
        className="btn-ghost"
        disabled={busy && !watchingName}
        title={
          isFileSystemAccessSupported()
            ? 'Read-only polling of a local folder for newly added photos'
            : 'Requires a Chromium browser with File System Access support'
        }
        onClick={async () => {
          if (watcherRef.current) {
            watcherRef.current.stop();
            watcherRef.current = null;
            setWatchingName('');
            notify('Stopped watching folder.');
            return;
          }
          try {
            const handle = await startWatchedFolder(async (incoming) => {
              await add(incoming);
              notify(
                `Imported ${incoming.length} new photo${incoming.length === 1 ? '' : 's'} from watched folder.`,
              );
            });
            watcherRef.current = handle;
            setWatchingName(handle.folderName);
            notify(`Watching “${handle.folderName}” (read-only).`);
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return;
            notify(err instanceof Error ? err.message : 'Could not watch folder.');
          }
        }}
      >
        {watchingName ? 'Stop watching' : 'Watch folder'}
      </button>
      <input
        type="file"
        accept=".gpx,application/gpx+xml"
        hidden
        ref={gpxRef}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          wait(true);
          try {
            const track = parseGpxTrack(await file.text());
            if (!track.length) throw Error('No timestamped trackpoints found in GPX.');
            let tagged = 0;
            for (const rec of items) {
              if (rec.deleted) continue;
              const ts = rec.captured ? Date.parse(rec.captured) : rec.file.lastModified;
              const pt = matchGpxPosition(track, ts);
              if (!pt) continue;
              const next = { ...rec, point: pt };
              await storage(next, false);
              set((prev) => prev.map((row) => (row.id === rec.id ? next : row)));
              tagged++;
            }
            notify(`Auto-tagged ${tagged} photo${tagged === 1 ? '' : 's'} from GPX track.`);
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Could not read GPX tracklog.');
          } finally {
            wait(false);
          }
        }}
      />
      <button
        className="btn-ghost"
        disabled={busy || !items.length}
        onClick={() => gpxRef.current?.click()}
      >
        Auto-tag GPX
      </button>
      <select
        aria-label="Smart view"
        value={smartView}
        onChange={(e) => setSmartView(e.target.value)}
      >
        <option value="all">All photos</option>
        <option value="picks">Picks</option>
        <option value="rejected">Rejected</option>
        <option value="unrated">Unrated</option>
        <option value="five">5 stars</option>
        <option value="edited">Edited</option>
        <option value="gps">Has GPS</option>
      </select>
      <label
        className="batch-check"
        title="Automatically advance to the next photo after rating or flagging"
      >
        <input
          type="checkbox"
          checked={autoAdvance}
          onChange={(e) => setAutoAdvance(e.target.checked)}
        />
        Auto-advance
      </label>
      {meta && (
        <button
          className="btn-secondary"
          disabled={busy}
          onClick={() =>
            keepCurrent()
              .then(async (e) => {
                set(await storage());
                select(e?.id);
              })
              .catch(failure)
          }
        >
          Save current
        </button>
      )}
      <input
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        aria-label="Search library"
        placeholder="Search library"
        title='Try rating:>3 flag:pick iso:>800 camera:canon date:2026-04 person:"Jane Doe"'
      />
      <select aria-label="Album" value={album} onChange={(e) => choose(e.target.value)}>
        <option value="">All albums</option>
        {[
          ...new Set(
            items
              .filter((e) => !e.deleted)
              .flatMap((e) => e.album.split('/').map((_, i, a) => a.slice(0, i + 1).join('/')))
              .filter(Boolean),
          ),
        ].map((a) => (
          <option key={a}>{a}</option>
        ))}
      </select>
      <select aria-label="Rating" value={rank} onChange={(e) => rate(+e.target.value)}>
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <option value={n} key={n}>
            {n ? n + '+ stars' : 'All ratings'}
          </option>
        ))}
      </select>
      <select aria-label="Sort photos" value={sort} onChange={(e) => order(e.target.value)}>
        {['Name', 'Rating', 'Date', 'Recently added', 'Last edited', 'Size', 'Shuffle'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </div>
  );
}
