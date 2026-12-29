// injectPreviewBridge (src/previewBridge.js): the bridge's placeholders are
// filled in with saved storage values and the token intact, whatever the
// values hold. Run: node testing/testPreviewBridgeInject.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { injectPreviewBridge } from '../src/previewBridge.js';

const html = '<!DOCTYPE html><html><head><title>App</title></head><body><h1>Hi</h1></body></html>';

test('storage values with dollar patterns or placeholder names do not corrupt the bridge', () => {
  const storage = {
    price: "$$ and $' and $` and $&",
    sneaky: '__ORION_INITIAL_TOUCH_ENABLED__ __ORION_SOURCE_FP__',
  };
  const { srcDoc, token } = injectPreviewBridge(html, { initialStorage: storage, touchEnabled: true });
  assert.ok(token);
  const seed = JSON.stringify(storage).replace(/</g, '\\u003c');
  assert.ok(srcDoc.includes(seed), 'the storage seed is not written as given');
  assert.equal(srcDoc.split(seed).length, 2, 'the storage seed appears more than once');
  assert.ok(!srcDoc.includes('__ORION_TOKEN__') && !srcDoc.includes('__ORION_INITIAL_STORAGE__'), 'a placeholder was left unfilled');
  assert.ok(srcDoc.includes('var SOURCE_FP = null;') && srcDoc.includes('var desiredEnabled = true;'), 'a later placeholder was left unfilled');
  assert.ok(srcDoc.includes(token));
});

test('blocked OpenStreetMap tiles and mapnik embeds are swapped to keyless OSM France tiles in preview', () => {
  const withBlockedTiles = '<!DOCTYPE html><html><head></head><body>'
    + "<script>L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png');</script>"
    + '<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=-0.1%2C51.5%2C0.1%2C51.6&amp;layer=mapnik&amp;marker=51.55%2C0.0"></iframe>'
    + '<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=-0.1,51.5,0.1,51.6"></iframe>'
    + '<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=-0.1,51.5,0.1,51.6&layer=cyclosm"></iframe>'
    + '</body></html>';
  const { srcDoc } = injectPreviewBridge(withBlockedTiles);
  assert.ok(srcDoc.includes('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png'));
  assert.ok(srcDoc.includes('https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png'));
  assert.doesNotMatch(srcDoc, /tile\.openstreetmap\.org/);
  assert.ok(srcDoc.includes('embed.html?bbox=-0.1%2C51.5%2C0.1%2C51.6&amp;layer=hot&amp;marker=51.55%2C0.0'));
  assert.ok(srcDoc.includes('embed.html?bbox=-0.1,51.5,0.1,51.6&layer=hot'));
  assert.ok(srcDoc.includes('embed.html?bbox=-0.1,51.5,0.1,51.6&layer=cyclosm'));
});
