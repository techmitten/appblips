// Playwright test for the publish-time Tailwind build (src/lib/tailwindBuild.js):
// runs the real Tailwind Play CDN in the hidden sandboxed frame and checks the
// CSS covers a custom config color, an @apply block and a class only a script
// sets, for v3 and v4 pages. Needs network access to both CDNs.
//
//   node testing/testTailwindBuild.mjs

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { TAILWIND_CDN_URL } from '../src/lib/prompts.js';

const source = await readFile(new URL('../src/lib/tailwindBuild.js', import.meta.url), 'utf8');

const PAGE = `<!DOCTYPE html>
<html><head>
<script src="https://cdn.tailwindcss.com"></script>
<script>tailwind.config = { theme: { extend: { colors: { brand: '#ff6600' } } } };</script>
<style type="text/tailwindcss">.btn { @apply rounded-xl; }</style>
</head><body class="p-4">
<button class="btn bg-brand">Go</button>
<script>document.body.classList.add('backdrop-blur-sm');</script>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<!DOCTYPE html><html><body></body></html>');
  await page.addScriptTag({ type: 'module', content: `${source}\nwindow.__tw = { inlineTailwind };` });
  await page.waitForFunction(() => window.__tw);

  const out = await page.evaluate((html) => window.__tw.inlineTailwind({ 'index.html': html }), PAGE);
  const html = out['index.html'];
  assert.ok(!html.includes('cdn.tailwindcss.com'), 'CDN script removed');
  assert.ok(html.includes('<style data-aicodezero-tailwind>'), 'CSS inlined');
  assert.match(html, /\.bg-brand\s*\{[^}]*255 102 0|\.bg-brand\s*\{[^}]*#ff6600|\.bg-brand\s*\{[^}]*rgb\(255/i, 'config color compiled');
  assert.match(html, /\.btn\s*\{[^}]*border-radius/, '@apply compiled');
  assert.match(html, /\.backdrop-blur-sm/, 'script-only class compiled');
  assert.match(html, /\.p-4\s*\{/, 'markup class compiled');
  console.log('✔ compiles config, @apply and script-only classes');

  const broken = PAGE.replace("tailwind.config = {", "tailwind.config = { oops: missingName,");
  const kept = await page.evaluate((html) => window.__tw.inlineTailwind({ 'index.html': html }), broken);
  assert.equal(kept['index.html'], broken, 'a failing config keeps the CDN');
  console.log('✔ a failing config script leaves the page on the CDN');

  const v4 = `<!DOCTYPE html>
<html><head>
<script src="${TAILWIND_CDN_URL}"></script>
<style type="text/tailwindcss">@theme { --color-brand: #ff6600; } .btn { @apply rounded-xl; }</style>
</head><body class="p-4">
<button class="btn bg-brand">Go</button>
<script>document.body.classList.add('backdrop-blur-sm');</script>
</body></html>`;
  const v4Html = (await page.evaluate((html) => window.__tw.inlineTailwind({ 'index.html': html }), v4))['index.html'];
  assert.ok(!v4Html.includes('@tailwindcss/browser'), 'v4 script removed');
  assert.match(v4Html, /--color-brand:\s*#ff6600/i, '@theme color compiled');
  assert.match(v4Html, /\.bg-brand\s*\{/, '@theme utility compiled');
  assert.match(v4Html, /\.btn\s*\{[^}]*border-radius/, 'v4 @apply compiled');
  assert.match(v4Html, /\.backdrop-blur-sm/, 'v4 script-only class compiled');
  console.log('✔ compiles a v4 page with @theme, @apply and script-only classes');

  const v4Broken = v4.replace('@apply rounded-xl', '@apply no-such-class');
  const v4Kept = await page.evaluate((html) => window.__tw.inlineTailwind({ 'index.html': html }), v4Broken);
  assert.equal(v4Kept['index.html'], v4Broken, 'a v4 CSS error keeps the CDN');
  console.log('✔ a v4 CSS error leaves the page on the CDN');
} finally {
  await browser.close();
}
