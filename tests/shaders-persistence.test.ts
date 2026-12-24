import test from 'node:test';
import assert from 'node:assert/strict';
import { HSL_CHANNELS, packHslUniform } from '../src/engine/webglShaders.ts';
import { clearSession, loadSession, saveSession } from '../src/engine/persistence.ts';
import { clearLogEntries, setLogLevel, setLogSink } from '../src/engine/logger.ts';
import { createDefaultEditState } from '../src/types/editor.ts';

test('packHslUniform packs all 8 HSL channels into normalized Float32Array(24)', () => {
  assert.equal(HSL_CHANNELS.length, 8);
  const empty = packHslUniform(null);
  assert.equal(empty.length, 24);
  assert.ok(empty.every((v) => v === 0));

  const packed = packHslUniform({
    values: {},
    hsl: {
      red: { h: 50, s: -25, l: 10 },
      purple: { h: 0, s: 100, l: -50 },
    },
  });
  assert.equal(packed[0], 0.5);
  assert.equal(packed[1], -0.25);
  assert.ok(Math.abs(packed[2] - 0.1) < 1e-6);
  // purple is index 6 -> offset 18
  assert.equal(packed[18], 0);
  assert.equal(packed[19], 1);
  assert.equal(packed[20], -0.5);
});

test('persistence degrades gracefully and logs warnings when IndexedDB is unavailable', async () => {
  const captured: string[] = [];
  clearLogEntries();
  setLogLevel('warn');
  setLogSink((entry) => captured.push(`${entry.scope}:${entry.message}`));

  try {
    await saveSession(
      new Blob(['x'], { type: 'image/png' }),
      {
        name: 'test.png',
        mimeType: 'image/png',
        width: 10,
        height: 10,
        fileSize: 1,
        hasTransparency: false,
      },
      createDefaultEditState(),
    );
    const loaded = await loadSession();
    assert.equal(loaded, null);
    await clearSession();
    assert.equal(captured.length, 3);
    assert.ok(captured.every((m) => m.startsWith('persistence:')));
  } finally {
    setLogSink(null);
    clearLogEntries();
  }
});
