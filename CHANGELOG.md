# Changelog

All notable changes to Simple Photo Editor are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Dark theme derived from `DESIGN.dark.md` charcoal tonal tokens (`#0B0B0F` canvas, `#15151B` / `#1D1D25` / `#24242E` surfaces, `#F0F1F6` text, `#2563EB` primary, `#8AB0FF` links and focus ring, flat 1px borders, `color-scheme: dark`, dynamic `theme-color`).
- Manual Light/Dark theme toggle in the desktop sidebar and mobile toolbar that persists in `localStorage` and overrides `prefers-color-scheme`.
- `src/engine/theme.ts` and `tests/theme.test.ts` covering theme resolution, persistence, and storage error resilience.
- `VITE_BASE` build configuration so the app deploys cleanly at both `/` (Docker / local preview) and `/editor/` (GitHub Pages).
- Coverage threshold enforcement (lines >= 85%, branches >= 75%, functions >= 75%) and LCOV report output in `npm run test:coverage` and CI artifacts.
- Optional GitHub Pages deploy stage in `.github/workflows/ci.yml` gated behind `ENABLE_PAGES_DEPLOY`.
- `.gitattributes` marking vendored LightCraft/face-api bundles and generated data files.
- `CONTRIBUTING.md`, `SECURITY.md`, and this `CHANGELOG.md`.

### Changed
- Split oversized first-party modules (`useEditorStore.ts`, `Library.tsx`, `ExportModal.tsx`, `presetFiles.ts`, `webglShaders.ts`, `LibraryInspector.tsx`, `CanvasStage.tsx`) into cohesive units under 400 lines each.
- Updated `src/styles/app.css` to replace hardcoded light-only surfaces, borders, map fills, histogram gradient, and modal/toast rules with theme tokens.
- Updated `src/engine/develop.ts` and `src/engine/people.ts` to resolve worker, WASM, and face-model URLs via `import.meta.env.BASE_URL`.
- Reused shared runtime validation helpers from `src/engine/validate.ts` in `src/engine/presetFiles.ts`.

## [1.0.0] - 2026-12-24

### Added
- Local-first browser photo editor powered by LightCraft 0.23.0 WebAssembly worker and WebGL preview pipeline.
- Non-destructive edit history, Develop panels (Adjust, Tone, Color, Detail, Optics, Masks, Retouch), Crop, 209 filters, Text, and Versions.
- Client-side Library with ratings, flags, color labels, stacks, smart views, GPS offline map, offline face matching, ZIP backup/restore, HDR merge, panorama stitching, Print layouts, and WebM slideshow export.
- Multi-format export (JPEG, HDR JPEG with ISO 21496-1 gain map, PNG, WebP, AVIF, JXL, TIFF 8/16/32f, 16-bit Linear DNG, Radiance HDR, flat PSD).
- ESLint, Prettier, strict TypeScript, Docker/Compose/nginx, devcontainer, `.env.example`, Dependabot, GitHub Actions CI, structured client logger, input validation helpers, CLI, and stdio MCP server.
- 64 automated unit, binary, formal-model, CLI, and MCP tests plus 14 mutation checks and Playwright/axe/CSP/HTTPS verification scripts.
