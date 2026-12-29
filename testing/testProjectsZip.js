// "Download all projects" .zip (src/lib/projectsZip.js).
// Run: node --test testing/testProjectsZip.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { buildProjectsZip, projectsZipName } from '../src/lib/projectsZip.js';

const NOW = new Date('2026-11-28T10:00:00Z');
const ROOT = 'aicodezero-projects-2026-11-28/';
const IMG_HASH = 'a'.repeat(64);
const TXT_HASH = 'b'.repeat(64);
const ASSET_HASH = 'c'.repeat(64);

const blobs = new Map([
  [IMG_HASH, new Uint8Array([1, 2, 3])],
  [TXT_HASH, new TextEncoder().encode('export default 1;')],
  [ASSET_HASH, new Uint8Array([9, 9])],
]);

const run = async (rows) => {
  const loaded = [];
  const result = await buildProjectsZip(rows, {
    loadBlobs: async (id, hashes) => { loaded.push([id, [...hashes]]); },
    bytesOf: (hash) => blobs.get(hash),
    transformPage: (html) => `<!-- x -->${html}`,
    now: NOW,
  });
  const files = result.zip ? unzipSync(result.zip) : {};
  return { ...result, files, loaded };
};

test('the current version of each project lands in its own folder', async () => {
  const { files, projects, loaded } = await run([
    {
      id: '1', name: 'My Shop',
      data: {
        studioMode: 'website', currentVersionIndex: 0,
        versions: [{ files: { 'index.html': '<img src="images/logo.png">', 'about.html': '<p>about</p>' } }, { files: { 'index.html': 'newer, not current' } }],
        images: [{ hash: IMG_HASH, name: 'logo.png', type: 'image/png' }],
      },
    },
    { id: '2', name: 'my shop!', data: { studioMode: 'app', versions: [{ code: '<p>app</p>' }] } },
    { id: '3', name: 'Empty', data: { versions: [] } },
  ]);
  assert.equal(projects, 2);
  assert.deepEqual(loaded, [['1', [IMG_HASH]]], 'only a project with images loads any');
  assert.deepEqual(Object.keys(files).sort(), [
    `${ROOT}my-shop-2/.appblips.json`,
    `${ROOT}my-shop-2/index.html`,
    `${ROOT}my-shop/.appblips.json`,
    `${ROOT}my-shop/about.html`,
    `${ROOT}my-shop/images/logo.png`,
    `${ROOT}my-shop/index.html`,
  ]);
  assert.equal(strFromU8(files[`${ROOT}my-shop/index.html`]), '<meta name="appblips-export" content="v1;studio=website">\n<!-- x --><img src="images/logo.png">');
  assert.equal(strFromU8(files[`${ROOT}my-shop-2/index.html`]), '<meta name="appblips-export" content="v1;studio=app">\n<!-- x --><p>app</p>');
  assert.equal(JSON.parse(strFromU8(files[`${ROOT}my-shop/.appblips.json`])).studio, 'website');
  assert.equal(JSON.parse(strFromU8(files[`${ROOT}my-shop-2/.appblips.json`])).studio, 'app');
  assert.deepEqual([...files[`${ROOT}my-shop/images/logo.png`]], [1, 2, 3]);
});

test('React + Vite projects (no longer supported) are left out', async () => {
  const { zip, projects } = await run([{
    id: 'cb', name: 'Imported',
    data: {
      studioMode: 'codebase', currentVersionIndex: 0,
      versions: [{ tree: { 'src/main.js': TXT_HASH }, assets: { 'public/a.png': ASSET_HASH } }],
    },
  }]);
  assert.equal(zip, null);
  assert.equal(projects, 0);
});

test('no projects means no zip', async () => {
  const { zip, projects } = await run([]);
  assert.equal(zip, null);
  assert.equal(projects, 0);
  assert.equal(projectsZipName(NOW), 'aicodezero-projects-2026-11-28');
});

test('images whose file is gone are named, not dropped in silence', async () => {
  const gone = { hash: 'd'.repeat(64), name: 'gone.png', type: 'image/png' };
  const unused = { hash: 'e'.repeat(64), name: 'unused.png', type: 'image/png' };
  for (const singleFile of [false, true]) {
    const { missing, projects } = await run([{
      id: '1', name: 'My Shop',
      data: { studioMode: 'website', singleFile, versions: [{ files: { 'index.html': '<img src="images/logo.png"><img src="images/gone.png">' } }], images: [{ hash: IMG_HASH, name: 'logo.png', type: 'image/png' }, gone, unused] },
    }]);
    assert.equal(projects, 1);
    assert.deepEqual(missing, [{ project: 'My Shop', path: 'images/gone.png' }]);
  }
});
