import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, existsSync, createReadStream, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const headers = (dev = false) => ({
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self'" + (dev ? " 'unsafe-inline'" : ''),
    "img-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'" + (dev ? ' ws://localhost:5173 ws://127.0.0.1:5173' : ''),
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
});
const wasm = '/lightcraft/lightcraft_web_bg.wasm';
const emptyModule = resolve(process.cwd(), 'src/engine/emptyModule.ts');

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  resolve: {
    alias: {
      html2canvas: emptyModule,
      canvg: emptyModule,
      dompurify: emptyModule,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: 'external-refresh',
      apply: 'serve',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          return html.replace(
            /<script type="module">([^<]*@react-refresh[^<]*)<\/script>/,
            '<script type="module" src="/src/refresh.js"></script>',
          );
        },
      },
    },
    {
      name: 'editor-http',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source:
            '/*\n' +
            Object.entries(headers())
              .map(([k, v]) => '  ' + k + ': ' + v)
              .join('\n') +
            '\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n',
        });
      },
      writeBundle({ dir }) {
        const path = dir + wasm;
        if (existsSync(path))
          writeFileSync(
            path + '.br',
            brotliCompressSync(readFileSync(path), { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
          );
      },
    },
    {
      name: 'editor-cache',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          for (const [k, v] of Object.entries(headers())) res.setHeader(k, v);
          const path = req.url?.split('?')[0];
          if (path?.startsWith('/assets/') && /^\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2?)$/.test(path))
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          if (path !== wasm) return next();
          const file = server.config.root + '/' + server.config.build.outDir + wasm + '.br';
          res.setHeader('Vary', 'Accept-Encoding');
          if (
            !req.headers['accept-encoding']?.split(',').some((v) => v.trim() === 'br') ||
            !existsSync(file)
          )
            return next();
          const stat = statSync(file);
          const tag = '"br-' + stat.size + '-' + stat.mtimeMs + '"';
          res.setHeader('ETag', tag);
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Content-Type', 'application/wasm');
          res.setHeader('Content-Encoding', 'br');
          if (req.headers['if-none-match'] === tag) {
            res.statusCode = 304;
            return res.end();
          }
          res.setHeader('Content-Length', stat.size);
          if (req.method === 'HEAD') return res.end();
          createReadStream(file)
            .on('error', () => res.destroy())
            .pipe(res);
        });
      },
    },
  ],
  server: { port: 5173, host: true, headers: headers(true) },
  preview: { headers: headers() },
});
