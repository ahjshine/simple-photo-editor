# Security Policy

## Local-first privacy model

Simple Photo Editor processes images exclusively in the user's browser (Canvas, WebGL, WebAssembly worker, IndexedDB, and optional local CPU face-detection weights). Photos, library metadata, GPS coordinates, and face vectors are never uploaded to any server.

## Defensive controls

- **Strict CSP:** Production responses enforce `default-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `object-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, `img-src 'self' data: blob:`, `worker-src 'self' blob:`, `font-src 'self'`, and `connect-src 'self'`.
- **Input validation:**
  - XMP files reject `DOCTYPE`/`ENTITY` declarations, enforce a 512 KB byte cap and 4,000-element cap, and clamp numeric fields against `src/data/controls.json`.
  - JSON and `.lcpreset` imports reject prototype-pollution keys (`__proto__`, `constructor`, `prototype`) and validate ranges/types via `checked()` and `validatePreset()`.
  - Library backup and offline tile ZIPs enforce 512 MB compressed/uncompressed limits, entry-count caps, and reject path traversal (`..` / non-`files/` paths).
  - Export filenames strip control characters, separators, and traversal sequences.
- **Supply chain:** `npm audit --audit-level=high` runs on every CI push/PR and Dependabot checks dependencies weekly.

## Reporting a vulnerability

Please do not open a public issue for security vulnerabilities. Report them privately through GitHub Security Advisories on [`ahjshine/simple-photo-editor`](https://github.com/ahjshine/simple-photo-editor/security/advisories/new) with reproduction steps, affected version/commit, and expected impact.
