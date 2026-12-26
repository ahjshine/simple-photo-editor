import { labels } from '../../engine/catalog';
import type { Entry } from './storage';

const LABEL_COLORS = ['', '#ce4141', '#d8a109', '#138755', '#2563eb', '#8044ad'];

export function LibraryGrid({
  filtered,
  item,
  itemsCount,
  marked,
  stackCounts,
  busy,
  onMark,
  onSelect,
  onOpen,
}: {
  filtered: Entry[];
  item: Entry | undefined;
  itemsCount: number;
  marked: string[];
  stackCounts: Map<string, number>;
  busy: boolean;
  onMark: (next: string[]) => void;
  onSelect: (id: string) => void;
  onOpen: (entry: Entry) => void;
}) {
  return (
    <div className="photos">
      {filtered.map((e) => (
        <div className="photo-cell" key={e.id}>
          <input
            type="checkbox"
            aria-label={'Select ' + e.file.name}
            checked={marked.includes(e.id)}
            onChange={(ev) =>
              onMark(ev.target.checked ? [...marked, e.id] : marked.filter((id) => id !== e.id))
            }
          />
          <button
            aria-pressed={e === item}
            onClick={() => onSelect(e.id)}
            disabled={busy}
            onDoubleClick={() => onOpen(e)}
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
                  style={{ background: LABEL_COLORS[labels.indexOf(e.label)] }}
                />
              )}
              {'★'.repeat(e.rating)} {e.flag === 'None' ? '' : e.flag}
            </small>
          </button>
        </div>
      ))}
      {!item && (
        <p>
          {itemsCount
            ? 'No matches.'
            : 'Import photos or save the current photo to this browser. Keep your originals.'}
        </p>
      )}
    </div>
  );
}
