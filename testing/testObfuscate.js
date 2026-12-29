// Tests for the publish-time code obfuscator (src/lib/obfuscate.js, the
// Obfuscator extension). Runs the real javascript-obfuscator engine.
// Run: node --test testing/testObfuscate.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { obfuscatePublishPages } from '../src/lib/obfuscate.js';
test('an inline classic script is scrambled but the page structure is kept', async () => {
  // `renderGreeting` is a top-level global, so it keeps its name on purpose
  // (renameGlobals is off, so an inline onclick="renderGreeting()" and other
  // scripts on the page still find it); `local` is function-scoped, so it is
  // renamed, and the string literal is packed away either way.
  const html = `<!DOCTYPE html><html><head><title>T</title></head><body>
<h1>Hi</h1>
<script>
function renderGreeting() {
  const local = 'hello world';
  document.querySelector('h1').textContent = local;
}
renderGreeting();
</script>
</body></html>`;
  const { pages, obfuscated, failures } = await obfuscatePublishPages({ 'index.html': html });
  const out = pages['index.html'];
  assert.equal(obfuscated, 1);
  assert.deepEqual(failures, []);
  assert.ok(out.includes('<h1>Hi</h1>'), 'HTML outside the script is untouched');
  assert.ok(out.includes('<title>T</title>'));
  assert.ok(!out.includes("'hello world'"), 'the string literal is not left as written');
  assert.ok(!out.includes('local'), 'a local identifier is renamed');
  assert.ok(out.includes('renderGreeting'), 'a global keeps its name so the rest of the page still calls it');
});

test('import maps, JSON and <script src> are left alone', async () => {
  const html = `<!DOCTYPE html><html><head>
<script type="importmap">{"imports":{"react":"https://esm.sh/react@19"}}</script>
<script type="application/json" id="data">{"a":1,"keepThisKey":true}</script>
<script src="https://cdn.example/app.js"></script>
</head><body>
<script type="module">
import { useState } from 'react';
const x = useState;
console.log(x);
</script>
</body></html>`;
  const { pages } = await obfuscatePublishPages({ 'index.html': html });
  const out = pages['index.html'];
  assert.ok(out.includes('"imports":{"react":"https://esm.sh/react@19"}'), 'import map untouched');
  assert.ok(out.includes('"keepThisKey":true'), 'JSON script untouched');
  assert.ok(out.includes('src="https://cdn.example/app.js"'), 'external script untouched');
  // The module script is obfuscated, but its import specifier must survive or
  // the import map can no longer resolve it.
  assert.ok(/from['"]react['"]/.test(out.replace(/\s/g, '')), 'bare specifier kept for the import map');
});

test('a standalone .js file is obfuscated whole', async () => {
  const js = `export function add(a, b) { return a + b; }\nconsole.log(add(2, 3));`;
  const { pages, obfuscated } = await obfuscatePublishPages({ 'index.html': '<p>x</p>', 'main.js': js });
  assert.equal(obfuscated, 1);
  assert.ok(pages['main.js'] !== js);
  assert.ok(pages['index.html'] === '<p>x</p>', 'a page with no script is unchanged');
});

test('two classic scripts on one page get distinct helpers (no redeclare)', async () => {
  // Both blocks keep many strings so each builds a string-array helper; the
  // per-block prefix must keep those helper names apart in the shared global
  // scope, or the second <script> throws "Identifier already declared".
  const block = (msg) => `<script>
(function(){ const a = ${JSON.stringify(msg)}; const b = ${JSON.stringify(msg + '!')}; window.console.log(a, b); })();
</script>`;
  const html = `<body>${block('first message here')}${block('second message here')}</body>`;
  const { pages } = await obfuscatePublishPages({ 'index.html': html });
  const out = pages['index.html'];
  const consts = out.match(/const (_0x[0-9a-f]+)=/g) || [];
  // Collect the top-level helper names declared in each block and ensure no
  // name is declared twice across the page.
  const names = (out.match(/function (_ob\d+_0x[0-9a-f]+)/g) || []).map((m) => m.split(' ')[1]);
  assert.equal(new Set(names).size, names.length, 'helper names are unique across blocks');
  assert.ok(consts.length >= 2 || names.length >= 2, 'both blocks were obfuscated');
});

test('nothing to do returns the same object', async () => {
  const pages = { 'index.html': '<h1>No scripts</h1>', 'style.css': 'h1{color:red}' };
  const result = await obfuscatePublishPages(pages);
  assert.equal(result.pages, pages);
  assert.equal(result.obfuscated, 0);
});

test('a block the engine cannot parse is left readable, not dropped', async () => {
  const html = `<body><script>
this is not valid javascript {{{
</script></body>`;
  const { pages, failures } = await obfuscatePublishPages({ 'index.html': html });
  assert.equal(failures.length, 1);
  assert.ok(pages['index.html'].includes('this is not valid javascript'), 'original code kept');
});
