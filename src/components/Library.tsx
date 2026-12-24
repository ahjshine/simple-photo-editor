import { labels, metadata, type Info, searchPhotos, sortPhotos } from '../engine/catalog';
import { Places } from './Places';
import { distance, type Position } from '../engine/location';
import { detectFacesWithBoxes, faces, matches, type FaceTag } from '../engine/people';
import { validateIccProfile } from '../engine/colorOutput';
import {
  hdr,
  batch,
  blend,
  contactSheet,
  renderEntry,
  panorama,
  type PanoramaProjection,
} from '../engine/collection';
import {
  PAPER_LABELS,
  type PaperKey,
  type PrintFillMode,
  type PrintOrientation,
  type PrintStyle,
} from '../engine/printLayout';
import { codecLabel, exportSlideshowVideo, pickSlideshowMime } from '../engine/slideshowExport';
import {
  isFileSystemAccessSupported,
  startWatchedFolder,
  type FolderWatcher,
} from '../engine/watchedFolder';
import {
  saveDevelopPreset,
  saveFile,
  toXmpSidecar,
  fromXmpDetailed,
  parseLightCraftPresets,
  validatePreset,
  type PresetImportReport,
} from '../engine/presetFiles';
import {
  filterDevelopByGroups,
  matchGpxPosition,
  parseGpxTrack,
  type SyncGroupKey,
} from '../engine/enhance';
import {
  exportLibraryBackup,
  readLibraryBackup,
  scanLegacyLightCraftFiles,
  isQuotaError,
} from '../engine/backup';
import { useEffect, useRef, useState } from 'react';
import { useEditorStore as store } from '../store/useEditorStore';
import { createDefaultEditState, cloneEditState, type EditState } from '../types/editor';
import { loadPhotoFile } from '../engine/imageLoader';
import { X, Star, Images } from 'lucide-react';

type Entry = Info & {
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
const SYNC_GROUPS: Array<{ id: SyncGroupKey; label: string }> = [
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
let settings: EditState | undefined;
const known = new WeakMap<Blob, string>();
function storage(entry?: Entry | string, refresh = true): Promise<Entry[]> {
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
function failure(err?: unknown) {
  store
    .getState()
    .showToast(
      isQuotaError(err)
        ? 'Browser storage is full. Export a backup or delete unused photos to free space.'
        : 'Could not save the library. Check available browser storage.',
      'error',
    );
}
function current() {
  const { photoBlob, meta, thumbDataUrl, editState } = store.getState();
  if (!photoBlob || !meta || !thumbDataUrl) return;
  const id = known.get(photoBlob) ?? meta.libraryId ?? crypto.randomUUID();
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
async function keepCurrent(version?: string) {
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
export function Versions() {
  const { meta, editState, commitState, showToast, photoBlob } = store();
  const [title, set] = useState('');
  const [entry, update] = useState<Entry>();
  const [saved, refresh] = useState(!!settings);
  const [pendingPresets, setPendingPresets] = useState<PresetImportReport[] | null>(null);
  const [chosenPresetIdx, setChosenPresetIdx] = useState(0);
  useEffect(() => {
    storage()
      .then((items) =>
        update(items.find((e) => e.id === (known.get(photoBlob!) ?? meta?.libraryId))),
      )
      .catch(failure);
  }, [photoBlob, meta]);
  const activeReport = pendingPresets?.[chosenPresetIdx];
  return (
    <>
      <input
        placeholder="Version name"
        aria-label="Version name"
        value={title}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="btn-secondary"
        onClick={() =>
          keepCurrent(title.trim() || 'Version ' + ((entry?.versions.length ?? 0) + 1))
            .then((e) => {
              update(e);
              set('');
              showToast('Saved in Library');
            })
            .catch(failure)
        }
      >
        Save version
      </button>
      {entry?.versions.map((v, i) => (
        <button
          className="btn-secondary"
          key={i}
          onClick={() => commitState(v.state, 'Restore ' + v.name)}
        >
          {v.name}
        </button>
      ))}
      <h3 className="section-label">Settings</h3>
      <button
        className="btn-secondary"
        onClick={() => {
          settings = cloneEditState(editState);
          refresh(true);
          showToast('Settings copied');
        }}
      >
        Copy settings
      </button>
      <button
        className="btn-secondary"
        disabled={!saved}
        onClick={() =>
          settings &&
          commitState(
            {
              ...editState,
              adjust: settings.adjust,
              develop: settings.develop,
              filter: settings.filter,
            },
            'Paste settings',
          )
        }
      >
        Paste settings
      </button>
      <button
        className="btn-secondary"
        onClick={() => {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(
            new Blob(
              [
                JSON.stringify({
                  version: 1,
                  develop: editState.develop,
                  adjust: editState.adjust,
                  filter: editState.filter,
                }),
              ],
              { type: 'application/json' },
            ),
          );
          link.download = 'photo-preset.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }}
      >
        Export preset
      </button>
      <button className="btn-secondary" onClick={() => saveDevelopPreset(editState)}>
        Export LightCraft settings
      </button>
      <button
        className="btn-secondary"
        onClick={() => {
          const name = (meta?.name ?? 'photo').replace(/\.[^/.]+$/, '') + '.xmp';
          saveFile(
            new Blob([toXmpSidecar(editState.develop, meta?.name)], { type: 'application/xml' }),
            name,
          );
          showToast('Exported XMP sidecar');
        }}
      >
        Export XMP sidecar
      </button>
      <label className="field">
        Import JSON, LightCraft or XMP
        <input
          type="file"
          accept=".json,.lcpreset,.xmp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 2000000) throw Error();
              const text = await file.text();
              if (/\.xmp$/i.test(file.name)) {
                const report = fromXmpDetailed(text);
                if (report.unsupported.length > 0) {
                  setPendingPresets([report]);
                  setChosenPresetIdx(0);
                  return;
                }
                commitState(
                  { ...editState, develop: { ...editState.develop, ...report.settings } },
                  'Apply XMP settings',
                );
                showToast('Applied ' + report.name);
                return;
              }
              const preset = JSON.parse(text);
              if (preset.format === 'lightcraft.preset' || preset.settings) {
                const reports = parseLightCraftPresets(preset);
                if (reports.length > 1 || reports[0].unsupported.length > 0) {
                  setPendingPresets(reports);
                  setChosenPresetIdx(0);
                  return;
                }
                const chosen = reports[0];
                commitState(
                  {
                    ...editState,
                    develop: { ...editState.develop, ...chosen.settings },
                  },
                  'Apply LightCraft preset',
                );
                showToast('Applied ' + chosen.name);
                return;
              }
              validatePreset(preset);
              commitState(
                {
                  ...editState,
                  adjust: preset.adjust,
                  develop: preset.develop,
                  filter: preset.filter ?? null,
                },
                'Load preset',
              );
              setPendingPresets(null);
            } catch {
              showToast(
                'Choose an editor preset, LightCraft preset or supported XMP file.',
                'error',
              );
            } finally {
              e.target.value = '';
            }
          }}
        />
      </label>
      {pendingPresets && activeReport && (
        <div className="preset-review" role="region" aria-label="Review imported presets">
          {pendingPresets.length > 1 && (
            <label className="field">
              Select preset ({pendingPresets.length} found)
              <select
                value={chosenPresetIdx}
                onChange={(e) => setChosenPresetIdx(Number(e.target.value))}
              >
                {pendingPresets.map((rep, idx) => (
                  <option key={idx} value={idx}>
                    {rep.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <small>
            Ready to apply <strong>{activeReport.name}</strong> (
            {Object.keys(activeReport.settings).length} supported settings).
          </small>
          {activeReport.unsupported.length > 0 && (
            <small className="preset-warn">
              Skipped {activeReport.unsupported.length} unsupported:{' '}
              {activeReport.unsupported.slice(0, 6).join(', ')}
              {activeReport.unsupported.length > 6 ? '…' : ''}
            </small>
          )}
          <div className="preset-review-actions">
            <button
              className="btn-secondary"
              onClick={() => {
                commitState(
                  { ...editState, develop: { ...editState.develop, ...activeReport.settings } },
                  'Apply ' + activeReport.name,
                );
                showToast('Applied ' + activeReport.name);
                setPendingPresets(null);
              }}
            >
              Apply preset
            </button>
            <button className="btn-ghost" onClick={() => setPendingPresets(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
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
  const [selected, select] = useState(active);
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
      active = e.id;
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
          const id = crypto.randomUUID();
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
  async function run(action: string) {
    const photos = selectedEntries;
    if ((!photos.length && !['faces', 'backup', 'migrate'].includes(action)) || busy) return;
    wait(true);
    notify('Working…');
    try {
      if (action === 'zip') await batch(photos, notify);
      if (action === 'pdf')
        await contactSheet(photos, {
          paper: paper as PaperKey,
          orientation: printOrient,
          style: printStyle,
          columns: layout,
          fillMode: printFill,
          headerTitle: printTitle,
          pageNumbers: printPages,
          showCaptions: true,
          embedIcc: true,
          iccBytes: iccData?.bytes,
          iccName: iccData?.name,
        });
      if (action === 'hdr') await hdr(photos, ev, { align: hdrAlign, deghost: hdrDeghost });
      if (action === 'backup') {
        await exportLibraryBackup(items, notify);
        notify('Backed up ' + items.length + ' library photos.');
        return;
      }
      if (action === 'migrate') {
        const legacy = await scanLegacyLightCraftFiles();
        if (!legacy.length) {
          notify('No earlier embedded LightCraft photos found on this device.');
          return;
        }
        await add(legacy);
        notify('Imported ' + legacy.length + ' photos from earlier LightCraft storage.');
        return;
      }
      if (action === 'faces') {
        const source = await faces(item.file);
        if (!source.length) throw Error('No face found in the current photo.');
        const found: string[] = [];
        for (const [i, e] of filtered.entries()) {
          notify('Checking ' + (i + 1) + ' of ' + filtered.length);
          if (e === item || (await faces(e.file)).some((a) => source.some((b) => matches(a, b))))
            found.push(e.id);
        }
        mark(found);
        notify(
          'Selected ' +
            found.length +
            ' possible matches, including this photo. Review before tagging.',
        );
        return;
      }
      if (action === 'panorama')
        await add([
          await panorama(photos, {
            projection: panoProj,
            boundaryWarp: panoWarp ? 65 : 0,
            autoCrop: panoWarp,
            multiRow: panoMultiRow,
          }),
        ]);
      if (action === 'blend') await add([await blend(photos)]);
      if (action === 'compare') {
        const urls = [];
        for (const e of photos.slice(0, 4))
          urls.push((await renderEntry(e, 1400)).toDataURL('image/jpeg', 0.92));
        compare(urls);
      }
      if (
        action === 'sync' &&
        item &&
        confirm(
          `Copy selected groups (${[...syncGroups].join(', ')}) onto the other checked photos using ${item.file.name}? Previous edits are saved as versions.`,
        )
      ) {
        const src = cloneEditState(item.edits);
        const devPatch = filterDevelopByGroups(src.develop, syncGroups);
        for (const e of photos) {
          if (e.id === item.id) continue;
          const nextDevelop = { ...e.edits.develop };
          for (const g of syncGroups) {
            if (g === 'adjust' || g === 'filter') continue;
            for (const k of Object.keys(filterDevelopByGroups(nextDevelop, new Set([g])))) {
              delete nextDevelop[k];
            }
          }
          Object.assign(nextDevelop, structuredClone(devPatch));
          const synced: Entry = {
            ...e,
            modified: Date.now(),
            edits: {
              ...e.edits,
              develop: nextDevelop,
              adjust: syncGroups.has('adjust') ? src.adjust : e.edits.adjust,
              filter: syncGroups.has('filter') ? src.filter : e.edits.filter,
            },
            versions: [...e.versions, { name: 'Before sync', state: cloneEditState(e.edits) }],
          };
          await storage(synced, false);
          set((prev) => prev.map((row) => (row.id === e.id ? synced : row)));
        }
      }
      if (action === 'stack') {
        const stackId = 'stk-' + Date.now().toString(36);
        for (const e of photos) {
          const next = { ...e, stackId };
          await storage(next, false);
          set((prev) => prev.map((row) => (row.id === e.id ? next : row)));
        }
        notify(`Grouped ${photos.length} photos into a stack.`);
        return;
      }
      if (action === 'unstack') {
        for (const e of photos) {
          if (!e.stackId) continue;
          const next = { ...e, stackId: undefined };
          await storage(next, false);
          set((prev) => prev.map((row) => (row.id === e.id ? next : row)));
        }
        notify('Removed stack grouping.');
        return;
      }
      notify('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not process the selection.');
    } finally {
      wait(false);
    }
  }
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
      <div
        className="library-actions"
        hidden={trash}
        style={{ display: trash ? 'none' : undefined }}
      >
        {near && (
          <button className="btn-secondary" onClick={() => locate(undefined)}>
            Within 25 km ×
          </button>
        )}
        <button
          className="btn-secondary"
          disabled={busy}
          onClick={() => importRef.current?.click()}
        >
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
          {['Name', 'Rating', 'Date', 'Recently added', 'Last edited', 'Size', 'Shuffle'].map(
            (s) => (
              <option key={s}>{s}</option>
            ),
          )}
        </select>
      </div>
      <div className="library-actions batch" style={{ display: trash ? 'none' : undefined }}>
        <button
          className="btn-ghost"
          disabled={!filtered.length || busy}
          onClick={() =>
            mark(selectedEntries.length === filtered.length ? [] : filtered.map((e) => e.id))
          }
        >
          {selectedEntries.length === filtered.length && filtered.length
            ? 'Clear selection'
            : 'Select all'}
        </button>
        {selectedEntries.length > 0 && (
          <>
            <span>{selectedEntries.length} selected</span>
            {selectedEntries.length > 1 && (
              <>
                <button
                  className="btn-secondary"
                  disabled={busy || selectedEntries.length > 4}
                  onClick={() => void run('compare')}
                >
                  Compare
                </button>
                <button className="btn-secondary" disabled={busy} onClick={() => void run('sync')}>
                  Sync settings
                </button>
                <div className="sync-groups" role="group" aria-label="Sync setting groups">
                  {SYNC_GROUPS.map(({ id, label }) => (
                    <label className="batch-check" key={id}>
                      <input
                        type="checkbox"
                        checked={syncGroups.has(id)}
                        onChange={(ev) => {
                          const next = new Set(syncGroups);
                          if (ev.target.checked) next.add(id);
                          else next.delete(id);
                          setSyncGroups(next);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <button className="btn-secondary" disabled={busy} onClick={() => void run('stack')}>
                  Stack selected
                </button>
                <button className="btn-ghost" disabled={busy} onClick={() => void run('unstack')}>
                  Unstack
                </button>
                <button
                  className="btn-secondary"
                  disabled={busy}
                  title="For aligned photos of the same scene"
                  onClick={() => void run('blend')}
                >
                  Blend exposures
                </button>
                <button
                  className="btn-secondary"
                  disabled={busy || selectedEntries.length > 9}
                  title="Aligned frames at even exposure intervals, sorted by brightness"
                  onClick={() => void run('hdr')}
                >
                  Export HDR
                </button>
                <select
                  aria-label="Exposure spacing"
                  value={ev}
                  onChange={(e) => step(+e.target.value)}
                >
                  {[0.5, 1, 2, 3].map((v) => (
                    <option key={v} value={v}>
                      {v} EV
                    </option>
                  ))}
                </select>
                <label className="batch-check" title="Align small handheld shifts before HDR merge">
                  <input
                    type="checkbox"
                    checked={hdrAlign}
                    onChange={(e) => setHdrAlign(e.target.checked)}
                  />
                  Align
                </label>
                <label className="batch-check" title="Reduce ghosting from moving subjects">
                  <input
                    type="checkbox"
                    checked={hdrDeghost}
                    onChange={(e) => setHdrDeghost(e.target.checked)}
                  />
                  Deghost
                </label>
                <button
                  disabled={busy || selectedEntries.length > 10}
                  className="btn-secondary"
                  title="Sort overlapping photos and stitch"
                  onClick={() => void run('panorama')}
                >
                  Panorama
                </button>
                <select
                  aria-label="Panorama projection"
                  value={panoProj}
                  onChange={(e) => setPanoProj(e.target.value as PanoramaProjection)}
                >
                  <option value="planar">Planar</option>
                  <option value="cylindrical">Cylindrical</option>
                  <option value="spherical">Spherical</option>
                  <option value="perspective">Perspective</option>
                </select>
                <label
                  className="batch-check"
                  title="Pull curved borders outward and auto-crop blank corners"
                >
                  <input
                    type="checkbox"
                    checked={panoWarp}
                    onChange={(e) => setPanoWarp(e.target.checked)}
                  />
                  Boundary warp
                </label>
                <label
                  className="batch-check"
                  title="Solve 2D spanning tree across overlapping multi-row frames"
                >
                  <input
                    type="checkbox"
                    checked={panoMultiRow}
                    onChange={(e) => setPanoMultiRow(e.target.checked)}
                  />
                  Multi-row
                </label>
              </>
            )}
            <button className="btn-secondary" disabled={busy} onClick={() => void run('zip')}>
              Export ZIP
            </button>
            <select aria-label="Paper" value={paper} onChange={(e) => sheet(e.target.value)}>
              {PAPER_LABELS.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <select aria-label="Layout" value={layout} onChange={(e) => grid(+e.target.value)}>
              {[1, 2, 3, 4].map((n) => (
                <option value={n} key={n}>
                  {n === 1 ? 'Single print' : n + ' columns'}
                </option>
              ))}
            </select>
            <select
              aria-label="Print style"
              value={printStyle}
              onChange={(e) => setPrintStyle(e.target.value as PrintStyle)}
            >
              <option value="contact">Contact sheet</option>
              <option value="picturePackage">Picture package</option>
              <option value="single">Framed single</option>
            </select>
            <select
              aria-label="Orientation"
              value={printOrient}
              onChange={(e) => setPrintOrient(e.target.value as PrintOrientation)}
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
            <select
              aria-label="Image fit"
              value={printFill}
              onChange={(e) => setPrintFill(e.target.value as PrintFillMode)}
            >
              <option value="fit">Fit</option>
              <option value="fill">Fill</option>
            </select>
            <input
              aria-label="Print header"
              placeholder="Header title (optional)"
              value={printTitle}
              onChange={(e) => setPrintTitle(e.target.value)}
            />
            <label className="batch-check">
              <input
                type="checkbox"
                checked={printPages}
                onChange={(e) => setPrintPages(e.target.checked)}
              />
              Page #
            </label>
            <input
              ref={iccRef}
              type="file"
              accept=".icc,.icm"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const bytes = new Uint8Array(await f.arrayBuffer());
                  const info = validateIccProfile(bytes);
                  const cleanName = f.name.replace(/\.[^.]+$/, '');
                  setIccData({ bytes, name: cleanName });
                  notify(`Attached ${info.colorSpace} ICC profile (${cleanName}).`);
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Invalid ICC profile.');
                }
              }}
            />
            <button
              className="btn-ghost"
              disabled={busy}
              title={
                iccData
                  ? `Embedded printer profile: ${iccData.name}`
                  : 'Optional .icc/.icm printer profile (defaults to sRGB ICC v2.4)'
              }
              onClick={() => iccRef.current?.click()}
            >
              {iccData ? `ICC: ${iccData.name.slice(0, 12)}` : 'Load ICC'}
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => void run('pdf')}>
              Contact sheet
            </button>
          </>
        )}
        <small role="status">{notice}</small>
      </div>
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
                    if (e.target.value !== (item.caption ?? ''))
                      update({ caption: e.target.value });
                  }}
                />
                <input
                  key={item.id + ':copyright:' + (item.copyright ?? '')}
                  aria-label="Copyright"
                  placeholder="Copyright"
                  defaultValue={item.copyright ?? ''}
                  onBlur={(e) => {
                    if (e.target.value !== (item.copyright ?? ''))
                      update({ copyright: e.target.value });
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
                      if (e.target.value !== (item.people ?? ''))
                        update({ people: e.target.value });
                    }}
                  />
                  <small>
                    Compare faces in this photo with visible photos on this device. Replaces your
                    selection. Face data stays in memory.
                  </small>
                  <button
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => void run('faces')}
                  >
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
                              if (existing.some((x) => x.toLowerCase() === tag.toLowerCase()))
                                return e;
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
                    <input
                      type="checkbox"
                      checked={shuffle}
                      onChange={(e) => mix(e.target.checked)}
                    />{' '}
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
                        notify(
                          `Saved ${codec} slideshow video (${(blob.size / 1024).toFixed(0)} KB).`,
                        );
                      } catch (err) {
                        notify(
                          err instanceof Error ? err.message : 'Could not export slideshow video.',
                        );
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
                    const id = crypto.randomUUID();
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
        )}
      </div>
    </dialog>
  );
}
