import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { buildHtmlProjectZip, latestProjectVersion } from '../src/lib/androidProjectZip.js';

test('buildHtmlProjectZip packages HTML files and binary assets', () => {
  const zipBytes = buildHtmlProjectZip(
    {
      'index.html': '<!doctype html><h1>Hello</h1>',
      'styles.css': 'body { color: green; }',
    },
    [{ path: 'images/logo.png', bytes: new Uint8Array([137, 80, 78, 71]) }],
  );
  const files = unzipSync(zipBytes);
  assert.equal(strFromU8(files['index.html']), '<!doctype html><h1>Hello</h1>');
  assert.equal(strFromU8(files['styles.css']), 'body { color: green; }');
  assert.deepEqual([...files['images/logo.png']], [137, 80, 78, 71]);
});

test('buildHtmlProjectZip throws when index.html is missing', () => {
  assert.throws(() => buildHtmlProjectZip({ 'about.html': '<h1>About</h1>' }), /index\.html/);
});

test('latestProjectVersion picks currentVersionIndex or latest code version', () => {
  const proj = {
    currentVersionIndex: 1,
    versions: [
      { code: '<h1>v1</h1>' },
      { files: { 'index.html': '<h1>v2</h1>' } },
      { chatMode: 'ask' },
    ],
  };
  assert.deepEqual(latestProjectVersion(proj), { files: { 'index.html': '<h1>v2</h1>' } });
  assert.equal(latestProjectVersion({ versions: [] }), null);
});
