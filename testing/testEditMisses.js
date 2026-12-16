// Run: node testing/testEditMisses.js
// An apply_surgical_edits call whose search blocks only partly match applies
// the ones that do and reports the misses back to the model, which has to read
// the file again (from the result, or with view_code when the file is too
// large to send back) before it retries. A reply that ends the edit with
// misses still outstanding is reminded of them once.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => (stored.has(key) ? stored.get(key) : null),
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: (key) => stored.delete(key),
  get length() { return stored.size; },
};
const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' });
const savedFetch = globalThis.fetch;
try {
  const { generateAppCode } = await server.ssrLoadModule('/src/lib/llm.js');
  const { RESEND_FILE_MAX_CHARS } = await server.ssrLoadModule('/src/lib/pageTools.js');

  // Requests that offer the edit tools play the script; the rest (the
  // question router, suggestions, the closing message) get filler.
  let script = [];
  let editRequests = [];
  // A streamed request (the edit loop passes a progress callback) is
  // answered as server-sent events, like the providers do.
  const reply = (body, message) => {
    const finish = message.tool_calls ? 'tool_calls' : 'stop';
    if (!body.stream) return Response.json({ choices: [{ message, finish_reason: finish }] });
    const delta = message.tool_calls
      ? { tool_calls: message.tool_calls.map((call, index) => ({ index, ...call })) }
      : { content: message.content };
    return new Response([
      `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\n`,
      'data: [DONE]\n\n',
    ].join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (!body.tools?.some((tool) => tool.function?.name === 'apply_surgical_edits')) return reply(body, { content: 'no' });
    editRequests.push(body);
    const next = script.shift();
    assert.ok(next, 'unexpected edit turn');
    return reply(body, next);
  };
  let callId = 0;
  const tool = (name, args) => ({ content: '', tool_calls: [{ id: `call_${++callId}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const done = { content: '' };
  // The tool result the model was sent for its previous call.
  const lastToolResult = (request) => JSON.parse(request.messages.filter((m) => m.role === 'tool').at(-1).content);

  const index = '<!DOCTYPE html><html><head><title>Counter</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>';
  const appJs = ['window.App = window.App || {};', 'let count = 0;', 'function render() {', "  document.getElementById('app').textContent = 'Count ' + count;", '}', 'render();'].join('\n');
  const files = { 'index.html': index, 'style.css': 'body { margin: 0; }\n', 'app.js': appJs };
  let statuses = [];
  const edit = (projectFiles) => generateAppCode('Start at 5 and say Total', index, [], (chunk, kind) => { if (kind === 'status') statuses.push(chunk); }, 'both', null, false, false, null, false, { build: 'none' }, 'app', projectFiles);

  // A small file: the miss comes back with the file, the matching edit stays
  // applied, and stopping with the miss outstanding earns one reminder.
  script = [
    tool('apply_surgical_edits', { file: 'app.js', edits: [
      { search: 'let count = 0;', replace: 'let count = 5;', occurrence: null, replace_all: null },
      // Remembered wrong: the file says 'Count '.
      { search: "  document.getElementById('app').textContent = 'Clicks ' + count;", replace: "  document.getElementById('app').textContent = 'Total ' + count;", occurrence: null, replace_all: null },
    ] }),
    done,
    tool('apply_surgical_edits', { file: 'app.js', edits: [
      { search: "'Count '", replace: "'Total '", occurrence: null, replace_all: null },
    ] }),
    done,
  ];
  let result = await edit(files);
  assert.equal(script.length, 0);
  assert.equal(result.files['app.js'], appJs.replace('count = 0', 'count = 5').replace("'Count '", "'Total '"));
  let report = lastToolResult(editRequests[1]);
  assert.equal(report.success, false);
  assert.deepEqual(report.applied, [1]);
  assert.deepEqual(report.missed.map((m) => m.edit), [2]);
  assert.ok(report.currentCode.includes('let count = 5;'), 'the file it is sent already has the applied edit');
  assert.match(report.instruction, /read app\.js again/);
  assert.match(editRequests[2].messages.at(-1).content, /These edits never applied: app\.js \(edit 2/);
  assert.ok(statuses.some((s) => /re-reading the file/.test(s)));

  // A file too large to send back: retrying without reading it is refused
  // once, and goes through after a view_code in an earlier turn.
  const filler = `${'// filler line\n'.repeat(Math.ceil(RESEND_FILE_MAX_CHARS / 15))}`;
  const bigFiles = { ...files, 'app.js': `${appJs}\n${filler}` };
  const fixLabel = tool('apply_surgical_edits', { file: 'app.js', edits: [{ search: "'Count '", replace: "'Total '", occurrence: null, replace_all: null }] });
  script = [
    tool('apply_surgical_edits', { file: 'app.js', edits: [
      { search: 'let count = 0;', replace: 'let count = 5;', occurrence: null, replace_all: null },
      { search: "'Clicks '", replace: "'Total '", occurrence: null, replace_all: null },
    ] }),
    fixLabel,
    tool('view_code', { file: 'app.js', section: null, start_line: 1, end_line: 10 }),
    { ...fixLabel, tool_calls: fixLabel.tool_calls.map((call) => ({ ...call, id: 'call_retry' })) },
    done,
  ];
  editRequests = [];
  statuses = [];
  result = await edit(bigFiles);
  assert.equal(script.length, 0);
  assert.ok(result.files['app.js'].startsWith(appJs.replace('count = 0', 'count = 5').replace("'Count '", "'Total '")));
  report = lastToolResult(editRequests[1]);
  assert.equal(report.currentCode, undefined, 'too large to send back');
  assert.match(report.instruction, /view_code/);
  const refused = lastToolResult(editRequests[2]);
  assert.equal(refused.success, false);
  assert.match(refused.error, /read app\.js again with view_code/);
  assert.equal(lastToolResult(editRequests[4]).success, true);

  console.log('testEditMisses: partial edits, re-reading before retries, and the reminder passed');
} finally {
  globalThis.fetch = savedFetch;
  await server.close();
}
