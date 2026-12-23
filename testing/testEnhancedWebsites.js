// Run: node --test testing/testEnhancedWebsites.js
// Enhanced websites (lib/enhancedWebsites.js): the style catalog, reading the
// style router's reply, and how the design baseline and style direction reach
// the Website Studio's prompts. The style choice itself is an LLM call
// (routeEnhancedStyle in llm.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENHANCED_STYLES,
  ENHANCED_LAYOUTS,
  ENHANCED_WEBSITE_DESIGN_PROMPT,
  ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT,
  buildEnhancedStyleRouterPrompt,
  findEnhancedStyle,
  findEnhancedLayout,
  parseEnhancedStyle,
  pickFallbackEnhancedStyle,
  pickEnhancedLayout,
  buildEnhancedStyleDirective,
  describeEnhancedStyle,
} from '../src/lib/enhancedWebsites.js';
import { buildHtmlSystemPrompt, buildWebsiteInitialGenerationPrompt } from '../src/lib/prompts.js';

test('every style is complete and has a unique id', () => {
  const ids = ENHANCED_STYLES.map((style) => style.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ENHANCED_STYLES.length >= 10, 'broad catalog of modern styles');
  for (const style of ENHANCED_STYLES) {
    assert.match(style.id, /^[a-z]+$/, style.id);
    assert.notEqual(style.id, 'auto', 'auto is reserved for the AI pick');
    for (const field of ['label', 'blurb', 'bestFor', 'recipe', 'previewFont']) {
      assert.ok(typeof style[field] === 'string' && style[field].trim(), `${style.id}.${field}`);
    }
    assert.equal(style.swatches.length, 4, `${style.id} swatches`);
    for (const colour of style.swatches) assert.match(colour, /^#[0-9A-F]{6}$/i, `${style.id} ${colour}`);
    assert.ok(Array.isArray(style.layouts) && style.layouts.length >= 3, `${style.id} compatible layouts`);
    for (const layoutId of style.layouts) assert.ok(findEnhancedLayout(layoutId), `${style.id} layout ${layoutId}`);
    // Each recipe sets a palette, fonts and the hero, so the build has a full direction.
    assert.match(style.recipe, /Palette:/, `${style.id} palette`);
    assert.match(style.recipe, /Fonts?:/, `${style.id} fonts`);
    assert.match(style.recipe, /Hero:/, `${style.id} hero`);
  }
});

test('every layout architecture is complete and unique', () => {
  const ids = ENHANCED_LAYOUTS.map((layout) => layout.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ENHANCED_LAYOUTS.length >= 6);
  for (const layout of ENHANCED_LAYOUTS) {
    assert.match(layout.id, /^[a-z-]+$/, layout.id);
    assert.ok(layout.label.trim(), `${layout.id}.label`);
    assert.match(layout.directive, /Navigation:/, `${layout.id} navigation`);
    assert.match(layout.directive, /Hero:/, `${layout.id} hero`);
    assert.match(layout.directive, /Footer:/, `${layout.id} footer`);
  }
});

test('the router prompt lists every style id without biasing toward one example', () => {
  for (const style of ENHANCED_STYLES) assert.ok(ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT.includes(`- ${style.id}:`), style.id);
  assert.doesNotMatch(ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT, /for example:\s*cinematic/i);
  const withRecent = buildEnhancedStyleRouterPrompt({ recentStyleIds: ['cinematic', 'swiss'] });
  for (const style of ENHANCED_STYLES) assert.ok(withRecent.includes(`- ${style.id}:`), style.id);
  assert.match(withRecent, /Recently used styles.*cinematic, swiss/);
  assert.doesNotMatch(withRecent, /for example:\s*cinematic/i);
});

test('buildEnhancedStyleRouterPrompt varies style order to avoid position bias', () => {
  const firstOrder = buildEnhancedStyleRouterPrompt({ random: () => 0 });
  const secondOrder = buildEnhancedStyleRouterPrompt({ random: () => 0.99 });
  assert.notEqual(firstOrder, secondOrder);
});

test('pickFallbackEnhancedStyle avoids recently used styles', () => {
  const recent = ENHANCED_STYLES.slice(0, -1).map((s) => s.id);
  const onlyFresh = ENHANCED_STYLES[ENHANCED_STYLES.length - 1];
  assert.equal(pickFallbackEnhancedStyle({ recentStyleIds: recent }).id, onlyFresh.id);
});

test('pickEnhancedLayout picks a compatible layout and avoids recent ones', () => {
  const swiss = findEnhancedStyle('swiss');
  const recent = swiss.layouts.slice(0, -1);
  const expected = swiss.layouts[swiss.layouts.length - 1];
  assert.equal(pickEnhancedLayout(swiss, { recentLayoutIds: recent }).id, expected);
});

test('parseEnhancedStyle reads a style id from the router reply', () => {
  assert.equal(parseEnhancedStyle('editorial')?.id, 'editorial');
  assert.equal(parseEnhancedStyle('**DarkGlow**')?.id, 'darkglow');
  assert.equal(parseEnhancedStyle('I would pick: poster.')?.id, 'poster');
  assert.equal(parseEnhancedStyle('brutalist')?.id, 'brutalist');
  assert.equal(parseEnhancedStyle('organic')?.id, 'organic');
  assert.equal(parseEnhancedStyle('noir')?.id, 'noir');
  assert.equal(parseEnhancedStyle('terminal')?.id, 'terminal');
  assert.equal(parseEnhancedStyle('midnight')?.id, 'midnight');
  assert.equal(parseEnhancedStyle('something else'), null);
  assert.equal(parseEnhancedStyle(''), null);
  assert.equal(parseEnhancedStyle(undefined), null);
});

test('findEnhancedStyle returns null for auto and unknown ids', () => {
  assert.equal(findEnhancedStyle('swiss')?.label, 'Swiss Accent');
  assert.equal(findEnhancedStyle('auto'), null);
  assert.equal(findEnhancedStyle('nope'), null);
});

test('the style directive includes layout architecture and falls back safely', () => {
  const editorial = buildEnhancedStyleDirective(findEnhancedStyle('editorial'), { layout: 'magazine-asymmetric' });
  assert.match(editorial, /^STYLE DIRECTION \(Enhanced website\): Quiet Luxury\./);
  assert.match(editorial, /LAYOUT ARCHITECTURE \(Editorial Magazine\):/);
  assert.match(editorial, /explicitly overrides it/);
  assert.match(buildEnhancedStyleDirective(null), /^STYLE DIRECTION \(Enhanced website\): \S/);
  assert.equal(describeEnhancedStyle(findEnhancedStyle('swiss'), { picked: true }), 'Enhanced website: using the Swiss Accent style you picked.');
  assert.match(describeEnhancedStyle(null), /^Enhanced website: the .+ style fits this best\.$/);
});

test('the design baseline reaches website prompts only when enhanced and does not force one rigid hero/footer mold', () => {
  const marker = 'ENHANCED WEBSITE DESIGN (on for this website)';
  assert.ok(ENHANCED_WEBSITE_DESIGN_PROMPT.startsWith(marker));
  assert.doesNotMatch(ENHANCED_WEBSITE_DESIGN_PROMPT, /Preferred: the hero sits in a large rounded inset panel/);
  assert.doesNotMatch(ENHANCED_WEBSITE_DESIGN_PROMPT, /text-\[18vw\]/);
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
