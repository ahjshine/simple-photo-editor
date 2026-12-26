import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeDownloadName } from '../src/engine/exportRunner.ts';

test('sanitizeDownloadName removes control chars, path separators, and dot traversal', () => {
  assert.equal(sanitizeDownloadName('../etc/passwd.png', '.jpg'), 'etcpasswd.jpg');
  assert.equal(sanitizeDownloadName('my*bad:file?.jpeg', '.webp'), 'mybadfile.webp');
  assert.equal(sanitizeDownloadName('...hidden', '.png'), 'hidden.png');
  assert.equal(sanitizeDownloadName('   \x00\x1f  ', '.jpg'), 'photo-edited.jpg');
  assert.equal(sanitizeDownloadName('summer-trip.raw', '.png'), 'summer-trip.png');
});

test('sanitizeDownloadName caps base filename length to 120 chars', () => {
  const long = 'a'.repeat(200) + '.jpg';
  const result = sanitizeDownloadName(long, '.png');
  assert.equal(result.length, 124);
  assert.ok(result.endsWith('.png'));
});
