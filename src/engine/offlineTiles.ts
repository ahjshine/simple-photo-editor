export type TileCoord = { z: number; x: number; y: number };

const TILE_PATH_RE = /(?:^|\/)(\d{1,2})\/(\d{1,7})\/(\d{1,7})\.(png|jpe?g|webp)$/i;
const MAX_TILE_ENTRIES = 5000;
const MAX_TILE_BYTES = 256 * 1024 * 1024;

export function latLonToTile(lat: number, lon: number, zoom: number): TileCoord {
  const z = Math.max(0, Math.min(18, Math.floor(zoom)));
  const n = 2 ** z;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const x = Math.floor((((((lon + 180) / 360) % 1) + 1) % 1) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { z, x: Math.max(0, Math.min(n - 1, x)), y: Math.max(0, Math.min(n - 1, y)) };
}

export function tileToLatLon(z: number, x: number, y: number): { lat: number; lon: number } {
  const n = 2 ** Math.max(0, Math.min(18, Math.floor(z)));
  const lon = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  return { lat: (latRad * 180) / Math.PI, lon };
}

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) <= 0x1f) return true;
  }
  return false;
}

export function parseTileArchivePath(path: string): TileCoord | null {
  const norm = path.replace(/\\/g, '/').trim();
  if (!norm || norm.includes('..') || norm.startsWith('/') || hasControlChar(norm)) return null;
  const m = norm.match(TILE_PATH_RE);
  if (!m) return null;
  const z = Number(m[1]);
  const x = Number(m[2]);
  const y = Number(m[3]);
  const n = 2 ** z;
  if (!Number.isInteger(z) || z < 0 || z > 18 || x < 0 || y < 0 || x >= n || y >= n) return null;
  return { z, x, y };
}

export type OfflineTileArchive = {
  tiles: Map<string, Uint8Array>;
  mimes: Map<string, string>;
  minZoom: number;
  maxZoom: number;
  count: number;
  rejected: number;
};

export function tileKey(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}`;
}

export async function loadTileArchiveFromZip(file: File | Uint8Array): Promise<OfflineTileArchive> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_TILE_BYTES) {
    throw Error('Tile archive must be non-empty and under 256 MB.');
  }
  const { unzipSync } = await import('fflate');
  const entries = unzipSync(bytes);
  const names = Object.keys(entries);
  if (names.length > MAX_TILE_ENTRIES) {
    throw Error(`Tile archive exceeds ${MAX_TILE_ENTRIES} entries.`);
  }
  const tiles = new Map<string, Uint8Array>();
  const mimes = new Map<string, string>();
  let totalBytes = 0;
  let minZoom = Infinity;
  let maxZoom = -Infinity;
  let rejected = 0;
  for (const name of names) {
    const coord = parseTileArchivePath(name);
    if (!coord) {
      rejected++;
      continue;
    }
    const data = entries[name];
    totalBytes += data.length;
    if (totalBytes > MAX_TILE_BYTES) {
      throw Error('Uncompressed tile archive exceeds 256 MB limit.');
    }
    const ext = name.split('.').pop()?.toLowerCase() ?? 'png';
    const mime = ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/jpeg';
    const k = tileKey(coord.z, coord.x, coord.y);
    tiles.set(k, data);
    mimes.set(k, mime);
    if (coord.z < minZoom) minZoom = coord.z;
    if (coord.z > maxZoom) maxZoom = coord.z;
  }
  if (!tiles.size) throw Error('No valid {z}/{x}/{y}.png tiles found in ZIP.');
  return { tiles, mimes, minZoom, maxZoom, count: tiles.size, rejected };
}
