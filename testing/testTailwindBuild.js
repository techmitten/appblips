// Tests for the publish-time Tailwind build helpers (src/lib/tailwindBuild.js).
// The real CDN compile runs in testing/testTailwindBuild.mjs.
// Run: node --test testing/testTailwindBuild.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateClasses, findTailwind, inlineTailwind, rewritePage } from '../src/lib/tailwindBuild.js';
import { GAME_HTML_SYSTEM_PROMPT, HTML_SYSTEM_PROMPT, TAILWIND_CDN_URL, WEBSITE_HTML_SYSTEM_PROMPT } from '../src/lib/prompts.js';

const CONFIG = `<script>
    tailwind.config = { theme: { extend: { colors: { brand: '#ff6600' } } } };
  </script>`;
const STYLE = `<style type="text/tailwindcss">
    .btn { @apply px-4 py-2 rounded; }
  </style>`;
const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <script src="https://cdn.tailwindcss.com?plugins=forms,typography"></script>
  ${CONFIG}
  ${STYLE}
  <style>body { margin: 0; }</style>
</head>
<body class="bg-slate-900 text-white">
  <div id="menu" class="hidden md:flex w-[calc(100%-2rem)]">Menu</div>
  <script>
    document.getElementById('menu').classList.toggle('bg-brand');
    const label = \`text-\${big ? 'xl' : 'sm'} hover:underline\`;
    React.createElement("div", { className: "grid grid-cols-3 gap-4" });
  </script>
</body>
</html>`;

test('findTailwind finds the CDN script, config scripts and text/tailwindcss blocks', () => {
  const found = findTailwind(PAGE);
  assert.equal(found.src, 'https://cdn.tailwindcss.com?plugins=forms,typography');
  assert.deepEqual(found.configScripts, [CONFIG]);
  assert.deepEqual(found.styleBlocks, [STYLE]);
});

test('findTailwind recognises CDN URL variants', () => {
  for (const [tag, src] of [
    ['<script src="https://cdn.tailwindcss.com"></script>', 'https://cdn.tailwindcss.com'],
    ['<script src="https://cdn.tailwindcss.com/3.4.16"></script>', 'https://cdn.tailwindcss.com/3.4.16'],
    ["<script src='//cdn.tailwindcss.com'></script>", 'https://cdn.tailwindcss.com'],
    ['<script defer src=https://cdn.tailwindcss.com></script>', 'https://cdn.tailwindcss.com'],
    ['<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>', 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4'],
  ]) {
    assert.equal(findTailwind(`<html><head>${tag}</head><body></body></html>`)?.src, src, tag);
  }
});

test('findTailwind returns null for a page without the CDN', () => {
  assert.equal(findTailwind('<html><head><script src="app.js"></script></head><body class="p-4"></body></html>'), null);
  assert.equal(findTailwind(undefined), null);
});

test('candidateClasses keeps markup, script, JSX and arbitrary-value classes', () => {
  const classes = new Set(candidateClasses(PAGE));
  for (const name of ['bg-slate-900', 'text-white', 'hidden', 'md:flex', 'w-[calc(100%-2rem)]', 'bg-brand', 'hover:underline', 'grid-cols-3', 'gap-4']) {
    assert.ok(classes.has(name), name);
  }
  // A class built from pieces at runtime can't be found, as in a real Tailwind build.
  assert.ok(!classes.has('text-xl'));
  assert.ok(!candidateClasses('a '.repeat(3) + 'x'.repeat(300)).includes('x'.repeat(300)));
});

test('rewritePage removes the CDN setup and inlines the CSS at the end of <head>', () => {
  const out = rewritePage(PAGE, '.bg-brand{color:#f60}');
  assert.ok(!out.includes('cdn.tailwindcss.com'));
  assert.ok(!out.includes('tailwind.config'));
  assert.ok(!out.includes('text/tailwindcss'));
  assert.match(out, /<style>body \{ margin: 0; \}<\/style>\s*<style data-aicodezero-tailwind>\n\.bg-brand\{color:#f60\}\n<\/style>\n<\/head>/);
  // The page's own scripts stay.
  assert.ok(out.includes("classList.toggle('bg-brand')"));
});

test('rewritePage puts v4 CSS where the script was, before the page styles', () => {
  const page = `<html><head><script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.4"></script>
<style type="text/tailwindcss">@theme { --color-brand: #f60; }</style><style>@layer base { h1 { margin: 1rem; } }</style></head><body></body></html>`;
  const css = "@layer theme, base, components, utilities;.x::after{content:'$&'}";
  const out = rewritePage(page, css);
  assert.ok(!out.includes('@tailwindcss/browser'));
  assert.ok(!out.includes('text/tailwindcss'));
  assert.ok(out.includes(css), 'CSS is inserted literally');
  assert.ok(out.indexOf('@layer theme') < out.indexOf('@layer base {'));
});

test('new projects are told to load Tailwind v4, which the publish build recognises', () => {
  for (const prompt of [HTML_SYSTEM_PROMPT, WEBSITE_HTML_SYSTEM_PROMPT, GAME_HTML_SYSTEM_PROMPT]) {
    assert.equal(findTailwind(prompt)?.src, TAILWIND_CDN_URL);
    assert.ok(!prompt.includes('<script src="https://cdn.tailwindcss.com'));
    assert.match(prompt, /@theme \{/);
  }
});

test('rewritePage keeps a stray </style in the CSS from closing the tag', () => {
  const out = rewritePage(PAGE, ".x::after{content:'</style>'}");
  assert.equal(out.match(/<\/style>/g).length, 2);
});

test('inlineTailwind compiles pages with the same setup once and rewrites them', async () => {
  const calls = [];
  const compile = async (setup) => {
    calls.push(setup);
    return '.compiled{}';
  };
  const other = PAGE.replace('#ff6600', '#00ff00').replace('bg-slate-900', 'bg-red-500');
  const plain = '<html><head></head><body>No Tailwind</body></html>';
  const pages = { 'index.html': PAGE, 'about.html': PAGE.replace('Menu', 'About sm:block'), 'contact.html': other, 'plain.html': plain };
  const out = await inlineTailwind(pages, { compile });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].classes.includes('sm:block'));
  assert.ok(calls[1].classes.includes('bg-red-500'));
  for (const name of ['index.html', 'about.html', 'contact.html']) {
    assert.ok(out[name].includes('.compiled{}'), name);
    assert.ok(!out[name].includes('cdn.tailwindcss.com'), name);
  }
  assert.equal(out['plain.html'], plain);
  assert.equal(pages['index.html'], PAGE, 'input is not changed');
});

test('inlineTailwind leaves a page on the CDN when the build fails', async () => {
  for (const compile of [async () => null, async () => { throw new Error('boom'); }]) {
    const out = await inlineTailwind({ 'index.html': PAGE }, { compile });
    assert.equal(out['index.html'], PAGE);
  }
});
