// Run: node testing/testWebsiteAddonRouter.js
// The add-on choice itself is an LLM call (routeWebsiteAddons in llm.js); this
// checks the parts around it: reading the reply and building the prompt.
import assert from 'node:assert/strict';
import { parseWebsiteAddons, buildWebsiteAddonDirective, describeWebsiteAddons, buildWebsiteInitialGenerationPrompt, buildHtmlSystemPrompt } from '../src/lib/prompts.js';

const replies = {
  'swiper, glightbox': ['swiper', 'glightbox'],
  'GLightbox,Swiper': ['swiper', 'glightbox'],
  '**map**': ['map'],
  'Chart.js, alpine.js': ['alpine', 'chart'],
  'gsap, aos, lenis': ['gsap', 'lenis'],
  'gsap, lenis, swiper, glightbox': ['gsap', 'lenis', 'swiper'],
  'none': [],
  'None.': [],
  'pixi': [],
  '': [],
};
for (const [reply, want] of Object.entries(replies)) {
  assert.deepEqual(parseWebsiteAddons(reply), want, `parse ${JSON.stringify(reply)}`);
}
assert.deepEqual(parseWebsiteAddons(undefined), []);

assert.equal(buildWebsiteAddonDirective([]), '');
assert.equal(
  buildWebsiteAddonDirective(['swiper', 'chart']),
  'ADD-ONS (chosen for this site): use Swiper, Chart.js, loaded and used exactly as the ADD-ON LIBRARIES section says. Do not load any other add-on.'
);

const withLine = buildWebsiteInitialGenerationPrompt('a bakery', '', buildWebsiteAddonDirective(['aos']));
assert.match(withLine, /request: a bakery\.\n\nADD-ONS \(chosen for this site\): use AOS,/);
assert.doesNotMatch(buildWebsiteInitialGenerationPrompt('a bakery', ''), /ADD-ONS \(/);

// Every add-on the directive can name has loading instructions in the prompt.
const systemLines = buildHtmlSystemPrompt('website').split('\n');
for (const name of ['GSAP + ScrollTrigger', 'AOS', 'Lenis', 'Swiper', 'GLightbox', 'Alpine.js', 'Chart.js', 'Map embed']) {
  assert.ok(systemLines.some((line) => line.startsWith(`- ${name}`)), name);
}
assert.doesNotMatch(buildHtmlSystemPrompt('app'), /ADD-ON LIBRARIES/);

// The chat note names what will be used.
assert.equal(describeWebsiteAddons(['swiper', 'glightbox']), 'Add-ons: Swiper (carousels), GLightbox (full-screen photos).');
assert.match(describeWebsiteAddons([]), /^Add-ons: none\. This site doesn't need any/);
assert.match(describeWebsiteAddons([], { failed: true }), /didn't answer/);

// Maps default to Leaflet + keyless OpenStreetMap France tiles across Website
// and App prompts, avoiding openstreetmap.org/export/embed.html and
// tile.openstreetmap.org (both return "Access blocked" in sandboxed previews)
// and API-key providers.
const websiteMapLine = systemLines.find((line) => line.startsWith('- Map embed'));
assert.ok(websiteMapLine.includes('leaflet@1.9.4') && websiteMapLine.includes('tile.openstreetmap.fr/osmfr'));
assert.doesNotMatch(websiteMapLine, /https:\/\/www\.openstreetmap\.org\/export\/embed\.html/);
assert.doesNotMatch(websiteMapLine, /basemaps\.cartocdn\.com/);

const appPrompt = buildHtmlSystemPrompt('app');
assert.match(appPrompt, /"leaflet": "https:\/\/esm\.sh\/leaflet@1\.9\.4"/);
assert.match(appPrompt, /tile\.openstreetmap\.fr\/osmfr/);
assert.doesNotMatch(appPrompt, /OpenStreetMap embed iframe/);
assert.doesNotMatch(appPrompt, /basemaps\.cartocdn\.com/);

console.log('ok');
