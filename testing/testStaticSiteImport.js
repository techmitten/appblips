// Run: node --test testing/testStaticSiteImport.js
// Importing a plain HTML site (one .html file or a .zip of HTML/CSS/JS and
// images) into the Website Studio model (src/lib/staticSiteImport.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import {
  importHtmlFile, importStaticZip, importStaticSite, detectZipKind, pageNameFor, projectFileNameFor, libraryCdn, StaticImportError,
} from '../src/lib/staticSiteImport.js';
import { MAX_FILES_BYTES, assembleDocument, findMissingAssets, validateFileName } from '../src/lib/pages.js';
import { EXPORT_MANIFEST_FILE, buildExportManifest, stampHtmlExportMarker } from '../src/lib/exportMarker.js';

const enc = (s) => new TextEncoder().encode(s);
// A tiny valid PNG header is enough: the import stores bytes, it doesn't decode them.
const png = (n = 1) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, n]);
const zip = (entries) => zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === 'string' ? enc(v) : v])));

const SITE = {
  [`my-site/${EXPORT_MANIFEST_FILE}`]: buildExportManifest('website'),
  'my-site/index.html': `<!doctype html><html><head><meta charset="windows-1252"><title>Home</title>
<link rel="stylesheet" href="css/style.css"><link rel="icon" href="favicon.ico">
<script src="js/vendor/jquery.min.js"></script>
<script defer src="js/app.js"></script></head>
<body><a href="about.html">About</a> <a href="blog/">Blog</a> <a href="/contact">Contact</a>
<a href="https://example.com/x.html">ext</a> <a href="#top">top</a>
<img src="img/hero.png" srcset="img/hero.png 1x, img/hero@2x.png 2x" alt="">
<div style="background: url('img/bg.png')"></div>
<script>document.title = "Hi"; var s = "</div>";</script></body></html>`,
  'my-site/about.html': '<html><body><a href="index.html">Home</a><a href="./blog/post-1.html#c">Post</a></body></html>',
  'my-site/contact.html': '<html><body><form action="thanks.html"></form></body></html>',
  'my-site/thanks.html': '<html><body>Thanks</body></html>',
  'my-site/blog/index.html': '<html><body><a href="post-1.html">Post</a><a href="../index.html">Home</a><img src="../img/hero.png"></body></html>',
  'my-site/blog/post-1.html': '<html><body><a href="../about.html">About</a></body></html>',
  'my-site/demo/unused.html': '<html><body>theme demo</body></html>',
  'my-site/css/style.css': '@import "base.css";\nbody { background: url(../img/bg.png); }\n@font-face { src: url("../fonts/a.woff2") format("woff2"); }',
  'my-site/css/base.css': 'h1 { color: red }',
  'my-site/js/app.js': 'const pic = "img/hero.png"; if (x) "</script>";',
  'my-site/js/vendor/jquery.min.js': '/*! jQuery v3.7.1 | (c) OpenJS Foundation */ !function(){}()',
  'my-site/img/hero.png': png(1),
  'my-site/img/hero@2x.png': png(2),
  'my-site/img/bg.png': png(3),
  'my-site/img/unused.png': png(4),
  'my-site/fonts/a.woff2': new Uint8Array([1, 2, 3]),
  'my-site/favicon.ico': new Uint8Array([0, 0, 1, 0]),
  'my-site/node_modules/x/index.html': '<html></html>',
  '__MACOSX/my-site/._index.html': 'junk',
};

test('a multi-page zip becomes flat Website Studio pages', async () => {
  const result = await importStaticZip(zip(SITE), { sourceName: 'my-site.zip' });
  assert.equal(result.kind, 'website');
  assert.deepEqual(Object.keys(result.files).sort(), ['about.html', 'blog-post-1.html', 'blog.html', 'contact.html', 'index.html', 'thanks.html']);
  const home = result.files['index.html'];
  // Links follow the flat names; external links and anchors stay.
  assert.match(home, /href="about\.html"/);
  assert.match(home, /href="blog\.html"/);
  assert.match(home, /href="contact\.html"/);
  assert.match(home, /href="https:\/\/example\.com\/x\.html"/);
  assert.match(home, /href="#top"/);
  assert.match(result.files['about.html'], /href="blog-post-1\.html#c"/);
  assert.match(result.files['blog.html'], /href="index\.html"/);
  assert.match(result.files['blog-post-1.html'], /href="about\.html"/);
  // CSS (with its @import) and JS are built in; jQuery comes from a CDN.
  assert.match(home, /<style>[\s\S]*h1 \{ color: red \}[\s\S]*<\/style>/);
  assert.match(home, /cdn\.jsdelivr\.net\/npm\/jquery@3\.7\.1\/dist\/jquery\.min\.js/);
  assert.ok(!/css\/style\.css|js\/app\.js/.test(home));
  // Deferred script moves to the end of body; "</script>" inside it is escaped.
  assert.match(home, /<\\\/script>";\n<\/script>\n<\/body>/);
  // Images go to My images; the CSS url() resolves from the stylesheet's folder.
  assert.deepEqual(result.images.map((i) => i.name).sort(), ['bg.png', 'hero.png', 'hero-2x.png'].sort());
  assert.match(home, /src="images\/hero\.png"/);
  assert.match(home, /srcset="images\/hero\.png 1x, images\/hero-2x\.png 2x"/);
  assert.match(home, /url\(images\/bg\.png\)/);
  assert.match(home, /background: url\(images\/bg\.png\)/);
  assert.match(home, /const pic = "images\/hero\.png"/);
  assert.match(result.files['blog.html'], /src="images\/hero\.png"/);
  assert.equal(result.blobs.size, 3);
  // Small fonts and icons become data: URLs.
  assert.match(home, /url\(data:font\/woff2;base64,AQID\)/);
  assert.match(home, /href="data:image\/x-icon;base64,/);
  // The charset is UTF-8 now, and the page has a doctype.
  assert.match(home, /^<!doctype html>/i);
  assert.match(home, /<meta charset="utf-8">/);
  // Junk and unlinked pages are left out.
  assert.ok(result.skipped.some((s) => s.path === 'my-site/demo/unused.html'));
  assert.ok(result.skipped.some((s) => s.path === 'my-site/img/unused.png'));
  assert.ok(result.warnings.some((w) => /jQuery 3\.7\.1/.test(w)));
  assert.ok(!result.warnings.some((w) => /aren't in the zip/.test(w)), result.warnings.join('\n'));
});

test('pages and stylesheets in an older encoding keep their accents', async () => {
  // windows-1252: one byte per letter, é is 0xE9.
  const old = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0));
  const { files } = await importStaticZip(zip({
    [EXPORT_MANIFEST_FILE]: buildExportManifest('website'),
    'index.html': old('<html><head><meta charset="windows-1252"><link rel="stylesheet" href="a.css"></head><body>Café</body></html>'),
    'a.css': old('@charset "iso-8859-1"; p::after { content: "né" }'),
  }), { sourceName: 'old.zip' });
  assert.match(files['index.html'], /<body>Café/);
  assert.match(files['index.html'], /content: "né"/);
  assert.match(files['index.html'], /<meta charset="utf-8">/);
});

// A multi-file App as Export writes it: index.html plus the stylesheet and
// scripts the studio keeps as their own files.
const APP_EXPORT = (studio) => ({
  [`quick-calc/${EXPORT_MANIFEST_FILE}`]: buildExportManifest(studio),
  'quick-calc/index.html': stampHtmlExportMarker(`<!DOCTYPE html><html><head><title>Quick Calc</title>
<link rel="stylesheet" href="style.css">
<script src="js/vendor/jquery.min.js"></script>
</head><body><div id="display">0</div>
<script defer src="./app.js?v=2"></script>
<script type="module" src="js/Keypad.mjs"></script></body></html>`, studio),
  'quick-calc/style.css': '.key { background: url(img/key.png); }',
  'quick-calc/app.js': 'document.getElementById("display").textContent = "1"; const s = "</script>";',
  'quick-calc/js/Keypad.mjs': 'export const keys = 10;',
  'quick-calc/js/vendor/jquery.min.js': '/*! jQuery v3.7.1 | (c) OpenJS Foundation */ !function(){}()',
  'quick-calc/img/key.png': png(5),
});

test('an App or Game export keeps its stylesheet and scripts as project files', async () => {
  for (const studio of ['app', 'game']) {
    const result = await importStaticZip(zip(APP_EXPORT(studio)), { sourceName: 'quick-calc.zip' });
    assert.equal(result.meta.studioMode, studio);
    assert.equal(result.meta.pageCount, 1);
    assert.deepEqual(Object.keys(result.files).sort(), ['app.js', 'index.html', 'js-keypad.js', 'style.css']);
    for (const name of Object.keys(result.files)) assert.ok(validateFileName(name), name);
    const home = result.files['index.html'];
    // Tags point at the flat names and keep their place and attributes.
    assert.match(home, /<link rel="stylesheet" href="style\.css">/);
    assert.match(home, /<script defer src="app\.js"><\/script>/);
    assert.match(home, /<script type="module" src="js-keypad\.js"><\/script><\/body>/);
    assert.ok(!/<style>|getElementById/.test(home), 'nothing is built into the page');
    // Libraries still load from a CDN instead of becoming a file.
    assert.match(home, /cdn\.jsdelivr\.net\/npm\/jquery@3\.7\.1/);
    // The files' own references are rewritten like a page's.
    assert.equal(result.files['style.css'], '.key { background: url(images/key.png); }');
    assert.equal(result.files['app.js'], 'document.getElementById("display").textContent = "1"; const s = "</script>";');
    assert.deepEqual(result.images.map((i) => i.name), ['key.png']);
    // The preview can put them back together.
    assert.deepEqual(findMissingAssets(result.files), []);
    const doc = assembleDocument(result.files);
    assert.match(doc, /<style>\.key \{ background: url\(images\/key\.png\); \}/);
    assert.match(doc, /textContent = "1"/);
  }
});

test('a Website export still builds stylesheets and scripts into its pages', async () => {
  const result = await importStaticZip(zip(APP_EXPORT('website')));
  assert.deepEqual(Object.keys(result.files), ['index.html']);
  assert.match(result.files['index.html'], /<style>\n\.key \{ background: url\(images\/key\.png\); \}/);
});

test('a single HTML file becomes index.html and reports missing files', async () => {
  const html = stampHtmlExportMarker('<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hello</h1><img src="data:image/png;base64,' +
    Buffer.alloc(4000, 7).toString('base64') + '"></body></html>', 'app');
  const result = await importHtmlFile(enc(html), { sourceName: 'Landing Page.html' });
  assert.deepEqual(Object.keys(result.files), ['index.html']);
  assert.equal(result.meta.studioMode, 'app');
  assert.ok(!result.files['index.html'].includes('appblips-export'), 'export marker is stripped from imported HTML');
  assert.match(result.files['index.html'], /<h1>Hello<\/h1>/);
  // The large data: image moved to My images.
  assert.equal(result.images.length, 1);
  assert.match(result.files['index.html'], /src="images\/embedded-image\.png"/);
  assert.ok(result.warnings.some((w) => /style\.css/.test(w) && /\.zip/.test(w)));
});

test('a fragment gets a full document around it', async () => {
  const result = await importHtmlFile(enc(stampHtmlExportMarker('<h1>Hi</h1>', 'game')), { sourceName: 'x.htm' });
  assert.equal(result.meta.studioMode, 'game');
  assert.match(result.files['index.html'], /^<!DOCTYPE html>[\s\S]*<body>\n<h1>Hi<\/h1>/);
});

test('replacement text with $ patterns is kept literally', async () => {
  const result = await importStaticSite({
    [EXPORT_MANIFEST_FILE]: enc(buildExportManifest('website')),
    'index.html': enc('<link rel="stylesheet" href="a.css"><script src="a.js"></script>'),
    'a.css': enc("body::after { content: \"$' $& $$\" }"),
    'a.js': enc("var s = \"$' $& $$\";"),
  });
  assert.ok(result.files['index.html'].includes("content: \"$' $& $$\""));
  assert.ok(result.files['index.html'].includes("var s = \"$' $& $$\";"));
});

test('non-AppBlips HTML files and zips are rejected', async () => {
  await assert.rejects(
    importHtmlFile(enc('<html><body><h1>Third party</h1></body></html>')),
    (err) => err instanceof StaticImportError && /Only projects exported with AppBlips/.test(err.message),
  );
  await assert.rejects(
    importStaticZip(zip({ 'index.html': '<html><body><h1>Third party</h1></body></html>' })),
    (err) => err instanceof StaticImportError && /Only projects exported with AppBlips/.test(err.message),
  );
  await assert.rejects(
    importHtmlFile(enc('<meta name="appblips-export" content="v99;studio=website"><h1>New</h1>')),
    (err) => err instanceof StaticImportError && /newer version of AppBlips/.test(err.message),
  );
});

test('errors: no pages, no index among several, too many pages, too large', async () => {
  await assert.rejects(importStaticZip(zip({ [EXPORT_MANIFEST_FILE]: buildExportManifest('website'), 'a.css': 'x' })), StaticImportError);
  await assert.rejects(importStaticZip(zip({ [EXPORT_MANIFEST_FILE]: buildExportManifest('website'), 'a.html': 'x', 'b.html': 'y' })), /index\.html/);
  const many = { [EXPORT_MANIFEST_FILE]: buildExportManifest('website'), 'index.html': '' };
  for (let i = 0; i < 14; i++) many[`p${i}.html`] = 'x';
  await assert.rejects(importStaticZip(zip(many)), /at most 12/);
  const big = { [EXPORT_MANIFEST_FILE]: buildExportManifest('website'), 'index.html': '<link rel="stylesheet" href="big.css">', 'big.css': `/* ${'x'.repeat(MAX_FILES_BYTES)} */` };
  await assert.rejects(importStaticZip(zip(big)), /at most/);
  await assert.rejects(importStaticZip(enc('not a zip')), /could not be opened/);
});

test('detectZipKind tells React + Vite projects from static sites', async () => {
  assert.equal(await detectZipKind(zip({ 'site/package.json': JSON.stringify({ devDependencies: { vite: '5' }, dependencies: { react: '18' } }), 'site/index.html': '' })), 'package');
  assert.equal(await detectZipKind(zip({ 'site/index.html': '', 'site/style.css': '' })), 'static');
  assert.equal(await detectZipKind(zip({ 'package.json': '{"devDependencies":{"sass":"1"}}', 'index.html': '' })), 'static');
  assert.equal(await detectZipKind(zip({ 'readme.md': '' })), 'unknown');
  await assert.rejects(detectZipKind(enc('not a zip')), /could not be opened/);
});

test('page names and library detection', () => {
  const taken = new Set(['index.html']);
  assert.equal(pageNameFor('About Us.htm', '', taken), 'about-us.html');
  assert.equal(pageNameFor('site/blog/index.html', 'site/', taken), 'blog.html');
  taken.add('blog.html');
  assert.equal(pageNameFor('site/Blog.html', 'site/', taken), 'blog-2.html');
  assert.equal(projectFileNameFor('site/style.css', 'site/', new Set()), 'style.css');
  assert.equal(projectFileNameFor('site/js/Main App.mjs', 'site/', new Set()), 'js-main-app.js');
  assert.equal(projectFileNameFor('site/css/style.css', 'site/', new Set(['css-style.css'])), 'css-style-2.css');
  assert.ok(validateFileName(projectFileNameFor(`site/${'x'.repeat(80)}.js`, 'site/', new Set())));
  assert.equal(libraryCdn('css/bootstrap.min.css', '/*!\n * Bootstrap  v5.3.2 (https://getbootstrap.com/)')?.url, 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css');
  assert.equal(libraryCdn('js/bootstrap.bundle.min.js', '/*!\n  * Bootstrap v5.3.2 (https://getbootstrap.com/)')?.url, 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/js/bootstrap.bundle.min.js');
  assert.equal(libraryCdn('css/site.css', 'body{}'), null);
});
