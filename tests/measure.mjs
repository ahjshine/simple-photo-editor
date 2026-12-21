import { chromium } from 'playwright';
import fs from 'node:fs';
const b = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
});
const label = process.argv[2] || 'editor';
for (let mobile of [false, true])
  for (let i = 0; i < 3; i++) {
    const p = await b.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    });
    const c = await p.context().newCDPSession(p);
    await c.send('Network.enable');
    await c.send('Network.setCacheDisabled', { cacheDisabled: true });
    await c.send('Emulation.setCPUThrottlingRate', { rate: mobile ? 4 : 1 });
    await c.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: mobile ? 80 : 0,
      downloadThroughput: mobile ? 1000000 : -1,
      uploadThroughput: mobile ? 500000 : -1,
    });
    const trace = [];
    if (!i) {
      c.on('Tracing.dataCollected', (e) => trace.push(...e.value));
      await c.send('Tracing.start', { categories: 'devtools.timeline,loading,blink.user_timing' });
    }
    await p.addInitScript(() => {
      window.metrics = { lcp: 0, cls: 0, tasks: [] };
      for (const type of ['largest-contentful-paint', 'layout-shift', 'longtask'])
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) {
            if (type === 'longtask') metrics.tasks.push(Math.round(e.duration));
            else if (type === 'layout-shift') {
              if (!e.hadRecentInput) metrics.cls += e.value;
            } else metrics.lcp = e.startTime;
          }
        }).observe({ type, buffered: true });
    });
    await p.goto(process.env.EDITOR_URL || 'http://localhost:4173/');
    await p.waitForSelector('.empty-state');
    await p.waitForTimeout(800);
    const data = await p.evaluate(() => ({
      ...metrics,
      bytes: performance.getEntriesByType('resource').reduce((n, e) => n + e.transferSize, 0),
      paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
    }));
    if (!i) {
      await c.send('Tracing.end');
      await new Promise((ok) => c.once('Tracing.tracingComplete', ok));
      fs.writeFileSync(label + mobile + '.trace.json', JSON.stringify(trace));
    }
    console.log(JSON.stringify({ mobile, i, ...data }));
    await p.context().close();
  }
await b.close();
