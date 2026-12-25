// Run: node --test testing/testTemplates.js
// Tests starter website template catalog metadata, filtering, and HTML loading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  WEBSITE_TEMPLATES,
  buildTemplatePreviewHtml,
  buildTemplateThumbnailHtml,
  filterTemplates,
  TEMPLATE_TYPES,
  getTemplateTabs,
  groupTemplatesByType,
  loadTemplateHtml,
} from '../src/lib/templates.js';

const PUBLIC_DIR = resolve(process.cwd(), 'public');

test('every registered template points to a valid HTML file in public/', async () => {
  assert.ok(WEBSITE_TEMPLATES.length >= 1, 'Expected at least one starter template');
  const seenIds = new Set();

  for (const template of WEBSITE_TEMPLATES) {
    assert.ok(template.id && !seenIds.has(template.id), `Duplicate or missing id: ${template.id}`);
    seenIds.add(template.id);
    assert.ok(template.name, `Missing name for ${template.id}`);
    assert.ok(template.category, `Missing category for ${template.id}`);
    assert.ok(TEMPLATE_TYPES.some(({ key }) => key === template.studioMode), `Bad studioMode for ${template.id}`);
    assert.match(template.file, /^\/templates\/.+\.html$/i);

    const diskPath = resolve(PUBLIC_DIR, template.file.replace(/^\/+/, ''));
    const raw = await readFile(diskPath, 'utf8');
    assert.match(raw, /<!doctype\s+html>/i);
    assert.match(raw, /<html\b/i);
  }
});

test('getTemplateTabs lists every type, including empty ones', () => {
  const sample = [
    { id: 'a', studioMode: 'game' },
    { id: 'b', studioMode: 'website' },
    { id: 'c' }, // no studioMode: opens in Website Studio
  ];
  assert.deepEqual(getTemplateTabs(sample), [
    { key: 'all', label: 'All', count: 3 },
    { key: 'website', label: 'Websites', count: 2 },
    { key: 'app', label: 'Apps', count: 0 },
    { key: 'game', label: 'Games', count: 1 },
  ]);
  assert.deepEqual(
    groupTemplatesByType(sample).map(({ key, templates }) => [key, templates.map((t) => t.id)]),
    [['website', ['b', 'c']], ['game', ['a']]],
  );
});

test('filterTemplates matches type and multi-term search queries', () => {
  const sample = [
    {
      id: 'pawfect',
      studioMode: 'website',
      name: 'Pawfect Grooming Studio',
      category: 'Local Business',
      description: 'Dog grooming with online booking',
      tags: ['pets', 'spa'],
    },
    {
      id: 'folio',
      studioMode: 'app',
      name: 'Minimal Designer Portfolio',
      category: 'Portfolio',
      description: 'Clean showcase for product designers',
      tags: ['design', 'creative'],
    },
  ];

  assert.equal(filterTemplates(sample, { type: 'all', query: '' }).length, 2);
  assert.deepEqual(filterTemplates(sample, { type: 'website' }).map((t) => t.id), ['pawfect']);
  assert.deepEqual(filterTemplates(sample, { query: 'booking spa' }).map((t) => t.id), ['pawfect']);
  assert.deepEqual(filterTemplates(sample, { query: 'product' }).map((t) => t.id), ['folio']);
  assert.deepEqual(filterTemplates(sample, { type: 'app', query: 'pets' }), []);
});

test('loadTemplateHtml strips appblips-export marker and validates HTML responses', async () => {
  const pawfect = WEBSITE_TEMPLATES[0];
  const diskPath = resolve(PUBLIC_DIR, pawfect.file.replace(/^\/+/, ''));
  const diskHtml = await readFile(diskPath, 'utf8');

  const cleaned = await loadTemplateHtml(pawfect, {
    fetchImpl: async () => new Response(diskHtml, { status: 200 }),
  });
  assert.match(cleaned, /^<!DOCTYPE html>/i);
  assert.doesNotMatch(cleaned, /name="appblips-export"/i);

  await assert.rejects(
    () => loadTemplateHtml(pawfect, { fetchImpl: async () => new Response('missing', { status: 404 }) }),
    /404/,
  );

  await assert.rejects(
    () => loadTemplateHtml(pawfect, { fetchImpl: async () => new Response('not html at all', { status: 200 }) }),
    /valid HTML/i,
  );
});

test('buildTemplatePreviewHtml pins the base so in-page links stay in the preview', () => {
  const base = '<base href="about:srcdoc">';
  assert.equal(buildTemplatePreviewHtml('<!DOCTYPE html><html><head lang="en"><title>x</title></head></html>'),
    `<!DOCTYPE html><html><head lang="en">${base}<title>x</title></head></html>`);
  assert.equal(buildTemplatePreviewHtml('<!DOCTYPE html><body>x</body>'), `<!DOCTYPE html>${base}<body>x</body>`);
  const own = '<head><base href="https://x.test/"></head>';
  assert.equal(buildTemplatePreviewHtml(own), own);
  assert.equal(buildTemplatePreviewHtml(''), '');
});

test('buildTemplateThumbnailHtml strips heavy CDN assets, downsizes images, and preserves hero', () => {
  const sample = `<!DOCTYPE html>
<html>
<head>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.css">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swiper@11.2.10/swiper-bundle.min.css">
</head>
<body>
  <img src="https://images.unsplash.com/photo-1?auto=format&fit=crop&w=2000&q=80" alt="hero">
  <img src="https://images.unsplash.com/photo-2?auto=format&fit=crop&w=600&q=80" alt="small">
  <img src="https://example.com/pic.jpg" alt="other" loading="lazy">
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/swiper@11.2.10/swiper-bundle.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist/js/glightbox.min.js"></script>
</body>
</html>`;

  const out = buildTemplateThumbnailHtml(sample);
  assert.match(out, /cdn\.tailwindcss\.com/);
  assert.match(out, /fonts\.googleapis\.com/);
  assert.doesNotMatch(out, /cdn\.jsdelivr\.net\/npm\/(?:aos|swiper|glightbox|gsap)/);
  assert.match(out, /\[data-aos\]\{opacity:1!important/);
  assert.match(out, /w=800&q=60/);
  assert.match(out, /w=600&q=60/);
  assert.match(out, /<img decoding="async" src="https:\/\/images\.unsplash\.com\/photo-1/);
  assert.match(out, /<img loading="lazy" decoding="async" src="https:\/\/images\.unsplash\.com\/photo-2/);
  assert.equal((out.match(/loading="lazy"/g) || []).length, 2);
});
