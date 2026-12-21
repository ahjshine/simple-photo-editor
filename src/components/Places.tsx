import { type Position, position, readGps } from '../engine/location';
import { parseGeoNamesTsv, reverseGeocode, type CityEntry } from '../engine/geocode';
import { useRef, useState, useEffect } from 'react';

type MapPin = { id: string; name: string; point: Position };

// Simplified offline equirectangular continent outlines (viewBox 0 0 360 180)
// Keeps zero external network requests and satisfies strict default-src 'none' CSP.
const CONTINENT_PATHS = [
  'M22,26 L75,20 L118,22 L126,38 L108,58 L92,72 L78,78 L66,64 L52,58 L30,44 Z',
  'M82,82 L106,86 L124,106 L120,134 L106,158 L94,160 L88,136 L78,108 Z',
  'M138,16 L160,12 L166,24 L154,32 L138,26 Z',
  'M168,26 L208,22 L242,20 L292,24 L322,36 L312,56 L288,72 L262,82 L244,98 L224,84 L208,72 L188,68 L170,56 Z',
  'M172,72 L206,74 L222,94 L216,126 L200,148 L188,144 L178,116 L166,94 Z',
  'M272,116 L312,114 L322,136 L306,150 L276,144 Z',
];

function toSvg(p: Position) {
  return { x: p.lon + 180, y: 90 - p.lat };
}

export function Places({
  file,
  point,
  allPins = [],
  currentId,
  store,
  nearby,
  reset,
}: {
  file: File;
  point?: Position;
  allPins?: MapPin[];
  currentId?: string;
  store: (point?: Position) => void;
  nearby: () => void;
  reset: () => void;
}) {
  const [lat, x] = useState(String(point?.lat ?? ''));
  const [lon, y] = useState(String(point?.lon ?? ''));
  const [error, warn] = useState('');
  const [customCities, setCustomCities] = useState<CityEntry[]>();
  const [geoNote, setGeoNote] = useState('');
  const geoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    x(String(point?.lat ?? ''));
    y(String(point?.lon ?? ''));
  }, [point?.lat, point?.lon]);

  const place = point ? reverseGeocode(point, customCities) : null;

  function save(p?: Position) {
    x(String(p?.lat ?? ''));
    y(String(p?.lon ?? ''));
    store(p);
    warn('');
    reset();
  }

  function pickFromMap(e: React.MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const rawLon = ((e.clientX - box.left) / box.width) * 360 - 180;
    const rawLat = 90 - ((e.clientY - box.top) / box.height) * 180;
    const next = {
      lat: Math.max(-90, Math.min(90, Number(rawLat.toFixed(4)))),
      lon: Math.max(-180, Math.min(180, Number(rawLon.toFixed(4)))),
    };
    save(next);
  }

  const activeSvg = point ? toSvg(point) : null;

  return (
    <details className="catalog-options">
      <summary>
        Location {point ? '· ' + point.lat.toFixed(2) + ', ' + point.lon.toFixed(2) : ''}
      </summary>
      <small>Saved only in this library. Click the map to set coordinates.</small>
      <svg
        className="local-map"
        viewBox="0 0 360 180"
        role="img"
        aria-label="Offline coordinate map"
        onClick={pickFromMap}
      >
        <rect x="0" y="0" width="360" height="180" className="map-ocean" />
        <line x1="0" y1="90" x2="360" y2="90" className="map-grid" />
        <line x1="180" y1="0" x2="180" y2="180" className="map-grid" />
        {CONTINENT_PATHS.map((d, i) => (
          <path key={i} d={d} className="map-land" />
        ))}
        {allPins.map((pin) => {
          if (pin.id === currentId) return null;
          const pt = toSvg(pin.point);
          return (
            <circle
              key={pin.id}
              cx={pt.x}
              cy={pt.y}
              r={3}
              className="map-pin-other"
            >
              <title>{pin.name}</title>
            </circle>
          );
        })}
        {activeSvg && (
          <>
            <circle cx={activeSvg.x} cy={activeSvg.y} r={10} className="map-radius" />
            <circle cx={activeSvg.x} cy={activeSvg.y} r={4.2} className="map-pin-active" />
          </>
        )}
      </svg>
      <input
        aria-label="Latitude"
        placeholder="Latitude"
        value={lat}
        onChange={(e) => x(e.target.value)}
      />
      <input
        aria-label="Longitude"
        placeholder="Longitude"
        value={lon}
        onChange={(e) => y(e.target.value)}
      />
      <button
        className="btn-secondary"
        onClick={() => {
          try {
            save(position(lat, lon));
          } catch (e) {
            warn((e as Error).message);
          }
        }}
      >
        Save location
      </button>
      <button
        className="btn-ghost"
        onClick={() =>
          readGps(file)
            .then(save)
            .catch(() => warn('No readable GPS data.'))
        }
      >
        Read GPS from photo
      </button>
      {place && (
        <small className="geo-place" role="status">
          Nearest: <strong>{place.name}</strong>
          {place.country ? `, ${place.country}` : ''} ({place.distanceKm} km ·{' '}
          {place.source === 'geonames' ? 'GeoNames' : 'offline index'})
        </small>
      )}
      <input
        ref={geoRef}
        type="file"
        accept=".txt,.tsv"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const entries = parseGeoNamesTsv(await f.text());
            if (!entries.length) {
              setGeoNote('No valid GeoNames rows found.');
              return;
            }
            setCustomCities(entries);
            setGeoNote(`Loaded ${entries.length.toLocaleString()} offline places.`);
          } catch (err) {
            setGeoNote(err instanceof Error ? err.message : 'Could not read GeoNames file.');
          }
        }}
      />
      <button className="btn-ghost" type="button" onClick={() => geoRef.current?.click()}>
        Load GeoNames file
      </button>
      {geoNote && <small role="status">{geoNote}</small>}
      {point && (
        <>
          <button className="btn-ghost" onClick={nearby}>
            Show within 25 km
          </button>
          <button className="btn-ghost" onClick={() => save()}>
            Clear location
          </button>
        </>
      )}
      <small role="status">{error}</small>
    </details>
  );
}
