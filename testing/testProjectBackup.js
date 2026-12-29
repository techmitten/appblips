// Project backup export/import (src/lib/projectBackup.js).
// Run: node --test testing/testProjectBackup.js
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { orphanedDocumentHashes } from '../src/lib/document/cleanup.js';
import { addBackupImages, backupImageBytes, buildBackup, backupFileName, parseBackup, mergeBackup, validateBackupRow } from '../src/lib/projectBackup.js';

const row = (id, updatedAt, files = { 'index.html': '<p>hi</p>' }) => ({
  id, name: `App ${id}`, updatedAt, data: { versions: [{ files }], currentVersionIndex: 0 },
});

test('round trip keeps rows and non-empty app data', () => {
  const rows = [row('1', '2026-01-01T00:00:00.000Z'), row('2', '2026-01-02T00:00:00.000Z')];
  const data = { 1: { score: '9' }, 2: {} };
  const backup = buildBackup(rows, (id) => data[id], new Date('2026-10-02T10:00:00Z'));
  assert.equal(backup.exportedAt, '2026-10-02T10:00:00.000Z');
  const { projects, skipped } = parseBackup(JSON.stringify(backup));
  assert.equal(skipped, 0);
  assert.deepEqual(projects.map((p) => p.row), rows);
  assert.deepEqual(projects.map((p) => p.appData), [{ score: '9' }, null]);
  assert.equal(backupFileName(new Date('2026-10-02T10:00:00Z')), 'aicodezero-backup-2026-10-02.json');
});

test('non-backups are rejected with a readable message', () => {
  assert.throws(() => parseBackup('not json'), /not valid JSON/);
  assert.throws(() => parseBackup('{"projects":[]}'), /not an AppBlips backup/);
  assert.throws(() => parseBackup('{"format":"aicodezero-backup","version":2,"projects":[]}'), /newer version/);
});

test('backups made under the AI Code Zero name still restore', () => {
  const text = JSON.stringify({ format: 'appblips-backup', version: 1, projects: [{ row: row('old', '2026-01-01T00:00:00.000Z') }] });
  assert.deepEqual(parseBackup(text).projects.map((p) => p.row.id), ['old']);
});

test('malformed entries are skipped, not half-applied', () => {
  const good = row('ok', '2026-01-01T00:00:00.000Z');
  const text = JSON.stringify({
    format: 'aicodezero-backup',
    version: 1,
    projects: [
      { row: good, appData: { a: '1', constructor: 'x', prototype: 'x', PROTO: 'x', n: 5 } },
      { row: { ...good, id: '../escape' } },
      { row: row('bad-page', null, { '../x.html': 'nope' }) },
      { row: row('bad-html', null, { 'index.html': 42 }) },
      { row: { ...good, id: 'bad-date', updatedAt: 'whenever' } },
      'junk',
    ],
  }).replace('"PROTO"', '"__proto__"'); // a real key, which an object literal can't have
  const { projects, skipped } = parseBackup(text);
  assert.deepEqual(projects.map((p) => p.row.id), ['ok']);
  assert.deepEqual(projects[0].appData, { a: '1' });
  assert.equal(skipped, 5);
});

test('merge adds new apps and replaces only with newer copies', () => {
  const existing = [row('1', '2026-03-01T00:00:00.000Z'), row('2', '2026-03-01T00:00:00.000Z')];
  const incoming = [
    { row: row('1', '2026-02-01T00:00:00.000Z'), appData: { old: '1' } }, // older: kept as is
    { row: row('2', '2026-04-01T00:00:00.000Z'), appData: { fresh: '1' } }, // newer: replaced
    { row: row('3', '2026-01-01T00:00:00.000Z'), appData: null }, // new
  ];
  const result = mergeBackup(existing, incoming);
  assert.deepEqual([result.added, result.updated, result.unchanged], [1, 1, 1]);
  assert.deepEqual(result.rows.map((r) => [r.id, r.updatedAt]), [
    ['1', '2026-03-01T00:00:00.000Z'],
    ['2', '2026-04-01T00:00:00.000Z'],
    ['3', '2026-01-01T00:00:00.000Z'],
  ]);
  assert.deepEqual(result.appData, [{ id: '2', map: { fresh: '1' } }]);
  assert.equal(existing[1].updatedAt, '2026-03-01T00:00:00.000Z'); // input not mutated
});

test('React + Vite projects are left out of backups and refused on import', () => {
  // Their files live in a blob store a JSON backup can't carry.
  const site = { id: 's1', name: 'Site', updatedAt: new Date().toISOString(), data: { studioMode: 'codebase', versions: [{ tree: { 'src/App.tsx': 'a'.repeat(64) } }] } };
  const app = { id: 'a1', name: 'App', updatedAt: new Date().toISOString(), data: { versions: [{ files: { 'index.html': '<h1>x</h1>' } }] } };
  const backup = buildBackup([site, app], () => null);
  assert.deepEqual(backup.projects.map((p) => p.row.id), ['a1']);
  assert.equal(validateBackupRow(site), false);
  assert.equal(validateBackupRow(app), true);
});

// --- My images ---

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const LOGO = new Uint8Array([137, 80, 78, 71, 0, 255]);
const PHOTO = new Uint8Array([1, 2, 3, 4]);
const withImages = (id, ...images) => {
  const base = row(id, '2026-01-01T00:00:00.000Z');
  return { ...base, data: { ...base.data, images: images.map((bytes, i) => ({ hash: sha(bytes), name: `p${i}.png`, type: 'image/png' })) } };
};
const store = (...all) => {
  const map = new Map(all.map((bytes) => [sha(bytes), bytes]));
  return { loadBlobs: async () => {}, bytesOf: (hash) => map.get(hash) };
};

test('a backup carries My images, and says which it could not include', async () => {
  const backup = buildBackup([withImages('a', LOGO, PHOTO), withImages('b', LOGO), row('c', '2026-01-01T00:00:00.000Z')], () => null);
  assert.deepEqual(await addBackupImages(backup, store(LOGO)), { missing: 1 });
  const { projects, skipped } = parseBackup(JSON.stringify(backup));
  assert.equal(skipped, 0);
  assert.deepEqual([...(await backupImageBytes(projects[0]))], [[sha(LOGO), LOGO]]);
  assert.deepEqual([...(await backupImageBytes(projects[1]))], [[sha(LOGO), LOGO]]);
  assert.equal((await backupImageBytes(projects[2])).size, 0);
});

test('a backup carries a Document project\'s PDFs, and deleting projects frees only files no other uses', async () => {
  const document = (id, ...parts) => ({ id, name: id, updatedAt: '2026-01-01T00:00:00.000Z', data: { studioMode: 'document', versions: [], document: { sources: [{ id: 's1', parts: parts.map(sha) }], pages: [], ops: [] } } });
  const backup = buildBackup([document('d', LOGO, PHOTO)], () => null);
  assert.deepEqual(await addBackupImages(backup, store(LOGO, PHOTO)), { missing: 0 });
  const { projects } = parseBackup(JSON.stringify(backup));
  assert.deepEqual([...(await backupImageBytes(projects[0])).keys()], [sha(LOGO), sha(PHOTO)]);
  assert.deepEqual(orphanedDocumentHashes([document('d', LOGO, PHOTO)], [withImages('a', LOGO)]), [sha(PHOTO)]);
  assert.deepEqual(orphanedDocumentHashes([withImages('a', LOGO)], []), []);
});

test('images past the size a backup can hold are counted as left out', async () => {
  const backup = buildBackup([withImages('a', LOGO, PHOTO)], () => null);
  assert.deepEqual(await addBackupImages(backup, store(LOGO, PHOTO), { maxBytes: LOGO.length + 1 }), { missing: 1 });
  assert.deepEqual(Object.keys(backup.projects[0].images), [sha(LOGO)]);
});

test('a project whose images cannot be read is still backed up', async () => {
  const backup = buildBackup([withImages('a', LOGO)], () => null);
  assert.deepEqual(await addBackupImages(backup, { loadBlobs: async () => { throw new Error('disk'); }, bytesOf: () => undefined }), { missing: 1 });
  assert.equal(parseBackup(JSON.stringify(backup)).projects.length, 1);
});

test('only images the project lists, with the right bytes, are restored', async () => {
  const entry = { row: withImages('a', LOGO, PHOTO), appData: null, images: {
    [sha(LOGO)]: Buffer.from('something else').toString('base64'),
    [sha(PHOTO)]: Buffer.from(PHOTO).toString('base64'),
    [sha(new Uint8Array([9]))]: 'CQ==',
    '../../x': 'CQ==',
  } };
  const restore = async (images) => {
    const { projects } = parseBackup(JSON.stringify({ format: 'aicodezero-backup', version: 1, projects: [{ ...entry, images }] }));
    return [...(await backupImageBytes(projects[0])).keys()];
  };
  assert.deepEqual(await restore(entry.images), [sha(PHOTO)]);
  for (const bad of [undefined, null, 'x', [], { [sha(PHOTO)]: 5 }, { [sha(PHOTO)]: '%%%' }]) assert.deepEqual(await restore(bad), []);
});

test('the merge says which projects it changed, so only their images are stored', () => {
  const existing = [row('1', '2026-03-01T00:00:00.000Z')];
  const incoming = ['1', '2'].map((id) => ({ row: row(id, '2026-01-01T00:00:00.000Z'), appData: null }));
  assert.deepEqual(mergeBackup(existing, incoming).changed, [incoming[1]]);
});
