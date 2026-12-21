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

- Latest full check run (21 Dec 2026 — upstream parity expansion pass) passed with **41/41 tests** (`tests/math.test.ts`, `tests/extra.test.ts`, `tests/model.test.ts`, `tests/enhance.test.ts`, `tests/upstream-parity.test.ts`), **14/14 mutants**, **88.48% line / 75.68% branch / 65.25% func** Node unit coverage (`geocode.ts` 100%, `printLayout.ts` 93.33%, `encoders.ts` 83.79%, `commandRegistry.ts` 79.28%), **0 npm audit vulnerabilities**, clean DOM-sink/external-HTTP scan, clean production build (`tsc -b && vite build`, 3.47 s after CSS polish), **6/6 HTTPS TLS + Brotli WASM checks**, **209 WebGL + 209 CPU filters + 211 LightCraft worker runs**, **0 axe violations** across `startup`, `library`, `filters`, `export`, and `mobile`, **0 CSP violations**, **0 console/page errors**, and **0 external network requests**.
- Additional live Playwright feature audit exercised: `CommandPalette` → `JSONL command console` (5 lines: 3 ok, 2 rejected), binary downloads (`TIFF 16` 3,411,384 B, `Float TIFF` 6,822,584 B, `Linear DNG` 2,558,752 B, `HDR` 1,722,705 B), `AVIF` fallback notice to PNG when unsupported by headless Chrome (`"This browser couldn't encode AVIF, so it saved as PNG."`), `Watch folder` unsupported fallback + live mock `DirectoryHandle` import & stop (`window.showDirectoryPicker` reported `'function'` on `http://127.0.0.1`), offline reverse geocoding (`Tokyo, JP`) + custom GeoNames TSV import (`Testburg`), `5×7 in` landscape `picturePackage` PDF (`263,688 B`), **AV1 WebM** slideshow video export (`slideshow-av1.webm`, `67,978 B`, EBML magic verified), and mobile `390×844` `ExportModal` (`overflow=false`, `axe=[]`).
- Visual screenshot inspection (`desktop-library.png`, `desktop-export-modal.png`, `desktop-jsonl-console.png`, `mobile-export-modal.png`) caught two CSS polish defects and verified their fixes: `.library-actions input:not([hidden])` had stretched checkboxes to `min-width: 112px` (fixed with `:not([type='checkbox'])` + `flex: 0 0 auto`), and the 10-button `ExportModal` format grid left an orphan `Flat PSD` row (changed to responsive `.export-format-grid`: `5×2` desktop, `2×5` mobile `≤560px`).
- Measured cold-start performance on the updated build (`tests/measure.mjs`, 3 fresh Chrome contexts per config, cache disabled):
  - Desktop (`1360 × 850`): **88 ms median LCP** (samples: 168, 84, 88 ms), **0 CLS**, **0 long tasks**, **211,600 bytes** transferred.
  - Throttled mobile (`390 × 844`, 4× CPU, 80 ms latency, 1 MB/s): **572 ms median LCP** (samples: 584, 572, 568 ms), **0 CLS**, max task **107–110 ms**, **211,600 bytes** transferred.
- Previous baseline QA pass (21 Dec 2026) passed 21/21 unit tests, 14/14 mutants, 52 ms desktop / 436 ms mobile median LCP, and eliminated 19 bugs:
  - **BUG-01 (HIGH):** Export format switching produced double/triple dots (`..png`, `...tif`, `....psd`) because `extension()` already included a leading dot. Fixed in `ExportModal.tsx` with regression test.
  - **BUG-04C (HIGH):** Keyboard resize on all 8 crop handles bubbled into `.crop-box` `move`, completely breaking keyboard crop resizing; `w`/`n` handles also drifted at minimum size. Fixed in `CanvasStage.tsx` with `stopPropagation()` and anchor clamping.
  - **BUG-05 (HIGH):** `openFile` lacked a staleness serial guard (race condition closing newer bitmaps); `jumpToHistory` left dangling `selectedTextId` (reproduced by 400-step random state machine model at step 28); `discardSession` left `saveTimer`/`developed`/`developing` active. Fixed in `useEditorStore.ts`.
  - **BUG-06A/B/C/D/F/G (MEDIUM–HIGH):** Library `storage()` missing `onerror` + DB close; stale `items` closure in `update()`; uncontrolled `People` input losing batch-tag sync; file inputs not cleared on early return / import; shallow clone in `sync`; `Backup & migrate` hidden in empty library. Fixed in `Library.tsx`.
  - **BUG-07 (HIGH):** Right-to-left panorama `matchSeamExposure` sampled wrong edges; missing `out.height < 1` vertical guard; `hdr()` required actual EV spread (`>= 0.05`) before trusting EXIF EV deltas. Fixed in `collection.ts`.
  - **BUG-10/11/14/15 (LOW–MEDIUM):** `ConfirmReplaceModal` `Escape` handler; native color picker commit on change; `Local.tsx` safe `remove()` & clamped `sample()`; mobile `DevelopPanel` sheet close button; `HelpModal` now lists all 11 tool shortcuts.
  - **BUG-12 (HIGH):** `inferMimeType` mapped RAW/TIFF/AVIF/JXL files to `image/jpeg`; `develop.ts` `finally` cleanup could mask the original worker error. Fixed in `imageLoader.ts` & `develop.ts`.
  - **BUG-13 (MEDIUM):** Backup manifest allowed duplicate IDs and unvalidated `versions[i].state`. Fixed in `backup.ts`.
  - **BUG-16 (MEDIUM):** Three XMP mappings (`detail.nr_luminance_detail`, `detail.nr_luminance_contrast`, `calibration.shadow_tint`) missed `controls.json` paths (`detail.nr_detail`, `detail.nr_contrast`, `calibration.shadows_tint`), and non-word keys threw instead of reporting unsupported. Fixed in `presetFiles.ts`.
  - **BUG-17 (HIGH):** Centered bottom `.toast-stack` intercepted clicks on `ExportModal`'s primary button when a persistent error toast was open. Repositioned to top-center in `app.css`.
  - **BUG-18/19 (LOW):** Clamped `autoTone()` values, guarded negative `lensBlur` radius, added explicit `rel="noopener noreferrer"` on `FilterStrip` external link, reset pinch `initial` on `touchend`/`touchcancel`, and snapshotted fresh store state / guarded negative KB limit in `ExportModal`.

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
