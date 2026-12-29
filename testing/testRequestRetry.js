// Run: node --test testing/testRequestRetry.js
// src/lib/llm.js: which failed AI requests are sent again, how long it waits
// between tries, that Stop ends the wait, and that automatic error fixes stop
// after a set number of steps. Replies are scripted and timers don't wait.
import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { createServer } from 'vite';

const settings = new Map();
globalThis.localStorage = { getItem: (key) => settings.get(key) ?? null, setItem: (key, value) => settings.set(key, String(value)), removeItem: (key) => settings.delete(key) };
globalThis.window = { localStorage: globalThis.localStorage };

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' });
const { requestModelText, generateAppCode, stepLimitMessage } = await server.ssrLoadModule('/src/lib/llm.js');
const saved = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, warn: console.warn };
console.warn = () => {};
afterEach(() => { globalThis.fetch = saved.fetch; globalThis.setTimeout = saved.setTimeout; settings.clear(); });
after(() => { console.warn = saved.warn; return server.close(); });

const MESSAGES = [{ role: 'user', content: 'hi' }];
const answer = () => Response.json({ choices: [{ message: { content: 'hello' } }] });
const failWith = (status, body = { error: 'no' }) => () => Response.json(body, { status });

// Sends one request against scripted replies; the last one repeats.
const run = async (replies, options = {}) => {
  let sent = 0;
  const waits = [];
  globalThis.fetch = async () => { const reply = replies[Math.min(sent, replies.length - 1)]; sent += 1; return reply(); };
  // Shorter timers aren't the wait between tries (the token counter's is 150 ms).
  globalThis.setTimeout = (fn, ms, ...args) => { if (ms >= 1000) waits.push(ms); return saved.setTimeout(fn, 0, ...args); };
  try {
    const message = await requestModelText({ messages: MESSAGES, ...options });
    return { sent, waits, content: message.content };
  } catch (error) {
    return { sent, waits, error: error.message };
  } finally {
    globalThis.setTimeout = saved.setTimeout;
  }
};

test('a passing problem is retried, waiting longer each time', async () => {
  const offline = () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await run([failWith(500), offline, failWith(408), answer]), { sent: 4, waits: [1000, 2000, 4000], content: 'hello' });
  assert.deepEqual(await run([failWith(503, { error: 'busy' })]), { sent: 6, waits: [1000, 2000, 4000, 8000, 16000], error: 'busy' });
});

test('a request that would only fail again is sent once', async () => {
  for (const status of [400, 401, 403, 404, 422]) {
    const { sent, waits, error } = await run([failWith(status)]);
    assert.deepEqual([sent, waits.length], [1, 0], String(status));
    assert.ok(error);
  }
  assert.match((await run([failWith(401)])).error, /provider and key in Settings/);
  const limited = await run([failWith(429, { error: 'Your balance is too low.', source: 'provider' })]);
  assert.deepEqual([limited.sent, limited.error], [1, 'Your balance is too low.']);
  const slowDown = await run([() => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } })]);
  assert.match(slowDown.error, /too quickly.*30s/);
  assert.equal((await run([failWith(500)], { retry: false })).sent, 1, 'Test connection fails at once');
});

test('Stop during the wait ends the request', async () => {
  const stop = new AbortController();
  let sent = 0;
  globalThis.fetch = async () => { sent += 1; saved.setTimeout(() => stop.abort(), 5); return failWith(500)(); };
  await assert.rejects(requestModelText({ messages: MESSAGES, signal: stop.signal }), { name: 'AbortError' });
  assert.equal(sent, 1);
});

test('automatic error fixes stop after 8 steps, or at a lower limit the user set', async () => {
  const page = '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>';
  const fix = async () => {
    let sent = 0;
    globalThis.fetch = async () => {
      sent += 1;
      assert.ok(sent < 50, 'the fix never stopped');
      return Response.json({ choices: [{ message: { content: '', tool_calls: [{ id: `c${sent}`, type: 'function', function: { name: 'list_sections', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] });
    };
    await assert.rejects(generateAppCode('Fix the error', page, [], null, 'both', null, false, false, null, true), (err) => {
      assert.equal(err.message, stepLimitMessage(sent));
      return true;
    });
    return sent;
  };
  assert.equal(await fix(), 8);
  settings.set('orion-build-step-limit', '3');
  assert.equal(await fix(), 3);
});
