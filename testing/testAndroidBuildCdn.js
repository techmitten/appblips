// build-server/image/steps/bundle-cdn.js: CDN libraries are downloaded into
// the app and the URLs rewritten, so the Android app works offline. Fetch is
// faked; files are written to a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundleCdn, findAppUrls, findNestedRefs, localPathFor, DEFAULT_ALLOWED_HOSTS } from '../build-server/image/steps/bundle-cdn.js';

const JS = 'application/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

function fakeCdn(files) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ua: init?.headers?.['user-agent'] });
    const f = files[url];
    if (!f) return new Response('not found', { status: 404 });
    if (f.throw) throw new Error('network down');
    const res = new Response(f.body, { status: 200, headers: { 'content-type': f.type } });
    Object.defineProperty(res, 'url', { value: f.finalUrl || url });
    return res;
  };
  return { fetchImpl, calls };
}

async function tempApp(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cdn-test-'));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  return root;
}

const allowed = new Set(DEFAULT_ALLOWED_HOSTS);

test('finds absolute and protocol-relative CDN URLs on allowed hosts only', () => {
  const text = `<script src="https://cdn.jsdelivr.net/npm/a@1/a.min.js"></script>
<link href="//unpkg.com/b@2/b.css" rel="stylesheet"><img src="https://example.com/x.png">
<script>const u = \`https://cdn.jsdelivr.net/npm/c@\${v}/c.js\`; const d = 'https://esm.sh/d@1';</script>`;
  const hits = findAppUrls(text, allowed);
  assert.deepEqual(hits.map((h) => [h.url, h.computed]), [
    ['https://cdn.jsdelivr.net/npm/a@1/a.min.js', false],
    ['https://unpkg.com/b@2/b.css', false],
    ['https://cdn.jsdelivr.net/npm/c@', true],
    ['https://esm.sh/d@1', false],
  ]);
});

test('nested refs: CSS url()/@import and module imports, resolved against the file URL', () => {
  const css = '@import "other.css"; .a{background:url(img/a.png)} .b{background:url("data:image/png;base64,xx")} @font-face{src:url(https://fonts.gstatic.com/s/x.woff2)}';
  assert.deepEqual(findNestedRefs('css', css, 'https://unpkg.com/lib@1/dist/lib.css').map((r) => r.url), [
    'https://unpkg.com/lib@1/dist/img/a.png',
    'https://fonts.gstatic.com/s/x.woff2',
    'https://unpkg.com/lib@1/dist/other.css',
  ]);
  const js = 'import*as e from"/react@19.0.0/es2022/react.mjs";export{a as b}from"./b.mjs";import"../side.js";import x from "react";const m=import("/lazy.mjs");';
  assert.deepEqual(findNestedRefs('js', js, 'https://esm.sh/react-dom@19/client').map((r) => r.url), [
    'https://esm.sh/react@19.0.0/es2022/react.mjs',
    'https://esm.sh/react-dom@19/b.mjs',
    'https://esm.sh/side.js',
    'https://esm.sh/lazy.mjs',
  ]);
});

test('local paths get an extension matching the content type, and a hash for queries', () => {
  assert.equal(localPathFor('https://esm.sh/react@19', JS), 'cdn-vendor/esm.sh/react@19.js');
  assert.equal(localPathFor('https://cdn.tailwindcss.com', JS), 'cdn-vendor/cdn.tailwindcss.com/index.js');
  assert.equal(localPathFor('https://unpkg.com/a@1/a.js', JS), 'cdn-vendor/unpkg.com/a@1/a.js');
  assert.match(localPathFor('https://fonts.googleapis.com/css2?family=Inter', CSS), /^cdn-vendor\/fonts\.googleapis\.com\/css2__[0-9a-f]{8}\.css$/);
  assert.match(localPathFor('https://esm.sh/x@1/a.js?target=es2022', JS), /^cdn-vendor\/esm\.sh\/x@1\/a__[0-9a-f]{8}\.js$/);
  assert.equal(localPathFor('https://unpkg.com/a@1/%2e%2e/%2e%2e/etc/passwd', 'text/plain'), 'cdn-vendor/unpkg.com/etc/passwd');
});

test('bundles scripts, styles, fonts, import maps and esm.sh chains; rewrites to relative paths', async (t) => {
  const root = await tempApp({
    'index.html': `<!doctype html><html><head>
<link rel="preconnect" href="https://fonts.gstatic.com">
<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">
<script src="https://cdn.tailwindcss.com"></script>
<script type="importmap">{"imports":{"react":"https://esm.sh/react@19","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}</script>
</head><body><script type="module">import React from 'react'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js';</script>
<script src="https://example.com/tracker.js"></script></body></html>`,
    'pages/about.html': '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>',
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  const { fetchImpl, calls } = fakeCdn({
    'https://fonts.googleapis.com/css2?family=Inter&display=swap': { type: CSS, body: '@font-face{src:url(https://fonts.gstatic.com/s/inter/v1/a.woff2) format("woff2")}' },
    'https://fonts.gstatic.com/s/inter/v1/a.woff2': { type: 'font/woff2', body: 'WOFF2' },
    'https://cdn.tailwindcss.com': { type: JS, body: '/* tailwind */', finalUrl: 'https://cdn.tailwindcss.com/3.4.17' },
    'https://esm.sh/react@19': { type: JS, body: 'export * from "/react@19.2.0/es2022/react.mjs";' },
    'https://esm.sh/react@19.2.0/es2022/react.mjs': { type: JS, body: 'import "/react@19.2.0/es2022/react.mjs"; export default 1;' },
    'https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js': { type: JS, body: "import { X } from 'three'; export class OrbitControls {}" },
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js': { type: JS, body: 'window.L={}' },
  });
  const report = await bundleCdn({ root, fetchImpl });
  const html = await readFile(path.join(root, 'index.html'), 'utf8');

  assert.match(html, /href="\.\/cdn-vendor\/fonts\.googleapis\.com\/css2__[0-9a-f]{8}\.css"/);
  assert.match(html, /src="\.\/cdn-vendor\/cdn\.tailwindcss\.com\/index\.js"/);
  assert.match(html, /"react":"\.\/cdn-vendor\/esm\.sh\/react@19\.js"/);
  assert.match(html, /"three\/addons\/":"\.\/cdn-vendor\/unpkg\.com\/three@0\.160\.0\/examples\/jsm\/"/);
  assert.match(html, /href="https:\/\/fonts\.gstatic\.com"/, 'preconnect left alone');
  assert.match(html, /src="https:\/\/example\.com\/tracker\.js"/, 'other hosts untouched');
  assert.match(await readFile(path.join(root, 'pages/about.html'), 'utf8'), /src="\.\.\/cdn-vendor\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"/);

  const reactEntry = await readFile(path.join(root, 'cdn-vendor/esm.sh/react@19.js'), 'utf8');
  assert.equal(reactEntry, 'export * from "./react@19.2.0/es2022/react.mjs.js";');
  // A module importing itself (a cycle) still finishes and is rewritten.
  assert.equal(await readFile(path.join(root, 'cdn-vendor/esm.sh/react@19.2.0/es2022/react.mjs.js'), 'utf8'), 'import "./react.mjs.js"; export default 1;');
  const fontCss = (await readFile(path.join(root, html.match(/cdn-vendor\/fonts\.googleapis\.com\/[^"]+/)[0]), 'utf8'));
  assert.equal(fontCss, '@font-face{src:url(../fonts.gstatic.com/s/inter/v1/a.woff2) format("woff2")}');
  assert.ok(existsSync(path.join(root, 'cdn-vendor/fonts.gstatic.com/s/inter/v1/a.woff2')));
  assert.equal(await readFile(path.join(root, 'cdn-vendor/unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js'), 'utf8'), "import { X } from 'three'; export class OrbitControls {}");

  assert.equal(report.vendored.length, 7);
  assert.deepEqual(report.kept, [], 'the bare preconnect origin is not reported');
  assert.ok(calls.every((c) => /Android/.test(c.ua)), 'asks as Android Chrome (woff2 fonts)');
  assert.ok(!calls.some((c) => c.url.startsWith('https://example.com')), 'never fetches other hosts');
});

test('failures, computed URLs and size limits stay remote and are reported; the build goes on', async (t) => {
  const root = await tempApp({
    'index.html': `<script src="https://cdn.jsdelivr.net/npm/gone@1/x.js"></script>
<script src="https://cdn.jsdelivr.net/npm/big@1/big.js"></script>
<script src="https://cdn.jsdelivr.net/npm/flaky@1/f.js"></script>
<script src="https://cdn.jsdelivr.net/npm/dir@1/"></script>
<script>load(\`https://unpkg.com/lib@\${v}/lib.js\`)</script>`,
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  const { fetchImpl } = fakeCdn({
    'https://cdn.jsdelivr.net/npm/big@1/big.js': { type: JS, body: 'x'.repeat(2000) },
    'https://cdn.jsdelivr.net/npm/flaky@1/f.js': { throw: true },
    'https://cdn.jsdelivr.net/npm/dir@1/': { type: 'text/html', body: '<html>listing</html>' },
  });
  const report = await bundleCdn({ root, fetchImpl, maxFileBytes: 1000 });
  const reasons = Object.fromEntries(report.kept.map((k) => [k.url, k.reason]));
  assert.match(reasons['https://cdn.jsdelivr.net/npm/gone@1/x.js'], /HTTP 404/);
  assert.match(reasons['https://cdn.jsdelivr.net/npm/big@1/big.js'], /too large/);
  assert.match(reasons['https://cdn.jsdelivr.net/npm/flaky@1/f.js'], /network down/);
  assert.match(reasons['https://cdn.jsdelivr.net/npm/dir@1/'], /not a file/);
  assert.match(reasons['https://unpkg.com/lib@'], /computed/);
  assert.equal(report.vendored.length, 0);
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /src="https:\/\/cdn\.jsdelivr\.net\/npm\/gone@1\/x\.js"/);
});

test('a redirect to a host off the allow-list is refused', async (t) => {
  const root = await tempApp({ 'index.html': '<script src="https://unpkg.com/a@1/a.js"></script>' });
  t.after(() => rm(root, { recursive: true, force: true }));
  const { fetchImpl } = fakeCdn({ 'https://unpkg.com/a@1/a.js': { type: JS, body: 'x', finalUrl: 'https://evil.example/a.js' } });
  const report = await bundleCdn({ root, fetchImpl });
  assert.match(report.kept[0].reason, /another host/);
});
