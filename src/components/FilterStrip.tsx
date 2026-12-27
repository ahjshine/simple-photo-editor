import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Search,
  Heart,
  ArrowDownWideNarrow,
  Info,
  ChevronDown,
} from 'lucide-react';
import { ALL_TIER1_PRESETS as looks, formatPresetValues, getPresetById } from '../data/presets';
import { useEditorStore } from '../store/useEditorStore';
import { useShallow } from 'zustand/react/shallow';
import { renderFilterThumbnail } from '../engine/renderer';
import { drawOrientedFrame, getCroppedSize, getRotatedSize } from '../engine/geometry';
import { DEFAULT_ADJUST, type Preset } from '../types/editor';

const moods = ['all', 'film', 'warm', 'cool', 'vivid', 'moody', 'cinematic'] as const;
const cache = new WeakMap<HTMLCanvasElement, Map<string, string>>();
function PreviewImage({ source, id }: { source: HTMLCanvasElement; id: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current!;
    const urls = cache.get(source) ?? new Map<string, string>();
    cache.set(source, urls);
    image.removeAttribute('src');
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        if (!urls.has(id)) urls.set(id, renderFilterThumbnail(source, id, DEFAULT_ADJUST));
        image.src = urls.get(id)!;
        observer.disconnect();
      },
      { rootMargin: '180px' },
    );
    observer.observe(image);
    return () => observer.disconnect();
  }, [source, id]);
  return <img ref={ref} alt="" />;
}

const Preview = memo(PreviewImage);
export function FilterStrip() {
  const duplicates = useMemo(
    () =>
      new Set(
        looks.filter((p, i) => looks.findIndex((q) => q.name === p.name) < i).map((p) => p.id),
      ),
    [],
  );

  const {
    previewSource: original,
    developed,
    editState,
    setFilter,
    filterCategory: category,
    setFilterCategory,
    filterSort: sort,
    setFilterSort,
    filterQuery: query,
    setFilterQuery,
  } = useEditorStore(
    useShallow((s) => ({
      previewSource: s.previewSource,
      developed: s.developed,
      editState: s.editState,
      setFilter: s.setFilter,
      filterCategory: s.filterCategory,
      setFilterCategory: s.setFilterCategory,
      filterSort: s.filterSort,
      setFilterSort: s.setFilterSort,
      filterQuery: s.filterQuery,
      setFilterQuery: s.setFilterQuery,
    })),
  );
  const source = developed ?? original;
  const { crop, rotation, straighten, flip } = editState;
  const { x: flipX, y: flipY } = flip;
  const cropX = crop?.x;
  const cropY = crop?.y;
  const cropW = crop?.width;
  const cropH = crop?.height;
  const previewSource = useMemo(() => {
    if (!source) return null;
    const activeCrop =
      cropX === undefined || cropY === undefined || cropW === undefined || cropH === undefined
        ? null
        : { x: cropX, y: cropY, width: cropW, height: cropH };
    const rotated = getRotatedSize(source.width, source.height, rotation);
    const size = getCroppedSize(rotated.width, rotated.height, activeCrop);
    const scale = Math.min(1, 480 / Math.max(size.width, size.height));
    const frame = document.createElement('canvas');
    frame.width = Math.max(1, Math.round(size.width * scale));
    frame.height = Math.max(1, Math.round(size.height * scale));
    drawOrientedFrame(
      frame.getContext('2d')!,
      source,
      rotation,
      straighten,
      { x: flipX, y: flipY },
      activeCrop,
      frame.width,
      frame.height,
    );
    return frame;
  }, [source, rotation, straighten, flipX, flipY, cropX, cropY, cropW, cropH]);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('luma-favorites') || '[]');
    } catch {
      return [];
    }
  });
  const [saved, showSaved] = useState(false);
  const active = getPresetById(editState.filter?.id);
  const grid = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState([false, false]);
  function updatePages() {
    const el = grid.current;
    if (el) setPages([el.scrollLeft > 1, el.scrollLeft + el.clientWidth < el.scrollWidth - 1]);
  }
  useEffect(() => {
    const observer = new ResizeObserver(updatePages);
    if (grid.current) observer.observe(grid.current);
    updatePages();
    return () => observer.disconnect();
  }, [category, sort, query, saved, favorites]);
  const list = useMemo(() => {
    const results = looks.filter(
      (p) =>
        (!saved || favorites.includes(p.id)) &&
        (category === 'all' || p.category === category) &&
        p.name.toLowerCase().includes(query.trim().toLowerCase()),
    );
    if (sort === 'az') results.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'views') results.sort((a, b) => b.views - a.views);
    return results;
  }, [category, sort, query, saved, favorites]);
  useEffect(() => {
    grid.current?.scrollTo(0, 0);
  }, [category, query, sort, saved, previewSource]);
  function favorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem('luma-favorites', JSON.stringify(next));
    } catch {
      /* private mode */
    }
  }
  if (!previewSource) return null;
  function tile(p: Preset | null) {
    const id = p?.id ?? '';
    const name = p?.name ?? 'Original';
    const selected = (active?.id ?? '') === id;
    const liked = favorites.includes(id);
    return (
      <div key={id} className="look">
        <button
          className="pick"
          title={p ? name + ' · ' + p.date + (p.runnable ? '' : ' · Interpretation') : name}
          aria-pressed={selected}
          onClick={() => {
            setFilter(id || null, name);
            useEditorStore.getState().setMobileSheetOpen(!!id);
          }}
        >
          <div className="thumb">
            <Preview source={previewSource!} id={id} />
            {selected && <Check size={14} strokeWidth={3} />}
          </div>
          <span>
            {name}
            {p && duplicates.has(id) && ' ’' + p.date.slice(2, 4)}
          </span>
        </button>
        {p && (
          <button
            className="like"
            title={liked ? 'Remove favorite' : 'Add favorite'}
            aria-label={'Favorite ' + name}
            aria-pressed={liked}
            onClick={() => favorite(id)}
          >
            <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    );
  }
  return (
    <section className="filter-strip" aria-label="Filters">
      <div className="find">
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label="Search filters"
            placeholder={'Search ' + looks.length + ' filters'}
            value={query}
            onChange={(e) => setFilterQuery(e.target.value)}
          />
        </label>
        <button
          className="tb-btn"
          aria-label="Favorites"
          title="Favorites"
          aria-pressed={saved}
          onClick={() => showSaved(!saved)}
        >
          <Heart fill={saved ? 'currentColor' : 'none'} />
        </button>
        <label title="Sort filters" className="order">
          <ArrowDownWideNarrow size={17} />
          <select
            aria-label="Sort filters"
            value={sort}
            onChange={(e) => setFilterSort(e.target.value as typeof sort)}
          >
            <option value="new">Newest</option>
            <option value="az">A–Z</option>
            <option value="views">Most viewed</option>
          </select>
        </label>
        <div className="moods">
          {moods.slice(0, 4).map((m) => (
            <button key={m} aria-pressed={category === m} onClick={() => setFilterCategory(m)}>
              {m}
            </button>
          ))}
          <label className="order" data-on={moods.slice(4).includes(category)}>
            {category === 'all' ? 'Mood' : category}
            <ChevronDown size={12} />
            <select
              value={category}
              aria-label="All filter moods"
              onChange={(e) => setFilterCategory(e.target.value as typeof category)}
            >
              {moods.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          className="tb-btn page"
          aria-label="Previous filters"
          title="Previous filters"
          disabled={!pages[0]}
          onClick={() =>
            grid.current?.scrollBy({ left: -grid.current.clientWidth * 0.8, behavior: 'smooth' })
          }
        >
          <ChevronLeft />
        </button>
        <button
          className="tb-btn page"
          aria-label="Next filters"
          title="Next filters"
          disabled={!pages[1]}
          onClick={() =>
            grid.current?.scrollBy({ left: grid.current.clientWidth * 0.8, behavior: 'smooth' })
          }
        >
          <ChevronRight />
        </button>
      </div>
      <div className="looks" ref={grid} onScroll={updatePages} aria-label="Filter previews">
        {tile(null)}
        {list.map(tile)}
        {!list.length && (
          <div className="no-looks">
            {saved && !favorites.length
              ? 'Tap the heart on a filter to save it here.'
              : 'No matching filters.'}
            <button
              className="btn-ghost"
              onClick={() => {
                setFilterQuery('');
                showSaved(false);
                setFilterCategory('all');
              }}
            >
              Show all filters
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
export function FilterDetails() {
  const active = useEditorStore((s) => getPresetById(s.editState.filter?.id));
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  const details = Boolean(active && detailsFor === active.id);
  const showDetails = (next: boolean) => setDetailsFor(next && active ? active.id : null);
  return (
    <>
      {active && (
        <div className="current">
          <button onClick={() => showDetails(!details)} aria-expanded={details}>
            <strong>{active.name}</strong>
            {!active.runnable && <small>Interpretation</small>}
            <Info size={15} />
          </button>
          {details && (
            <div className="details">
              <p>
                {active.runnable
                  ? 'Captured settings · Lightroom approximation'
                  : 'Custom interpretation · source lists panels only'}
              </p>
              {formatPresetValues(active)
                .map((v) => v.label + ' ' + v.value)
                .join(' · ')}
              {active.hsl && <p>{active.rawSettings}</p>}
              {active.notes.map((n) => (
                <p key={n}>{n}</p>
              ))}
              <p>
                <a
                  className="inline-link"
                  href={active.reelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  @ayitsphotography ↗
                </a>
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
