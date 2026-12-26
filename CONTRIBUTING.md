# Contributing to Simple Photo Editor

Thanks for helping improve Simple Photo Editor. Every change must preserve the core guarantee: **editing stays 100% local in the browser, with no photo uploads and strict `default-src 'none'` CSP compatibility.**

## Setup

Prerequisites: Node.js 22.12 or newer, npm, Chrome (for Playwright browser checks), and OpenSSL (for local TLS header verification).

```bash
npm ci
npm run dev
```

Or open the repository in a Dev Container (`.devcontainer/devcontainer.json`) or run Docker (`docker compose --profile dev up dev`).

Optional environment overrides are documented in [`.env.example`](.env.example).

## Before submitting a pull request

Run the checks matching what CI enforces:

```bash
npm run lint
npm run format:check
npm run typecheck
npm run test:coverage
npm run test:mutation
npm run build
node tests/headers.mjs
```

For UI, rendering, or export changes, also run:

```bash
npm run test:browser
node tests/render.mjs
node tests/workflow.mjs
```

## Coding & architecture conventions

- **Ship tests with changes:** Every new feature or bug fix arrives with focused tests in `tests/*.test.ts`. Keep commits small and single-purpose.
- **File size guideline:** Keep first-party files in `src/` under 400 lines. When a module grows past that ceiling, extract a cohesive engine helper, store slice, or child component.
- **Boundary validation:** All untrusted inputs (XMP XML, JSON presets, `.lcpreset`, backup ZIPs, offline tile ZIPs, GeoNames TSV, CLI/MCP arguments) must validate through `src/engine/validate.ts` and enforce size/entry limits before processing.
- **Theme fidelity:** Use semantic CSS tokens from `src/styles/tokens.css` rather than hardcoded light-only hex colors. Respect `prefers-color-scheme`, manual override via `src/engine/theme.ts`, `prefers-reduced-motion`, and a 2px `--focus-ring` with 2px offset.
- **Privacy & CSP:** Never introduce inline scripts, inline styles, external CDN fetches, or telemetry.

## Vendored third-party bundles

Two large third-party files live in `public/` intentionally so the app works completely offline under `default-src 'none'`:

| Path | Upstream & Version | License | Notes |
|---|---|---|---|
| `public/lightcraft/lightcraft_web.js` + `lightcraft_web_bg.wasm` | LightCraft 0.23.0 (`lightcraft-web-0.23.0.zip`, SHA-256 `faacfa9880e271130ddb2fa7f732a0fa5c9a10ce9cabe1b9aa8b193b4e60ed27`) | MIT / Apache-2.0 | Do not hand-edit; see `public/lightcraft/NOTICE` and font OFL files. |
| `public/models/*.bin` + manifests | `@vladmandic/face-api` 1.7.15 | MIT | Weights loaded on demand when face matching runs; library is dynamically imported from npm (`@vladmandic/face-api`) rather than vendored. See `public/models/LICENSE`. |

Both directories and `src/data/*.json` are marked in `.gitattributes` (`linguist-vendored` / `linguist-generated`) so diff views and LOC counts reflect first-party source code.

## Dependency freshness & update cadence

- **Automated checks:** Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and GitHub Actions updates, grouping dev dependencies.
- **Security gate:** Every push and PR runs `npm audit --audit-level=high` in CI.
- **Monthly review:** Once a month, review major dependency upgrades (e.g. React, ESLint, Vite, TypeScript) individually against `npm run check` and update `package-lock.json` via `npm ci`-verified commits.
- **Single lockfile policy:** Only `package-lock.json` is committed. Always install with `npm ci` in CI and fresh clones.
