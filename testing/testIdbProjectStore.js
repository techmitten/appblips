// The browser project store reconnects when the browser closes its IndexedDB
// connection (site data cleared, backing-store error, an automated browser
// resetting storage) instead of failing every later save.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIdbProjectBackend } from '../src/lib/idbProjectStore.js';

const later = (fn) => setTimeout(fn, 0);

// Just enough of IndexedDB for the store: put/delete on one shared map per
// store, and connections that can be closed "by the browser".
function fakeIdb({ failWrites = false } = {}) {
  const data = { rows: new Map(), appData: new Map() };
  const connections = [];
  const request = (run) => {
    const req = {};
    later(() => { req.result = run(); req.onsuccess?.(); });
    return req;
  };
  const connect = () => {
    const db = {
      closed: false,
      close() { db.closed = true; },
      transaction(stores, mode) {
        if (db.closed) {
          const err = new Error("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.");
          err.name = 'InvalidStateError';
          throw err;
        }
        // Changes land when the transaction completes, or not at all.
        const writes = [];
        const tx = {
          error: null,
          objectStore: (name) => ({
            put: (value, key) => { writes.push(() => data[name].set(key, value)); },
            delete: (key) => { writes.push(() => data[name].delete(key)); },
            getAllKeys: () => request(() => [...data[name].keys()]),
            getAll: () => request(() => [...data[name].values()]),
          }),
        };
        // Later than the requests above, as in a browser.
        setTimeout(() => {
          if (mode === 'readwrite' && failWrites) {
            tx.error = Object.assign(new Error('The disk is full.'), { name: 'QuotaExceededError' });
            tx.onabort?.();
            return;
          }
          for (const write of writes) write();
          tx.oncomplete?.();
        }, 5);
        void stores;
        return tx;
      },
      createObjectStore() {},
    };
    connections.push(db);
    return db;
  };
  return {
    data,
    connections,
    open: () => request(connect),
    // What the browser does: the connection stops working at once, and its
    // close event may come later (or, in this test, not before the next save).
    forceClose(db, { fireEvent = false } = {}) {
      db.closed = true;
      if (fireEvent) db.onclose?.();
    },
  };
}

test('a save after the browser closed the connection reopens the database', async () => {
  const idb = fakeIdb();
  const store = createIdbProjectBackend({ idb, storage: null });
  await store.save({ id: 'a', name: 'first' });
  assert.equal(idb.connections.length, 1);

  idb.forceClose(idb.connections[0]);
  await store.save({ id: 'a', name: 'second' });
  assert.equal(idb.connections.length, 2);
  assert.equal(idb.data.rows.get('a').name, 'second');
});

test('the close event drops the connection before the next save', async () => {
  const idb = fakeIdb();
  const store = createIdbProjectBackend({ idb, storage: null });
  await store.save({ id: 'a', name: 'first' });

  idb.forceClose(idb.connections[0], { fireEvent: true });
  await store.save({ id: 'b', name: 'other' });
  assert.equal(idb.connections.length, 2);
  assert.equal(idb.data.rows.get('b').name, 'other');
  const { projects } = await store.list();
  assert.deepEqual(projects.map((p) => p.row.id).sort(), ['a', 'b']);
});

test('another tab deleting the database closes this connection', async () => {
  const idb = fakeIdb();
  const store = createIdbProjectBackend({ idb, storage: null });
  await store.save({ id: 'a', name: 'first' });
  const [db] = idb.connections;
  db.onversionchange();
  assert.equal(db.closed, true);
  await store.save({ id: 'a', name: 'second' });
  assert.equal(idb.connections.length, 2);
});

// --- Projects an older version kept in localStorage ---

const legacyStorage = (entries) => {
  const map = new Map(Object.entries(entries));
  return { map, get length() { return map.size; }, key: (i) => [...map.keys()][i], getItem: (key) => map.get(key) ?? null, removeItem: (key) => { map.delete(key); } };
};
const LEGACY = {
  'orion-projects': JSON.stringify([{ id: 'a', name: 'old copy' }, { id: 'b', name: 'only here' }, null, { name: 'no id' }]),
  'orion-preview-storage:b': '{"score":"5"}',
  'orion-preview-storage:draft': '{"note":"x"}',
  'orion-preview-storage:bad': 'not json',
  'orion-theme': 'dark',
};

test('projects from localStorage move in once, and never over a newer copy', async () => {
  const idb = fakeIdb();
  idb.data.rows.set('a', { id: 'a', name: 'newer' });
  const storage = legacyStorage(LEGACY);
  const store = createIdbProjectBackend({ idb, storage });
  const { projects, orphanAppData } = await store.list();
  assert.deepEqual(projects.map(({ row, appData }) => [row.id, row.name, appData]), [['a', 'newer', null], ['b', 'only here', { score: '5' }]]);
  assert.deepEqual(orphanAppData, { draft: { note: 'x' } });
  assert.deepEqual([...storage.map.keys()], ['orion-theme'], 'only the projects are cleared');
  assert.equal((await store.list()).projects.length, 2);
});

test('when they cannot be copied they stay in localStorage', async () => {
  const storage = legacyStorage(LEGACY);
  const store = createIdbProjectBackend({ idb: fakeIdb({ failWrites: true }), storage });
  await assert.rejects(store.list(), /disk is full/);
  assert.deepEqual(Object.fromEntries(storage.map), LEGACY);
});

test('a save the browser could not store is an error, not a silent loss', async () => {
  const store = createIdbProjectBackend({ idb: fakeIdb({ failWrites: true }), storage: null });
  await assert.rejects(store.save({ id: 'a', name: 'x' }), { name: 'QuotaExceededError' });
});
