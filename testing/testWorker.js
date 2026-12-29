// The hosted version's Worker (worker/index.js): its routes, limits and what it
// does when a counter can't be reached. Cloudflare's own module and the JSON
// import, which only its bundler understands, are stubbed.
// Run: node --test testing/testWorker.js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

registerHooks({
  resolve: (specifier, context, next) => (specifier === 'cloudflare:workers' ? { url: 'stub:cloudflare', shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) => {
    if (url === 'stub:cloudflare') return { format: 'module', source: 'export class DurableObject {}', shortCircuit: true };
    if (url.endsWith('/package.json')) return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}`, shortCircuit: true };
    return next(url, context);
  },
});
const { default: worker } = await import('../worker/index.js');

const ORIGIN = 'https://web.appblips.com';
const APP = '<!doctype html><title>AppBlips</title>';
// A Durable Object binding whose object throws on every call.
const unreachable = () => {
  const calls = [];
  const stub = new Proxy({}, { get: (_target, name) => async () => { calls.push(name); throw new Error('unreachable'); } });
  return { calls, idFromName: () => 'site', get: () => stub };
};
const ASSETS = {
  fetch: async (request) => (new URL(request.url).pathname === '/assets/app.js'
    ? new Response('let a;', { headers: { 'content-type': 'text/javascript' } })
    : new Response(APP, { headers: { 'content-type': 'text/html' } })),
};
const send = (path, { method = 'GET', body, headers = {}, env = {} } = {}) => worker.fetch(new Request(ORIGIN + path, {
  method,
  headers: { origin: ORIGIN, 'cf-connecting-ip': '203.0.113.7', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
  ...(body ? { body: JSON.stringify(body) } : {}),
}), { ASSETS, ...env });

// Nothing here may reach the network.
const noNetwork = (t) => {
  t.mock.method(console, 'error', () => {});
  return t.mock.method(globalThis, 'fetch', async (url) => assert.fail(`unexpected request to ${url}`));
};

test('serves the app for unknown paths, but a missing bundle is a 404', async () => {
  const page = await send('/some/route');
  assert.equal(await page.text(), APP);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(page.headers.get('strict-transport-security'), /max-age=/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await (await send('/assets/app.js')).text(), 'let a;');
  const gone = await send('/assets/app-old.js');
  assert.equal(gone.status, 404);
  assert.doesNotMatch(await gone.text(), /doctype/);
});

test('/api/chat: POST only, no foreign origins; every route has a size limit', async (t) => {
  noNetwork(t);
  assert.equal((await send('/api/chat')).status, 405);
  assert.equal((await send('/api/chat', { method: 'POST', body: { messages: [] }, headers: { origin: 'https://evil.example' } })).status, 403);
  for (const path of ['/api/chat', '/api/surge/publish', '/api/pollinations/agent/chat', '/api/moderation', '/mcp']) {
    const big = await send(path, { method: 'POST', body: {}, headers: { 'content-length': '99999999999' } });
    assert.equal(big.status, 413, path);
    assert.equal(big.headers.get('x-frame-options'), 'DENY');
  }
});

test('when a counter cannot be reached, nothing is spent: the request is refused', async (t) => {
  const network = noNetwork(t);
  const moderation = unreachable();
  const checked = await send('/api/moderation', { method: 'POST', body: { text: 'hi' }, env: { OPENAI_MODERATION_API_KEY: 'sk-mod', MODERATION_LIMITS: moderation } });
  assert.equal(checked.status, 429);
  assert.equal((await checked.json()).unavailable, true);
  assert.deepEqual(moderation.calls, ['allow']);

  const agent = unreachable();
  const key = Buffer.from(JSON.stringify({ id: 'octo', key: 'sk_user' })).toString('base64');
  const asked = await send('/api/pollinations/agent/chat', {
    method: 'POST', body: { messages: [{ role: 'user', content: 'hi' }] }, headers: { 'x-aicodezero-key': key }, env: { AGENT_ABUSE_LIMITS: agent, MODERATION_LIMITS: moderation },
  });
  assert.equal(asked.status, 429);
  assert.deepEqual(agent.calls, ['check']);

  const photos = unreachable();
  const searched = await send('/api/unsplash/search', { method: 'POST', body: { query: 'cats' }, env: { UNSPLASH_ACCESS_KEY: 'k', UNSPLASH_LIMITS: photos } });
  assert.equal(searched.status, 429);
  assert.deepEqual(photos.calls, ['allow']);
  assert.equal(network.mock.callCount(), 0);
});

test('an unexpected error is a plain 500 that says nothing about it', async (t) => {
  t.mock.method(console, 'error', () => {});
  const response = await send('/', { env: { ASSETS: { fetch: async () => { throw new Error('secret detail'); } } } });
  assert.equal(response.status, 500);
  assert.equal(await response.text(), 'Internal error.');
});
