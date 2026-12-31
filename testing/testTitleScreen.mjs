// The title screen: shown on every launch until Start, unless turned off in Settings.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

let server;
let browser;
let url;

before(async () => {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, open: false } });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const title = (page) => page.getByRole('dialog', { name: 'AppBlips', exact: true });
const agree = (page) => page.getByRole('button', { name: 'I agree', exact: true });
const gone = (page) => page.locator('.title-screen').waitFor({ state: 'detached' });

// A new page has its own session storage, like opening the app again.
async function launch(context) {
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  await page.goto(url);
  return page;
}

const setUp = () => {
  if (window !== window.top) return;
  localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
  localStorage.setItem('appblips-tour-home-v1', 'dismissed');
  localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
};

test('a new user starts at the title, which waits for Start before setup', async () => {
  const context = await browser.newContext();
  const page = await launch(context);
  await title(page).waitFor();
  await page.waitForTimeout(3000);
  assert.ok(await title(page).isVisible(), 'It does not leave by itself');
  assert.equal(await agree(page).count(), 0, 'Setup waits behind it');
  await page.keyboard.press('Enter');
  await agree(page).waitFor();
  await gone(page);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'desktop-onboarding-title');
  assert.deepEqual(page.errors, []);
  await context.close();
});

test('updated terms wait for Start too', async () => {
  const context = await browser.newContext();
  await context.addInitScript(setUp);
  await context.addInitScript(() => localStorage.removeItem('orion-legal-agreement'));
  const page = await launch(context);
  await title(page).waitFor();
  await page.locator('.app-shell').waitFor({ state: 'attached' });
  assert.equal(await agree(page).count(), 0);
  await page.keyboard.press('Escape');
  await agree(page).waitFor();
  await context.close();
});

test('it is there on every launch, not on a reload, until turned off in Settings', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(setUp);
  let page = await launch(context);
  await title(page).waitFor();
  await page.locator('.app-shell').waitFor({ state: 'attached' });
  // The app behind it can't be reached.
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('.app-shell'))), false);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await gone(page);

  await page.reload();
  await page.locator('.hero-stage-first').waitFor();
  assert.equal(await page.locator('.title-screen').count(), 0, 'Not on a reload');
  await page.close();

  page = await launch(context);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await gone(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  const toggle = page.getByRole('switch', { name: 'Title screen' });
  if (!await toggle.isVisible().catch(() => false)) await page.getByRole('tab', { name: /Appearance|General/ }).first().click();
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  await toggle.click();
  await page.close();

  page = await launch(context);
  await page.locator('.hero-stage-first').waitFor();
  assert.equal(await page.locator('.title-screen').count(), 0, 'Turned off');
  assert.deepEqual(page.errors, []);
  await context.close();
});
