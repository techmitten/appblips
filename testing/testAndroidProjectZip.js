import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { buildHtmlProjectZip, latestProjectVersion, packageProjectForAndroid } from '../src/lib/androidProjectZip.js';
import { canBuildForAndroid, isImportedProject } from '../src/lib/constants.js';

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

test('isImportedProject spots imported codebases, imported sites and uploads', () => {
  assert.equal(isImportedProject({ studioMode: 'codebase', codebase: { importedAt: '2026-01-01T00:00:00Z' }, versions: [] }), true);
  assert.equal(isImportedProject({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Imported website', files: {} }, { editMode: 'surgical' }] }), true);
  assert.equal(isImportedProject({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Remixed project', files: {} }] }), false);
  assert.equal(isImportedProject({ uploadedFile: { name: 'site.zip' } }), true);
  assert.equal(isImportedProject({ studioMode: 'app', versions: [{ code: '<h1>Hi</h1>' }] }), false);
  assert.equal(isImportedProject({ studioMode: 'codebase', codebase: { route: '/' }, versions: [{ editMode: 'full' }] }), false);
  assert.equal(isImportedProject(null), false);
});

test('packageProjectForAndroid refuses imported projects', async () => {
  await assert.rejects(
    packageProjectForAndroid({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Imported website', files: { 'index.html': '<h1>Hi</h1>' } }] }),
    /can be built for Android/,
  );
  await assert.rejects(packageProjectForAndroid({ uploadedFile: { name: 'site.zip' } }), /can be built for Android/);
  await assert.rejects(
    packageProjectForAndroid({ studioMode: 'codebase', versions: [{ files: { 'package.json': '{}' } }] }),
    /Multi-file/,
  );
});

test('canBuildForAndroid allows App, Website and Game projects made in AppBlips only', () => {
  const made = { versions: [{ code: '<h1>Hi</h1>' }] };
  for (const mode of ['app', 'website', 'game', undefined]) assert.equal(canBuildForAndroid({ ...made, studioMode: mode }), true, mode);
  assert.equal(canBuildForAndroid({ ...made, studioMode: 'codebase' }), false);
  assert.equal(canBuildForAndroid({ ...made, studioMode: 'agent' }), false);
  assert.equal(canBuildForAndroid({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Imported website' }] }), false);
  assert.equal(canBuildForAndroid({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Remixed project' }] }), true);
  assert.equal(canBuildForAndroid(null), false);
});
