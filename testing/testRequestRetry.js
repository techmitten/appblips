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

// Runs the waits between tries (1 to 16 s) at once, noting them in `waits`.
// Other timers are left alone: the token counter's (150 ms) and the one that
// gives up on a silent reply (3 minutes).
const skipWaits = (waits = []) => {
  globalThis.setTimeout = (fn, ms, ...args) => {
    const between = ms >= 1000 && ms <= 16_000;
    if (between) waits.push(ms);
    return saved.setTimeout(fn, between ? 0 : ms, ...args);
  };
};

// Sends one request against scripted replies; the last one repeats.
const run = async (replies, options = {}) => {
  let sent = 0;
  const waits = [];
  globalThis.fetch = async () => { const reply = replies[Math.min(sent, replies.length - 1)]; sent += 1; return reply(); };
  skipWaits(waits);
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

// --- Streamed replies that break off ---

const chunk = (delta, extra = {}) => `data: ${JSON.stringify({ choices: [{ delta, ...extra }] })}\n\n`;
const stream = (...parts) => () => new Response(parts.join(''), { headers: { 'content-type': 'text/event-stream' } });
const runStream = async (replies, options = {}) => {
  const events = [];
  const result = await run(replies, { onChunk: (text, kind) => { if (['content', 'restart'].includes(kind)) events.push(kind === 'restart' ? '<restart>' : text); }, ...options });
  return { ...result, events };
};
const whole = stream(chunk({ content: 'All of ' }), chunk({ content: 'it' }), chunk({}, { finish_reason: 'stop' }), 'data: [DONE]\n\n');

test('a reply that breaks off is asked for again, never taken as finished', async () => {
  const cutOff = stream(chunk({ content: 'All' }));
  assert.deepEqual(await runStream([cutOff, whole]), { sent: 2, waits: [1000], content: 'All of it', events: ['All', '<restart>', 'All of ', 'it'] });
  const never = await runStream([cutOff], { retry: false });
  assert.match(never.error, /stopped before its reply was finished/);
  assert.match((await runStream([stream()], { retry: false })).error, /stopped before/);
});

test('either sign of the end is enough, with or without a last line break', async () => {
  for (const reply of [
    stream(chunk({ content: 'ok' }), chunk({}, { finish_reason: 'stop' })),
    stream(chunk({ content: 'ok' }), 'data: [DONE]'),
    stream(chunk({ content: 'ok' }), chunk({}, { finish_reason: 'length' }).trimEnd()),
  ]) {
    const { sent, content } = await runStream([reply]);
    assert.deepEqual([sent, content], [1, 'ok']);
  }
});

test('an error in the middle of a reply is an error', async () => {
  const broken = (error) => stream(chunk({ content: 'Half' }), `data: ${JSON.stringify({ error, choices: [{ delta: {}, finish_reason: 'error' }] })}\n\n`, 'data: [DONE]\n\n');
  assert.equal((await runStream([broken({ code: 502, message: 'The model went away.' }), whole])).content, 'All of it');
  const refused = await runStream([broken({ code: 402, message: 'Not enough credit.' })]);
  assert.deepEqual([refused.sent, refused.error], [1, 'Not enough credit.']);
  assert.equal((await runStream([broken('overloaded')], { retry: false })).error, 'overloaded');
});

test('the opening reply is not shown twice after a retry', async () => {
  const { generateChatReply } = await server.ssrLoadModule('/src/lib/llm.js');
  let shown = '';
  const replies = [stream(chunk({ content: 'I will' })), stream(chunk({ content: 'I will add it.' }), 'data: [DONE]\n\n')];
  globalThis.fetch = async () => replies.shift()();
  skipWaits();
  const reply = await generateChatReply({ prompt: 'Add a menu', currentCode: '<html></html>', onChunk: (text, kind) => { if (kind === 'clear_reply') shown = ''; if (kind === 'reply') shown += text; } });
  assert.equal(reply, 'I will add it.');
  assert.equal(shown, 'I will add it.');
});

test('a retry while a cut-off page is continued keeps the part already shown', async () => {
  const { requestFullText } = await server.ssrLoadModule('/src/lib/llm.js');
  let shown = '';
  const replies = [
    stream(chunk({ content: '<!DOCTYPE html><html><body>' }), chunk({}, { finish_reason: 'length' })),
    stream(chunk({ content: '<p>One paragraph' })),
    stream(chunk({ content: '<p>One paragraph</p></body></html>' }), chunk({}, { finish_reason: 'stop' })),
  ];
  globalThis.fetch = async () => replies.shift()();
  skipWaits();
  const { content } = await requestFullText({ messages: MESSAGES, onChunk: (text, kind) => { if (kind === 'restart') shown = ''; if (kind === 'content') shown += text; } });
  assert.equal(content, '<!DOCTYPE html><html><body><p>One paragraph</p></body></html>');
  assert.equal(shown, content);
});
