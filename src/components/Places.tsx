import { type Position, position, readGps } from '../engine/location';
import { useState } from 'react';
export function Places({
  file,
  point,
  store,
  nearby,
  reset,
}: {
  file: File;
  point?: Position;
  store: (point?: Position) => void;
  nearby: () => void;
  reset: () => void;
}) {
  const [lat, x] = useState(String(point?.lat ?? '')),
    [lon, y] = useState(String(point?.lon ?? '')),
    [error, warn] = useState('');
  function save(p?: Position) {
    x(String(p?.lat ?? ''));
    y(String(p?.lon ?? ''));
    store(p);
    warn('');
    reset();
  }
  return (
    <details className="catalog-options">
      <summary>
        Location {point ? '· ' + point.lat.toFixed(2) + ', ' + point.lon.toFixed(2) : ''}
      </summary>
      <small>Saved only in this library</small>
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
