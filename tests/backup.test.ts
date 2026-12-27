import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSafeBackupPath, isQuotaError, validateBackupManifest } from '../src/engine/backup.ts';
import { createDefaultEditState } from '../src/types/editor.ts';

test('isQuotaError detects browser quota errors and ignores unrelated errors', () => {
  const domErr = new Error('Storage limit exceeded');
  domErr.name = 'QuotaExceededError';
  assert.equal(isQuotaError(domErr), true);

  const geckoErr = { name: 'NS_ERROR_DOM_QUOTA_REACHED' };
  assert.equal(isQuotaError(geckoErr), true);

  assert.equal(isQuotaError(new Error('disk quota reached')), true);
  assert.equal(isQuotaError(new Error('network failure')), false);
  assert.equal(isQuotaError(null), false);
  assert.equal(isQuotaError('quota'), false);
});

test('buildSafeBackupPath sanitizes IDs, path separators, and consecutive dots', () => {
  const p = buildSafeBackupPath('../evil/id:1', '../../secret photo?.jpg');
  assert.equal(p, 'files/evilid1-____secret_photo_.jpg');
  assert.equal(p.includes('..'), false);
  assert.equal(buildSafeBackupPath('***', '***'), 'files/item-___');
});

test('validateBackupManifest accepts valid manifests and filters unsafe or malformed entries', () => {
  const validEdits = createDefaultEditState();
  const manifest = validateBackupManifest({
    format: 'simple-photo-editor.library',
    version: 1,
    createdAt: 1234,
    entries: [
      {
        id: 'photo-1',
        fileName: 'sunset.jpg',
        mimeType: 'image/jpeg',
        lastModified: 1000,
        filePath: 'files/photo-1-sunset.jpg',
        thumb: 'data:image/jpeg;base64,AA==',
        edits: validEdits,
        point: { lat: 37.77, lon: -122.42 },
        rating: 9,
        album: 'Travel',
        tags: 'sunset coast',
        flag: 'Pick',
        versions: [
          { name: 'v1', state: validEdits },
          { name: 'bad', state: { version: 'wrong' } },
        ],
      },
      {
        id: 'photo-1',
        fileName: 'dup.jpg',
        filePath: 'files/photo-1-dup.jpg',
      },
      {
        id: 'photo-evil',
        fileName: 'evil.jpg',
        filePath: 'files/../etc/passwd',
      },
      {
        id: 'photo-prefix',
        fileName: 'other.jpg',
        filePath: 'other/photo.jpg',
      },
      {
        id: 'photo-2',
        fileName: 'bad-gps.jpg',
        filePath: 'files/photo-2-bad-gps.jpg',
        point: { lat: 999, lon: 10 },
        rating: -3,
        edits: 'invalid',
      },
    ],
  });

  assert.equal(manifest.format, 'simple-photo-editor.library');
  assert.equal(manifest.version, 1);
  assert.equal(manifest.createdAt, 1234);
  assert.equal(manifest.entries.length, 2);

  assert.equal(manifest.entries[0].id, 'photo-1');
  assert.equal(manifest.entries[0].rating, 5);
  assert.deepEqual(manifest.entries[0].point, { lat: 37.77, lon: -122.42 });
  assert.equal(manifest.entries[0].versions.length, 1);

  assert.equal(manifest.entries[1].id, 'photo-2');
  assert.equal(manifest.entries[1].point, undefined);
  assert.equal(manifest.entries[1].rating, 0);
  assert.equal(manifest.entries[1].mimeType, 'application/octet-stream');
});

test('validateBackupManifest rejects wrong shape or unrecognized format', () => {
  assert.throws(() => validateBackupManifest(null), /Invalid backup manifest/);
  assert.throws(() => validateBackupManifest([]), /Invalid backup manifest/);
  assert.throws(
    () => validateBackupManifest({ format: 'other', version: 1, entries: [] }),
    /Unrecognized library backup format/,
  );
  assert.throws(
    () =>
      validateBackupManifest({
        format: 'simple-photo-editor.library',
        version: 2,
        entries: [],
      }),
    /Unrecognized library backup format/,
  );
});
