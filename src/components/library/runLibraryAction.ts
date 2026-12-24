import type React from 'react';
import { exportLibraryBackup, scanLegacyLightCraftFiles } from '../../engine/backup';
import {
  batch,
  blend,
  contactSheet,
  hdr,
  panorama,
  renderEntry,
  type PanoramaProjection,
} from '../../engine/collection';
import { filterDevelopByGroups, type SyncGroupKey } from '../../engine/enhance';
import { faces, matches } from '../../engine/people';
import type {
  PaperKey,
  PrintFillMode,
  PrintOrientation,
  PrintStyle,
} from '../../engine/printLayout';
import { cloneEditState } from '../../types/editor';
import { storage, type Entry } from './storage';

export type LibraryActionContext = {
  action: string;
  photos: Entry[];
  items: Entry[];
  filtered: Entry[];
  item?: Entry;
  busy: boolean;
  paper: string;
  printOrient: PrintOrientation;
  printStyle: PrintStyle;
  layout: number;
  printFill: PrintFillMode;
  printTitle: string;
  printPages: boolean;
  iccData: { bytes: Uint8Array; name: string } | null;
  ev: number;
  hdrAlign: boolean;
  hdrDeghost: boolean;
  panoProj: PanoramaProjection;
  panoWarp: boolean;
  panoMultiRow: boolean;
  syncGroups: Set<SyncGroupKey>;
  wait: (busy: boolean) => void;
  notify: (msg: string) => void;
  add: (files: File[]) => Promise<void>;
  mark: (ids: string[]) => void;
  compare: (urls: string[]) => void;
  setItems: React.Dispatch<React.SetStateAction<Entry[]>>;
};

export async function runLibraryAction(ctx: LibraryActionContext): Promise<void> {
  const {
    action,
    photos,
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
  } = ctx;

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
    if (action === 'faces' && item) {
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
