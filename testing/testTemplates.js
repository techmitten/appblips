// Run: node --test testing/testTemplates.js
// Tests starter website template catalog metadata, filtering, and HTML loading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  WEBSITE_TEMPLATES,
  filterTemplates,
  getTemplateCategories,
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
    assert.match(template.file, /^\/templates\/.+\.html$/i);

    const diskPath = resolve(PUBLIC_DIR, template.file.replace(/^\/+/, ''));
    const raw = await readFile(diskPath, 'utf8');
    assert.match(raw, /<!doctype\s+html>/i);
    assert.match(raw, /<html\b/i);
  }
});

test('getTemplateCategories returns All plus sorted category counts', () => {
  const sample = [
    { id: 'a', name: 'A', category: 'Portfolio' },
    { id: 'b', name: 'B', category: 'Local Business' },
    { id: 'c', name: 'C', category: 'Portfolio' },
  ];
  assert.deepEqual(getTemplateCategories(sample), [
    { key: 'all', label: 'All', count: 3 },
    { key: 'Local Business', label: 'Local Business', count: 1 },
    { key: 'Portfolio', label: 'Portfolio', count: 2 },
  ]);
});

test('filterTemplates matches category and multi-term search queries', () => {
  const sample = [
    {
      id: 'pawfect',
      name: 'Pawfect Grooming Studio',
      category: 'Local Business',
      description: 'Dog grooming with online booking',
      tags: ['pets', 'spa'],
    },
    {
      id: 'folio',
      name: 'Minimal Designer Portfolio',
      category: 'Portfolio',
      description: 'Clean showcase for product designers',
      tags: ['design', 'creative'],
    },
  ];

  assert.equal(filterTemplates(sample, { category: 'all', query: '' }).length, 2);
  assert.deepEqual(filterTemplates(sample, { category: 'Local Business' }).map((t) => t.id), ['pawfect']);
  assert.deepEqual(filterTemplates(sample, { query: 'booking spa' }).map((t) => t.id), ['pawfect']);
  assert.deepEqual(filterTemplates(sample, { query: 'product' }).map((t) => t.id), ['folio']);
  assert.deepEqual(filterTemplates(sample, { category: 'Portfolio', query: 'pets' }), []);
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
