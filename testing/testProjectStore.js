// Desktop on-disk project store (electron/projectStore.js) and provider store
// (electron/providerStore.js). Run: node --test testing/testProjectStore.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProjectStore, folderNameFor, validateRow } from '../electron/projectStore.js';
import { createProviderStore } from '../electron/providerStore.js';

const row = (id, name, extra = {}) => ({
  id,
  name,
  updatedAt: extra.updatedAt || new Date().toISOString(),
  data: {
    versions: extra.versions || [{ files: { 'index.html': `<h1>${name}</h1>` } }],
    currentVersionIndex: 0,
  },
});

async function withStore(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'aicodezero-store-'));
  const store = createProjectStore({ root: join(dir, 'Projects'), orphanDir: join(dir, 'app-data') });
  try {
    await fn(store, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('folder names are valid on every OS', () => {
  assert.equal(folderNameFor('My Todo App'), 'My Todo App');
  assert.equal(folderNameFor('a/b\\c:d*e?"f<g>h|i'), 'abcdefghi');
  assert.equal(folderNameFor('  spaced   out  '), 'spaced out');
  assert.equal(folderNameFor('trailing dots...'), 'trailing dots');
  assert.equal(folderNameFor('CON'), 'CON_');
  assert.equal(folderNameFor('..'), 'Untitled app');
  assert.equal(folderNameFor(''), 'Untitled app');
  assert.equal(folderNameFor('x'.repeat(200)).length, 80);
});

test('rows from IPC are validated, ids cannot traverse paths', () => {
  assert.equal(validateRow(row('123', 'ok')), null);
  assert.ok(validateRow(row('../evil', 'x')));
  assert.ok(validateRow(row('a/b', 'x')));
  assert.ok(validateRow({ id: '1', name: 'x', data: [] }));
  assert.ok(validateRow(null));
});

test('save writes project.json and the site mirror; list reads it back', () => withStore(async (store) => {
  await store.save(row('1', 'My App'));
  const dir = join(store.root, 'My App');
  assert.ok(existsSync(join(dir, 'project.json')));
  assert.equal(await readFile(join(dir, 'site', 'index.html'), 'utf8'), '<h1>My App</h1>');
  const [{ row: loaded, appData }] = await store.list();
  assert.equal(loaded.id, '1');
  assert.equal(appData, null);
  // no temp files left behind
  assert.deepEqual((await readdir(dir)).sort(), ['project.json', 'site']);
}));

test('legacy code-only versions mirror as index.html; removed pages are pruned', () => withStore(async (store) => {
  await store.save(row('1', 'Site', { versions: [{ files: { 'index.html': 'a', 'about.html': 'b' } }] }));
  const site = join(store.root, 'Site', 'site');
  assert.deepEqual((await readdir(site)).sort(), ['about.html', 'index.html']);
  await store.save(row('1', 'Site', { versions: [{ code: 'legacy' }] }));
  assert.deepEqual(await readdir(site), ['index.html']);
  assert.equal(await readFile(join(site, 'index.html'), 'utf8'), 'legacy');
}));

test('name collisions get a suffix; renaming moves the folder', () => withStore(async (store) => {
  await store.save(row('1', 'Game'));
  await store.save(row('2', 'Game'));
  assert.deepEqual((await readdir(store.root)).sort(), ['Game', 'Game (2)']);
  await store.save(row('2', 'Racer'));
  assert.deepEqual((await readdir(store.root)).sort(), ['Game', 'Racer']);
  // Re-saving under the same name keeps the folder (also case-only changes).
  await store.save(row('1', 'game'));
  assert.deepEqual((await readdir(store.root)).sort(), ['Racer', 'game']);
}));

test('app data follows the project: orphan first, adopted on first save', () => withStore(async (store, dir) => {
  await store.saveAppData('draft', { score: '1' });
  await store.saveAppData('7', { score: '2' });
  assert.ok(existsSync(join(dir, 'app-data', '7.json')));
  // Same queue: the save lands before the app data write that follows it.
  const saving = store.save(row('7', 'Seven'));
  const writing = store.saveAppData('7', { score: '3' });
  await Promise.all([saving, writing]);
  assert.ok(!existsSync(join(dir, 'app-data', '7.json')));
  assert.deepEqual(JSON.parse(await readFile(join(store.root, 'Seven', 'app-data.json'), 'utf8')), { score: '3' });
  assert.deepEqual(await store.orphanAppData(), { draft: { score: '1' } });
  await store.saveAppData('7', null);
  assert.ok(!existsSync(join(store.root, 'Seven', 'app-data.json')));
}));

test('remove deletes the folder (via trash when provided)', () => withStore(async (store, dir) => {
  const trashed = [];
  const withTrash = createProjectStore({ root: store.root, orphanDir: join(dir, 'app-data'), trash: async (p) => { trashed.push(p); await rm(p, { recursive: true }); } });
  await withTrash.save(row('1', 'Doomed'));
  await withTrash.remove('1');
  assert.equal(trashed.length, 1);
  assert.deepEqual(await readdir(withTrash.root), []);
  await assert.rejects(withTrash.remove('../x'));
}));

test('scan ignores junk and keeps the newer of two copies of a project', () => withStore(async (store) => {
  await store.save(row('1', 'Original', { updatedAt: '2026-01-01T00:00:00.000Z' }));
  const copy = join(store.root, 'Copy');
  await mkdir(copy, { recursive: true });
  await writeFile(join(copy, 'project.json'), JSON.stringify(row('1', 'Copy', { updatedAt: '2026-05-01T00:00:00.000Z' })));
  await mkdir(join(store.root, 'Not a project'));
  await writeFile(join(store.root, 'stray.txt'), 'hi');
  const projects = await store.list();
  assert.equal(projects.length, 1);
  assert.equal(projects[0].row.name, 'Copy');
}));

test('changeRoot can move every project to a new folder', () => withStore(async (store, dir) => {
  await store.save(row('1', 'One'));
  await store.save(row('2', 'Two'));
  const target = join(dir, 'Elsewhere');
  await mkdir(join(target, 'One'), { recursive: true }); // name already taken there
  const moved = await store.changeRoot(target, { move: true });
  assert.equal(moved, 2);
  assert.equal(store.root, target);
  assert.deepEqual((await readdir(target)).sort(), ['One', 'One (2)', 'Two']);
  assert.deepEqual((await store.list()).map((p) => p.row.id).sort(), ['1', '2']);
}));

// A stand-in for Electron's safeStorage.
const fakeCrypto = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(`enc:${s}`),
  decryptString: (b) => b.toString().replace(/^enc:/, ''),
  getSelectedStorageBackend: () => 'gnome_libsecret',
});

test('provider store encrypts the key and never describes it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aicodezero-provider-'));
  try {
    const file = join(dir, 'provider.json');
    const store = createProviderStore({ file, crypto: fakeCrypto() });
    assert.equal(store.active(), null);
    await store.set({ enabled: true, id: 'openrouter', model: ' m1 ', apiKey: 'sk-secret' });
    const onDisk = await readFile(file, 'utf8');
    assert.ok(!onDisk.includes('sk-secret'));
    assert.deepEqual(store.describe(), { enabled: true, id: 'openrouter', model: 'm1', hasKey: true, weakEncryption: false, onboardingComplete: true });
    assert.deepEqual(store.active(), { id: 'openrouter', model: 'm1', apiKey: 'sk-secret' });

    // Reloads from disk; a blank key keeps the saved one.
    const reloaded = createProviderStore({ file, crypto: fakeCrypto() });
    await reloaded.set({ model: 'm2' });
    assert.equal(reloaded.active().apiKey, 'sk-secret');

    assert.equal(reloaded.keyFor('openrouter'), 'sk-secret');
    assert.equal(reloaded.keyFor('openai'), '');
    // Unsupported providers are refused.
    for (const id of ['zai', 'openai-compatible']) await assert.rejects(reloaded.set({ id }), /Unknown provider/);
    assert.equal(reloaded.active().apiKey, 'sk-secret');
    // Nor may another provider be switched on with this one's key.
    await assert.rejects(reloaded.set({ id: 'openai' }));
    assert.equal(reloaded.active().apiKey, 'sk-secret');
    assert.equal((await reloaded.set({ id: 'openai', enabled: false })).hasKey, false);

    await reloaded.clear();
    assert.equal(reloaded.describe().onboardingComplete, true);
    // Settings → Reset replays first-run setup, also after a restart.
    await reloaded.clear({ resetOnboarding: true });
    assert.equal(reloaded.describe().onboardingComplete, false);
    assert.equal(createProviderStore({ file, crypto: fakeCrypto() }).describe().onboardingComplete, false);
    assert.equal(reloaded.active(), null);

    const weak = createProviderStore({ file: join(dir, 'p2.json'), crypto: fakeCrypto(false) });
    assert.equal(weak.describe().weakEncryption, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a fresh provider store needs onboarding and a legacy file does not replay it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aicodezero-provider-first-run-'));
  try {
    const file = join(dir, 'provider.json');
    assert.equal(createProviderStore({ file, crypto: fakeCrypto() }).describe().onboardingComplete, false);
    await writeFile(file, JSON.stringify({ enabled: false, id: '', model: '', key: null }));
    assert.equal(createProviderStore({ file, crypto: fakeCrypto() }).describe().onboardingComplete, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// --- Blobs: My images and review photos, stored by content hash ---
import { createHash } from 'node:crypto';
import { utimes } from 'node:fs/promises';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const blob = (text) => ({ hash: sha(text), bytes: new TextEncoder().encode(text) });
// An app whose My images list holds these blobs.
const imagesRow = (id, name, hashes) => ({
  id,
  name,
  updatedAt: new Date().toISOString(),
  data: {
    versions: [{ files: { 'index.html': '<h1>x</h1>' } }],
    currentVersionIndex: 0,
    images: hashes.map((hash, i) => ({ hash, name: `image-${i}.jpg`, type: 'image/jpeg' })),
  },
});

test('blobs: content must match its hash; read back by id', () => withStore(async (store) => {
  await assert.rejects(store.putBlobs('1', [{ hash: sha('a'), bytes: new TextEncoder().encode('b') }]), /does not match/);
  await assert.rejects(store.putBlobs('../x', [blob('a')]), /Invalid project id/);
  await assert.rejects(store.putBlobs('1', [{ hash: 'nothex', bytes: new Uint8Array(1) }]), /Invalid blob/);
  await store.putBlobs('1', [blob('hello'), blob('world')]);
  const got = await store.getBlobs('1', [sha('hello'), sha('missing')]);
  assert.equal(got.length, 1);
  assert.equal(new TextDecoder().decode(got[0].bytes), 'hello');
  assert.equal(await store.readBlob('1', '../../etc/passwd'), null);
  assert.equal((await store.readBlob('1', sha('world'))).toString(), 'world');
}));

test('orphan blobs move in on first save', () => withStore(async (store, dir) => {
  const image = 'jpeg bytes';
  await store.putBlobs('42', [blob(image)]);
  assert.ok(existsSync(join(dir, 'app-data', 'blobs', '42', sha(image))), 'kept aside before the project has a folder');
  await store.save(imagesRow('42', 'Acme Site', [sha(image)]));
  const folder = join(store.root, 'Acme Site');
  assert.ok(existsSync(join(folder, 'blobs', sha(image))));
  assert.ok(!existsSync(join(dir, 'app-data', 'blobs', '42')), 'orphan blobs adopted');
}));

test('a React + Vite project (no longer supported) keeps its folder and blobs when saved', () => withStore(async (store) => {
  const app = 'export default 1';
  await store.putBlobs('43', [blob(app)]);
  const retired = (name) => ({ id: '43', name, updatedAt: new Date().toISOString(), data: {
    studioMode: 'codebase', versions: [{ tree: { 'src/App.tsx': sha(app) }, assets: {} }], currentVersionIndex: 0,
  } });
  await store.save(retired('Old React'));
  const folder = join(store.root, 'Old React');
  await mkdir(join(folder, 'site', 'src'), { recursive: true });
  await writeFile(join(folder, 'site', 'src', 'App.tsx'), app);
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  await utimes(join(folder, 'blobs', sha(app)), twoHoursAgo, twoHoursAgo);
  const again = createProjectStore({ root: store.root, orphanDir: join(store.root, '..', 'app-data') });
  await again.save(retired('Old React'));
  assert.equal(await readFile(join(folder, 'site', 'src', 'App.tsx'), 'utf8'), app, 'site/ left alone');
  assert.ok(existsSync(join(folder, 'blobs', sha(app))), 'its files are still referenced');
}));

test('blob GC deletes only old unreferenced blobs', () => withStore(async (store) => {
  const keep = 'keep';
  const old = 'old';
  const fresh = 'fresh';
  await store.save(imagesRow('9', 'GC', [sha(keep)]));
  await store.putBlobs('9', [blob(keep), blob(old), blob(fresh)]);
  const blobs = join(store.root, 'GC', 'blobs');
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const text of [keep, old]) await utimes(join(blobs, sha(text)), twoHoursAgo, twoHoursAgo);
  // A new store instance has no GC throttle history.
  const again = createProjectStore({ root: store.root, orphanDir: join(store.root, '..', 'app-data') });
  await again.save(imagesRow('9', 'GC', [sha(keep)]));
  assert.ok(existsSync(join(blobs, sha(keep))), 'old, but still in My images');
  assert.ok(existsSync(join(blobs, sha(fresh))), 'young unreferenced blob kept (its row may not be saved yet)');
  assert.ok(!existsSync(join(blobs, sha(old))));
}));

// --- Code review evidence: screenshots any project's review cites ---
test('review photos: GC keeps the ones a version cites', () => withStore(async (store, dir) => {
  const photo = 'jpeg bytes';
  const image = 'image';
  await store.save(imagesRow('56', 'Reviewed Gallery', [sha(image)]));
  await store.putBlobs('56', [blob(image), blob(photo)]);
  const galleryBlobs = join(store.root, 'Reviewed Gallery', 'blobs');
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  await utimes(join(galleryBlobs, sha(photo)), twoHoursAgo, twoHoursAgo);
  const cited = imagesRow('56', 'Reviewed Gallery', [sha(image)]);
  cited.data.versions[0].qualityReview = { problems: [{ photo: sha(photo) }] };
  const again = createProjectStore({ root: store.root, orphanDir: join(dir, 'app-data') });
  await again.save(cited);
  assert.ok(existsSync(join(galleryBlobs, sha(photo))));
}));

// --- Saves survive a folder that won't rename; blobs are re-checked on disk ---

test('reserved Windows names are avoided with any extension', () => {
  assert.equal(folderNameFor('con.txt'), 'con.txt_');
  assert.equal(folderNameFor('LPT1.app'), 'LPT1.app_');
  assert.equal(folderNameFor('console'), 'console');
});

test('a rename that fails keeps the save (project.json is written first)', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => withStore(async (store) => {
  const { chmod } = await import('node:fs/promises');
  await store.save(row('1', 'Before'));
  // A read-only projects folder: the project folder itself stays writable,
  // but it can't be renamed (like a folder held open on Windows).
  await chmod(store.root, 0o555);
  try {
    await store.save(row('1', 'After'));
  } finally {
    await chmod(store.root, 0o755);
  }
  assert.deepEqual(await readdir(store.root), ['Before']);
  const saved = JSON.parse(await readFile(join(store.root, 'Before', 'project.json'), 'utf8'));
  assert.equal(saved.name, 'After', 'the row was not written');
  // The next save, with the folder writable again, renames it.
  await store.save(row('1', 'After'));
  assert.deepEqual(await readdir(store.root), ['After']);
}));

test('missingBlobs reports what is not on disk, so deleted blobs are stored again', () => withStore(async (store) => {
  const kept = 'kept';
  const gone = 'gone';
  await store.putBlobs('5', [blob(kept), blob(gone)]);
  await store.save(imagesRow('5', 'Blobs', [sha(kept)]));
  assert.deepEqual(await store.missingBlobs('5', [sha(kept), sha(gone), sha('never')]), [sha('never')]);
  // An hour later the cleanup removes the unreferenced blob...
  const blobs = join(store.root, 'Blobs', 'blobs');
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  await utimes(join(blobs, sha(gone)), twoHoursAgo, twoHoursAgo);
  const again = createProjectStore({ root: store.root, orphanDir: join(store.root, '..', 'app-data') });
  await again.save(imagesRow('5', 'Blobs', [sha(kept)]));
  assert.ok(!existsSync(join(blobs, sha(gone))));
  // ...and a version that brings the content back learns it must be sent.
  assert.deepEqual(await again.missingBlobs('5', [sha(kept), sha(gone)]), [sha(gone)]);
  await again.putBlobs('5', [blob(gone)]);
  assert.deepEqual(await again.missingBlobs('5', [sha(gone)]), []);
  await assert.rejects(again.missingBlobs('../x', []), /Invalid project id/);
}));

test('writes queued during a folder move wait for it', () => withStore(async (store, dir) => {
  await store.save(row('1', 'One'));
  const target = join(dir, 'Elsewhere');
  const moving = store.changeRoot(target, { move: true });
  // Queued while the move runs: must land in the new folder.
  const saved = store.saveAppData('1', { k: 'v' });
  await moving;
  await saved;
  assert.ok(existsSync(join(target, 'One', 'app-data.json')));
  assert.ok(!existsSync(join(dir, 'Projects', 'One')));
}));

test('a damaged project.json hides only its own project and is never overwritten', () => withStore(async (store, dir) => {
  await store.save(row('1', 'Broken'));
  await store.save(row('2', 'Fine'));
  const damaged = join(store.root, 'Broken', 'project.json');
  await writeFile(damaged, '{"id":"1","na');
  const again = createProjectStore({ root: store.root, orphanDir: join(dir, 'app-data') });
  assert.deepEqual((await again.list()).map((p) => p.row.id), ['2']);
  await again.save(row('3', 'Broken'));
  assert.equal(await readFile(damaged, 'utf8'), '{"id":"1","na', 'left for the user to recover');
  assert.deepEqual((await readdir(store.root)).sort(), ['Broken', 'Broken (2)', 'Fine']);
}));

test('moving the projects folder is all or nothing', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => withStore(async (store, dir) => {
  const { chmod } = await import('node:fs/promises');
  for (const [id, name] of [['1', 'A'], ['2', 'B'], ['3', 'C']]) await store.save(row(id, name));
  const root = store.root;
  const target = join(dir, 'Elsewhere');
  // A read-only folder can't be moved to another parent.
  await chmod(join(root, 'B'), 0o555);
  try {
    await assert.rejects(store.changeRoot(target, { move: true }));
  } finally {
    await chmod(join(root, 'B'), 0o755);
  }
  assert.equal(store.root, root);
  assert.deepEqual((await readdir(root)).sort(), ['A', 'B', 'C']);
  assert.deepEqual(await readdir(target), []);
  // Saving still works, and so does the move once the folder allows it.
  await store.save(row('1', 'A'));
  assert.equal(await store.changeRoot(target, { move: true }), 3);
  assert.deepEqual((await store.list()).map((p) => p.row.id).sort(), ['1', '2', '3']);
}));

test('deleting a project uses the trash, and deletes the folder where there is none', () => withStore(async (_store, dir) => {
  for (const works of [true, false]) {
    const trashed = [];
    const store = createProjectStore({
      root: join(dir, `Projects ${works}`), orphanDir: join(dir, 'app-data'),
      trash: async (path) => { trashed.push(path); if (!works) throw new Error('no trash'); },
    });
    await store.save(row('1', 'Gone'));
    const folder = join(store.root, 'Gone');
    await store.remove('1');
    assert.deepEqual(trashed, [folder]);
    assert.equal(existsSync(folder), works, 'the trash took it, or it was deleted');
  }
}));

test('blob GC keeps the PDFs of a Document project, also ones only undo needs', () => withStore(async (store) => {
  const [pdf, undone, gone] = ['pdf part', 'undone merge', 'gone'];
  const row = { id: '77', name: 'Doc', updatedAt: '2026-01-01T00:00:00.000Z', data: { studioMode: 'document', versions: [], document: { sources: [{ id: 's1', parts: [sha(pdf)] }], pages: [], ops: [], files: [sha(pdf), sha(undone)] } } };
  await store.save(row);
  await store.putBlobs('77', [blob(pdf), blob(undone), blob(gone)]);
  const blobs = join(store.root, 'Doc', 'blobs');
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const text of [pdf, undone, gone]) await utimes(join(blobs, sha(text)), twoHoursAgo, twoHoursAgo);
  await createProjectStore({ root: store.root, orphanDir: join(store.root, '..', 'app-data') }).save(row);
  assert.deepEqual([pdf, undone, gone].map((text) => existsSync(join(blobs, sha(text)))), [true, true, false]);
}));
