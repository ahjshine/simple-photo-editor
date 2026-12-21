import { distance, type Position } from './location';

export type CityEntry = {
  name: string;
  country: string;
  lat: number;
  lon: number;
};

export type GeocodeResult = {
  name: string;
  country: string;
  distanceKm: number;
  source: 'builtin' | 'geonames';
};

/**
 * Compact built-in offline world gazetteer (~100 major cities across all inhabited continents).
 * Keeps zero network requests and strict `default-src 'none'` CSP.
 * Users can optionally import a full local GeoNames `cities*.txt` TSV file via `parseGeoNamesTsv`.
 */
export const BUILTIN_CITIES: CityEntry[] = [
  // North America
  { name: 'New York', country: 'US', lat: 40.7128, lon: -74.006 },
  { name: 'Los Angeles', country: 'US', lat: 34.0522, lon: -118.2437 },
  { name: 'Chicago', country: 'US', lat: 41.8781, lon: -87.6298 },
  { name: 'San Francisco', country: 'US', lat: 37.7749, lon: -122.4194 },
  { name: 'Seattle', country: 'US', lat: 47.6062, lon: -122.3321 },
  { name: 'Miami', country: 'US', lat: 25.7617, lon: -80.1918 },
  { name: 'Boston', country: 'US', lat: 42.3601, lon: -71.0589 },
  { name: 'Denver', country: 'US', lat: 39.7392, lon: -104.9903 },
  { name: 'Austin', country: 'US', lat: 30.2672, lon: -97.7431 },
  { name: 'Washington', country: 'US', lat: 38.9072, lon: -77.0369 },
  { name: 'Honolulu', country: 'US', lat: 21.3069, lon: -157.8583 },
  { name: 'Anchorage', country: 'US', lat: 61.2181, lon: -149.9003 },
  { name: 'Toronto', country: 'CA', lat: 43.6532, lon: -79.3832 },
  { name: 'Vancouver', country: 'CA', lat: 49.2827, lon: -123.1207 },
  { name: 'Montreal', country: 'CA', lat: 45.5017, lon: -73.5673 },
  { name: 'Calgary', country: 'CA', lat: 51.0447, lon: -114.0719 },
  { name: 'Mexico City', country: 'MX', lat: 19.4326, lon: -99.1332 },
  { name: 'Guadalajara', country: 'MX', lat: 20.6597, lon: -103.3496 },
  { name: 'Havana', country: 'CU', lat: 23.1136, lon: -82.3666 },
  { name: 'Panama City', country: 'PA', lat: 8.9824, lon: -79.5199 },
  // South America
  { name: 'Bogota', country: 'CO', lat: 4.711, lon: -74.0721 },
  { name: 'Lima', country: 'PE', lat: -12.0464, lon: -77.0428 },
  { name: 'Quito', country: 'EC', lat: -0.1807, lon: -78.4678 },
  { name: 'Santiago', country: 'CL', lat: -33.4489, lon: -70.6693 },
  { name: 'Buenos Aires', country: 'AR', lat: -34.6037, lon: -58.3816 },
  { name: 'Montevideo', country: 'UY', lat: -34.9011, lon: -56.1645 },
  { name: 'Sao Paulo', country: 'BR', lat: -23.5505, lon: -46.6333 },
  { name: 'Rio de Janeiro', country: 'BR', lat: -22.9068, lon: -43.1729 },
  { name: 'Manaus', country: 'BR', lat: -3.119, lon: -60.0217 },
  { name: 'Caracas', country: 'VE', lat: 10.4806, lon: -66.9036 },
  // Europe
  { name: 'London', country: 'GB', lat: 51.5074, lon: -0.1278 },
  { name: 'Edinburgh', country: 'GB', lat: 55.9533, lon: -3.1883 },
  { name: 'Dublin', country: 'IE', lat: 53.3498, lon: -6.2603 },
  { name: 'Paris', country: 'FR', lat: 48.8566, lon: 2.3522 },
  { name: 'Lyon', country: 'FR', lat: 45.764, lon: 4.8357 },
  { name: 'Marseille', country: 'FR', lat: 43.2965, lon: 5.3698 },
  { name: 'Madrid', country: 'ES', lat: 40.4168, lon: -3.7038 },
  { name: 'Barcelona', country: 'ES', lat: 41.3874, lon: 2.1686 },
  { name: 'Lisbon', country: 'PT', lat: 38.7223, lon: -9.1393 },
  { name: 'Amsterdam', country: 'NL', lat: 52.3676, lon: 4.9041 },
  { name: 'Brussels', country: 'BE', lat: 50.8503, lon: 4.3517 },
  { name: 'Berlin', country: 'DE', lat: 52.52, lon: 13.405 },
  { name: 'Munich', country: 'DE', lat: 48.1351, lon: 11.582 },
  { name: 'Hamburg', country: 'DE', lat: 53.5511, lon: 9.9937 },
  { name: 'Zurich', country: 'CH', lat: 47.3769, lon: 8.5417 },
  { name: 'Vienna', country: 'AT', lat: 48.2082, lon: 16.3738 },
  { name: 'Prague', country: 'CZ', lat: 50.0755, lon: 14.4378 },
  { name: 'Warsaw', country: 'PL', lat: 52.2297, lon: 21.0122 },
  { name: 'Budapest', country: 'HU', lat: 47.4979, lon: 19.0402 },
  { name: 'Rome', country: 'IT', lat: 41.9028, lon: 12.4964 },
  { name: 'Milan', country: 'IT', lat: 45.4642, lon: 9.19 },
  { name: 'Venice', country: 'IT', lat: 45.4408, lon: 12.3155 },
  { name: 'Athens', country: 'GR', lat: 37.9838, lon: 23.7275 },
  { name: 'Istanbul', country: 'TR', lat: 41.0082, lon: 28.9784 },
  { name: 'Stockholm', country: 'SE', lat: 59.3293, lon: 18.0686 },
  { name: 'Oslo', country: 'NO', lat: 59.9139, lon: 10.7522 },
  { name: 'Copenhagen', country: 'DK', lat: 55.6761, lon: 12.5683 },
  { name: 'Helsinki', country: 'FI', lat: 60.1699, lon: 24.9384 },
  { name: 'Reykjavik', country: 'IS', lat: 64.1466, lon: -21.9426 },
  { name: 'Moscow', country: 'RU', lat: 55.7558, lon: 37.6173 },
  { name: 'Kyiv', country: 'UA', lat: 50.4501, lon: 30.5234 },
  // Africa & Middle East
  { name: 'Cairo', country: 'EG', lat: 30.0444, lon: 31.2357 },
  { name: 'Casablanca', country: 'MA', lat: 33.5731, lon: -7.5898 },
  { name: 'Algiers', country: 'DZ', lat: 36.7538, lon: 3.0588 },
  { name: 'Lagos', country: 'NG', lat: 6.5244, lon: 3.3792 },
  { name: 'Accra', country: 'GH', lat: 5.6037, lon: -0.187 },
  { name: 'Nairobi', country: 'KE', lat: -1.2921, lon: 36.8219 },
  { name: 'Addis Ababa', country: 'ET', lat: 9.032, lon: 38.7469 },
  { name: 'Cape Town', country: 'ZA', lat: -33.9249, lon: 18.4241 },
  { name: 'Johannesburg', country: 'ZA', lat: -26.2041, lon: 28.0473 },
  { name: 'Dubai', country: 'AE', lat: 25.2048, lon: 55.2708 },
  { name: 'Riyadh', country: 'SA', lat: 24.7136, lon: 46.6753 },
  { name: 'Tel Aviv', country: 'IL', lat: 32.0853, lon: 34.7818 },
  { name: 'Doha', country: 'QA', lat: 25.2854, lon: 51.531 },
  // Asia
  { name: 'Delhi', country: 'IN', lat: 28.6139, lon: 77.209 },
  { name: 'Mumbai', country: 'IN', lat: 19.076, lon: 72.8777 },
  { name: 'Bengaluru', country: 'IN', lat: 12.9716, lon: 77.5946 },
  { name: 'Kolkata', country: 'IN', lat: 22.5726, lon: 88.3639 },
  { name: 'Chennai', country: 'IN', lat: 13.0827, lon: 80.2707 },
  { name: 'Hyderabad', country: 'IN', lat: 17.385, lon: 78.4867 },
  { name: 'Karachi', country: 'PK', lat: 24.8607, lon: 67.0011 },
  { name: 'Dhaka', country: 'BD', lat: 23.8103, lon: 90.4125 },
  { name: 'Kathmandu', country: 'NP', lat: 27.7172, lon: 85.324 },
  { name: 'Colombo', country: 'LK', lat: 6.9271, lon: 79.8612 },
  { name: 'Bangkok', country: 'TH', lat: 13.7563, lon: 100.5018 },
  { name: 'Singapore', country: 'SG', lat: 1.3521, lon: 103.8198 },
  { name: 'Kuala Lumpur', country: 'MY', lat: 3.139, lon: 101.6869 },
  { name: 'Jakarta', country: 'ID', lat: -6.2088, lon: 106.8456 },
  { name: 'Bali', country: 'ID', lat: -8.3405, lon: 115.092 },
  { name: 'Manila', country: 'PH', lat: 14.5995, lon: 120.9842 },
  { name: 'Ho Chi Minh City', country: 'VN', lat: 10.8231, lon: 106.6297 },
  { name: 'Hong Kong', country: 'HK', lat: 22.3193, lon: 114.1694 },
  { name: 'Taipei', country: 'TW', lat: 25.033, lon: 121.5654 },
  { name: 'Shanghai', country: 'CN', lat: 31.2304, lon: 121.4737 },
  { name: 'Beijing', country: 'CN', lat: 39.9042, lon: 116.4074 },
  { name: 'Shenzhen', country: 'CN', lat: 22.5431, lon: 114.0579 },
  { name: 'Seoul', country: 'KR', lat: 37.5665, lon: 126.978 },
  { name: 'Tokyo', country: 'JP', lat: 35.6762, lon: 139.6503 },
  { name: 'Osaka', country: 'JP', lat: 34.6937, lon: 135.5023 },
  { name: 'Kyoto', country: 'JP', lat: 35.0116, lon: 135.7681 },
  { name: 'Sapporo', country: 'JP', lat: 43.0618, lon: 141.3545 },
  { name: 'Almaty', country: 'KZ', lat: 43.222, lon: 76.8512 },
  // Oceania
  { name: 'Sydney', country: 'AU', lat: -33.8688, lon: 151.2093 },
  { name: 'Melbourne', country: 'AU', lat: -37.8136, lon: 144.9631 },
  { name: 'Brisbane', country: 'AU', lat: -27.4698, lon: 153.0251 },
  { name: 'Perth', country: 'AU', lat: -31.9505, lon: 115.8605 },
  { name: 'Auckland', country: 'NZ', lat: -36.8485, lon: 174.7633 },
  { name: 'Queenstown', country: 'NZ', lat: -45.0312, lon: 168.6626 },
  { name: 'Suva', country: 'FJ', lat: -18.1416, lon: 178.4419 },
];

const MAX_GEONAMES_BYTES = 50 * 1024 * 1024;
const MAX_GEONAMES_ROWS = 250_000;

/**
 * Parses a local GeoNames tab-delimited gazetteer file (`cities500.txt`, `cities5000.txt`, etc.).
 * Standard GeoNames column indices: 1=name, 4=lat, 5=lon, 8=country code.
 */
export function parseGeoNamesTsv(text: string): CityEntry[] {
  if (typeof text !== 'string') return [];
  if (text.length > MAX_GEONAMES_BYTES) {
    throw Error('GeoNames file exceeds 50 MB limit.');
  }
  const out: CityEntry[] = [];
  let start = 0;
  while (start < text.length && out.length < MAX_GEONAMES_ROWS) {
    const nl = text.indexOf('\n', start);
    const end = nl === -1 ? text.length : nl;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    if (cols.length < 9) continue;
    const name = cols[1].trim().slice(0, 120);
    const lat = Number(cols[4]);
    const lon = Number(cols[5]);
    const country = cols[8].trim().slice(0, 10);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    out.push({ name, country, lat, lon });
  }
  return out;
}

/**
 * Finds the nearest offline city to `pos`, preferring `customEntries` (e.g. imported GeoNames)
 * when non-empty.
 */
export function reverseGeocode(pos: Position, customEntries?: CityEntry[]): GeocodeResult | null {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon)) return null;
  if (Math.abs(pos.lat) > 90 || Math.abs(pos.lon) > 180) return null;
  const usingCustom = Boolean(customEntries && customEntries.length > 0);
  const list = usingCustom ? customEntries! : BUILTIN_CITIES;
  let best: CityEntry | null = null;
  let bestDist = Infinity;
  for (const c of list) {
    const d = distance(pos, { lat: c.lat, lon: c.lon });
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (!best) return null;
  return {
    name: best.name,
    country: best.country,
    distanceKm: Number(bestDist.toFixed(1)),
    source: usingCustom ? 'geonames' : 'builtin',
  };
}
