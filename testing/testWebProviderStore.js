import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadDocumentModel, saveDocumentModel, saveDocumentReasoning, SAME_REASONING_AS_MAIN, BUILD_REASONING_EFFORT_KEY } from '../src/lib/config.js';
import { webProviderStore } from '../src/lib/desktop.js';
import { documentAiSettings } from '../src/lib/document/aiSettings.js';
import { installBrowserKeyStorage } from '../src/lib/browserKeys.js';
import { handleChatProxy } from '../electron/server/chatProxy.js';
import { handleProviderApi } from '../electron/server/providerApi.js';
import { createBrowserKeys, decodeKeyState } from '../electron/server/browserKeys.js';
import { withSavedProvider } from '../electron/server/savedProvider.js';

const ORIGIN = 'http://localhost:5175';
const KEY_SLOT = 'appblips-key-provider';

// A plain in-memory store, for calling the handler directly.
const memoryKeys = () => {
  let state = { id: '', key: '' };
  return {
    keyFor: (id) => (id && id === state.id ? state.key : ''),
    describe: () => ({ id: state.id, hasKey: Boolean(state.key) }),
    async save(id, key) { state = { id, key }; },
    async clear() { state = { id: '', key: '' }; },
  };
};

// The browser version: the page's store and lib/browserKeys.js over a fake
// localStorage. Cloud providers are called from the page itself; what goes to
// AppBlips (local providers) is answered by the real handlers, wired through
// browserKeys.js as in server.js. `upstream` stands in for the provider. That
// the server keeps no keys is in testBrowserKeys.js.
const createServer = ({ allowLocal = true } = {}) => {
  const withKeys = createBrowserKeys();
  const env = {};
  return async (url, options = {}) => {
    const request = new Request(ORIGIN + url, { ...options, headers: { ...Object.fromEntries(new Headers(options.headers)), origin: ORIGIN } });
    if (url === '/api/chat') return withKeys('provider', request, async (keys) => handleChatProxy(await withSavedProvider(request, keys), env, { allowLocal }));
    return withKeys('provider', request, (keys) => handleProviderApi(request, env, keys, { allowLocal }));
  };
};

async function setup(t, { legacy = null, server = createServer() } = {}) {
  const values = new Map(legacy ? [['appblips-web-provider', JSON.stringify(legacy)]] : []);
  const saved = { window: globalThis.window, location: globalThis.location, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  const ctx = { values, upstream: null, server };
  ctx.savedKey = () => decodeKeyState(values.get(KEY_SLOT));
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  globalThis.location = new URL(`${ORIGIN}/`);
  globalThis.window = globalThis;
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url instanceof Request ? url.url : url).replace(ORIGIN, '');
    if (path.startsWith('/api/')) return server(path, options);
    return ctx.upstream(url, options);
  };
  installBrowserKeyStorage();
  t.after(() => Object.assign(globalThis, saved));
  return ctx;
}

const chat = (provider) => fetch('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...(provider ? { user_provider: provider } : {}), messages: [{ role: 'user', content: 'Reply OK' }], ask: true }),
});

test('a saved key stays in the browser and is attached to chat requests', async (t) => {
  const ctx = await setup(t);
  const info = await webProviderStore.set({ enabled: true, id: 'openrouter', model: 'saved-model', apiKey: 'saved-test-key' });
  assert.equal(info.hasKey, true);
  assert.equal(info.apiKey, undefined);
  assert.doesNotMatch(ctx.values.get('appblips-web-provider'), /saved-test-key/);
  assert.deepEqual(ctx.savedKey(), { id: 'openrouter', key: 'saved-test-key' });

  // The page sends no key, for the saved provider or a draft.
  const draft = { id: 'openrouter', model: 'draft-model', apiKey: '' };
  assert.deepEqual(webProviderStore.forRequest(), { id: 'openrouter', model: 'saved-model' });
  assert.equal(webProviderStore.forRequest(draft).apiKey, '');

  const seen = [];
  ctx.upstream = async (_url, options) => {
    seen.push({ auth: options.headers.Authorization, model: JSON.parse(options.body).model });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  };
  assert.equal((await chat(webProviderStore.forRequest())).status, 200);
  assert.equal((await chat(webProviderStore.forRequest(draft))).status, 200);
  assert.equal((await chat({ ...draft, apiKey: 'replacement-key' })).status, 200);
  assert.deepEqual(seen, [
    { auth: 'Bearer saved-test-key', model: 'saved-model' },
    { auth: 'Bearer saved-test-key', model: 'draft-model' },
    { auth: 'Bearer replacement-key', model: 'draft-model' },
  ]);

  // Saving again without typing a key keeps it; another provider never gets it.
  assert.equal((await webProviderStore.set({ enabled: true, id: 'openrouter', model: 'other-model', apiKey: '' })).hasKey, true);
  assert.deepEqual(ctx.savedKey(), { id: 'openrouter', key: 'saved-test-key' });
  await assert.rejects(webProviderStore.set({ enabled: true, id: 'gemini', model: 'g', apiKey: '' }), /key is empty/);

  const cleared = await webProviderStore.clear();
  assert.deepEqual(cleared, { enabled: false, id: '', model: '', baseUrl: '', local: false, hasKey: false, onboardingComplete: true });
  assert.equal(ctx.values.has(KEY_SLOT), false);
  assert.equal(webProviderStore.forRequest(), null);
  assert.equal((await webProviderStore.get()).hasKey, false);
});

test('a key saved by an older version moves to the new browser slot', async (t) => {
  const ctx = await setup(t, { legacy: { enabled: true, id: 'gemini', model: 'm', apiKey: 'legacy-key', baseUrl: '', onboardingComplete: true } });
  const info = await webProviderStore.get();
  assert.equal(info.hasKey, true);
  assert.equal(info.model, 'm');
  assert.deepEqual(ctx.savedKey(), { id: 'gemini', key: 'legacy-key' });
  assert.doesNotMatch(ctx.values.get('appblips-web-provider'), /legacy-key/);
  assert.equal(JSON.parse(ctx.values.get('appblips-web-provider')).onboardingComplete, true);
});

test('other sites cannot use or change the saved key', async () => {
  const ctx = { keys: memoryKeys() };
  await ctx.keys.save('openai', 'secret');
  for (const origin of ['https://evil.example', 'null']) {
    for (const [method, path, body] of [['GET', '/api/provider'], ['DELETE', '/api/provider'], ['PUT', '/api/provider', { id: 'openai', apiKey: 'x' }], ['POST', '/api/provider/models', { id: 'openai' }]]) {
      const response = await handleProviderApi(new Request(ORIGIN + path, {
        method,
        headers: { origin, 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }), {}, ctx.keys);
      assert.equal(response.status, 403, `${origin} ${method} ${path}`);
    }
  }
  assert.equal(ctx.keys.keyFor('openai'), 'secret');
  // No endpoint ever returns the key itself.
  const described = await (await handleProviderApi(new Request(ORIGIN + '/api/provider', { headers: { origin: ORIGIN } }), {}, ctx.keys)).text();
  assert.doesNotMatch(described, /secret/);
});

test('self-hosted local providers proxy through the server and persist baseUrl without a key', async (t) => {
  const ctx = await setup(t, { server: createServer({ allowLocal: true }) });
  const info = await webProviderStore.set({ enabled: true, id: 'ollama', model: 'qwen3', baseUrl: 'http://192.168.1.50:11434/v1/', apiKey: '' });
  assert.equal(info.id, 'ollama');
  assert.equal(info.local, true);
  assert.equal(info.hasKey, false);
  assert.equal(info.baseUrl, 'http://192.168.1.50:11434/v1');
  assert.deepEqual(webProviderStore.forRequest(), { id: 'ollama', model: 'qwen3', baseUrl: 'http://192.168.1.50:11434/v1' });

  let seenUrl = null;
  ctx.upstream = async (url) => {
    seenUrl = url;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  };
  const reply = await chat(webProviderStore.forRequest());
  assert.equal(reply.status, 200);
  assert.equal(seenUrl, 'http://192.168.1.50:11434/v1/chat/completions');
});

test('hosted web.appblips.com rejects local providers even if present in storage', async (t) => {
  const ctx = await setup(t, {
    server: createServer({ allowLocal: false }),
    legacy: { enabled: true, id: 'ollama', model: 'qwen3', baseUrl: 'http://localhost:11434/v1', local: true, onboardingComplete: true },
  });
  globalThis.location = new URL('https://web.appblips.com/');
  const info = await webProviderStore.get();
  assert.equal(info.id, undefined);
  assert.equal(info.enabled, false);
  assert.equal(info.onboardingComplete, true);
  await assert.rejects(webProviderStore.set({ enabled: true, id: 'lmstudio', model: 'm', baseUrl: 'http://localhost:1234/v1' }));
  assert.equal(ctx.values.has(KEY_SLOT), false);
});

test('Document studio can use another model of the saved provider, with the saved key', async (t) => {
  const ctx = await setup(t);
  await webProviderStore.set({ enabled: true, id: 'openrouter', model: 'main-model', apiKey: 'saved-test-key' });
  assert.equal((await documentAiSettings()).userProvider, undefined);

  saveDocumentModel({ id: 'openrouter', model: 'document-model' });
  assert.deepEqual((await documentAiSettings()).userProvider, { id: 'openrouter', model: 'document-model' });
  assert.equal(webProviderStore.forRequest().model, 'main-model');
  let seen = null;
  ctx.upstream = async (_url, options) => {
    seen = { auth: options.headers.Authorization, model: JSON.parse(options.body).model };
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }));
  };
  assert.equal((await chat((await documentAiSettings()).userProvider)).status, 200);
  assert.deepEqual(seen, { auth: 'Bearer saved-test-key', model: 'document-model' });

  // A model of one provider is never sent to another.
  await webProviderStore.set({ enabled: true, id: 'gemini', model: 'g', apiKey: 'other-key' });
  assert.equal((await documentAiSettings()).userProvider, undefined);

  // A local server keeps its address.
  await webProviderStore.set({ enabled: true, id: 'ollama', model: 'qwen3', baseUrl: 'http://192.168.1.50:11434/v1' });
  saveDocumentModel({ id: 'ollama', model: 'small' });
  assert.deepEqual((await documentAiSettings()).userProvider, { id: 'ollama', model: 'small', baseUrl: 'http://192.168.1.50:11434/v1' });

  saveDocumentModel(null);
  assert.equal(loadDocumentModel(), null);
  assert.equal((await documentAiSettings()).userProvider, undefined);
});

test('Document studio sends no reasoning level until one is chosen, and can follow the main one', async (t) => {
  const ctx = await setup(t);
  const effort = async () => (await documentAiSettings()).reasoningEffort;
  await webProviderStore.set({ enabled: true, id: 'openai', model: 'gpt-5', apiKey: 'k' });
  assert.equal(await effort(), null);
  ctx.values.set(BUILD_REASONING_EFFORT_KEY, 'high');
  assert.equal(await effort(), null, 'the main level is not followed by default');

  saveDocumentReasoning(SAME_REASONING_AS_MAIN);
  assert.equal(await effort(), 'high');
  ctx.values.delete(BUILD_REASONING_EFFORT_KEY);
  assert.equal(await effort(), 'minimal', 'nothing chosen there either: the lowest level, as for building');
  saveDocumentReasoning('low');
  assert.equal(await effort(), 'low');

  // The level is fitted to the model Document studio uses, not the main one.
  saveDocumentReasoning('max');
  assert.equal(await effort(), 'high');
  saveDocumentModel({ id: 'openai', model: 'gpt-6' });
  assert.equal(await effort(), 'max');
  saveDocumentModel({ id: 'openai', model: 'gpt-4o' });
  assert.equal(await effort(), 'none', 'a model without reasoning');

  saveDocumentModel(null);
  saveDocumentReasoning(null);
  assert.equal(await effort(), null);
});
