import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CUSTOM_FONTS,
  MAX_FONT_BYTES,
  deriveFontFamilyName,
  formatCanvasFontFamily,
  hasAllowedFontExtension,
  validateFontFile,
} from '../src/engine/customFonts.ts';

test('hasAllowedFontExtension accepts only ttf, otf, woff, woff2', () => {
  assert.equal(hasAllowedFontExtension('MyFont.ttf'), true);
  assert.equal(hasAllowedFontExtension('MyFont.OTF'), true);
  assert.equal(hasAllowedFontExtension('MyFont.woff'), true);
  assert.equal(hasAllowedFontExtension('MyFont.woff2'), true);
  assert.equal(hasAllowedFontExtension('script.js'), false);
  assert.equal(hasAllowedFontExtension('photo.png'), false);
  assert.equal(hasAllowedFontExtension('noext'), false);
});

test('validateFontFile checks extension, size limits, and max font count', () => {
  assert.equal(validateFontFile({ name: 'Display.woff2', size: 1024 }, 0), null);
  assert.match(validateFontFile({ name: 'bad.svg', size: 1024 }, 0) ?? '', /ttf|otf|woff/i);
  assert.match(validateFontFile({ name: 'empty.ttf', size: 0 }, 0) ?? '', /empty/i);
  assert.match(validateFontFile({ name: 'huge.ttf', size: MAX_FONT_BYTES + 1 }, 0) ?? '', /16 MB/);
  assert.match(
    validateFontFile({ name: 'extra.otf', size: 1024 }, MAX_CUSTOM_FONTS) ?? '',
    /up to/,
  );
});

test('deriveFontFamilyName sanitizes CSS tokens and deduplicates built-in and custom names', () => {
  assert.equal(deriveFontFamilyName('Playfair_Display-Bold.woff2', []), 'Playfair Display Bold');
  assert.equal(deriveFontFamilyName('Bad"Name;{}()<>\\test\x00.ttf', []), 'BadNametest');
  assert.equal(deriveFontFamilyName('"".ttf', []), 'Custom Font');
  assert.equal(deriveFontFamilyName('Inter.ttf', []), 'Inter 2');
  assert.equal(deriveFontFamilyName('georgia.otf', []), 'georgia 2');
  assert.equal(deriveFontFamilyName('MyFont.woff2', ['MyFont']), 'MyFont 2');
  assert.equal(deriveFontFamilyName('MyFont.woff2', ['MyFont', 'MyFont 2']), 'MyFont 3');
});

test('formatCanvasFontFamily quotes custom names safely and preserves system-ui', () => {
  assert.equal(formatCanvasFontFamily('system-ui'), 'system-ui, sans-serif');
  assert.equal(formatCanvasFontFamily('Inter'), '"Inter", system-ui, sans-serif');
  assert.equal(formatCanvasFontFamily('My "Bad";Font'), '"My BadFont", system-ui, sans-serif');
  assert.equal(formatCanvasFontFamily('""'), '"Inter", system-ui, sans-serif');
});
