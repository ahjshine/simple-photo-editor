export type Info = {
  iso?: number;
  camera?: string;
  lens?: string;
  captured?: string;
  added?: number;
  modified?: number;
  label?: string;
};
type Photo = Info & {
  file: File;
  rating: number;
  flag: string;
  album: string;
  tags: string;
  people?: string;
  id: string;
};
export const labels = ['None', 'Red', 'Yellow', 'Green', 'Blue', 'Purple'];
export async function metadata(file: File): Promise<Info> {
  const added = Date.now();
  try {
    const { parse } = await import('exifr');
    const data = await parse(file, {
      pick: ['Make', 'Model', 'LensModel', 'ISO', 'DateTimeOriginal'],
      reviveValues: false,
      gps: false,
    });
    return {
      added,
      iso: Number(data?.ISO) || undefined,
      camera: [data?.Make, data?.Model].filter(Boolean).join(' '),
      lens: String(data?.LensModel ?? ''),
      captured: String(data?.DateTimeOriginal ?? '').replace(
        /^(\d{4}):(\d{2}):(\d{2})/,
        '$1-$2-$3',
      ),
    };
  } catch {
    return { added };
  }
}
function numeric(x: number | undefined, value: string) {
  const match = value.match(/^(>=|<=|>|<|=)?(\d+(?:\.\d+)?)$/);
  if (!match || x === undefined) return false;
  const n = +match[2];
  switch (match[1]) {
    case '>=':
      return x >= n;
    case '<=':
      return x <= n;
    case '>':
      return x > n;
    case '<':
      return x < n;
    default:
      return x === n;
  }
}
export function searchPhotos(query: string) {
  const terms = (query.toLowerCase().match(/(?:[^"\s]+|"[^"]*")+/g) ?? []).map((t) =>
    t.replaceAll('"', ''),
  );
  return (e: Photo) => {
    if (!terms.length) return true;
    const fields: Record<string, string> = {
      name: e.file.name,
      keyword: e.tags,
      album: e.album,
      flag: e.flag,
      person: e.people ?? '',
      camera: e.camera ?? '',
      lens: e.lens ?? '',
      label: e.label ?? 'None',
      date: e.captured || new Date(e.file.lastModified).toISOString().slice(0, 10),
    };
    return terms.every((term) => {
      const split = term.indexOf(':'),
        key = term.slice(0, split),
        value = term.slice(split + 1);
      if (split > 0) {
        if (key === 'rating' || key === 'iso') return numeric(e[key], value);
        if (Object.hasOwn(fields, key)) return !!value && fields[key].toLowerCase().includes(value);
      }
      return Object.values(fields).some((s) => s.toLowerCase().includes(term));
    });
  };
}
export function sortPhotos(sort: string) {
  return (a: Photo, b: Photo) => {
    switch (sort) {
      case 'Rating':
        return b.rating - a.rating;
      case 'Date':
        return (b.captured || new Date(b.file.lastModified).toISOString()).localeCompare(
          a.captured || new Date(a.file.lastModified).toISOString(),
        );
      case 'Recently added':
        return (b.added ?? 0) - (a.added ?? 0);
      case 'Last edited':
        return (b.modified ?? b.added ?? 0) - (a.modified ?? a.added ?? 0);
      case 'Size':
        return b.file.size - a.file.size;
      case 'Shuffle':
        return a.id.localeCompare(b.id);
      default:
        return a.file.name.localeCompare(b.file.name);
    }
  };
}
