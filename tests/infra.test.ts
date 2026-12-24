import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearLogEntries,
  createLogger,
  getLogEntries,
  getLogLevel,
  setLogLevel,
  setLogSink,
  type LogEntry,
} from '../src/engine/logger.ts';
import {
  hasControlCharacters,
  hasForbiddenKey,
  isFiniteNumber,
  isForbiddenKey,
  isRecord,
  isSafeId,
  isSafeString,
  parseJsonSafely,
  randomUuid,
  validateEnum,
} from '../src/engine/validate.ts';

test('logger filters by level, serializes errors, and bounds ring buffer', () => {
  const captured: LogEntry[] = [];
  clearLogEntries();
  setLogLevel('warn');
  setLogSink((entry) => captured.push(entry));

  try {
    assert.equal(getLogLevel(), 'warn');
    const log = createLogger('test-scope');
    log.debug('ignored debug');
    log.info('ignored info');
    log.warn('kept warning', { count: 2 });
    log.error('kept error', { err: new Error('boom') });

    assert.equal(captured.length, 2);
    assert.equal(captured[0].level, 'warn');
    assert.equal(captured[0].scope, 'test-scope');
    assert.deepEqual(captured[0].context, { count: 2 });
    assert.equal(captured[1].level, 'error');
    assert.deepEqual(captured[1].context, { err: { name: 'Error', message: 'boom' } });
    assert.equal(getLogEntries().length, 2);

    setLogLevel('debug');
    for (let i = 0; i < 220; i++) {
      log.debug(`msg-${i}`);
    }
    const entries = getLogEntries();
    assert.equal(entries.length, 200);
    assert.equal(entries[entries.length - 1].message, 'msg-219');
  } finally {
    setLogSink(null);
    setLogLevel('warn');
    clearLogEntries();
  }
});

test('validate helpers enforce types, bounds, control chars, and safe JSON/IDs', () => {
  assert.equal(isRecord({ a: 1 }), true);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord('x'), false);

  assert.equal(isFiniteNumber(5, 0, 10), true);
  assert.equal(isFiniteNumber(-1, 0, 10), false);
  assert.equal(isFiniteNumber(NaN), false);
  assert.equal(isFiniteNumber(Infinity), false);
  assert.equal(isFiniteNumber('5'), false);

  assert.equal(hasControlCharacters('hello'), false);
  assert.equal(hasControlCharacters('hello\u0000world'), true);
  assert.equal(hasControlCharacters('tab\there'), true);

  assert.equal(isSafeString('ok-value', 20), true);
  assert.equal(isSafeString('x'.repeat(21), 20), false);
  assert.equal(isSafeString('bad\nvalue'), false);
  assert.equal(isSafeString(123), false);

  assert.equal(isForbiddenKey('__proto__'), true);
  assert.equal(isForbiddenKey('constructor'), true);
  assert.equal(isForbiddenKey('prototype'), true);
  assert.equal(isForbiddenKey('safeKey'), false);

  assert.equal(isSafeId('photo-123'), true);
  assert.equal(isSafeId(''), false);
  assert.equal(isSafeId('   '), false);
  assert.equal(isSafeId('../escape'), false);
  assert.equal(isSafeId('a/b'), false);
  assert.equal(isSafeId('a\\b'), false);
  assert.equal(isSafeId('constructor'), false);

  const safeObj = JSON.parse('{"a":1}') as Record<string, unknown>;
  const evilObj = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
  assert.equal(hasForbiddenKey(safeObj), false);
  assert.equal(hasForbiddenKey(evilObj), true);

  const ok = parseJsonSafely<{ x: number }>('{"x":42}');
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.x, 42);

  const tooBig = parseJsonSafely('{"x":1}', 4);
  assert.equal(tooBig.ok, false);

  const badJson = parseJsonSafely('{broken');
  assert.equal(badJson.ok, false);

  assert.equal(validateEnum('png', ['png', 'jpeg']), true);
  assert.equal(validateEnum('bmp', ['png', 'jpeg']), false);
});

test('randomUuid produces valid v4 UUIDs with and without crypto.randomUUID', () => {
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(randomUuid(), uuidRe);

  const c = globalThis.crypto;
  const orig = c.randomUUID;
  Object.defineProperty(c, 'randomUUID', { value: undefined, configurable: true });
  try {
    const a = randomUuid();
    const b = randomUuid();
    assert.match(a, uuidRe);
    assert.match(b, uuidRe);
    assert.notEqual(a, b);
  } finally {
    Object.defineProperty(c, 'randomUUID', { value: orig, configurable: true });
  }
});
