// Headless-browser test for Tailwind v4 pages in the preview bridge:
// - selected elements report oklch() colors (v4's palette) as rgb(), which the
//   color pickers read;
// - a screenshot keeps an element's own translate (v4's translate-*) when it
//   adds a scrolled panel's offset.
// Needs network access to cdn.jsdelivr.net.
//
//   npx playwright install chromium   # once
//   node testing/testTailwindV4Preview.mjs

import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { injectPreviewBridge, BRIDGE_CHANNEL, BRIDGE_PROTOCOL_VERSION } from '../src/previewBridge.js';
import { TAILWIND_CDN_URL } from '../src/lib/prompts.js';

const { srcDoc, token } = injectPreviewBridge(`<!DOCTYPE html><html><head><script src="${TAILWIND_CDN_URL}" crossorigin="anonymous"></script></head><body>
<button id="b" class="bg-red-500 text-white/50 p-8">Go</button>
<div id="panel" class="h-40 overflow-auto"><p id="moved" class="h-96 w-40 translate-x-1/2 translate-y-4">Moved</p></div>
<script>addEventListener('load', () => { document.getElementById('panel').scrollTop = 30; });</script></body></html>`, {});

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<!DOCTYPE html><html><body style="margin:0"></body></html>');
  await page.evaluate(async ({ srcDoc, token, channel, version }) => {
    window.__msgs = [];
    window.addEventListener('message', (e) => { if (e.data?.token === token) window.__msgs.push(e.data); });
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.style.cssText = 'width:800px;height:600px;border:0;display:block';
    document.body.appendChild(f);
    const loaded = new Promise((res) => f.addEventListener('load', res, { once: true }));
    f.srcdoc = srcDoc;
    await loaded;
    window.__send = (type, payload) => f.contentWindow.postMessage({ __orion: channel, v: version, token, type, payload }, '*');
  }, { srcDoc, token, channel: BRIDGE_CHANNEL, version: BRIDGE_PROTOCOL_VERSION });
  const waitFor = (type) => page.waitForFunction((t) => window.__msgs.find((m) => m.type === t)?.payload, type, { timeout: 10000 }).then((h) => h.jsonValue());

  const frame = page.frames()[1];
  await frame.waitForFunction(() => getComputedStyle(document.getElementById('b')).paddingTop === '32px');
  assert.match(await frame.evaluate(() => getComputedStyle(document.getElementById('b')).backgroundColor), /^oklch/);

  await page.evaluate(() => window.__send('capture-screenshot', { requestId: 'shot' }));
  const { html } = await waitFor('dom-snapshot');
  assert.match(html, /translate:\s*calc\(50% - 0px\) calc\((?:16px|1rem) - 30px\)/);
  console.log('✔ a screenshot adds the scroll offset to the element\'s own translate');

  await page.evaluate(() => window.__send('set-editing', { enabled: true }));
  await page.waitForTimeout(200);
  await frame.click('#b', { position: { x: 5, y: 5 } });
  const picked = await waitFor('element-selected');
  assert.match(picked.backgroundColor, /^rgb\(25[0-5], \d+, \d+\)$/);
  assert.match(picked.color, /^rgba\(25[0-5], 25[0-5], 25[0-5], 0\.5\d*\)$/);
  assert.equal(picked.typography.color, picked.color);
  console.log('✔ oklch colors are reported as rgb');
} finally {
  await browser.close();
}
