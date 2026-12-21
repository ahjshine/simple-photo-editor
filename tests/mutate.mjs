import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const root = mkdtempSync('.mutation-');
const targets = [
  ['engine/geometry', 'Math.max(scaleX, scaleY)', 'Math.min(scaleX, scaleY)', '5000 seeded'],
  ['engine/geometry', 'rotation === 270', 'rotation === 90', '5000 seeded'],
  ['engine/geometry', 'baseHeight * crop.height', 'baseHeight * crop.width', '5000 seeded'],
  ['engine/geometry', 'const minSize = 0.05', 'const minSize = 0', '5000 seeded'],
  [
    'engine/geometry',
    'height = imgAspect / targetAspect',
    'height = targetAspect / imgAspect',
    '5000 seeded',
  ],
  ['engine/brackets', /2\s*\*\*\s*\(?-ev\)?/, '2 ** ev', 'inverse sRGB'],
  ['engine/brackets', /12\.92/, '10', 'inverse sRGB'],
  ['engine/brackets', /e\s*\+\s*128/, 'e+127', 'inverse sRGB'],
  ['engine/location', '12742', '6371', 'great circle'],
  ['engine/people', /0?\.52\s*\*\*\s*2/, '0.9 ** 2', 'great circle'],
  ['engine/presetFiles', /x\s*<=\s*max/, 'true', 'all slider'],
  ['types/editor', 'structuredClone(state.develop ?? {})', 'state.develop', 'history bounded'],
  ['store/useEditorStore', 'MAX_HISTORY = 60', 'MAX_HISTORY = 61', 'history bounded'],
  ['engine/imageLoader', 'file.size === 0', 'false', 'invalid input'],
];
function run() {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', '--test', '--test-reporter=tap', 'tests/math.test.ts'],
    { cwd: root, encoding: 'utf8', timeout: 20000 },
  );
}
try {
  cpSync('src', root + '/src', { recursive: true });
  mkdirSync(root + '/tests');
  cpSync('tests/math.test.ts', root + '/tests/math.test.ts');
  const clean = run();
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  for (const [file, pattern, wrong, which] of targets) {
    const path = root + '/src/' + file + '.ts',
      before = readFileSync(path, 'utf8'),
      after = before.replace(pattern, wrong);
    assert.ok(before !== after, 'Missing mutation target ' + pattern);
    writeFileSync(path, after);
    const r = run();
    writeFileSync(path, before);
    assert.ok(
      r.status === 1 && new RegExp('not ok [0-9]+ - ' + which).test(r.stdout),
      'Survived or wrong failure: ' + pattern + '\n' + r.stdout.slice(0, 720),
    );
    console.log('Detected', file, String(pattern));
  }
  console.log(targets.length, 'mutants detected');
} finally {
  rmSync(root, { recursive: true, force: true });
}
