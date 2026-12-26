import { useEffect, useState } from 'react';
import { labels, searchPhotos, sortPhotos } from '../../engine/catalog';
import { renderEntry } from '../../engine/collection';
import { distance, type Position } from '../../engine/location';
import { createDefaultEditState } from '../../types/editor';
import type { Entry } from './storage';

export function useLibraryPreviewUrl(item: Entry | undefined, slide: boolean): string {
  const [urlState, setUrlState] = useState<{ key: string; url: string }>({ key: '', url: '' });
  const itemKey = item ? `${item.id}:${slide}` : '';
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
    ) {
      void renderEntry(item, slide ? 1280 : 360)
        .then((c) => {
          if (alive) setUrlState({ key, url: c.toDataURL() });
        })
        .catch(() => {
          if (alive) setUrlState({ key, url: item.thumb });
        });
    }
    return () => {
      alive = false;
      URL.revokeObjectURL(u);
    };
  }, [item, slide]);
  return item && urlState.key === itemKey ? urlState.url : (item?.thumb ?? '');
}

export function filterAndSortLibrary(
  items: Entry[],
  opts: {
    trash: boolean;
    near?: Position;
    rank: number;
    album: string;
    smartView: string;
    query: string;
    sort: string;
  },
): { filtered: Entry[]; stackCounts: Map<string, number> } {
  const matchesQuery = searchPhotos(opts.query);
  const defaultStateJson = JSON.stringify(createDefaultEditState());
  const filtered = items
    .filter((e) => {
      if (!!e.deleted !== opts.trash) return false;
      if (opts.near && !(e.point && distance(e.point, opts.near) <= 25)) return false;
      if (e.rating < opts.rank) return false;
      if (opts.album && !(e.album === opts.album || e.album.startsWith(opts.album + '/')))
        return false;
      if (!opts.trash && opts.smartView !== 'all') {
        if (opts.smartView === 'picks' && e.flag !== 'Pick') return false;
        if (opts.smartView === 'rejected' && e.flag !== 'Reject') return false;
        if (opts.smartView === 'unrated' && e.rating !== 0) return false;
        if (opts.smartView === 'five' && e.rating !== 5) return false;
        if (opts.smartView === 'edited' && JSON.stringify(e.edits) === defaultStateJson)
          return false;
        if (opts.smartView === 'gps' && !e.point) return false;
      }
      return matchesQuery(e);
    })
    .sort(sortPhotos(opts.sort));

  const stackCounts = new Map<string, number>();
  for (const e of filtered) {
    if (e.stackId) stackCounts.set(e.stackId, (stackCounts.get(e.stackId) ?? 0) + 1);
  }
  return { filtered, stackCounts };
}

export function handleLibraryShortcut(
  e: React.KeyboardEvent<HTMLDialogElement>,
  ctx: {
    item: Entry | undefined;
    filtered: Entry[];
    trash: boolean;
    busy: boolean;
    comparing: boolean;
    slide: boolean;
    autoAdvance: boolean;
    update: (patch: Partial<Entry>) => void;
    select: (id: string) => void;
  },
) {
  if (
    !ctx.item ||
    ctx.trash ||
    ctx.busy ||
    ctx.comparing ||
    ctx.slide ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    (e.target as Element).matches('input,select,textarea')
  ) {
    return;
  }
  const key = e.key.toLowerCase();
  const advanceNext = () => {
    if (!ctx.autoAdvance || ctx.filtered.length < 2) return;
    const idx = ctx.filtered.indexOf(ctx.item!);
    if (idx >= 0 && idx < ctx.filtered.length - 1) ctx.select(ctx.filtered[idx + 1].id);
  };
  if (/^[0-5]$/.test(key)) {
    ctx.update({ rating: +key });
    advanceNext();
  } else if (/^[6-9]$/.test(key)) {
    ctx.update({ label: ctx.item.label === labels[+key - 5] ? 'None' : labels[+key - 5] });
  } else if (['p', 'u', 'x'].includes(key)) {
    ctx.update({ flag: key === 'p' ? 'Pick' : key === 'x' ? 'Reject' : 'None' });
    if (key === 'p' || key === 'x') advanceNext();
  } else if (key === 'arrowleft' || key === 'arrowright') {
    e.preventDefault();
    ctx.select(
      ctx.filtered[
        (ctx.filtered.indexOf(ctx.item) + (key === 'arrowleft' ? -1 : 1) + ctx.filtered.length) %
          ctx.filtered.length
      ].id,
    );
  }
}
