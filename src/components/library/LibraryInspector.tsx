import type { RefObject } from 'react';
import { Star } from 'lucide-react';
import { Places } from '../Places';
import { labels } from '../../engine/catalog';
import type { Position } from '../../engine/location';
import { detectFacesWithBoxes, type FaceTag } from '../../engine/people';
import { renderEntry } from '../../engine/collection';
import { codecLabel, exportSlideshowVideo, pickSlideshowMime } from '../../engine/slideshowExport';
import { saveFile } from '../../engine/presetFiles';
import { randomUuid } from '../../engine/validate';
import { failure, storage, type Entry } from './storage';

export type LibraryInspectorProps = {
  item: Entry;
  items: Entry[];
  filtered: Entry[];
  selectedEntries: Entry[];
  url: string;
  slide: boolean;
  play: (v: boolean) => void;
  trash: boolean;
  busy: boolean;
  locate: (p?: Position) => void;
  wait: (busy: boolean) => void;
  speed: number;
  pace: (v: number) => void;
  shuffle: boolean;
  mix: (v: boolean) => void;
  batchName: string;
  setBatchName: (v: string) => void;
  videoBusy: boolean;
  setVideoBusy: (v: boolean) => void;
  videoAbortRef: RefObject<AbortController | null>;
  setItems: React.Dispatch<React.SetStateAction<Entry[]>>;
  update: (patch: Partial<Entry>) => void;
  open: (e: Entry) => Promise<void>;
  run: (action: string) => Promise<void>;
  notify: (msg: string) => void;
};

export function LibraryInspector(props: LibraryInspectorProps) {
  const {
    item,
    items,
    filtered,
    selectedEntries,
    url,
    slide,
    play,
    trash,
    busy,
    locate,
    wait,
    speed,
    pace,
    shuffle,
    mix,
    batchName,
    setBatchName,
    videoBusy,
    setVideoBusy,
    videoAbortRef,
    setItems: set,
    update,
    open,
    run,
    notify,
  } = props;
  return (
    <div key={item.id} className="photo-meta">
      <div className="face-stage">
        <img
          className={slide ? 'show-slide' : ''}
          onClick={() => play(false)}
          src={url || item.thumb}
          onError={(e) => {
            if (e.currentTarget.src !== item.thumb) e.currentTarget.src = item.thumb;
          }}
          alt={item.file.name}
        />
        {(item.faceTags ?? []).map((ft, idx) => (
          <div
            key={idx}
            className="face-box"
            style={{
              left: `${ft.box.x * 100}%`,
              top: `${ft.box.y * 100}%`,
              width: `${ft.box.width * 100}%`,
              height: `${ft.box.height * 100}%`,
            }}
          >
            <span>{ft.name || `Face ${idx + 1}`}</span>
          </div>
        ))}
      </div>
      {trash ? (
        <>
          <button className="btn-secondary" onClick={() => update({ deleted: false })}>
            Restore photo
          </button>
          <button
            className="btn-ghost"
            onClick={() => {
              if (confirm('Permanently delete the library copy and all versions?'))
                storage(item.id).then(set).catch(failure);
            }}
          >
            Delete permanently
          </button>
        </>
      ) : (
        <>
          {(item.camera || item.captured || item.iso) && (
            <small>
              {[item.camera, item.lens, item.iso && 'ISO ' + item.iso, item.captured]
                .filter(Boolean)
                .join(' · ')}
            </small>
          )}
          <div className="band">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                className="tb-btn"
                title={n + ' stars'}
                onClick={() => update({ rating: item.rating === n ? 0 : n })}
              >
                <Star fill={item.rating >= n ? 'currentColor' : 'none'} />
              </button>
            ))}
          </div>
          <input
            aria-label="Photo album"
            placeholder="Folder / album"
            title="Use / to nest albums"
            defaultValue={item.album}
            onBlur={(e) =>
              update({
                album: e.target.value
                  .split('/')
                  .map((v) => v.trim())
                  .filter(Boolean)
                  .join('/'),
              })
            }
          />
          <input
            key={item.id + ':title:' + (item.title ?? '')}
            aria-label="Photo title"
            placeholder="Title"
            defaultValue={item.title ?? ''}
            onBlur={(e) => {
              if (e.target.value !== (item.title ?? '')) update({ title: e.target.value });
            }}
          />
          <input
            key={item.id + ':caption:' + (item.caption ?? '')}
            aria-label="Photo caption"
            placeholder="Caption"
            defaultValue={item.caption ?? ''}
            onBlur={(e) => {
              if (e.target.value !== (item.caption ?? '')) update({ caption: e.target.value });
            }}
          />
          <input
            key={item.id + ':copyright:' + (item.copyright ?? '')}
            aria-label="Copyright"
            placeholder="Copyright"
            defaultValue={item.copyright ?? ''}
            onBlur={(e) => {
              if (e.target.value !== (item.copyright ?? '')) update({ copyright: e.target.value });
            }}
          />
          <input
            aria-label="Keywords"
            placeholder="Keywords"
            defaultValue={item.tags}
            onBlur={(e) => update({ tags: e.target.value })}
          />
          <div className="flag-label">
            <select
              aria-label="Flag"
              value={item.flag}
              onChange={(e) => update({ flag: e.target.value })}
            >
              {['None', 'Pick', 'Reject'].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <select
              aria-label="Color label"
              value={item.label ?? 'None'}
              onChange={(e) => update({ label: e.target.value })}
            >
              {labels.map((label) => (
                <option key={label} value={label}>
                  {label === 'None' ? 'No label' : label}
                </option>
              ))}
            </select>
          </div>
          <button className="btn-primary" disabled={busy} onClick={() => void open(item)}>
            Open photo
          </button>
          <Places
            point={item.point}
            file={item.file}
            currentId={item.id}
            allPins={items
              .filter((e) => !e.deleted && e.point)
              .map((e) => ({ id: e.id, name: e.file.name, point: e.point! }))}
            store={(point) => update({ point })}
            nearby={() => locate(item.point)}
            reset={() => locate(undefined)}
          />
          <details className="catalog-options">
            <summary>People</summary>
            <input
              key={item.id + ':' + (item.people ?? '')}
              aria-label="People"
              placeholder="Names"
              defaultValue={item.people ?? ''}
              onBlur={(e) => {
                if (e.target.value !== (item.people ?? '')) update({ people: e.target.value });
              }}
            />
            <small>
              Compare faces in this photo with visible photos on this device. Replaces your
              selection. Face data stays in memory.
            </small>
            <button className="btn-secondary" disabled={busy} onClick={() => void run('faces')}>
              Find similar faces
            </button>
            <button
              className="btn-ghost"
              disabled={busy}
              onClick={async () => {
                wait(true);
                notify('Detecting face boxes…');
                try {
                  const detected = await detectFacesWithBoxes(item.file);
                  if (!detected.length) {
                    notify('No faces detected in this photo.');
                    return;
                  }
                  const tags: FaceTag[] = detected.map((d, idx) => ({
                    box: d.box,
                    name: item.faceTags?.[idx]?.name ?? '',
                  }));
                  update({ faceTags: tags });
                  notify(
                    `Found ${tags.length} face${tags.length === 1 ? '' : 's'}. Label each box below.`,
                  );
                } catch (err) {
                  failure(err);
                } finally {
                  wait(false);
                }
              }}
            >
              Tag faces in photo
            </button>
            {(item.faceTags ?? []).map((ft, idx) => (
              <div className="people-tag-row" key={idx}>
                <input
                  aria-label={`Face ${idx + 1} name`}
                  placeholder={`Face ${idx + 1}`}
                  defaultValue={ft.name}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    const nextTags = (item.faceTags ?? []).map((t, j) =>
                      j === idx ? { ...t, name } : t,
                    );
                    const mergedPeople = [
                      ...new Set(
                        [
                          ...(item.people ?? '').split(',').map((s) => s.trim()),
                          ...nextTags.map((t) => t.name.trim()),
                        ].filter(Boolean),
                      ),
                    ].join(', ');
                    update({ faceTags: nextTags, people: mergedPeople });
                  }}
                />
              </div>
            ))}
            {selectedEntries.length > 0 && (
              <div className="people-tag-row">
                <input
                  aria-label="Batch tag person"
                  placeholder="Tag checked photos"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                />
                <button
                  className="btn-ghost"
                  disabled={!batchName.trim() || busy}
                  onClick={() => {
                    const tag = batchName.trim();
                    Promise.all(
                      selectedEntries.map(async (e) => {
                        const existing = (e.people ?? '')
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        if (existing.some((x) => x.toLowerCase() === tag.toLowerCase())) return e;
                        const next = { ...e, people: [...existing, tag].join(', ') };
                        await storage(next, false);
                        return next;
                      }),
                    )
                      .then((updated) => {
                        const byId = new Map(updated.map((u) => [u.id, u]));
                        set((prev) => prev.map((row) => byId.get(row.id) ?? row));
                        setBatchName('');
                        notify('Tagged ' + updated.length + ' photos as ' + tag + '.');
                      })
                      .catch(failure);
                  }}
                >
                  Tag selected
                </button>
              </div>
            )}
          </details>
          <details className="catalog-options">
            <summary>Playback</summary>
            <select
              aria-label="Slide duration"
              value={speed}
              onChange={(e) => pace(+e.target.value)}
            >
              {[1500, 3200, 5000, 10000].map((t) => (
                <option key={t} value={t}>
                  {t / 1000} seconds
                </option>
              ))}
            </select>
            <label>
              <input type="checkbox" checked={shuffle} onChange={(e) => mix(e.target.checked)} />{' '}
              Shuffle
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
                  const detected = pickSlideshowMime();
                  notify(
                    detected
                      ? `Exporting ${codecLabel(detected)} slideshow video…`
                      : 'Checking video support…',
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
              {pickSlideshowMime()
                ? `Browser codec: ${codecLabel(pickSlideshowMime()!)} WebM`
                : 'WebM video export unavailable in this browser.'}
            </small>
          </details>
          <button className="btn-secondary" onClick={() => play(!slide)}>
            Slideshow
          </button>
          <button
            className="btn-secondary"
            onClick={() => {
              const id = randomUuid();
              storage({
                ...item,
                added: Date.now(),
                id,
                versions: [],
                file: new File([item.file], 'Copy of ' + item.file.name, {
                  type: item.file.type,
                }),
              })
                .then(set)
                .catch(failure);
            }}
          >
            Create copy
          </button>
          <button
            className="btn-ghost"
            onClick={() => {
              if (confirm('Move this photo and its versions to Recently deleted?'))
                update({ deleted: true });
            }}
          >
            Remove from library
          </button>
        </>
      )}
    </div>
  );
}
