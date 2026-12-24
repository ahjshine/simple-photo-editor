import type { RefObject } from 'react';
import { validateIccProfile } from '../../engine/colorOutput';
import type { PanoramaProjection } from '../../engine/collection';
import type { SyncGroupKey } from '../../engine/enhance';
import {
  PAPER_LABELS,
  type PrintFillMode,
  type PrintOrientation,
  type PrintStyle,
} from '../../engine/printLayout';
import { SYNC_GROUPS, type Entry } from './storage';

export type LibraryBatchBarProps = {
  trash: boolean;
  busy: boolean;
  filtered: Entry[];
  selectedEntries: Entry[];
  mark: (ids: string[]) => void;
  syncGroups: Set<SyncGroupKey>;
  setSyncGroups: React.Dispatch<React.SetStateAction<Set<SyncGroupKey>>>;
  ev: number;
  step: (v: number) => void;
  hdrAlign: boolean;
  setHdrAlign: (v: boolean) => void;
  hdrDeghost: boolean;
  setHdrDeghost: (v: boolean) => void;
  panoProj: PanoramaProjection;
  setPanoProj: (v: PanoramaProjection) => void;
  panoWarp: boolean;
  setPanoWarp: (v: boolean) => void;
  panoMultiRow: boolean;
  setPanoMultiRow: (v: boolean) => void;
  paper: string;
  sheet: (v: string) => void;
  layout: number;
  grid: (v: number) => void;
  printStyle: PrintStyle;
  setPrintStyle: (v: PrintStyle) => void;
  printOrient: PrintOrientation;
  setPrintOrient: (v: PrintOrientation) => void;
  printFill: PrintFillMode;
  setPrintFill: (v: PrintFillMode) => void;
  printTitle: string;
  setPrintTitle: (v: string) => void;
  printPages: boolean;
  setPrintPages: (v: boolean) => void;
  iccData: { bytes: Uint8Array; name: string } | null;
  setIccData: (v: { bytes: Uint8Array; name: string } | null) => void;
  iccRef: RefObject<HTMLInputElement | null>;
  notice: string;
  notify: (msg: string) => void;
  run: (action: string) => Promise<void>;
};

export function LibraryBatchBar(props: LibraryBatchBarProps) {
  const {
    trash,
    busy,
    filtered,
    selectedEntries,
    mark,
    syncGroups,
    setSyncGroups,
    ev,
    step,
    hdrAlign,
    setHdrAlign,
    hdrDeghost,
    setHdrDeghost,
    panoProj,
    setPanoProj,
    panoWarp,
    setPanoWarp,
    panoMultiRow,
    setPanoMultiRow,
    paper,
    sheet,
    layout,
    grid,
    printStyle,
    setPrintStyle,
    printOrient,
    setPrintOrient,
    printFill,
    setPrintFill,
    printTitle,
    setPrintTitle,
    printPages,
    setPrintPages,
    iccData,
    setIccData,
    iccRef,
    notice,
    notify,
    run,
  } = props;
  return (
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
  );
}
