import { useEffect, useRef, useState } from 'react';
import { X, Images } from 'lucide-react';
import { labels, metadata, searchPhotos, sortPhotos } from '../engine/catalog';
import { distance, type Position } from '../engine/location';
import { renderEntry, type PanoramaProjection } from '../engine/collection';
import type { PrintFillMode, PrintOrientation, PrintStyle } from '../engine/printLayout';
import type { FolderWatcher } from '../engine/watchedFolder';
import type { SyncGroupKey } from '../engine/enhance';
import { useEditorStore as store } from '../store/useEditorStore';
import { createDefaultEditState } from '../types/editor';
import { loadPhotoFile } from '../engine/imageLoader';
import { randomUuid } from '../engine/validate';
import {
  failure,
  getActiveLibraryId,
  keepCurrent,
  known,
  setActiveLibraryId,
  storage,
  type Entry,
} from './library/storage';
import { Versions } from './library/Versions';
import { LibraryToolbar } from './library/LibraryToolbar';
import { LibraryBatchBar } from './library/LibraryBatchBar';
import { LibraryInspector } from './library/LibraryInspector';
import { runLibraryAction } from './library/runLibraryAction';

export { Versions };

export function Library({ close }: { close: () => void }) {
  const [trash, bin] = useState(false),
    [near, locate] = useState<Position>(),
    [ev, step] = useState(1),
    [hdrAlign, setHdrAlign] = useState(true),
    [hdrDeghost, setHdrDeghost] = useState(false),
    [batchName, setBatchName] = useState(''),
    [smartView, setSmartView] = useState('all'),
    [autoAdvance, setAutoAdvance] = useState(false),
    [syncGroups, setSyncGroups] = useState<Set<SyncGroupKey>>(
      () => new Set(['tone', 'color', 'detail', 'optics', 'mask', 'repair', 'adjust', 'filter']),
    ),
    [paper, sheet] = useState('a4'),
    [layout, grid] = useState(3),
    [printStyle, setPrintStyle] = useState<PrintStyle>('contact'),
    [printOrient, setPrintOrient] = useState<PrintOrientation>('portrait'),
    [printFill, setPrintFill] = useState<PrintFillMode>('fit'),
    [printTitle, setPrintTitle] = useState(''),
    [printPages, setPrintPages] = useState(true),
    [panoProj, setPanoProj] = useState<PanoramaProjection>('planar'),
    [panoWarp, setPanoWarp] = useState(false),
    [panoMultiRow, setPanoMultiRow] = useState(false),
    [iccData, setIccData] = useState<{ bytes: Uint8Array; name: string } | null>(null),
    [watchingName, setWatchingName] = useState(''),
    [videoBusy, setVideoBusy] = useState(false),
    [speed, pace] = useState(3200),
    [shuffle, mix] = useState(false);
  const watcherRef = useRef<FolderWatcher | null>(null);
  const videoAbortRef = useRef<AbortController | null>(null);
  const iccRef = useRef<HTMLInputElement>(null);
  const [items, set] = useState<Entry[]>([]);
  const [query, search] = useState('');
  const [rank, rate] = useState(0);
  const [marked, mark] = useState<string[]>([]);
  const [notice, notify] = useState('');
  const [pair, compare] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [selected, select] = useState(getActiveLibraryId());
  const [album, choose] = useState('');
  const [sort, order] = useState('Name');
  const [slide, play] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLInputElement>(null);
  const gpxRef = useRef<HTMLInputElement>(null);
  const { meta, showToast } = store();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    storage().then(set).catch(failure);
    return () => {
      watcherRef.current?.stop();
      watcherRef.current = null;
      videoAbortRef.current?.abort();
      node.close();
    };
  }, []);
  const matchesQuery = searchPhotos(query);
  const defaultStateJson = JSON.stringify(createDefaultEditState());
  const filtered = items
    .filter((e) => {
      if (!!e.deleted !== trash) return false;
      if (near && !(e.point && distance(e.point, near) <= 25)) return false;
      if (e.rating < rank) return false;
      if (album && !(e.album === album || e.album.startsWith(album + '/'))) return false;
      if (!trash && smartView !== 'all') {
        if (smartView === 'picks' && e.flag !== 'Pick') return false;
        if (smartView === 'rejected' && e.flag !== 'Reject') return false;
        if (smartView === 'unrated' && e.rating !== 0) return false;
        if (smartView === 'five' && e.rating !== 5) return false;
        if (smartView === 'edited' && JSON.stringify(e.edits) === defaultStateJson) return false;
        if (smartView === 'gps' && !e.point) return false;
      }
      return matchesQuery(e);
    })
    .sort(sortPhotos(sort));
  const stackCounts = new Map<string, number>();
  for (const e of filtered) {
    if (e.stackId) stackCounts.set(e.stackId, (stackCounts.get(e.stackId) ?? 0) + 1);
  }
  const selectedEntries = filtered.filter((e) => marked.includes(e.id));
  const item = filtered.find((e) => e.id === selected) ?? filtered[0];
  const [urlState, setUrlState] = useState<{ key: string; url: string }>({ key: '', url: '' });
  const itemKey = item ? `${item.id}:${slide}` : '';
  const url = item && urlState.key === itemKey ? urlState.url : (item?.thumb ?? '');
  useEffect(() => {
    if (!item) return;
    let alive = true;
    const key = `${item.id}:${slide}`;
    const u = URL.createObjectURL(item.file);
    if (slide) {
      queueMicrotask(() => {
        if (alive) setUrlState({ key, url: u });
      });
    }
    if (
      slide ||
      item.edits.filter ||
      Object.keys(item.edits.develop).length ||
      JSON.stringify(item.edits) !== JSON.stringify(createDefaultEditState())
    )
      void renderEntry(item, slide ? 1280 : 360)
        .then((c) => {
          if (alive) setUrlState({ key, url: c.toDataURL() });
        })
        .catch(() => {
          if (alive) setUrlState({ key, url: item.thumb });
        });
    return () => {
      alive = false;
      URL.revokeObjectURL(u);
    };
  }, [item, slide]);
  useEffect(() => {
    if (!slide || !item) return;
    const id = setTimeout(
      () =>
        select(
          filtered[
            (filtered.indexOf(item) +
              1 +
              (shuffle ? Math.floor(Math.random() * (filtered.length - 1)) : 0)) %
              filtered.length
          ].id,
        ),
      speed,
    );
    return () => clearTimeout(id);
  }, [slide, item, filtered, speed, shuffle]);
  function update(patch: Partial<Entry>) {
    if (!item) return;
    const targetId = item.id;
    let updated: Entry | undefined;
    set((prev) =>
      prev.map((e) => {
        if (e.id !== targetId) return e;
        updated = { ...e, ...patch };
        return updated;
      }),
    );
    if (updated) storage(updated, false).catch(failure);
  }
  async function open(e: Entry) {
    wait(true);
    try {
      if (store.getState().hasUnsavedChanges) {
        const latest = await keepCurrent();
        if (latest?.id === e.id) e = latest;
      }
      const s = store.getState();
      s.setActiveTool('filters');
      await s.openFile(e.file, true);
      if (store.getState().photoBlob !== e.file) return;
      known.set(e.file, e.id);
      setActiveLibraryId(e.id);
      store.setState({ meta: { ...store.getState().meta!, libraryId: e.id } });
      store.getState().commitState(e.edits, 'Library edits');
      close();
    } catch {
      failure();
    } finally {
      wait(false);
    }
  }
  async function add(files: File[]) {
    wait(true);
    try {
      for (const file of files) {
        try {
          const { thumbDataUrl, bitmap } = await loadPhotoFile(file);
          bitmap.close();
          const id = randomUuid();
          const imported: Entry = {
            ...(await metadata(file)),
            id,
            file,
            thumb: thumbDataUrl,
            edits: createDefaultEditState(),
            rating: 0,
            flag: 'None',
            tags: '',
            album,
            versions: [],
          };
          await storage(imported, false);
          set((prev) => [...prev, imported]);
          select(id);
        } catch {
          showToast('Could not import ' + file.name, 'error');
        }
      }
    } finally {
      wait(false);
    }
  }
  const run = (action: string) =>
    runLibraryAction({
      action,
      photos: selectedEntries,
      items,
      filtered,
      item,
      busy,
      paper,
      printOrient,
      printStyle,
      layout,
      printFill,
      printTitle,
      printPages,
      iccData,
      ev,
      hdrAlign,
      hdrDeghost,
      panoProj,
      panoWarp,
      panoMultiRow,
      syncGroups,
      wait,
      notify,
      add,
      mark,
      compare,
      setItems: set,
    });
  return (
    <dialog
      ref={dialog}
      className="gallery"
      aria-label="Photo library"
      role="dialog"
      onKeyDown={(e) => {
        if (
          !item ||
          trash ||
          busy ||
          pair.length ||
          slide ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          (e.target as Element).matches('input,select,textarea')
        )
          return;
        const key = e.key.toLowerCase();
        const advanceNext = () => {
          if (!autoAdvance || filtered.length < 2) return;
          const idx = filtered.indexOf(item);
          if (idx >= 0 && idx < filtered.length - 1) select(filtered[idx + 1].id);
        };
        if (/^[0-5]$/.test(key)) {
          update({ rating: +key });
          advanceNext();
        } else if (/^[6-9]$/.test(key))
          update({ label: item.label === labels[+key - 5] ? 'None' : labels[+key - 5] });
        else if (['p', 'u', 'x'].includes(key)) {
          update({ flag: key === 'p' ? 'Pick' : key === 'x' ? 'Reject' : 'None' });
          if (key === 'p' || key === 'x') advanceNext();
        } else if (key === 'arrowleft' || key === 'arrowright') {
          e.preventDefault();
          select(
            filtered[
              (filtered.indexOf(item) + (key === 'arrowleft' ? -1 : 1) + filtered.length) %
                filtered.length
            ].id,
          );
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (pair.length) compare([]);
        else if (slide) play(false);
        else if (!busy) close();
      }}
    >
      <header>
        <Images size={18} />
        <h2 title="Arrows to browse · 0–5 to rate · 6–9 for labels · P pick · X reject · U clear">
          {trash ? 'Recently deleted' : 'Library'}
        </h2>
        <button
          className="btn-ghost"
          disabled={busy}
          onClick={() => {
            bin(!trash);
            mark([]);
            locate(undefined);
            search('');
            choose('');
            rate(0);
          }}
        >
          {trash ? 'Back to library' : 'Recently deleted'}
        </button>
        <button className="tb-btn" title="Close library" disabled={busy} onClick={close}>
          <X />
        </button>
      </header>
      <LibraryToolbar
        trash={trash}
        busy={busy}
        items={items}
        near={near}
        locate={locate}
        query={query}
        search={search}
        album={album}
        choose={choose}
        rank={rank}
        rate={rate}
        sort={sort}
        order={order}
        smartView={smartView}
        setSmartView={setSmartView}
        autoAdvance={autoAdvance}
        setAutoAdvance={setAutoAdvance}
        watchingName={watchingName}
        setWatchingName={setWatchingName}
        watcherRef={watcherRef}
        importRef={importRef}
        restoreRef={restoreRef}
        gpxRef={gpxRef}
        hasMeta={!!meta}
        setItems={set}
        notify={notify}
        wait={wait}
        select={select}
        add={add}
        run={run}
      />
      <LibraryBatchBar
        trash={trash}
        busy={busy}
        filtered={filtered}
        selectedEntries={selectedEntries}
        mark={mark}
        syncGroups={syncGroups}
        setSyncGroups={setSyncGroups}
        ev={ev}
        step={step}
        hdrAlign={hdrAlign}
        setHdrAlign={setHdrAlign}
        hdrDeghost={hdrDeghost}
        setHdrDeghost={setHdrDeghost}
        panoProj={panoProj}
        setPanoProj={setPanoProj}
        panoWarp={panoWarp}
        setPanoWarp={setPanoWarp}
        panoMultiRow={panoMultiRow}
        setPanoMultiRow={setPanoMultiRow}
        paper={paper}
        sheet={sheet}
        layout={layout}
        grid={grid}
        printStyle={printStyle}
        setPrintStyle={setPrintStyle}
        printOrient={printOrient}
        setPrintOrient={setPrintOrient}
        printFill={printFill}
        setPrintFill={setPrintFill}
        printTitle={printTitle}
        setPrintTitle={setPrintTitle}
        printPages={printPages}
        setPrintPages={setPrintPages}
        iccData={iccData}
        setIccData={setIccData}
        iccRef={iccRef}
        notice={notice}
        notify={notify}
        run={run}
      />
      {pair.length > 0 && (
        <div className="survey">
          <button className="btn-secondary" onClick={() => compare([])}>
            Back to library
          </button>
          {pair.map((url, i) => (
            <img key={i} alt={'Selection ' + (i + 1)} src={url} />
          ))}
        </div>
      )}
      <div className="library-body">
        <div className="photos">
          {filtered.map((e) => (
            <div className="photo-cell" key={e.id}>
              <input
                type="checkbox"
                aria-label={'Select ' + e.file.name}
                checked={marked.includes(e.id)}
                onChange={(ev) =>
                  mark(ev.target.checked ? [...marked, e.id] : marked.filter((id) => id !== e.id))
                }
              />
              <button
                aria-pressed={e === item}
                onClick={() => select(e.id)}
                disabled={busy}
                onDoubleClick={() => void open(e)}
              >
                <img loading="lazy" src={e.thumb} alt="" />
                {e.stackId && (stackCounts.get(e.stackId) ?? 0) > 1 && (
                  <span className="stack-badge" title="Photo stack">
                    Stack · {stackCounts.get(e.stackId)}
                  </span>
                )}
                <span>{e.title || e.file.name}</span>
                <small>
                  {e.label && e.label !== 'None' && (
                    <span
                      aria-label={e.label}
                      className="color-dot"
                      style={{
                        background: ['', '#ce4141', '#d8a109', '#138755', '#2563eb', '#8044ad'][
                          labels.indexOf(e.label)
                        ],
                      }}
                    />
                  )}
                  {'★'.repeat(e.rating)} {e.flag === 'None' ? '' : e.flag}
                </small>
              </button>
            </div>
          ))}
          {!item && (
            <p>
              {items.length
                ? 'No matches.'
                : 'Import photos or save the current photo to this browser. Keep your originals.'}
            </p>
          )}
        </div>
        {item && (
          <LibraryInspector
            item={item}
            items={items}
            filtered={filtered}
            selectedEntries={selectedEntries}
            url={url}
            slide={slide}
            play={play}
            trash={trash}
            busy={busy}
            locate={locate}
            wait={wait}
            speed={speed}
            pace={pace}
            shuffle={shuffle}
            mix={mix}
            batchName={batchName}
            setBatchName={setBatchName}
            videoBusy={videoBusy}
            setVideoBusy={setVideoBusy}
            videoAbortRef={videoAbortRef}
            setItems={set}
            update={update}
            open={open}
            run={run}
            notify={notify}
          />
        )}
      </div>
    </dialog>
  );
}
