export type Position = { lat: number; lon: number };
export function position(lat: string, lon: string): Position {
  if (
    ![lat, lon].every((x) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(x.trim())) ||
    Math.abs(+lat) > 90 ||
    Math.abs(+lon) > 180
  )
    throw Error('Latitude must be −90 to 90 and longitude −180 to 180.');
  return { lat: +lat, lon: +lon };
}
export function distance(a: Position, b: Position) {
  const r = Math.PI / 180;
  const s =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
export async function readGps(file: File) {
  const { gps } = await import('exifr');
  const point = await gps(file);
  if (!point) throw Error('No GPS coordinates in this file.');
  return position(String(point.latitude), String(point.longitude));
}
