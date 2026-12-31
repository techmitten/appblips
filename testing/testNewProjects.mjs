// Run against Vite: CODEBASE_TEST_URL=http://127.0.0.1:5189 node testing/testNewProjects.mjs
// New App, Website and Game projects with Settings → AI → Multi-file projects
// on (the default) and off. A new App is plain files with no build step,
// written one file per turn; it is never a React + Vite codebase.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

const browser = await chromium.launch();
const directory = await mkdtemp(join(tmpdir(), 'appblips-new-projects-'));
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const invalidPreviewSizes = [];
  page.on('console', (message) => {
    if (/NaN.*invalid value.*css style property/i.test(message.text())) invalidPreviewSizes.push(message.text());
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
    localStorage.setItem('appblips-tour-v2', 'dismissed');
    localStorage.setItem('orion-ask-clarifying-questions', 'false');
    localStorage.setItem('orion-splash-screen', 'false'); // no title screen
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
  });
  await page.route('**/api/moderation', (route) => route.fulfill({ json: { allowed: true } }));
  let multiFileBuilds = 0;
  let singleFileBuilds = 0;
  let editSeen = false;
  const appIndex = '<!DOCTYPE html><html><head><title>Pocket Counter</title><link rel="stylesheet" href="style.css"></head><body><div id="app"></div><script type="text/jsx" src="counter.js"></script><script type="text/jsx" src="app.js"></script></body></html>';
  const appFiles = [
    ['index.html', appIndex],
    ['style.css', 'h1 { color: rgb(0, 0, 128) }\n'],
    ['counter.js', "import { useState } from 'react';\nwindow.App = window.App || {};\nApp.Counter = function Counter() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount(count + 1)}>Count {count}</button>;\n};\n"],
    ['app.js', "import { createRoot } from 'react-dom/client';\nwindow.App = window.App || {};\nfunction Root() {\n  const { Counter } = App;\n  return <main><h1>Pocket Counter</h1><Counter /></main>;\n}\ncreateRoot(document.getElementById('app')).render(<Root />);\n"],
  ];
  const textOf = (content) => (typeof content === 'string' ? content : JSON.stringify(content));
  await page.route('**/api/chat', (route) => {
    const { messages, stream, tools } = route.request().postDataJSON();
    const system = messages[0].content;
    let delta = { content: 'The counter is ready.' };
    if (system.startsWith('You check requests sent to AppBlips')) delta = { content: 'ALLOW' };
    if (system.startsWith('You invent a short')) delta = { content: 'Pocket Counter' };
    if (system.includes('Generate a single self-contained HTML file')) {
      singleFileBuilds++;
      delta = { content: '<!doctype html><html><head><title>Single-file counter</title></head><body><h1>Single-file counter</h1></body></html>' };
    }
    if (system.includes('SINGLE FILE:')) {
      assert.ok(!tools?.some(({ function: fn }) => fn.name === 'create_file' || fn.name === 'create_page'));
      if (system.startsWith('You are an expert game developer')) {
        if (tools && !messages.some(({ role }) => role === 'tool')) {
          delta = { tool_calls: [{ index: 0, id: 'change_color', type: 'function', function: { name: 'apply_surgical_edits', arguments: JSON.stringify({ file: 'index.html', edits: [{ search: 'color: purple', replace: 'color: navy' }] }) } }] };
        } else if (!tools) {
          delta = { content: '<!doctype html><html><head><title>Tap game</title><style>body { min-height: 100vh; display: grid; place-content: center } button { color: purple }</style></head><body><h1>Tap game</h1><button id="score">Score 0</button><script>let score = 0; document.getElementById("score").onclick = (event) => { event.currentTarget.textContent = `Score ${++score}`; };</script></body></html>' };
        }
      } else {
        delta = { content: '<!doctype html><html><head><title>Single-page bakery</title></head><body><h1>Single-page bakery</h1><nav><a href="#menu">Menu</a></nav><section id="menu"><h2>Fresh bread</h2></section></body></html>' };
      }
    }
    if (system.includes('APP FILES:') && tools) {
      const toolTurns = messages.filter(({ role }) => role === 'tool').length;
      const request = textOf(messages.filter(({ role }) => role === 'user').at(-1).content);
      if (request.includes('Change the button label')) {
        if (!toolTurns) {
          editSeen = true;
          assert.ok(request.includes('counter.js') && request.includes('app.js'));
          delta = { tool_calls: [{ index: 0, id: 'change_label', type: 'function', function: { name: 'apply_surgical_edits', arguments: JSON.stringify({ file: 'counter.js', edits: [{ search: 'Count {count}', replace: 'Total {count}' }] }) } }] };
        }
      } else if (toolTurns < appFiles.length) {
        if (!toolTurns) multiFileBuilds++;
        const [name, content] = appFiles[toolTurns];
        delta = { tool_calls: [{ index: 0, id: `create_${toolTurns}`, type: 'function', function: { name: 'create_file', arguments: JSON.stringify({ name, content }) } }] };
      }
    }
    return stream
      ? route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n` })
      : route.fulfill({ json: { choices: [{ message: delta }] } });
  });

  await page.goto(process.env.CODEBASE_TEST_URL || 'http://127.0.0.1:5189');
  const openAppSettings = async () => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'AI', exact: true }).click();
  };
  const multiFileSetting = page.getByRole('switch', { name: 'Multi-file projects', exact: true });
  const settingsDone = page.getByRole('button', { name: 'Done', exact: true });
  const appStudio = page.getByRole('button', { name: 'App studio', exact: true });
  await appStudio.waitFor();
  assert.equal(await appStudio.count(), 1);
  await page.locator('#prompt').fill('Build a counter that increments when I press a button');
  await appStudio.click();
  assert.equal(await page.locator('#prompt').inputValue(), 'Build a counter that increments when I press a button');
  await page.getByRole('button', { name: 'Build App', exact: true }).click();

  const preview = page.frameLocator('iframe[data-aicodezero-browser]');
  await preview.getByRole('heading', { name: 'Pocket Counter' }).waitFor({ timeout: 60000 });
  assert.equal(multiFileBuilds, 1);
  await expect(preview.getByRole('heading', { name: 'Pocket Counter' })).toHaveCSS('color', 'rgb(0, 0, 128)');
  // The phone preview is drawn scaled, which Playwright's own click misplaces.
  const countButton = await preview.getByRole('button', { name: 'Count 0' }).evaluate((node) => { const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const screen = await page.locator('iframe[data-aicodezero-browser]').evaluate((node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, scale: r.width / node.offsetWidth }; });
  await page.mouse.click(screen.x + countButton.x * screen.scale, screen.y + countButton.y * screen.scale);
  await preview.getByRole('button', { name: 'Count 1' }).waitFor();
  await page.waitForFunction(() => localStorage.getItem('orion-current-project-id'));
  await openAppSettings();
  assert.equal(await multiFileSetting.getAttribute('aria-checked'), 'true');
  await multiFileSetting.click();
  await settingsDone.click();
  await page.reload();
  await preview.getByRole('heading', { name: 'Pocket Counter' }).waitFor({ timeout: 60000 });

  await page.locator('#prompt').fill('Change the button label from Count to Total');
  await page.getByRole('button', { name: 'Update App', exact: true }).click();
  await preview.getByRole('button', { name: 'Total 0' }).waitFor({ timeout: 60000 });
  assert.ok(editSeen);
  // Export: the scripts are compiled beside the page and loaded as modules.
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export app', exact: true }).click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'pocket-counter.zip');
  const files = unzipSync(new Uint8Array(await readFile(await download.path())));
  assert.deepEqual(Object.keys(files).filter((name) => !name.includes('/')).sort(), ['.appblips.json', 'app.js', 'counter.js', 'index.html', 'style.css']);
  assert.match(strFromU8(files['counter.js']), /Total /);
  assert.doesNotMatch(strFromU8(files['counter.js']), /<button/);
  assert.match(strFromU8(files['index.html']), /<script type="module" src="counter\.js"><\/script>/);

  // The exported site runs on its own, from a web server.
  const site = await browser.newPage();
  await site.route('http://exported.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (!files[name]) return route.fulfill({ status: 404 });
    return route.fulfill({ body: Buffer.from(files[name]), contentType: name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html' });
  });
  await site.goto('http://exported.test/');
  await site.getByRole('button', { name: 'Total 0' }).click({ timeout: 60000 });
  await site.getByRole('button', { name: 'Total 1' }).waitFor();
  await site.close();

  const startApp = async () => {
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.locator('#prompt').fill('Build a new counter');
    await appStudio.click();
    await page.getByRole('button', { name: 'Build App', exact: true }).click();
  };
  await openAppSettings();
  assert.equal(await multiFileSetting.getAttribute('aria-checked'), 'false');
  await settingsDone.click();
  await startApp();
  await preview.getByRole('heading', { name: 'Single-file counter' }).waitFor({ timeout: 60000 });
  assert.equal(singleFileBuilds, 1);

  const startProject = async (studio, prompt, button) => {
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.getByRole('button', { name: studio, exact: true }).click();
    await page.locator('#prompt').fill(prompt);
    await page.getByRole('button', { name: button, exact: true }).click();
  };
  const downloadHtml = async () => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export app', exact: true }).click();
    const html = await pending;
    assert.match(html.suggestedFilename(), /\.html$/);
    return readFile(await html.path(), 'utf8');
  };

  await startProject('Website studio', 'Build a bakery website with a menu page', 'Build Website');
  await preview.getByRole('heading', { name: 'Single-page bakery' }).waitFor({ timeout: 60000 });
  assert.equal(await preview.getByRole('link', { name: 'Menu' }).getAttribute('href'), '#menu');
  await preview.getByRole('heading', { name: 'Fresh bread' }).waitFor();
  assert.match(await downloadHtml(), /<section id="menu">/);

  await startProject('Game studio', 'Build a tap game with a score', 'Build Game');
  await preview.getByRole('button', { name: 'Score 0' }).press('Enter', { timeout: 60000 });
  await preview.getByRole('button', { name: 'Score 1' }).waitFor();
  assert.match(await downloadHtml(), /<script>let score = 0;/);

  await openAppSettings();
  await multiFileSetting.click();
  await settingsDone.click();
  await page.waitForFunction(() => localStorage.getItem('orion-current-project-id'));
  await page.reload();
  await preview.getByRole('heading', { name: 'Tap game' }).waitFor({ timeout: 60000 });
  await page.locator('#prompt').fill('Change the score button color to navy');
  await page.getByRole('button', { name: 'Update Game', exact: true }).click();
  await expect(preview.locator('#score')).toHaveCSS('color', 'rgb(0, 0, 128)', { timeout: 60000 });
  assert.match(await downloadHtml(), /color: navy/);
  await startApp();
  await preview.getByRole('heading', { name: 'Pocket Counter' }).waitFor({ timeout: 60000 });
  assert.equal(multiFileBuilds, 2);
  assert.deepEqual(invalidPreviewSizes, []);
  console.log('testNewProjects: multi-file and single-file apps, websites and games, app edits and the exported app passed');
} finally {
  await browser.close();
  await rm(directory, { recursive: true, force: true });
}
