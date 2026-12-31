// Run (Linux needs a display): npm run build && node scripts/build-electron.js
//   && env -u ELECTRON_RUN_AS_NODE xvfb-run -a node testing/testNewTabDesktop.mjs
// "Open in a new tab" in the real desktop app: the window it opens must show
// the project, not a blank page. No network or AI provider needed.
// HOME points at a temp folder, so real projects and settings are untouched.
import assert from 'node:assert/strict';
import { _electron as electron } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>New Tab Home</title></head><body>
<h1 id="title">Hello</h1><p id="js"></p><a id="about" href="about.html">About</a>
<script>document.getElementById('js').textContent = 'scripts run';</script>
</body></html>`;
const ABOUT = '<!doctype html><html><head><title>About</title></head><body><h1 id="about-title">About us</h1></body></html>';

const home = await mkdtemp(join(tmpdir(), 'appblips-newtab-'));
const projectsRoot = join(home, 'Projects');
const configDir = join(home, '.config', 'appblips');
await mkdir(configDir, { recursive: true });
await writeFile(join(configDir, 'settings.json'), JSON.stringify({ projectsRoot }));
// An existing provider file marks first-run onboarding as done.
await writeFile(join(configDir, 'provider.json'), '{}');
await mkdir(join(projectsRoot, 'New Tab Test'), { recursive: true });
await writeFile(join(projectsRoot, 'New Tab Test', 'project.json'), JSON.stringify({
  id: '1700000000000',
  name: 'New Tab Test',
  updatedAt: new Date().toISOString(),
  data: {
    versions: [{ id: 1, prompt: 'hello', files: { 'index.html': PAGE, 'about.html': ABOUT }, timestamp: '12:00:00', editMode: 'full', reply: null, chatMode: 'build' }],
    currentVersionIndex: 0,
    chatContextStartIndex: 0,
    currentChatSessionId: null,
    studioMode: 'website',
  },
}));

const app = await electron.launch({
  // Without a GPU (xvfb) the window may never paint, and clicks wait forever.
  args: ['.', '--disable-gpu'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', HOME: home, XDG_CONFIG_HOME: join(home, '.config') },
});
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  // Agree to the Terms and skip the home tour so neither covers the page.
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    localStorage.setItem('orion-splash-screen', 'false'); // no title screen
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Saved projects' }).click();
  await page.getByRole('dialog', { name: 'Your projects' }).getByText('New Tab Test').first().click();
  await page.frameLocator('iframe[data-aicodezero-browser]').locator('#title').waitFor({ timeout: 10000 });

  await page.locator('[data-tip="Open in a new tab"]').first().click();
  await page.getByText('Open in a new tab?', { exact: true }).waitFor({ timeout: 5000 });
  const [tab] = await Promise.all([
    app.waitForEvent('window', { timeout: 10000 }),
    page.getByRole('button', { name: 'Open', exact: true }).click(),
  ]);
  const frame = tab.frameLocator('#aicodezero-app');
  await frame.locator('#title').waitFor({ timeout: 10000 });
  assert.equal(await frame.locator('#js').textContent(), 'scripts run');
  await frame.locator('#about').click();
  await frame.locator('#about-title').waitFor({ timeout: 5000 });
  // The window has AppBlips's origin but must not get its desktop API.
  assert.equal(await tab.evaluate(() => typeof window.aicodezeroDesktop), 'undefined');

  // Puter's sign-in pop-up goes through the same check: it must load in its
  // own window, not be cancelled or sent to the browser. Requests are blocked
  // and recorded, so nothing reaches the network.
  await app.evaluate(({ session, shell }) => {
    globalThis.__external = [];
    globalThis.__puter = [];
    shell.openExternal = async (url) => { globalThis.__external.push(url); };
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://puter.com/*'] }, (details, done) => {
      globalThis.__puter.push(details.url);
      done({ cancel: true });
    });
  });
  await page.evaluate(() => { window.open('https://puter.com/action/sign-in', '_blank'); });
  for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.__puter.length + globalThis.__external.length)); i++) await page.waitForTimeout(100);
  assert.deepEqual(await app.evaluate(() => globalThis.__external), [], 'sign-in stays in AppBlips');
  assert.deepEqual(await app.evaluate(() => globalThis.__puter), ['https://puter.com/action/sign-in']);

  // The main window still can't be moved to a blob: page.
  await page.evaluate(() => { window.location.href = URL.createObjectURL(new Blob(['x'], { type: 'text/html' })); });
  await page.waitForTimeout(500);
  assert.ok(page.url().startsWith('appblips://app/'), page.url());
  console.log('testNewTabDesktop: ok');
} finally {
  await app.close();
  await rm(home, { recursive: true, force: true });
}
