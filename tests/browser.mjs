import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import fs from 'node:fs/promises';
import { unzipSync } from 'fflate';
const server = await preview({ preview: { port: 0, host: 'localhost' } });
const url = 'http://localhost:' + server.httpServer.address().port;
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  p.setDefaultTimeout(20000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 180));
  });
  await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' });
  await p.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.violations.push(e.violatedDirective),
    );
  });
  const l = (s) => p.locator(s),
    click = (s) => l(s).first().click(),
    button = (name) => p.getByRole('button', { name, exact: true }).first().click();
  async function axe(label) {
    await p.waitForTimeout(350);
    const issues = await p.evaluate(async () =>
      (await window.axe.run()).violations.map((v) => [v.id, v.nodes.length, v.nodes[0].target]),
    );
    console.log(label, JSON.stringify(issues));
    assert.deepEqual(issues, []);
  }
  const r = await p.goto(url);
  for (const [k, v] of Object.entries({
    'x-frame-options': 'DENY',
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
  }))
    assert.equal(r.headers()[k], v);
  assert.match(r.headers()['permissions-policy'], /geolocation=\(\)/);
  assert.match(r.headers()['content-security-policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(r.headers()['content-security-policy'], /'unsafe-inline'|'unsafe-eval'/);
  await p.waitForSelector('.empty-state');
  assert.equal(
    await p.evaluate(() =>
      performance.getEntriesByType('resource').some((x) => /wasm|models|jspdf/.test(x.name)),
    ),
    false,
  );
  await axe('startup');
  const file = async (name, v, width = 128) => ({
    name,
    mimeType: 'image/png',
    buffer: Buffer.from(
      await p.evaluate(
        ([v, w]) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = 80;
          const x = c.getContext('2d');
          x.fillStyle = 'rgb(' + v + ',30,80)';
          x.fillRect(0, 0, w, 80);
          x.fillStyle = '#eef';
          x.fillRect(0, 0, 14, 14);
          return c.toDataURL().split(',')[1];
        },
        [v, width],
      ),
      'base64',
    ),
  });
  async function download(name) {
    const wait = p.waitForEvent('download', { timeout: 45000 });
    await button(name);
    return fs.readFile(await (await wait).path());
  }
  for (const [name, buffer] of [
    ['empty.png', Buffer.alloc(0)],
    ['fake.jpg', Buffer.from('corrupt')],
    ['notes.txt', Buffer.from('abc')],
  ]) {
    await l('input[type=file]').setInputFiles({
      name,
      mimeType: name.endsWith('txt') ? 'text/plain' : 'image/png',
      buffer,
    });
    await p.waitForSelector('.toast.error');
    await click('.toast-close');
    await l('.empty-state').waitFor();
  }
  await click('[title=Library]');
  const add = (files) => l('.gallery input[type=file][multiple]').setInputFiles(files);
  await add([await file('a.png', 50), await file('b.png', 200)]);
  await p.waitForSelector('.photo-cell:nth-child(2)');
  await click('.photo-cell button');
  await p.keyboard.press('4');
  await p.keyboard.press('p');
  await p.keyboard.press('6');
  await p.getByLabel('Search library').fill('rating:>3 flag:pick label:red');
  assert.equal(await l('.photo-cell').count(), 1);
  await p.getByLabel('Search library').fill('');
  await button('Select all');
  await axe('library');
  assert.match((await download('Export HDR')).toString('ascii', 0, 55), /RADIANCE[\s\S]*-Y 80 \+X 128/);
  assert.equal(Object.keys(unzipSync(await download('Export ZIP'))).length, 2);
  await l('[aria-label=Layout]').selectOption('1');
  assert.equal((await download('Contact sheet')).toString('latin1').match(/\/Type \/Page\b/g).length, 2);
  await button('Compare');
  await l('.survey img').first().waitFor();
  await button('Back to library');
  await click('summary:has-text("Location")');
  await l('[aria-label=Latitude]').fill('95');
  await l('[aria-label=Longitude]').fill('10');
  await button('Save location');
  await p.getByText(/Latitude must/).waitFor();
  await l('[aria-label=Latitude]').fill('40');
  await button('Save location');
  await button('Show within 25 km');
  assert.equal(await l('.photo-cell').count(), 1);
  await l('.local-map').waitFor();
  await click('button:has-text("Within 25")');
  await click('summary:has-text("Backup & migrate")');
  const backupZip = unzipSync(await download('Backup library'));
  assert.ok(backupZip['manifest.json']);
  const manifestJson = JSON.parse(Buffer.from(backupZip['manifest.json']).toString('utf8'));
  assert.equal(manifestJson.format, 'simple-photo-editor.library');
  assert.equal(manifestJson.entries.length, 2);
  p.on('dialog', (d) => d.accept());
  await button('Remove from library');
  await button('Recently deleted');
  await button('Restore photo');
  await button('Back to library');
  await p.waitForSelector('.photo-cell:nth-child(2)');
  console.log('HDR, ZIP, PDF, compare, GPS and trash passed');
  await add([await file('c.png', 100, 144)]);
  await p.waitForSelector('.photo-cell:nth-child(3)');
  await l('.photo-cell input').evaluateAll((nodes) =>
    nodes.forEach((n) => {
      if (!n.checked) n.click();
    }),
  );
  await button('Export HDR');
  await p.getByText('HDR requires matching dimensions.').waitFor();
  const photo = 'node_modules/@vladmandic/face-api/demo/sample1.jpg';
  await add([photo, photo]);
  await p.waitForSelector('.photo-cell:nth-child(5)');
  await click('summary:has-text("People")');
  await button('Find similar faces');
  await p.waitForFunction(
    () => !/Checking|Working/.test(document.querySelector('.batch small').textContent),
    null,
    { timeout: 90000 },
  );
  console.log(await l('.batch small').innerText());
  assert.match(await l('.batch small').innerText(), /Selected 2 possible/);
  await button('Close library');
  await l('input[type=file]').setInputFiles(await file('test.png', 68));
  await l('.pick').nth(1).click();
  await axe('filters');
  await click('[aria-label=Undo]');
  await click('[aria-label=Redo]');
  await click('.toolbar .btn-primary');
  await button('PNG');
  await axe('export');
  const pending = p.waitForEvent('download');
  await click('.modal-footer .btn-primary');
  const bytes = await fs.readFile(await (await pending).path());
  assert.equal(bytes.readUInt32BE(16), 128);
  assert.deepEqual(await p.evaluate(() => window.violations), []);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload();
  await l('.pick').first().waitFor();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await axe('mobile');
  assert.deepEqual(await p.evaluate(() => window.violations), []);
  assert.deepEqual(errors, []);
  console.log('browser passed');
} finally {
  await browser.close();
  server.httpServer.close();
}
