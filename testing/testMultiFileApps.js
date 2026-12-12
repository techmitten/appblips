// Run: node testing/testMultiFileApps.js
// With Settings → AI → Multi-file projects on, a new App is index.html, a
// stylesheet and a few scripts (no build step), written one file per turn like
// a game. A React app's scripts are loaded as type="text/jsx": they are
// syntax-checked as JSX, written into the page for the preview, and compiled
// to modules beside their page for an export or a published site.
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
  const { buildHtmlSystemPrompt, getRefinementTools, missingIndexInstruction } = await server.ssrLoadModule('/src/lib/prompts.js');
  const { assembleDocument, usesProjectFiles } = await server.ssrLoadModule('/src/lib/pages.js');
  const { checkSyntaxFiles } = await server.ssrLoadModule('/src/lib/pageTools.js');
  const { compileJsxFiles, compileJsxScripts } = await server.ssrLoadModule('/src/lib/jsxCompile.js');

  // Which studios build index.html plus its scripts.
  assert.equal(usesProjectFiles('app'), true);
  assert.equal(usesProjectFiles('game'), true);
  assert.equal(usesProjectFiles('website'), false);
  assert.equal(usesProjectFiles('codebase'), false);

  // The prompt and tools follow the setting.
  const single = buildHtmlSystemPrompt('app', [], [], false, true);
  const multi = buildHtmlSystemPrompt('app', [], [], false, false);
  assert.match(single, /Generate a single self-contained HTML file/);
  assert.doesNotMatch(single, /APP FILES:/);
  assert.match(multi, /APP FILES:/);
  assert.match(multi, /create_file for each file of a new app/);
  assert.doesNotMatch(multi, /Generate a single self-contained HTML file/);
  assert.doesNotMatch(multi, /in ONE <script type="text\/jsx"> block/);
  const toolNames = (tools) => tools.map((tool) => tool.function.name);
  assert.ok(!toolNames(getRefinementTools('app', true)).includes('create_file'));
  assert.ok(toolNames(getRefinementTools('app', false)).includes('create_file'));
  assert.equal(missingIndexInstruction('app'), 'The app has no index.html yet. Create it with create_file: the <head> setup and the markup, loading every stylesheet and script you created.');

  // A React app's scripts: JSX passes the syntax check in a text/jsx file, and
  // is still an error in a plain script.
  const index = '<!DOCTYPE html><html><head><title>Counter</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><script type="text/jsx" src="counter.js"></script><script type="text/jsx" src="app.js"></script></body></html>';
  const counter = "import { useState } from 'react';\nwindow.App = window.App || {};\nApp.Counter = function Counter() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount(count + 1)}>Count {count}</button>;\n};\n";
  const app = "import { createRoot } from 'react-dom/client';\nwindow.App = window.App || {};\nfunction Root() {\n  const { Counter } = App;\n  return <main><h1>Counter</h1><Counter /></main>;\n}\ncreateRoot(document.getElementById('app')).render(<Root />);\n";
  const files = { 'index.html': index, 'style.css': 'body { margin: 0 }\n', 'counter.js': counter, 'app.js': app };
  assert.deepEqual(checkSyntaxFiles(files).errors, []);
  const plain = { ...files, 'index.html': index.replaceAll('type="text/jsx" ', '') };
  assert.ok(checkSyntaxFiles(plain).errors.some(({ message }) => message.startsWith('[counter.js]')));

  // Preview: the files are written into the page, still as text/jsx, so the
  // preview compiles them like a single-file app's block.
  const assembled = assembleDocument(files);
  assert.match(assembled, /<script type="text\/jsx">import \{ useState \}/);
  assert.match(assembled, /<style>body \{ margin: 0 \}/);
  const previewed = compileJsxScripts(assembled);
  assert.doesNotMatch(previewed, /text\/jsx/);
  assert.match(previewed, /"react\/jsx-runtime"/);

  // Export and publish: each script is compiled beside the page, and its tag
  // becomes a module the browser can run.
  const exported = compileJsxFiles(files);
  assert.doesNotMatch(exported['counter.js'], /<button/);
  assert.match(exported['counter.js'], /react\/jsx-runtime/);
  assert.match(exported['index.html'], /<script type="module" src="counter\.js"><\/script><script type="module" src="app\.js"><\/script>/);
  assert.match(exported['index.html'], /<script type="importmap">.*"react\/jsx-runtime"/);
  assert.equal(exported['style.css'], files['style.css']);
  // A project with no JSX scripts comes back as it was.
  const game = { 'index.html': '<!DOCTYPE html><html><body><script src="main.js"></script></body></html>', 'main.js': 'window.Game = {};\n' };
  assert.equal(compileJsxFiles(game), game);
  // A script that fails to compile fails visibly when it runs.
  const broken = compileJsxFiles({ ...files, 'app.js': 'const x = <div>;\n' });
  assert.match(broken['app.js'], /^throw new SyntaxError\("app\.js: /);

  // A new multi-file app is built through the edit loop, one file per turn.
  let responses = [];
  let requests = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    const next = responses.shift();
    assert.ok(next, 'unexpected API request');
    return Response.json({ choices: [{ message: next.message, finish_reason: next.finish }] });
  };
  const createFile = (name, content) => ({ message: { content: '', tool_calls: [{ id: `call_${name}`, type: 'function', function: { name: 'create_file', arguments: JSON.stringify({ name, content }) } }] }, finish: 'tool_calls' });
  const done = { message: { content: '' }, finish: 'stop' };
  const buildApp = (singleFile) => generateAppCode('Build a counter', null, [], null, 'both', null, false, false, null, false, { build: 'none' }, 'app', null, '', false, false, '', false, null, '', singleFile);
  responses = [
    createFile('index.html', index),
    createFile('style.css', files['style.css']),
    createFile('counter.js', counter),
    createFile('app.js', app),
    done,
    { message: { content: 'Built your counter.' }, finish: 'stop' },
  ];
  let result = await buildApp(false);
  assert.equal(responses.length, 0);
  assert.equal(result.editMode, 'full-generation');
  assert.deepEqual(Object.keys(result.files).sort(), ['app.js', 'counter.js', 'index.html', 'style.css']);
  assert.match(requests[0].messages[0].content, /APP FILES:/);
  assert.equal(requests[0].one_tool_call, true);
  assert.ok(requests[0].tools.some((tool) => tool.function.name === 'create_file'));

  // An app that stops without its index.html is asked to create it.
  responses = [
    createFile('app.js', app),
    createFile('counter.js', counter),
    createFile('style.css', files['style.css']),
    done,
    createFile('index.html', index),
    done,
    { message: { content: 'Built your counter.' }, finish: 'stop' },
  ];
  requests = [];
  result = await buildApp(false);
  assert.equal(responses.length, 0);
  assert.equal(requests[4].messages.at(-1).content, missingIndexInstruction('app'));
  assert.deepEqual(Object.keys(result.files).sort(), ['app.js', 'counter.js', 'index.html', 'style.css']);

  // With the setting off, the app is still one streamed HTML document.
  const page = '<!DOCTYPE html><html><head><title>Counter</title></head><body><h1>Counter</h1></body></html>';
  responses = [
    { message: { content: page }, finish: 'stop' },
    { message: { content: 'Built your counter.' }, finish: 'stop' },
  ];
  requests = [];
  result = await buildApp(true);
  assert.equal(responses.length, 0);
  assert.deepEqual(Object.keys(result.files), ['index.html']);
  assert.match(requests[0].messages[0].content, /Generate a single self-contained HTML file/);

  console.log('testMultiFileApps: prompts, tools, JSX scripts in preview and export, and new app builds passed');
} finally {
  globalThis.fetch = savedFetch;
  await server.close();
}
