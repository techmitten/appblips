// Run: node --test testing/testExportMarker.js
// AppBlips export marker helpers (src/lib/exportMarker.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EXPORT_FORMAT, EXPORT_VERSION, NEWER_VERSION_ERROR, NOT_APPBLIPS_ERROR,
  buildExportManifest, parseExportManifest, parseHtmlExportMarker,
  stampHtmlExportMarker, stripHtmlExportMarker,
} from '../src/lib/exportMarker.js';

test('buildExportManifest and parseExportManifest round-trip all supported studios', () => {
  for (const studio of ['app', 'website', 'game', 'codebase']) {
    const text = buildExportManifest(studio);
    assert.deepEqual(parseExportManifest(text), { version: EXPORT_VERSION, studio });
  }
});

test('parseExportManifest rejects missing, malformed, wrong format, unknown studio, and newer version', () => {
  for (const bad of [
    null, '', 'not json', '[]', '{}',
    JSON.stringify({ format: 'other', version: 1, studio: 'website' }),
    JSON.stringify({ format: EXPORT_FORMAT, version: 0, studio: 'website' }),
    JSON.stringify({ format: EXPORT_FORMAT, version: '1', studio: 'website' }),
    JSON.stringify({ format: EXPORT_FORMAT, version: 1, studio: 'agent' }),
  ]) {
    assert.throws(() => parseExportManifest(bad), (err) => err.message === NOT_APPBLIPS_ERROR);
  }
  assert.throws(
    () => parseExportManifest(JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION + 1, studio: 'codebase' })),
    (err) => err.message === NEWER_VERSION_ERROR,
  );
});

test('stampHtmlExportMarker, parseHtmlExportMarker, and stripHtmlExportMarker round-trip cleanly', () => {
  for (const studio of ['app', 'website', 'game']) {
    const html = '<!doctype html><html><head><title>Hi</title></head><body><h1>Hi</h1></body></html>';
    const stamped = stampHtmlExportMarker(html, studio);
    assert.deepEqual(parseHtmlExportMarker(stamped), { version: EXPORT_VERSION, studio });
    // Re-stamping does not duplicate the meta tag.
    const restamped = stampHtmlExportMarker(stamped, studio);
    assert.equal((restamped.match(/appblips-export/g) || []).length, 1);
    assert.equal(stripHtmlExportMarker(stamped), html);
  }
  // Works on HTML without <head> and with reversed attribute order.
  const fragment = stampHtmlExportMarker('<h1>Hi</h1>', 'game');
  assert.deepEqual(parseHtmlExportMarker(fragment), { version: EXPORT_VERSION, studio: 'game' });
  assert.equal(stripHtmlExportMarker(fragment), '<h1>Hi</h1>');
  assert.deepEqual(
    parseHtmlExportMarker('<head><meta content="v1;studio=app" name="appblips-export"></head>'),
    { version: 1, studio: 'app' },
  );
});

test('parseHtmlExportMarker rejects non-AppBlips HTML, invalid studios, and newer versions', () => {
  for (const bad of [
    '<!doctype html><html><body><h1>Third party</h1></body></html>',
    '<meta name="appblips-export" content="invalid">',
    '<meta name="appblips-export" content="v1;studio=codebase">',
    '<meta name="appblips-export" content="v0;studio=app">',
  ]) {
    assert.throws(() => parseHtmlExportMarker(bad), (err) => err.message === NOT_APPBLIPS_ERROR);
  }
  assert.throws(
    () => parseHtmlExportMarker('<meta name="appblips-export" content="v2;studio=website">'),
    (err) => err.message === NEWER_VERSION_ERROR,
  );
});
