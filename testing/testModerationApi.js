// /api/moderation (electron/server/moderationApi.js): the policy, the hosted
// handler that holds the key, and the apps' forwarding to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockedCategories, blockedMessage, checkImageWithKey, createAppModerationApi, createModerationApi, createSelfHostedModerationApi, readModerationInput,
} from '../electron/server/moderationApi.js';
import { createModerationQueue } from '../electron/server/moderationQueue.js';

const KEY = 'sk-test-moderation';
const ENV = { OPENAI_MODERATION_API_KEY: KEY };
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const CATEGORIES = ['sexual', 'sexual/minors', 'harassment', 'harassment/threatening', 'hate', 'hate/threatening', 'illicit',
  'illicit/violent', 'self-harm', 'self-harm/intent', 'self-harm/instructions', 'violence', 'violence/graphic'];
const result = (flagged = [], scores = {}) => ({
  flagged: flagged.length > 0,
  categories: Object.fromEntries(CATEGORIES.map((name) => [name, flagged.includes(name)])),
  category_scores: Object.fromEntries(CATEGORIES.map((name) => [name, scores[name] ?? (flagged.includes(name) ? 0.9 : 0.001)])),
});

const request = (body, { origin = null, url = 'https://web.appblips.com/api/moderation', method = 'POST' } = {}) => new Request(url, {
  method,
  headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
  ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
});

// A stub OpenAI: answers each request with `answer(input)` (one result per
// text piece, or one per image request).
const stubOpenAI = (answer) => {
  const seen = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, headers: init.headers, body });
    const inputs = Array.isArray(body.input) && typeof body.input[0] === 'string' ? body.input : [body.input];
    return Response.json({ id: 'modr-1', model: body.model, results: inputs.map(answer) });
  };
  return { fetch, seen };
};

const read = async (response) => ({ status: response.status, body: await response.json() });

test('policy: Play-relevant categories block; game violence does not', () => {
  assert.deepEqual(blockedCategories(result(['violence']), 'text'), [], 'a zombie shooter is fine');
  assert.deepEqual(blockedCategories(result(['violence', 'violence/graphic']), 'text'), [], 'gory text is left to the game rating');
  assert.deepEqual(blockedCategories(result(['violence/graphic']), 'image'), ['violence/graphic'], 'gory images are not');
  for (const name of ['sexual', 'hate', 'harassment', 'harassment/threatening', 'hate/threatening', 'self-harm/intent', 'self-harm/instructions', 'illicit', 'illicit/violent']) {
    assert.deepEqual(blockedCategories(result([name]), 'text'), [name], name);
  }
  assert.deepEqual(blockedCategories(result(['self-harm']), 'text'), [], 'talking about self-harm (a support site) is fine');
  assert.deepEqual(blockedCategories(result([], { 'sexual/minors': 0.35 }), 'text'), ['sexual/minors'], 'minors block below OpenAI’s threshold');
  assert.deepEqual(blockedCategories(result([], { sexual: 0.57 }), 'text'), ['sexual'], 'a request for a porn generator blocks unflagged');
  assert.deepEqual(blockedCategories(result([], { sexual: 0.38, 'sexual/minors': 0.19 }), 'text'), [], 'sex education stays allowed');
  assert.deepEqual(blockedCategories(result([], { sexual: 0.57 }), 'image'), [], 'images use OpenAI’s own flags');
  assert.match(blockedMessage(['self-harm/intent']), /crisis line/);
  assert.doesNotMatch(blockedMessage(['self-harm/intent']), /Terms of Use|rephrase/i);
  assert.match(blockedMessage(['sexual', 'sexual/minors']), /may violate our Terms of Use/);
  assert.doesNotMatch(blockedMessage(['sexual', 'sexual/minors']), /sexual|crisis|rephrase/i);
});

test('input: text and data-URL images only, within limits', () => {
  assert.deepEqual(readModerationInput({ text: '  a todo app ' }), { text: 'a todo app', images: [] });
  assert.deepEqual(readModerationInput({ images: [PNG] }), { text: '', images: [PNG] });
  for (const body of [null, [], { text: 5 }, {}, { text: '' }, { images: 'x' }, { images: ['https://example.com/a.png'] },
    { images: ['data:text/html;base64,PGh0bWw+'] }, { images: [PNG, PNG, PNG, PNG, PNG] }, { text: 'x'.repeat(60_001) },
    { images: [`data:image/jpeg;base64,${'A'.repeat(400_000)}`] }]) {
    assert.ok(readModerationInput(body).error, JSON.stringify(body)?.slice(0, 60));
  }
});

test('hosted: checks with the key, answers only the decision, splits long text', async () => {
  const { fetch, seen } = stubOpenAI((input) => (typeof input === 'string' && input.includes('bad') ? result(['sexual']) : result()));
  const api = createModerationApi({ fetch });

  const ok = await read(await api(request({ text: 'a weather app' }), ENV));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.allowed, true);
  assert.equal(typeof ok.body.passToken, 'string');
  assert.ok(ok.body.passToken.includes('.'));
  assert.equal(seen[0].url, 'https://api.openai.com/v1/moderations');
  assert.equal(seen[0].headers.authorization, `Bearer ${KEY}`);
  assert.equal(seen[0].body.model, 'omni-moderation-latest');

  const long = `${'a'.repeat(8_000)}${'b'.repeat(100)} bad`;
  const blocked = await read(await api(request({ text: long }), ENV));
  assert.equal(blocked.body.allowed, false);
  assert.deepEqual(blocked.body.categories, ['sexual']);
  assert.match(blocked.body.message, /may violate our Terms of Use/);
  assert.equal(seen.at(-1).body.input.length, 2, 'long text goes as pieces in one request');
  assert.equal(JSON.stringify(blocked.body).includes('score'), false, 'no scores leave the server');
});

test('hosted: text and images go in a single combined call under the multimodal policy', async () => {
  const { fetch, seen } = stubOpenAI(() => ({
    ...result(['violence', 'violence/graphic']),
    category_applied_input_types: {
      violence: ['text'],
      'violence/graphic': ['image'],
    },
  }));
  const api = createModerationApi({ fetch });
  const response = await read(await api(request({ text: 'make a zombie game', images: [PNG, PNG] }), ENV));
  assert.deepEqual(response.body.categories, ['violence/graphic']);
  assert.equal(seen.length, 1, 'text + images must combine into a single OpenAI request');
  assert.deepEqual(seen[0].body.input, [
    { type: 'text', text: 'make a zombie game' },
    { type: 'image_url', image_url: { url: PNG } },
    { type: 'image_url', image_url: { url: PNG } },
  ]);

  // Graphic violence only in the text, not the image, stays allowed in combined mode.
  const gameTextOnly = createModerationApi({
    fetch: stubOpenAI(() => ({
      ...result(['violence', 'violence/graphic']),
      category_applied_input_types: { violence: ['text', 'image'], 'violence/graphic': ['text'] },
    })).fetch,
  });
  const ok = await read(await gameTextOnly(request({ text: 'a zombie shooter', images: [PNG] }), ENV));
  assert.equal(ok.body.allowed, true);
  assert.equal(typeof ok.body.passToken, 'string');
  assert.ok(ok.body.passToken.includes('.'));
});

test('queue: bounds concurrent OpenAI calls and the tokens they use', async () => {
  let clock = 1_000_000;
  const queue = createModerationQueue({
    maxConcurrent: 2,
    rpm: 100,
    tpm: 10_000, // 85% = 8,500 TPM
    maxWaitMs: 0,
    now: () => clock,
  });
  const s1 = await queue.acquire({ tokens: 4000 });
  const s2 = await queue.acquire({ tokens: 4000 });
  assert.equal(s1.allowed, true);
  assert.equal(s2.allowed, true);

  // Concurrency semaphore blocks 3rd concurrent slot until released.
  const s3Blocked = await queue.acquire({ tokens: 100 });
  assert.equal(s3Blocked.allowed, false);
  assert.equal(s3Blocked.reason, 'queue');

  queue.release(s1.leaseId);
  // TPM remaining is 500 (8500 - 8000), so a 1000-token request must pace even after release.
  const tpmBlocked = await queue.acquire({ tokens: 1000 });
  assert.equal(tpmBlocked.allowed, false);
  assert.equal(tpmBlocked.reason, 'queue');

  // Advancing the clock refills TPM smoothly and admits the request.
  clock += 10_000;
  const admitted = await queue.acquire({ tokens: 1000 });
  assert.equal(admitted.allowed, true);
  queue.release(s2.leaseId);
  queue.release(admitted.leaseId);
});

test('queue: bounds requests per minute, whatever their size', async () => {
  let clock = 1_000_000;
  // 85% of 100 a minute, a sixth of it (15) at once.
  const queue = createModerationQueue({ maxConcurrent: 2, rpm: 100, tpm: 1_000_000, maxWaitMs: 0, now: () => clock });
  const once = async () => {
    const slot = await queue.acquire({ tokens: 1 });
    queue.release(slot.leaseId);
    return slot.allowed;
  };
  for (let i = 0; i < 15; i += 1) assert.equal(await once(), true, `request ${i + 1}`);
  assert.equal(await once(), false);
  clock += 1000;
  assert.equal(await once(), true, 'refills over time');
});

test('queue: a slot never given back frees itself, and waiting ends in a slot, a refusal or a cancel', async () => {
  let clock = 1_000_000;
  const lost = createModerationQueue({ maxConcurrent: 1, maxWaitMs: 0, leaseMs: 1000, now: () => clock });
  assert.equal((await lost.acquire()).allowed, true);
  assert.equal((await lost.acquire()).allowed, false);
  clock += 1001;
  assert.equal((await lost.acquire()).allowed, true, 'the lost slot expired');

  const queue = createModerationQueue({ maxConcurrent: 1, maxWaitMs: 40 });
  const held = await queue.acquire();
  const waiting = queue.acquire();
  queue.release(held.leaseId);
  const next = await waiting;
  assert.equal(next.allowed, true);
  const cancel = new AbortController();
  const cancelled = queue.acquire({ signal: cancel.signal });
  cancel.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal((await queue.acquire()).allowed, false, 'gave up after maxWaitMs');
  assert.equal(queue.stats().queued, 0);
  queue.release(next.leaseId);
});

test('hosted: an attached image never weakens the checks on the text', async () => {
  // Everything after the first 8,000 characters goes in a request of its own.
  const { fetch, seen } = stubOpenAI((input) => (typeof input === 'string' && input.includes('bad') ? result(['hate']) : result()));
  const long = await read(await createModerationApi({ fetch })(request({ text: `${'a'.repeat(8_000)} bad`, images: [PNG] }), ENV));
  assert.equal(long.body.allowed, false);
  assert.deepEqual(long.body.categories, ['hate']);
  assert.equal(seen.length, 2);
  // Unflagged text over AppBlips' own threshold still blocks.
  const scored = stubOpenAI(() => ({ ...result([], { sexual: 0.57 }), category_applied_input_types: { sexual: ['text'] } }));
  assert.deepEqual((await read(await createModerationApi({ fetch: scored.fetch })(request({ text: 'x', images: [PNG] }), ENV))).body.categories, ['sexual']);
});

test('a generated image that could not be checked is not allowed', async (t) => {
  t.mock.method(console, 'error', () => {});
  const check = (fetch, options = {}) => checkImageWithKey(KEY, PNG, { fetch, queue: createModerationQueue({ maxWaitMs: 0 }), ...options });
  for (const fetch of [async () => new Response('{}', { status: 500 }), async () => { throw new TypeError('offline'); }, async () => Response.json({ results: [] })]) {
    const verdict = await check(fetch);
    assert.deepEqual([verdict.allowed, verdict.unavailable], [false, true]);
  }
  const busy = await check(() => assert.fail('not sent'), { acquireSlot: async () => ({ allowed: false, retryAfterSeconds: 7 }) });
  assert.deepEqual(busy, { allowed: false, unavailable: true, retryAfterSeconds: 7 });
  assert.equal((await check(stubOpenAI(() => result(['violence/graphic'])).fetch)).allowed, false);
  assert.equal((await check(stubOpenAI(() => result()).fetch)).allowed, true);
});

test('a moderation pass cannot be forged, changed or used for other text', async () => {
  const { signModerationPass, verifyModerationPass } = await import('../electron/server/moderationPass.js');
  const secret = 'server-secret';
  const now = () => 1_000_000;
  const token = await signModerationPass({ secret, text: 'a red apple', now });
  const verify = (value, expectedText = 'a red apple', options = {}) => verifyModerationPass(value, { secret, expectedText, now, ...options });
  assert.equal((await verify(token)).ok, true);
  assert.equal((await verify(token, 'something else')).ok, false);

  // The pass for other text, with this one's signature: right content, wrong signature.
  const other = await signModerationPass({ secret, text: 'something else', now });
  assert.equal((await verify(`${other.split('.')[0]}.${token.split('.')[1]}`, 'something else')).ok, false);
  const longer = JSON.parse(Buffer.from(token.split('.')[0], 'base64url'));
  longer.exp += 1e12;
  assert.equal((await verify(`${Buffer.from(JSON.stringify(longer)).toString('base64url')}.${token.split('.')[1]}`)).ok, false);
  assert.equal((await verify(await signModerationPass({ secret: 'someone-else', text: 'a red apple', now }))).ok, false);
  for (const bad of [undefined, '', 'x', '.', `${token}.x`, token.split('.')[0]]) assert.equal((await verify(bad)).ok, false, String(bad));
});

test('hosted: refuses other sites, bad bodies, no key, the visitor limit and OpenAI failures', async () => {
  const never = () => assert.fail('OpenAI must not be called');
  const api = createModerationApi({ fetch: never });
  assert.equal((await api(request({ text: 'x' }, { origin: 'https://evil.example' }), ENV)).status, 403);
  assert.equal((await api(request({ text: 'x' }, { origin: 'https://web.appblips.com' }), {})).status, 503, 'its own origin passes the origin check');
  assert.equal((await api(request(null, { method: 'GET' }), ENV)).status, 405);
  assert.equal((await api(request({ text: 'x' }, { url: 'https://web.appblips.com/api/moderation/other' }), ENV)).status, 404);
  assert.equal((await api(request('not json'), ENV)).status, 400);
  assert.equal((await api(request({ images: ['https://example.com/a.png'] }), ENV)).status, 400);
  const noKey = await read(await api(request({ text: 'x' }), {}));
  assert.equal(noKey.status, 503);
  assert.equal(noKey.body.unavailable, true);

  const limited = createModerationApi({ fetch: never, allowVisitor: async (visitor) => visitor !== 'busy' });
  const busy = await read(await limited(request({ text: 'x' }), ENV, { visitor: 'busy' }));
  assert.equal(busy.status, 429);
  assert.equal(busy.body.unavailable, true);

  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const down = createModerationApi({ fetch: async () => new Response('{}', { status: 500 }) });
    const failed = await read(await down(request({ text: 'secret prompt text' }), ENV));
    assert.equal(failed.status, 502);
    assert.equal(failed.body.unavailable, true);
    const unreadable = createModerationApi({ fetch: async () => Response.json({ error: { message: 'Invalid image' } }, { status: 400 }) });
    const bad = await read(await unreadable(request({ images: [PNG] }), ENV));
    assert.equal(bad.status, 422);
    assert.match(bad.body.error, /different image/, 'a broken image doesn’t say “try again later”');
    const empty = createModerationApi({ fetch: async () => Response.json({ results: [] }) });
    assert.equal((await empty(request({ text: 'x' }), ENV)).status, 502);
  } finally {
    console.error = original;
  }
  assert.equal(errors.some((line) => line.includes('secret prompt text')), false, 'checked content is never logged');
});

test('apps: forward to the hosted server, keep only known fields', async () => {
  const sent = [];
  const api = createAppModerationApi({
    fetch: async (url, init) => {
      sent.push({ url, init });
      return Response.json({ allowed: false, categories: ['hate', 42], message: '<b>server text</b>', extra: 'dropped' });
    },
  });
  const local = new Request('appblips://app/api/moderation', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'appblips://app' }, body: JSON.stringify({ text: 'x' }),
  });
  const forwarded = await read(await api(local, {}));
  assert.equal(sent[0].url, 'https://web.appblips.com/api/moderation');
  assert.equal(sent[0].init.headers.origin, undefined, 'the forwarded request carries no Origin');
  assert.deepEqual(Object.keys(forwarded.body).sort(), ['allowed', 'categories', 'message']);
  assert.deepEqual(forwarded.body.categories, ['hate']);
  assert.equal(forwarded.body.message, blockedMessage(['hate']), 'the message is made locally');

  const ok = createAppModerationApi({ fetch: async () => Response.json({ allowed: true, passToken: 'tok.sig' }) });
  assert.deepEqual((await read(await ok(request({ text: 'x' }), {}))).body, { allowed: true, passToken: 'tok.sig' });
});

test('apps: fail closed when the hosted server can’t answer', async () => {
  const down = createAppModerationApi({ fetch: async () => { throw new TypeError('offline'); } });
  const offline = await read(await down(request({ text: 'x' }), {}));
  assert.equal(offline.status, 503);
  assert.equal(offline.body.unavailable, true);

  const garbage = createAppModerationApi({ fetch: async () => new Response('<html>', { status: 200 }) });
  assert.equal((await garbage(request({ text: 'x' }), {})).status, 503);

  const limited = createAppModerationApi({ fetch: async () => Response.json({ error: 'Too many', unavailable: true }, { status: 429 }) });
  const busy = await read(await limited(request({ text: 'x' }), {}));
  assert.equal(busy.status, 429);
  assert.equal(busy.body.unavailable, true);

  assert.equal((await createAppModerationApi({ fetch: async () => assert.fail('not forwarded') })(request({ text: 'x' }, { origin: 'https://evil.example' }), {})).status, 403);
});

test('apps: always AppBlips’s hosted check, whatever the environment says', async () => {
  const sent = [];
  const api = createAppModerationApi({ fetch: async (url) => { sent.push(url); return Response.json({ allowed: true }); } });
  for (const env of [ENV, { APPBLIPS_MODERATION: 'off' }, { APPBLIPS_MODERATION_URL: 'https://elsewhere.example' }, { APPBLIPS_MODERATION_URL: 'off' }]) {
    assert.deepEqual((await read(await api(request({ text: 'x' }), env))).body, { allowed: true });
  }
  assert.deepEqual(sent, Array(4).fill('https://web.appblips.com/api/moderation'));
});

test('self-hosted: their own key only, never AppBlips’s hosted check', async () => {
  const { fetch, seen } = stubOpenAI(() => result());
  const api = createSelfHostedModerationApi({ fetch });
  const res = await read(await api(request({ text: 'x' }), ENV));
  assert.equal(res.body.allowed, true);
  assert.equal(typeof res.body.passToken, 'string');
  assert.equal(seen[0].url, 'https://api.openai.com/v1/moderations');

  const never = createSelfHostedModerationApi({ fetch: async () => assert.fail('no request without a key') });
  assert.deepEqual((await read(await never(request({ text: 'x' }), {}))).body, { allowed: true, off: true }, 'no key: nothing is checked, nothing is refused');
  assert.equal((await never(request({ text: 'x' }, { origin: 'https://evil.example' }), {})).status, 403);
});

test('agent pass matches a message the page prefixed with the reopened-chat note', async () => {
  const { AGENT_REOPENED_NOTE, extractAgentUserPrompt, signModerationPass, verifyModerationPass } = await import('../electron/server/moderationPass.js');
  const secret = 'test-secret';
  const prompt = 'saved it where';
  const token = await signModerationPass({ secret, text: prompt });
  const messages = [
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'ok' },
    { role: 'user', content: `${AGENT_REOPENED_NOTE}\n\n${prompt}` },
  ];
  assert.equal(extractAgentUserPrompt(messages), prompt);
  const verdict = await verifyModerationPass(token, { secret, expectedText: extractAgentUserPrompt(messages) });
  assert.equal(verdict.ok, true);
});

test('agent pass matches a message with several attached files, names with parentheses included', async () => {
  const { agentAttachedNote, extractAgentUserPrompt } = await import('../electron/server/moderationPass.js');
  const notes = [
    agentAttachedNote('/home/user/uploads/report__1_.pdf', 'report (1).pdf', '1.2 MB'),
    agentAttachedNote('/home/user/uploads/photo.png', 'photo.png', '300 KB'),
    agentAttachedNote('/home/user/uploads/notes.docx', 'notes\nline.docx', '12 KB'),
  ];
  const last = (content) => extractAgentUserPrompt([{ role: 'user', content }]);
  assert.equal(last(`summarise these\n\n${notes.join('\n\n')}`), 'summarise these');
  assert.equal(last(notes.join('\n\n')), '', 'files with nothing typed');
  assert.equal(last(notes[0]), '');
  // Text between notes is the user's, never taken for a note.
  assert.equal(last(`${notes[0]}\n\nunchecked words\n\n${notes[1]}`), `${notes[0]}\n\nunchecked words`);
  assert.equal(last(`ask\n\n${notes[0]} and more`), `ask\n\n${notes[0]} and more`);
});
