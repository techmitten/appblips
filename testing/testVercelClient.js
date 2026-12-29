// The page side of Vercel publishing (src/lib/vercel.js): project names and
// which project each chat was published to.
// Run: node --test testing/testVercelClient.js
import assert from 'node:assert/strict';
import { test } from 'node:test';

const map = new Map();
globalThis.localStorage = {
  get length() { return map.size; },
  getItem: (key) => map.get(key) ?? null,
  setItem: (key, value) => { map.set(key, String(value)); },
  removeItem: (key) => { map.delete(key); },
};
const { isValidVercelName, loadVercelProject, normalizeVercelName, saveVercelProject, suggestVercelName, vercelProjectUrl, vercelPublish } = await import('../src/lib/vercel.js');

test('typed names are cleaned up the way Vercel wants them', () => {
  assert.equal(normalizeVercelName('  https://My Shop!.vercel.app/ '), 'my-shop');
  assert.equal(normalizeVercelName('--a__b..c--'), 'a__b..c');
  assert.equal(normalizeVercelName(null), '');
  for (const name of ['a', 'my-shop', 'a.b_c', 'x'.repeat(100)]) assert.equal(isValidVercelName(name), true, name);
  for (const name of ['', '-a', 'a-', 'A', 'a b', 'a---b', 'x'.repeat(101), 5]) assert.equal(isValidVercelName(name), false, String(name));
  for (const name of ['Crème Brûlée & Co', '', '!!!', 'x'.repeat(300)]) assert.equal(isValidVercelName(suggestVercelName(name)), true, name);
});

test('the published project is remembered per chat, and forgotten when unpublished', () => {
  saveVercelProject('chat-1', { name: 'one', url: 'https://one-abc.vercel.app', inspectorUrl: 'https://vercel.com/i' });
  saveVercelProject('chat-2', { name: 'two' });
  assert.deepEqual(loadVercelProject('chat-1'), { name: 'one', url: 'https://one-abc.vercel.app', inspectorUrl: 'https://vercel.com/i' });
  assert.deepEqual(loadVercelProject('chat-2'), { name: 'two', url: 'https://two.vercel.app', inspectorUrl: '' });
  saveVercelProject('chat-1', null);
  assert.equal(loadVercelProject('chat-1'), null);
  assert.equal(loadVercelProject('chat-2').name, 'two');
  map.set([...map.keys()][0], 'not json');
  assert.equal(loadVercelProject('chat-2'), null);
  assert.equal(vercelProjectUrl('two', 'two-git.vercel.app'), 'https://two-git.vercel.app');
});

test('a publish that fails comes back as a message, never a throw', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  assert.match((await vercelPublish('one', [])).error, /Couldn’t reach/);
  globalThis.fetch.mock.mockImplementation(async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
  assert.match((await vercelPublish('one', [])).error, /502/);
});
