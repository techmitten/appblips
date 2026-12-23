import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { buildHtmlProjectZip, latestProjectVersion, packageProjectForAndroid } from '../src/lib/androidProjectZip.js';
import { isAndroidBuildableProject, isImportedProject } from '../src/lib/constants.js';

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
  assert.deepEqual(
    latestProjectVersion({ ...proj, currentVersionIndex: 2 }),
    { files: { 'index.html': '<h1>v2</h1>' } },
  );
  assert.equal(latestProjectVersion({ versions: [] }), null);
  assert.equal(latestProjectVersion({ versions: [{ editMode: 'ask', files: {} }] }), null);
  assert.equal(latestProjectVersion({ versions: [{ editMode: 'clarify', files: {} }] }), null);
  assert.equal(latestProjectVersion({ versions: [{ chatMode: 'ask' }] }), null);
  assert.equal(latestProjectVersion({ versions: [{ files: { 'index.html': '   ' } }] }), null);
  assert.equal(latestProjectVersion({ versions: [{ files: { 'about.html': '<h1>About</h1>' } }] }), null);
});

test('isAndroidBuildableProject excludes chat-only, agent, imported, and retired projects', () => {
  assert.equal(isAndroidBuildableProject(null), false);
  assert.equal(isAndroidBuildableProject({ studioMode: 'app', versions: [] }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'app',
    currentVersionIndex: 0,
    versions: [{ editMode: 'ask', chatMode: 'ask', files: {}, reply: 'Hi!' }],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'website',
    currentVersionIndex: 1,
    versions: [
      { editMode: 'clarify', files: {}, reply: 'What kind?' },
      { editMode: 'clarify', files: {}, reply: 'Got it, any colors?' },
    ],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'app',
    currentVersionIndex: 0,
    versions: [
      { editMode: 'clarify', files: {} },
      { editMode: 'full-generation', files: { 'index.html': '<h1>App</h1>' } },
    ],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'agent',
    versions: [{ files: { 'index.html': '<h1>Agent</h1>' } }],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'codebase',
    versions: [{ files: { 'index.html': '<h1>Vite</h1>' } }],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'website',
    versions: [{ editMode: 'import', editSummary: 'Imported website', files: { 'index.html': '<h1>Hi</h1>' } }],
  }), false);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'app',
    currentVersionIndex: 1,
    versions: [
      { editMode: 'clarify', files: {} },
      { editMode: 'full-generation', files: { 'index.html': '<h1>Built App</h1>' } },
    ],
  }), true);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'website',
    currentVersionIndex: 1,
    versions: [
      { editMode: 'full-generation', files: { 'index.html': '<h1>Diner</h1>' } },
      { editMode: 'ask', files: { 'index.html': '<h1>Diner</h1>' } },
    ],
  }), true);
  assert.equal(isAndroidBuildableProject({
    studioMode: 'game',
    versions: [{ code: '<h1>Game</h1>' }],
  }), true);
});

test('isImportedProject spots imported sites and uploads', () => {
  assert.equal(isImportedProject({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Imported website', files: {} }, { editMode: 'surgical' }] }), true);
  assert.equal(isImportedProject({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Remixed project', files: {} }] }), false);
  assert.equal(isImportedProject({ uploadedFile: { name: 'site.zip' } }), true);
  assert.equal(isImportedProject({ studioMode: 'app', versions: [{ code: '<h1>Hi</h1>' }] }), false);
  assert.equal(isImportedProject(null), false);
});

test('packageProjectForAndroid refuses imported, retired, and chat-only projects', async () => {
  await assert.rejects(
    packageProjectForAndroid({ studioMode: 'website', versions: [{ editMode: 'import', editSummary: 'Imported website', files: { 'index.html': '<h1>Hi</h1>' } }] }),
    /Imported projects/,
  );
  await assert.rejects(packageProjectForAndroid({ uploadedFile: { name: 'site.zip' } }), /Imported projects/);
  await assert.rejects(packageProjectForAndroid({ studioMode: 'codebase', versions: [{ tree: {} }] }), /no longer supported/);
  await assert.rejects(
    packageProjectForAndroid({ studioMode: 'app', versions: [{ editMode: 'ask', files: {} }] }),
    /no built version/,
  );
  await assert.rejects(
    packageProjectForAndroid({ studioMode: 'app', versions: [{ editMode: 'clarify', files: {} }] }),
    /no built version/,
  );
});
