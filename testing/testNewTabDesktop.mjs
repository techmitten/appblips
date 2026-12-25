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
  args: ['.'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '', HOME: home, XDG_CONFIG_HOME: join(home, '.config') },
});
if (process.env.DEBUG_TAB) { app.process().stderr.on('data', (d) => process.stderr.write(d)); app.process().stdout.on('data', (d) => process.stdout.write(d)); }
try {
  const page = await app.firstWindow();
  // Agree to the Terms and skip the home tour so neither covers the page.
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => {
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Saved projects' }).click({ timeout: 20000 });
  await page.getByRole('dialog', { name: 'Your projects' }).getByText('New Tab Test').first().click();
  await page.frameLocator('iframe[data-aicodezero-browser]').locator('#title').waitFor({ timeout: 30000 });

  await page.locator('[data-tip="Open in a new tab"]').first().click();
  const dialog = page.getByRole('dialog', { name: 'Open in a new tab?' });
  await dialog.waitFor({ timeout: 5000 });
  const [tab] = await Promise.all([
    app.waitForEvent('window', { timeout: 10000 }),
    dialog.getByRole('button').last().click(),
  ]);
  tab.on('console', (m) => console.log('[tab]', m.text()));
  await tab.waitForTimeout(1500);
  if (process.env.DEBUG_TAB) {
    console.log('url', tab.url(), 'html', (await tab.content()).length, 'frames', tab.frames().map((f) => f.url()));
    await tab.screenshot({ path: process.env.DEBUG_TAB });
  }
  const frame = tab.frameLocator('#aicodezero-app');
  await frame.locator('#title').waitFor({ timeout: 10000 });
  assert.equal(await frame.locator('#js').textContent(), 'scripts run');
  await frame.locator('#about').click();
  await frame.locator('#about-title').waitFor({ timeout: 5000 });
  // The window has AppBlips's origin but must not get its desktop API.
  assert.equal(await tab.evaluate(() => typeof window.aicodezeroDesktop), 'undefined');
  console.log('testNewTabDesktop: ok');
} finally {
  await app.close();
  await rm(home, { recursive: true, force: true });
}
