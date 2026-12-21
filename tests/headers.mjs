import { preview } from 'vite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import assert from 'node:assert/strict';
const dir = mkdtempSync('.tls-');
let server;
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-keyout',
      dir + '/key',
      '-out',
      dir + '/cert',
    ],
    { stdio: 'ignore' },
  );
  const cert = readFileSync(dir + '/cert');
  server = await preview({
    preview: { port: 0, host: 'localhost', https: { key: readFileSync(dir + '/key'), cert } },
  });
  const paths = [
    '/',
    ...Array.from(readFileSync('dist/index.html', 'utf8').matchAll(/"(\/assets\/[^"]+)"/g), (m) => m[1]),
    '/lightcraft/worker.js',
    '/lightcraft/lightcraft_web_bg.wasm',
    '/models/face-api.esm.js',
  ];
  for (const path of paths) {
    const r = await new Promise((resolve, reject) =>
      request(
        {
          host: 'localhost',
          port: server.httpServer.address().port,
          path,
          method: 'HEAD',
          headers: { 'Accept-Encoding': 'br' },
          ca: cert,
        },
        resolve,
      )
        .on('error', reject)
        .end(),
    );
    r.resume();
    assert.equal(r.statusCode, 200);
    for (const [k, v] of Object.entries({
      'x-frame-options': 'DENY',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
    }))
      assert.equal(r.headers[k], v);
    assert.match(r.headers['permissions-policy'], /camera=\(\)/);
    assert.match(r.headers['content-security-policy'], /frame-ancestors 'none'/);
    if (path.endsWith('wasm')) {
      assert.equal(r.headers['content-encoding'], 'br');
      assert.equal(r.headers['content-type'], 'application/wasm');
      console.log('Brotli bytes', r.headers['content-length']);
    }
    if (path.startsWith('/assets/')) assert.match(r.headers['cache-control'], /immutable/);
    console.log('HTTPS passed', path);
  }
} finally {
  server?.httpServer.close();
  rmSync(dir, { recursive: true, force: true });
}
