// The projects list's rows and name check (src/lib/projectsStorage.js) and the
// interrupted-build record (src/lib/pendingJob.js), on plain localStorage.
// Run: node --test testing/testProjectRows.js
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

const map = new Map();
globalThis.localStorage = {
  get length() { return map.size; },
  getItem: (key) => map.get(key) ?? null,
  setItem: (key, value) => { map.set(key, String(value)); },
  removeItem: (key) => { map.delete(key); },
};
const { isProjectNameTaken, localRowsToProjects, projectVersionCount, readProjectRows, writeProjectRows } = await import('../src/lib/projectsStorage.js');
const { clearPendingJob, loadPendingJob, savePendingJob } = await import('../src/lib/pendingJob.js');

beforeEach(() => map.clear());

const quietly = (t) => { t.mock.method(console, 'error', () => {}); t.mock.method(console, 'warn', () => {}); };

test('rows round-trip, and a damaged list reads as empty without being erased', (t) => {
  quietly(t);
  const rows = [{ id: '1', name: 'One', updatedAt: '2026-01-01', data: { versions: [] } }];
  writeProjectRows(rows);
  assert.deepEqual(readProjectRows(), rows);
  map.set('orion-projects', '[{"id":');
  assert.deepEqual(readProjectRows(), []);
  assert.equal(map.get('orion-projects'), '[{"id":');
});

test('the list is newest first and leaves the stored rows in order', () => {
  const rows = [
    { id: 'old', name: 'Old', updatedAt: '2026-01-01T00:00:00Z', data: { versions: [1, 2] } },
    { id: 'new', name: 'New', updatedAt: '2026-02-01T00:00:00Z', data: { versionCount: 7 } },
  ];
  const projects = localRowsToProjects(rows);
  assert.deepEqual(projects.map((p) => [p.id, p.lastModified, projectVersionCount(p)]), [
    ['new', '2026-02-01T00:00:00Z', 7], ['old', '2026-01-01T00:00:00Z', 2],
  ]);
  assert.equal(rows[0].id, 'old');
  assert.equal(projectVersionCount({}), 0);
});

test('a name is taken whatever its case or spacing, except by the project itself', () => {
  const projects = [{ id: '1', name: ' My App ' }, { id: '2', name: null }];
  assert.equal(isProjectNameTaken(projects, 'my app'), true);
  assert.equal(isProjectNameTaken(projects, 'MY APP', '1'), false);
  assert.equal(isProjectNameTaken(projects, 'Other'), false);
  assert.equal(isProjectNameTaken(projects, '  '), false);
  assert.equal(isProjectNameTaken(null, 'x'), false);
});

test('an interrupted build is remembered until cleared; a damaged record is ignored', (t) => {
  quietly(t);
  const job = { projectId: null, prompt: 'a bakery site', chatMode: 'build', startedAt: 1 };
  assert.equal(loadPendingJob(), null);
  savePendingJob(job);
  assert.deepEqual(loadPendingJob(), job);
  clearPendingJob();
  assert.equal(loadPendingJob(), null);
  const [key] = (savePendingJob(job), map.keys());
  for (const bad of ['{"prompt"', 'null', '{"projectId":"1"}']) {
    map.set(key, bad);
    assert.equal(loadPendingJob(), null, bad);
  }
});
