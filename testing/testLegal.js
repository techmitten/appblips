import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  get length() { return store.size; },
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); },
};

const { BUNDLED_LEGAL_DATES, fetchLegalDates, loadAgreement, saveAgreement, needsAgreement } = await import('../src/lib/legal.js');

test('agreeing again with older dates keeps the newer ones already agreed to', () => {
  store.clear();
  saveAgreement({ terms: '2026-12-05', privacy: '2026-12-05' });
  saveAgreement({ terms: '2026-11-17', privacy: '2026-11-17' });
  const saved = loadAgreement();
  assert.equal(saved.terms, '2026-12-05');
  assert.equal(saved.privacy, '2026-12-05');
  assert.equal(needsAgreement(saved, { terms: '2026-12-05', privacy: '2026-12-05' }), false);
});

test('agreeing to newer dates moves each document forward', () => {
  store.clear();
  saveAgreement({ terms: '2026-11-17', privacy: '2026-11-29' });
  saveAgreement({ terms: '2026-12-05', privacy: '2026-11-28' });
  assert.deepEqual({ ...loadAgreement(), agreedAt: undefined }, { terms: '2026-12-05', privacy: '2026-11-29', agreedAt: undefined });
});

test('a newer document date still asks again', () => {
  store.clear();
  const saved = saveAgreement({ terms: '2026-12-05', privacy: '2026-12-05' });
  assert.equal(needsAgreement(saved, { terms: '2026-12-06', privacy: '2026-12-05' }), true);
  assert.equal(needsAgreement(null, { terms: '2026-12-05', privacy: '2026-12-05' }), true);
});

test('the website’s dates can only move this version’s forward', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let answer;
  t.mock.method(globalThis, 'fetch', async () => answer());
  const dates = (next) => { answer = next; return fetchLegalDates(); };
  assert.deepEqual(await dates(() => Response.json({ terms: '2099-01-01', privacy: '2020-01-01' })), { ...BUNDLED_LEGAL_DATES, terms: '2099-01-01' });
  for (const bad of [() => { throw new TypeError('offline'); }, () => new Response('gone', { status: 404 }), () => new Response('<html>'), () => Response.json({ terms: 'soon' }), () => Response.json(null)]) {
    assert.deepEqual(await dates(bad), BUNDLED_LEGAL_DATES);
  }
});
