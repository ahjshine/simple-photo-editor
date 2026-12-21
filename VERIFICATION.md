# Simple Photo Editor verification

The local production build passed `npm run check`. The source ZIP includes the tests and a synthetic 320 × 192 DNG. Run `npm ci` and `npm run check` with Chrome and OpenSSL available. The tests use separate browser contexts and temporary test copies.

## Cold start

Three fresh Chrome contexts per configuration. Browser cache disabled. Desktop used 1360 × 850 with no throttling. Mobile used a 390 × 844 viewport, 4× CPU slowdown, 80 ms network latency and 1 MB/s download. Measurements cover the initial empty editor served by Vite preview on localhost. They do not measure a real phone or first RAW edit. No field INP data was available.

| Metric | Before | Final |
|---|---:|---:|
| Desktop median LCP | 96 ms | 84 ms |
| Throttled mobile median LCP | 620 ms | 548 ms |
| Desktop LCP samples in ms | 116, 96, 96 | 120, 84, 84 |
| Mobile LCP samples in ms | 628, 616, 620 | 552, 544, 548 |
| CLS across all measured loads | 0 | 0 |
| Initial resource transfer excluding page HTML | 205,914 bytes | 184,920 bytes |
| Median longest mobile main-thread task | 155 ms | 107 ms |
| LightCraft WASM body on first use | 56,564,455 bytes | 16,278,028 bytes with Brotli |
| Lighthouse accessibility / best practices / SEO | 100 / 100 / 82 | 100 / 100 / 100 |

Lighthouse ran on the empty editor. The scores are automated category checks. Mobile still has two long startup tasks. The render engine, face model and PDF generator are fetched on demand. The build generates the compressed engine and rules for compatible static hosts. Browser profiling can be repeated with `npm run preview` and `node tests/measure.mjs` in separate terminals.

## Checks and results

- Latest full check run (21 Dec 2026) passed after adding multi-preset/XMP import review, HDR translational alignment/EXIF EV/deghosting, bidirectional/exposure-matched panorama stitching, offline SVG coordinate map, library backup/restore/legacy migration, people batch tagging/clustering, and lazy scratch canvas initialization:
  - **15/15 unit tests passed** (`tests/math.test.ts` + `tests/extra.test.ts`), including aborted/obsolete worker jobs, backup traversal rejection, quota errors, XMP curves/flags/unsupported keys, HDR alignment & deghosting, panorama seam gain clamping, and face clustering.
  - **14/14 mutants detected** (`npm run test:mutation`).
  - **Production build clean** (`tsc -b && vite build`, 1.64 s).
  - **Local TLS & Brotli headers passed** (`tests/headers.mjs`, WASM Brotli 16,278,028 bytes).
  - **Render check passed** (`tests/render.mjs`): Default `{ unique: 209, unchanged: 0, errors: [], runs: 211 }`, CPU `{ unique: 209, unchanged: 0, errors: [], runs: 0 }`.
  - **Browser & accessibility checks passed** (`tests/browser.mjs`): 0 axe violations on `startup`, `library`, `filters`, `export`, and `mobile`; 0 CSP violations; offline `.local-map` and `Backup library` ZIP manifest verified.
  - **Full RAW & workflow check passed** (`tests/workflow.mjs`): RAW DNG decode, undo/redo, clipping/export isolation, masks, retouch, versions, preset validation, 5 export formats (JPEG, PNG, WebP, TIFF, flat PSD), and session reload.

- Eight white-box test groups passed. Coverage includes 5,000 deterministic geometry cases, inverse transformed corners, crop bounds and centering, image orientation, sRGB transfer, exposure factors, independent decoding of RGBE scanlines, GPS distances, face threshold math, settings, library queries, history isolation, clipping and malformed inputs.
- All 14 deliberate faults in isolated source copies triggered the intended failing test. A clean copy had to pass first. A surviving mutation, timeout, compiler failure or unrelated test failure cannot count as success.
- The browser rendered 209 distinct filters on a color chart with default graphics and again with WebGL disabled. Each changed the chart at full strength and reproduced the unfiltered result at zero. Default graphics used Chrome with software graphics permitted.
- Tested every slider at minimum, default and maximum and checked invalid numeric values. The worker returned the expected image dimensions for 145 maximum settings, 41 built-in looks and 22 profiles plus three reference runs. Some controls depend on another setting or metadata. Acceptance alone does not establish a visible or correct effect.
- Production UI checks exercised RAW decoding, undo and redo, color mixing and grading, curves, sharpening, perspective, sky and brush masks, retouching, version creation, JSON preset import and rejection, all five regular export formats and session reload. The PNG was byte-identical with clipping overlays enabled and disabled.
- Library checks covered metadata search, rating and flag shortcuts, comparison, ZIP contents, a two-page PDF, HDR file header, rejection of incompatible dimensions, invalid and valid location input, distance filtering, restore from trash, and duplicate face samples. The duplicate test does not measure recognition accuracy on unrelated real people. Other local runs exercised TIFF reopening, panorama, exposure blending, point color, focus blur, red eye, tiny and 35-megapixel images.
- Automated axe checks reported zero violations on the tested startup, library, filter, export and mobile views. Manual keyboard, screen-reader and physical device coverage remains incomplete.
- Local TLS checks passed on the HTML, JavaScript, stylesheet, worker, WASM and face script. Responses contained X-Frame-Options DENY, a restrictive CSP, nosniff, no-referrer, Permissions-Policy, same-origin COOP and CORP, and one-year HSTS with includeSubDomains. npm audit reported zero known dependency vulnerabilities at test time.

## Limits

No public host was changed. Confirm HTTPS coverage across all subdomains before rolling out HSTS. Browsers ignore the HSTS header over HTTP. See [MDN guidance](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security) and the [OWASP response header reference](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).

The browser editor still lacks the native desktop file and automation integrations, external segmentation and denoising models, map views, hardware color proofing, native HDR display and a high-bit-depth RAW export pipeline. Bracket HDR works from aligned, equally spaced sRGB renditions. Camera formats, other browsers and combinations of all tools are not exhaustively verified.
