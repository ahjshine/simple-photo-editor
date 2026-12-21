import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';
const s = await createServer({ server: { host: 'localhost', port: 0 } });
await s.listen();
try {
  for (const cpu of [false, true]) {
    const b = await chromium.launch({
      channel: process.env.CHROME_CHANNEL || 'chrome',
      args: [cpu ? '--disable-webgl' : '--enable-unsafe-swiftshader'],
    });
    try {
      const p = await b.newPage();
      await p.goto(s.resolvedUrls.local[0]);
      await p.waitForSelector('.empty-state');
      const result = await p.evaluate(async (cpu) => {
        const { loadCatalogue, ALL_TIER1_PRESETS: presets } = await import('/src/data/presets.ts');
        await loadCatalogue();
        const { createDefaultEditState } = await import('/src/types/editor.ts');
        const { renderPhoto } = await import('/src/engine/renderer.ts');
        const source = document.createElement('canvas'),
          target = document.createElement('canvas');
        source.width = 120;
        source.height = 80;
        let c = source.getContext('2d');
        for (let y = 0; y < 80; y++)
          for (let x = 0; x < 120; x++) {
            c.fillStyle = 'hsl(' + x * 3 + ',65%,' + y * 1.25 + '%)';
            c.fillRect(x, y, 1, 1);
          }
        function render(id, intensity = 100) {
          let editState = createDefaultEditState();
          if (id) editState.filter = { id, intensity };
          renderPhoto({ source, target, width: 120, height: 80, editState });
          return target.toDataURL();
        }
        const original = render(null),
          outputs = presets.map((x) => render(x.id));
        const errors = [];
        for (const x of presets) if (render(x.id, 0) !== original) errors.push(x.id);
        let runs = 0;
        if (!cpu) {
          const { develop } = await import('/src/engine/develop.ts');
          const { flatten } = await import('/src/engine/presetFiles.ts');
          const { default: controls } = await import('/src/data/controls.json');
          const { default: looks } = await import('/src/data/looks.json');
          const file = await new Promise((ok) => source.toBlob(ok));
          async function check(d) {
            try {
              const result = await develop(file, 'chart.png', d, 120);
              if (result.width !== 120 || result.height !== 80) errors.push(d);
              runs++;
              return result.toDataURL();
            } catch (e) {
              errors.push([d, e.message]);
              return '';
            }
          }
          const identity = await check({});
          for (const spec of controls) await check({ [spec.path]: spec.max });
          for (const preset of looks.presets) await check(flatten(preset.settings));
          for (const id of Object.keys(looks.profiles)) await check({ 'profile.id': id });
          if ((await check({ 'light.exposure': 1 })) === identity) errors.push('No exposure effect');
          if ((await check({})) !== identity) errors.push('Stale cached pixels');
        }
        return {
          unique: new Set(outputs).size,
          unchanged: outputs.filter((o) => o === original).length,
          errors,
          runs,
        };
      }, cpu);
      console.log(cpu ? 'CPU' : 'Default', result);
      assert.equal(result.unique, 209);
      assert.equal(result.unchanged, 0);
      assert.deepEqual(result.errors, []);
      if (!cpu) assert.equal(result.runs, 211);
    } finally {
      await b.close();
    }
  }
} finally {
  await s.close();
}
