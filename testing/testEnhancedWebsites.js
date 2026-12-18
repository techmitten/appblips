// Run: node --test testing/testEnhancedWebsites.js
// Enhanced websites (lib/enhancedWebsites.js): the style catalog, reading the
// style router's reply, and how the design baseline and style direction reach
// the Website Studio's prompts. The style choice itself is an LLM call
// (routeEnhancedStyle in llm.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENHANCED_STYLES,
  ENHANCED_WEBSITE_DESIGN_PROMPT,
  ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT,
  findEnhancedStyle,
  parseEnhancedStyle,
  buildEnhancedStyleDirective,
  describeEnhancedStyle,
} from '../src/lib/enhancedWebsites.js';
import { buildHtmlSystemPrompt, buildWebsiteInitialGenerationPrompt } from '../src/lib/prompts.js';

test('every style is complete and has a unique id', () => {
  const ids = ENHANCED_STYLES.map((style) => style.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ENHANCED_STYLES.length >= 6);
  for (const style of ENHANCED_STYLES) {
    assert.match(style.id, /^[a-z]+$/, style.id);
    assert.notEqual(style.id, 'auto', 'auto is reserved for the AI pick');
    for (const field of ['label', 'blurb', 'bestFor', 'recipe', 'previewFont']) {
      assert.ok(typeof style[field] === 'string' && style[field].trim(), `${style.id}.${field}`);
    }
    assert.equal(style.swatches.length, 4, `${style.id} swatches`);
    for (const colour of style.swatches) assert.match(colour, /^#[0-9A-F]{6}$/i, `${style.id} ${colour}`);
    // Each recipe sets a palette, fonts and the hero, so the build has a full direction.
    assert.match(style.recipe, /Palette:/, `${style.id} palette`);
    assert.match(style.recipe, /Fonts?:/, `${style.id} fonts`);
    assert.match(style.recipe, /Hero:/, `${style.id} hero`);
  }
});

test('the router prompt lists every style id', () => {
  for (const style of ENHANCED_STYLES) assert.ok(ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT.includes(`- ${style.id}:`), style.id);
});

test('parseEnhancedStyle reads a style id from the router reply', () => {
  assert.equal(parseEnhancedStyle('editorial')?.id, 'editorial');
  assert.equal(parseEnhancedStyle('**DarkGlow**')?.id, 'darkglow');
  assert.equal(parseEnhancedStyle('I would pick: poster.')?.id, 'poster');
  assert.equal(parseEnhancedStyle('something else'), null);
  assert.equal(parseEnhancedStyle(''), null);
  assert.equal(parseEnhancedStyle(undefined), null);
});

test('findEnhancedStyle returns null for auto and unknown ids', () => {
  assert.equal(findEnhancedStyle('swiss')?.label, 'Swiss Accent');
  assert.equal(findEnhancedStyle('auto'), null);
  assert.equal(findEnhancedStyle('nope'), null);
});

test('the style directive falls back to a default style', () => {
  const editorial = buildEnhancedStyleDirective(findEnhancedStyle('editorial'));
  assert.match(editorial, /^STYLE DIRECTION \(Enhanced website\): Quiet Luxury\./);
  assert.match(editorial, /explicitly overrides it/);
  assert.match(buildEnhancedStyleDirective(null), /^STYLE DIRECTION \(Enhanced website\): \S/);
  assert.equal(describeEnhancedStyle(findEnhancedStyle('swiss'), { picked: true }), 'Enhanced website: using the Swiss Accent style you picked.');
  assert.match(describeEnhancedStyle(null), /^Enhanced website: the .+ style fits this best\.$/);
});

test('the design baseline reaches website prompts only when enhanced', () => {
  const marker = 'ENHANCED WEBSITE DESIGN (on for this website)';
  assert.ok(ENHANCED_WEBSITE_DESIGN_PROMPT.startsWith(marker));
  assert.ok(buildHtmlSystemPrompt('website', [], [], false, false, true).includes(marker));
  assert.ok(buildHtmlSystemPrompt('website', [], [], false, true, true).includes(marker), 'single-file websites too');
  assert.ok(!buildHtmlSystemPrompt('website', [], [], false, false, false).includes(marker));
  assert.ok(!buildHtmlSystemPrompt('website').includes(marker), 'off by default');
  assert.ok(!buildHtmlSystemPrompt('app', [], [], false, false, true).includes(marker), 'apps never get it');
  assert.ok(!buildHtmlSystemPrompt('game', [], [], false, false, true).includes(marker), 'games never get it');
});

test('the style direction follows the add-ons line in the first build prompt', () => {
  const style = buildEnhancedStyleDirective(findEnhancedStyle('playful'));
  const both = buildWebsiteInitialGenerationPrompt('an ice cream shop', '', 'ADD-ONS (chosen for this site): use AOS.', style);
  assert.match(both, /request: an ice cream shop\.\n\nADD-ONS \(chosen for this site\): use AOS\.\n\nSTYLE DIRECTION \(Enhanced website\): Playful Color\./);
  const styleOnly = buildWebsiteInitialGenerationPrompt('an ice cream shop', '', '', style);
  assert.match(styleOnly, /request: an ice cream shop\.\n\nSTYLE DIRECTION/);
  assert.doesNotMatch(buildWebsiteInitialGenerationPrompt('an ice cream shop', ''), /STYLE DIRECTION/);
});
