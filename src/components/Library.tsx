import { labels, metadata, type Info, searchPhotos, sortPhotos } from '../engine/catalog';
import { Places } from './Places';
import { distance, type Position } from '../engine/location';
import { faces, matches } from '../engine/people';
import { hdr, batch, blend, contactSheet, renderEntry, panorama } from '../engine/collection';
import {
  saveDevelopPreset,
  fromXmpDetailed,
  parseLightCraftPresets,
  validatePreset,
  type PresetImportReport,
} from '../engine/presetFiles';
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
  deleted?: boolean;
  album: string;
  rating: number;
  flag: string;
  tags: string;
  versions: { name: string; state: EditState }[];
};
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
      t.onabort = () => reject(t.error);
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
      .then((items) => update(items.find((e) => e.id === (known.get(photoBlob!) ?? meta?.libraryId))))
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
              showToast('Choose an editor preset, LightCraft preset or supported XMP file.', 'error');
            }
            e.target.value = '';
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
            Ready to apply <strong>{activeReport.name}</strong> ({Object.keys(activeReport.settings).length}{' '}
            supported settings).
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
    [paper, sheet] = useState('a4'),
    [layout, grid] = useState(3),
    [speed, pace] = useState(3200),
    [shuffle, mix] = useState(false);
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
  const { meta, showToast } = store();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    storage().then(set).catch(failure);
    return () => node.close();
  }, []);
  const matchesQuery = searchPhotos(query);
  const filtered = items
    .filter(
      (e) =>
        !!e.deleted === trash &&
        (!near || (e.point && distance(e.point, near) <= 25)) &&
        e.rating >= rank &&
        (!album || e.album === album || e.album.startsWith(album + '/')) &&
        matchesQuery(e),
    )
    .sort(sortPhotos(sort));
  const selectedEntries = filtered.filter((e) => marked.includes(e.id));
  const item = filtered.find((e) => e.id === selected) ?? filtered[0];
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!item) {
      setUrl('');
      return;
    }
    let alive = true;
    const u = URL.createObjectURL(item.file);
    setUrl(slide ? u : item.thumb);
    if (
      slide ||
      item.edits.filter ||
      Object.keys(item.edits.develop).length ||
      JSON.stringify(item.edits) !== JSON.stringify(createDefaultEditState())
    )
      void renderEntry(item, slide ? 1280 : 360)
        .then((c) => {
          if (alive) setUrl(c.toDataURL());
        })
        .catch(() => {
          if (alive) setUrl(item.thumb);
        });
    return () => {
      alive = false;
      URL.revokeObjectURL(u);
    };
  }, [item?.file, slide, item?.edits]);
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
    const next = { ...item, ...patch };
    set(items.map((e) => (e.id === item.id ? next : e)));
    storage(next, false).catch(failure);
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
      if (action === 'pdf') await contactSheet(photos, paper, layout);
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
          'Selected ' + found.length + ' possible matches, including this photo. Review before tagging.',
        );
        return;
      }
      if (action === 'panorama') await add([await panorama(photos)]);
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
          'Replace color, masks and filter settings on the other checked photos using ' +
            item.file.name +
            '? Their previous edits will be saved as versions.',
        )
      ) {
        for (const e of photos) {
          if (e.id === item.id) continue;
          const { develop, adjust, filter } = item.edits;
          const synced: Entry = {
            ...e,
            modified: Date.now(),
            edits: { ...e.edits, develop, adjust, filter },
            versions: [...e.versions, { name: 'Before sync', state: e.edits }],
          };
          await storage(synced, false);
          set((prev) => prev.map((row) => (row.id === e.id ? synced : row)));
        }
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
        if (/^[0-5]$/.test(key)) update({ rating: +key });
        else if (/^[6-9]$/.test(key))
          update({ label: item.label === labels[+key - 5] ? 'None' : labels[+key - 5] });
        else if (['p', 'u', 'x'].includes(key))
          update({ flag: key === 'p' ? 'Pick' : key === 'x' ? 'Reject' : 'None' });
        else if (key === 'arrowleft' || key === 'arrowright') {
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
          onChange={(e) => void add(Array.from(e.target.files ?? []))}
        />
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
                <select aria-label="Exposure spacing" value={ev} onChange={(e) => step(+e.target.value)}>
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
              </>
            )}
            <button className="btn-secondary" disabled={busy} onClick={() => void run('zip')}>
              Export ZIP
            </button>
            <select aria-label="Paper" value={paper} onChange={(e) => sheet(e.target.value)}>
              <option value="a4">A4</option>
              <option value="letter">Letter</option>
            </select>
            <select aria-label="Layout" value={layout} onChange={(e) => grid(+e.target.value)}>
              {[1, 2, 3, 4].map((n) => (
                <option value={n} key={n}>
                  {n === 1 ? 'Single print' : n + ' columns'}
                </option>
              ))}
            </select>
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
                <span>{e.file.name}</span>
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
            <img
              className={slide ? 'show-slide' : ''}
              onClick={() => play(false)}
              src={url || item.thumb}
              onError={(e) => {
                if (e.currentTarget.src !== item.thumb) e.currentTarget.src = item.thumb;
              }}
              alt={item.file.name}
            />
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
                    aria-label="People"
                    placeholder="Names"
                    defaultValue={item.people ?? ''}
                    onBlur={(e) => update({ people: e.target.value })}
                  />
                  <small>
                    Compare faces in this photo with visible photos on this device. Replaces your
                    selection. Face data stays in memory.
                  </small>
                  <button className="btn-secondary" disabled={busy} onClick={() => void run('faces')}>
                    Find similar faces
                  </button>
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
                  <summary>Backup & migrate</summary>
                  <small>Export or restore all library photos, edits, ratings and tags locally.</small>
                  <button
                    className="btn-secondary"
                    disabled={busy || !items.length}
                    onClick={() => void run('backup')}
                  >
                    Backup library
                  </button>
                  <button
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => restoreRef.current?.click()}
                  >
                    Restore backup
                  </button>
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
                        const { imported, skipped, invalid } = await readLibraryBackup(
                          file,
                          existingIds,
                        );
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
                    disabled={busy}
                    onClick={() => void run('migrate')}
                  >
                    Import legacy LightCraft
                  </button>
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
                      file: new File([item.file], 'Copy of ' + item.file.name, { type: item.file.type }),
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
