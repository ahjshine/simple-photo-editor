import type { RefObject } from 'react';
import { renderEntry } from '../../engine/collection';
import { codecLabel, exportSlideshowVideo, pickSlideshowMime } from '../../engine/slideshowExport';
import { saveFile } from '../../engine/presetFiles';
import type { Entry } from './storage';

export function LibraryPlaybackSection({
  items,
  filtered,
  busy,
  speed,
  pace,
  shuffle,
  mix,
  videoBusy,
  setVideoBusy,
  videoAbortRef,
  wait,
  notify,
}: {
  items: Entry[];
  filtered: Entry[];
  busy: boolean;
  speed: number;
  pace: (v: number) => void;
  shuffle: boolean;
  mix: (v: boolean) => void;
  videoBusy: boolean;
  setVideoBusy: (v: boolean) => void;
  videoAbortRef: RefObject<AbortController | null>;
  wait: (busy: boolean) => void;
  notify: (msg: string) => void;
}) {
  const mime = pickSlideshowMime();
  return (
    <details className="catalog-options">
      <summary>Playback</summary>
      <select aria-label="Slide duration" value={speed} onChange={(e) => pace(+e.target.value)}>
        {[1500, 3200, 5000, 10000].map((t) => (
          <option key={t} value={t}>
            {t / 1000} seconds
          </option>
        ))}
      </select>
      <label>
        <input type="checkbox" checked={shuffle} onChange={(e) => mix(e.target.checked)} /> Shuffle
      </label>
      <button
        className="btn-secondary"
        disabled={busy && !videoBusy}
        onClick={async () => {
          if (videoBusy) {
            videoAbortRef.current?.abort();
            return;
          }
          const list = filtered.length ? filtered : items.filter((e) => !e.deleted);
          if (!list.length) return;
          const ctrl = new AbortController();
          videoAbortRef.current = ctrl;
          setVideoBusy(true);
          wait(true);
          try {
            notify(
              mime ? `Exporting ${codecLabel(mime)} slideshow video…` : 'Checking video support…',
            );
            const { blob, codec } = await exportSlideshowVideo(
              (idx) => renderEntry(list[idx], 1280),
              list.length,
              {
                slideMs: Math.min(3500, speed),
                fadeMs: 400,
                onProgress: notify,
                signal: ctrl.signal,
              },
            );
            saveFile(blob, `slideshow-${codec.toLowerCase()}.webm`);
            notify(`Saved ${codec} slideshow video (${(blob.size / 1024).toFixed(0)} KB).`);
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Could not export slideshow video.');
          } finally {
            videoAbortRef.current = null;
            setVideoBusy(false);
            wait(false);
          }
        }}
      >
        {videoBusy ? 'Cancel video' : 'Export video (WebM)'}
      </button>
      <small>
        {mime
          ? `Browser codec: ${codecLabel(mime)} WebM`
          : 'WebM video export unavailable in this browser.'}
      </small>
    </details>
  );
}
