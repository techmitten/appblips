// MCP tools offered to the AI during a build (src/lib/mcp.js createMcpToolRun):
// nothing runs without the user's approval, and the limits hold.
// Run: node --test testing/testMcpToolRun.js
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

const SERVER = { id: '11111111-1111-4111-8111-111111111111', name: 'Docs', enabled: true };
const TOOL = { name: 'search docs', description: 'Searches', inputSchema: { type: 'object', properties: {} } };
let requests;
let answers;
const run = async (action, data) => {
  requests.push({ action, ...data });
  const answer = answers[action];
  return typeof answer === 'function' ? answer(data) : answer ?? {};
};
globalThis.window = { aicodezeroDesktop: { mcp: { run }, projects: {}, appData: {} } };
const { createMcpToolRun, getMcpApproval, subscribeMcpApproval } = await import('../src/lib/mcp.js');

beforeEach(() => {
  requests = [];
  answers = { list: { servers: [SERVER] }, open: { tools: [TOOL] }, call: { success: true, content: 'found' } };
});

// Answers each approval the way a user would; returns what they were shown.
const approve = (t, allowed) => {
  const shown = [];
  t.after(subscribeMcpApproval(() => {
    const approval = getMcpApproval();
    if (approval) { shown.push(approval); queueMicrotask(() => approval.finish(allowed)); }
  }));
  return shown;
};
const start = async (options = {}) => {
  const tools = createMcpToolRun(options);
  await tools.discover();
  const name = tools.tools()[0]?.function.name;
  return { tools, call: (args = '{}') => tools.execute({ function: { name, arguments: args } }) };
};
const calls = () => requests.filter((r) => r.action === 'call');

test('an approved call reaches the server with the shown arguments', async (t) => {
  const shown = approve(t, true);
  const { tools, call } = await start();
  const [{ function: definition }] = tools.tools();
  assert.match(definition.name, /^[a-zA-Z0-9_-]{1,64}$/);
  assert.equal(definition.description, '[Docs] search docs. Searches');
  assert.deepEqual(await call('{"q":"x"}'), { success: true, content: 'found' });
  assert.equal(shown[0].server, 'Docs');
  assert.equal(shown[0].tool, 'search docs');
  assert.deepEqual(shown[0].args, { q: 'x' });
  assert.deepEqual(calls().map((r) => [r.name, r.args]), [['search docs', { q: 'x' }]]);
  assert.equal(getMcpApproval(), null, 'the dialog closes');
});

test('a declined call, or one with nowhere to ask, never runs', async (t) => {
  const { call } = await start();
  assert.equal((await call()).success, false, 'no approval dialog is mounted');
  approve(t, false);
  assert.match((await call()).error, /declined/);
  assert.deepEqual(calls(), []);
});

test('stopping the build while it asks counts as no', async (t) => {
  const controller = new AbortController();
  t.after(subscribeMcpApproval(() => { if (getMcpApproval()) controller.abort(); }));
  const { call } = await start({ signal: controller.signal });
  await assert.rejects(call(), { name: 'AbortError' });
  assert.deepEqual(calls(), []);
  assert.equal(getMcpApproval(), null);
});

test('bad arguments are refused before asking', async (t) => {
  const shown = approve(t, true);
  const { call } = await start();
  for (const bad of ['{"q":', '[]', 'null', '"x"', JSON.stringify({ q: 'x'.repeat(70_000) })]) {
    assert.match((await call(bad)).error, /JSON object/, bad.slice(0, 10));
  }
  assert.equal(shown.length, 0);
});

test('one message can make 12 calls, and none after it is over', async (t) => {
  approve(t, true);
  const { tools, call } = await start();
  for (let i = 0; i < 12; i++) assert.equal((await call()).success, true);
  assert.deepEqual(tools.tools(), []);
  assert.match((await call()).error, /unavailable/);
  assert.equal(calls().length, 12);

  const second = await start();
  second.tools.dispose();
  assert.match((await second.call()).error, /unavailable/);
  assert.equal(calls().length, 12);
});

test('a server that cannot be reached is reported, and disabled ones are not opened', async () => {
  answers.list = { servers: [SERVER, { ...SERVER, id: '22222222-2222-4222-8222-222222222222', name: 'Down' }, { ...SERVER, name: 'Off', enabled: false }] };
  answers.open = ({ id }) => { if (id.startsWith('2')) throw new Error('refused'); return { tools: [TOOL] }; };
  const { tools } = await start();
  assert.equal(tools.tools().length, 1);
  assert.match(tools.guidance(), /unavailable for this request: \["Down"\]/);
  assert.equal(requests.filter((r) => r.action === 'open').length, 2);
});
