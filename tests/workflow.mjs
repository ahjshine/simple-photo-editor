import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const server = await preview({ preview: { host: 'localhost', port: 0 } });
const b = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const p = await b.newPage({ viewport: { width: 1360, height: 850 } });
  p.setDefaultTimeout(20000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 120));
  });
  await p.goto('http://localhost:' + server.httpServer.address().port);
  const l = (s) => p.locator(s),
    click = (s) => l(s).first().click();
  const tool = (name) => click('.tool-row[aria-label="' + name + '"]');
  const wait = async () => {
    await p.waitForTimeout(180);
    await l('.render-status').waitFor({ state: 'hidden', timeout: 45000 });
    assert.deepEqual(await l('.toast.error').allTextContents(), []);
  };
  const shot = () =>
    l('.photo-stage>canvas')
      .first()
      .evaluate((c) => c.toDataURL());
  const save = async (name) => {
    await click('.toolbar .btn-primary');
    await click('.ratio-grid button:has-text("' + name + '")');
    const dl = p.waitForEvent('download', { timeout: 45000 });
    await click('.modal-footer .btn-primary');
    return fs.readFile(await (await dl).path());
  };
  await click('button:has-text("Browse catalogue")');
  await l('.modal').waitFor();
  await p.keyboard.press('Escape');
  await l('input[type=file]').setInputFiles('tests/sensor.dng');
  await p.waitForSelector('.pick', { timeout: 60000 });
  assert.equal(await l('.file-dims').textContent(), '320 × 192');
  const original = await shot();
  await l('.pick').nth(1).click();
  await wait();
  assert.notEqual(await shot(), original);
  await click('[aria-label=Undo]');
  await wait();
  assert.equal(await shot(), original);
  await click('[aria-label=Redo]');
  await wait();
  assert.notEqual(await shot(), original);
  await tool('Tone');
  await click('.channel');
  await l('[aria-label="RGB histogram"]').waitFor();
  const baseline = await save('PNG');
  await click('.chart-actions button:first-child');
  await click('.chart-actions button:last-child');
  await l('.clipping').waitFor();
  assert.deepEqual(await save('PNG'), baseline);
  console.log('RAW, undo/redo, clipping and export isolation passed');
  await l('#curve\\.lights').press('Shift+ArrowRight');
  await wait();
  for (const [t, group, id] of [
    ['Color', 'Color mixer', 'mixer.red.hue'],
    ['Color', 'Color grading', 'grading.shadows.sat'],
    ['Detail', 'Sharpening', 'detail.sharpen_amount'],
    ['Optics', 'Geometry', 'geometry.vertical'],
  ]) {
    await tool(t);
    await l('.group-select').selectOption({ label: group });
    await l('[id="' + id + '"]').press('Shift+ArrowRight');
    await wait();
  }
  await tool('Masks');
  await l('[aria-label=Method]').selectOption('Sky');
  await click('button:has-text("Apply sky")');
  await wait();
  await l('[aria-label=Method]').selectOption('Brush');
  await l('.drawing').click();
  await wait();
  await tool('Retouch');
  await l('.drawing').click();
  await wait();
  await tool('Versions');
  await click('button:has-text("Save version")');
  await p.getByText('Version 1', { exact: true }).waitFor();
  const settings = p.waitForEvent('download');
  await click('button:has-text("Export preset")');
  const path = await (await settings).path();
  const preset = JSON.parse(await fs.readFile(path, 'utf8'));
  const upload = async (data) =>
    l('input[accept*="xmp"]').setInputFiles({
      name: 'settings.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await upload(preset);
  await wait();
  for (const [format, magic] of [
    ['TIFF', '4949'],
    ['Flat PSD', '38425053'],
    ['JPEG', 'ffd8'],
    ['WebP', '52494646'],
  ]) {
    const data = await save(format);
    assert.equal(data.subarray(0, magic.length / 2).toString('hex'), magic);
  }
  await upload({ ...preset, develop: { masks: [null] } });
  await p.waitForSelector('.toast.error');
  await p.reload();
  await p.waitForSelector('.pick');
  await wait();
  await tool('Optics');
  assert.equal(await l('[id="geometry.vertical"]').inputValue(), '10');
  assert.deepEqual(errors, []);
  console.log(
    'Develop, masks, retouch, versions, preset validation, five export formats and reload passed',
  );
} finally {
  await b.close();
  server.httpServer.close();
}
