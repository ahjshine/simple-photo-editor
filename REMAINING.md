# Remaining work

This checklist tracks known gaps in the browser editor against the LightCraft 0.23.0 and Lightroom Android references. Keep tools in the existing editor and use the same history, preview and export pipeline. This is a working backlog, not a complete feature-by-feature audit.

## Release checks

- [ ] Confirm the deployment host and domain. Serve the build at the web root and check that all subdomains support HTTPS before enabling the configured one-year HSTS policy.
- [ ] Verify all eight response headers on public pages, assets and errors. Confirm Brotli negotiation for WASM, fallback for other clients, correct MIME types and cache revalidation after upgrades.
- [ ] Run the full check suite in CI with Chrome, Node and OpenSSL. Record field performance after release, including INP and time to first RAW preview.
- [ ] Review redistribution rights for catalogue material, face model weights and bundled third-party assets before public release.

## Editing and output

- [ ] Compare the remaining LightCraft and Lightroom features against a versioned checklist. Distinguish native-only features from browser features and document unsupported controls.
- [ ] Add a high-bit-depth RAW-to-export path, wide-gamut color management, ICC soft proofing and HDR display support. Current bracket HDR estimates radiance from 8-bit sRGB frames.
- [ ] Add automatic bracket alignment, exposure metadata handling and motion deghosting. Test uneven exposure spacing, clipped highlights and moving subjects.
- [ ] Extend panorama stitching beyond level horizontal sweeps with translation. Add projection correction and multi-row alignment.
- [ ] Add model-based subject and sky segmentation and AI denoising. Validate mask boundaries and detail preservation on varied photos.
- [ ] Extend XMP and LightCraft preset interchange. Support selecting presets from multi-preset files and report unsupported settings before applying them.
- [ ] Check the 111 captured recipes for missing values. Obtain reference pairs to validate the 98 interpretations and investigate the 17 reference-only demos.

## Library and desktop workflows

- [ ] Add an interactive map and GPS track matching. The library currently supports EXIF coordinates, manual entry and a 25 km proximity filter.
- [ ] Extend face matching to reviewed per-face tags and grouping. Measure false matches and missed matches on consented examples. Keep processing local.
- [ ] Add library backup, restore and migration from earlier embedded LightCraft libraries. Test storage quota errors and interrupted imports.
- [ ] Evaluate native folder synchronization, filesystem integrations and CLI or MCP automation separately from the browser UI.

## Verification and performance

- [ ] Test Safari, Firefox, physical phones and tablets, keyboard-only operation and screen readers. Automated accessibility checks covered five Chrome views.
- [ ] Compare rendered pixels against approved reference images for every control and profile. Worker acceptance and output dimensions alone do not establish visual accuracy.
- [ ] Expand the camera fixture set beyond synthetic DNG and TIFF. Include real RAW files, embedded lens profiles, EXIF orientation, transparency and high-resolution memory limits.
- [ ] Profile slider latency, large libraries, face scans and batch exports. Reduce the remaining throttled mobile startup tasks over 50 ms.
- [ ] Add more failure tests for cancelled jobs, worker crashes, stale previews, save conflicts and failed exports.

## Reproduce the baseline

Run `npm ci` and `npm run check`. See [the local verification report](VERIFICATION.md) for measured results and test limits.
