// Run against Vite: HERO_TEST_URL=http://127.0.0.1:5189 node testing/testNewProjectBuildPane.mjs
// A build pane hidden in an earlier project reopens when a new build starts.
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 }, reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
    localStorage.setItem('appblips-tour-v2', 'dismissed');
    localStorage.setItem('orion-splash-screen', 'false');
    localStorage.setItem('orion-build-pane-collapsed', 'true');
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
  });
  await page.route('**/api/moderation', (route) => route.fulfill({ json: { allowed: true } }));
  await page.route('**/api/web/status', (route) => route.fulfill({ json: { available: false } }));
  // Never answered: the build stays running while the pane is checked.
  await page.route('**/api/chat', () => {});

  await page.goto(process.env.HERO_TEST_URL || 'http://127.0.0.1:5189');
  await page.locator('.hero-studio-links').getByRole('button', { name: 'Website studio', exact: true }).click();
  const prompt = page.locator('.hero-composer #prompt');
  await prompt.fill('A bakery homepage');
  await prompt.press('Enter');
  await expect(page.locator('.build-panel')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('orion-build-pane-collapsed'))).toBe('false');
  console.log('New project reopens the build pane: passed.');
} finally {
  await browser.close();
}
