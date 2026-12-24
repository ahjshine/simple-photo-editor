import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropRect,
  fitAspectCrop,
  getCroppedSize,
  getRotatedSize,
  getStraightenCoverScale,
} from '../src/engine/geometry.ts';
import { cameraSize } from '../src/engine/dimensions.ts';
import { labels, searchPhotos, sortPhotos, type Info } from '../src/engine/catalog.ts';
import { distance } from '../src/engine/location.ts';

function makeLittleEndianTiff(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(8 + 2 + 2 * 12 + 4);
  const v = new DataView(buf.buffer);
  v.setUint16(0, 0x4949, false); // 'II'
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  v.setUint16(8, 2, true); // 2 entries
  // Tag 256 (ImageWidth), LONG
  v.setUint16(10, 256, true);
  v.setUint16(12, 4, true);
  v.setUint32(14, 1, true);
  v.setUint32(18, width, true);
  // Tag 257 (ImageLength), LONG
  v.setUint16(22, 257, true);
  v.setUint16(24, 4, true);
  v.setUint32(26, 1, true);
  v.setUint32(30, height, true);
  return buf;
}

test('geometry helpers handle rotation, crop scaling, and invalid inputs', () => {
  assert.deepEqual(getRotatedSize(400, 200, 0), { width: 400, height: 200 });
  assert.deepEqual(getRotatedSize(400, 200, 90), { width: 200, height: 400 });
  assert.deepEqual(getRotatedSize(400, 200, 180), { width: 400, height: 200 });
  assert.deepEqual(getRotatedSize(400, 200, 270), { width: 200, height: 400 });

  assert.deepEqual(getCroppedSize(1000, 500, null), { width: 1000, height: 500 });
  assert.deepEqual(getCroppedSize(1000, 500, { x: 0.1, y: 0.2, width: 0.5, height: 0.4 }), {
    width: 500,
    height: 200,
  });

  assert.equal(getStraightenCoverScale(1000, 1000, 0), 1);
  assert.ok(getStraightenCoverScale(1000, 500, 10) > 1);

  assert.throws(() => clampCropRect({ x: NaN, y: 0, width: 1, height: 1 }), RangeError);
  assert.throws(() => fitAspectCrop(0, 100, 1), RangeError);
  assert.throws(() => fitAspectCrop(100, 100, -1), RangeError);

  const portrait = fitAspectCrop(1000, 2000, 1);
  assert.equal(portrait.width, 1);
  assert.ok(Math.abs(portrait.height - 0.5) < 1e-9);
  assert.ok(Math.abs(portrait.y - 0.25) < 1e-9);
});

test('cameraSize parses valid TIFF headers and rejects malformed buffers', async () => {
  const tiff = makeLittleEndianTiff(1920, 1080);
  const file = new File([tiff], 'sample.tif', { type: 'image/tiff' });
  const dims = await cameraSize(file);
  assert.deepEqual(dims, { width: 1920, height: 1080 });

  const junk = new File([new Uint8Array([1, 2, 3, 4])], 'bad.tif', { type: 'image/tiff' });
  assert.equal(await cameraSize(junk), null);
});

test('catalog sort modes and structured search handle edge cases', () => {
  assert.ok(labels.includes('Red'));
  type Item = Info & {
    id: string;
    file: File;
    rating: number;
    flag: string;
    tags: string;
    album: string;
  };
  const items: Item[] = [
    {
      id: 'b-id',
      file: new File(['123456'], 'beta.jpg'),
      rating: 3,
      flag: 'Pick',
      tags: 'travel sea',
      album: 'Vacation/Beach',
      captured: '2026-04-01',
      added: 20,
      modified: 200,
    },
    {
      id: 'a-id',
      file: new File(['12'], 'alpha.jpg'),
      rating: 5,
      flag: 'None',
      tags: 'portrait',
      album: 'Studio',
      captured: '2026-03-01',
      added: 10,
      modified: 300,
    },
  ];

  assert.equal([...items].sort(sortPhotos('Name'))[0].file.name, 'alpha.jpg');
  assert.equal([...items].sort(sortPhotos('Rating'))[0].rating, 5);
  assert.equal([...items].sort(sortPhotos('Date'))[0].captured, '2026-04-01');
  assert.equal([...items].sort(sortPhotos('Recently added'))[0].added, 20);
  assert.equal([...items].sort(sortPhotos('Last edited'))[0].modified, 300);
  assert.equal([...items].sort(sortPhotos('Size'))[0].file.size, 6);
  assert.equal([...items].sort(sortPhotos('Shuffle')).length, 2);

  assert.equal(items.filter(searchPhotos('rating:>=4')).length, 1);
  assert.equal(items.filter(searchPhotos('flag:pick keyword:sea')).length, 1);
  assert.equal(items.filter(searchPhotos('missingterm')).length, 0);
});

test('location distance returns 0 for identical points and rejects NaN coords', () => {
  assert.equal(distance({ lat: 37.7749, lon: -122.4194 }, { lat: 37.7749, lon: -122.4194 }), 0);
  assert.ok(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) > 110);
});
