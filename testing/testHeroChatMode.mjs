// Run against Vite: HERO_TEST_URL=http://127.0.0.1:5189 node testing/testHeroChatMode.mjs
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch();
try {
  for (const [width, webSearch] of [[1440, true], [414, true], [370, true], [320, true], [320, false]]) {
    const mobile = width < 640;
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: mobile, reducedMotion: 'reduce' });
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
    await page.route('**/api/web/status', (route) => route.fulfill({ json: { available: webSearch, provider: 'deepseek' } }));
    let agentStatusChecks = 0;
    await page.route('**/api/pollinations/agent', (route) => {
      agentStatusChecks++;
      return route.fulfill({ json: { signedIn: false, machines: false } });
    });
    const question = 'What belongs on a homepage?';
    const answer = 'Start with a clear headline.';
    const askRequests = [];
    await page.route('**/api/chat', (route) => {
      const { ask, messages, stream } = route.request().postDataJSON();
      const system = messages[0].content;
      let content;
      if (system.startsWith('You check requests sent to AppBlips')) content = 'ALLOW';
      else if (system.startsWith('You choose the best studio')) content = 'website';
      else if (ask) {
        askRequests.push(messages.at(-1).content);
        content = answer;
      } else return route.fulfill({ status: 400 });
      return stream
        ? route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n` })
        : route.fulfill({ json: { choices: [{ message: { content } }] } });
    });

    await page.goto(process.env.HERO_TEST_URL || 'http://127.0.0.1:5189');
    const hero = page.locator('.hero-composer');
    const prompt = hero.locator('#prompt');
    const build = hero.getByRole('radio', { name: 'Build' });
    const ask = hero.getByRole('radio', { name: 'Ask' });
    const buildIcon = hero.getByRole('button', { name: 'Build mode. Switch to Ask' });
    const askIcon = hero.getByRole('button', { name: 'Ask mode. Switch to Build' });
    await prompt.fill(question);
    if (mobile) {
      await expect(hero.getByRole('radiogroup', { name: 'Message mode' })).toBeHidden();
      const toolsTrigger = hero.locator('.prompt-tools-trigger');
      await expect(toolsTrigger).toBeVisible();
      const selectors = [toolsTrigger, buildIcon];
      const actions = [
        hero.getByRole('button', { name: 'Start voice input' }),
        hero.locator('.prompt-input-send'),
      ];
      await hero.evaluate(async (composer) => {
        const animations = [...composer.getAnimations(), ...composer.closest('.hero-stage').getAnimations()];
        await Promise.all(animations
          .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
          .map((animation) => animation.finished.catch(() => {})));
      });
      const rows = [[...selectors, ...actions]];
      const footer = await hero.locator('.prompt-input-footer').boundingBox();
      let previousRowBottom = footer.y;
      for (const row of rows) {
        const bounds = await Promise.all(row.map((button) => button.boundingBox()));
        let previousRight = footer.x;
        for (const button of bounds) {
          expect(Math.round(button.width)).toBeGreaterThanOrEqual(44);
          expect(Math.round(button.height)).toBeGreaterThanOrEqual(44);
          expect(button.y).toBeGreaterThanOrEqual(previousRowBottom);
          expect(button.y + button.height / 2).toBeCloseTo(bounds[0].y + bounds[0].height / 2, 0);
          expect(button.x).toBeGreaterThanOrEqual(previousRight);
          expect(button.x + button.width).toBeLessThanOrEqual(footer.x + footer.width);
          previousRight = button.x + button.width;
        }
        previousRowBottom = Math.max(...bounds.map((button) => button.y + button.height));
      }
      await toolsTrigger.tap();
      const tray = page.locator('#prompt-tools-tray');
      await expect(tray).toBeVisible();
      await expect(tray.getByRole('button', { name: 'Attach an image from your device' })).toContainText('Attach');
      if (webSearch) {
        await expect(tray.locator('.prompt-web-search')).toContainText('Search');
      } else {
        await expect(tray.locator('.prompt-web-search')).toBeHidden();
      }
      await tray.getByRole('button', { name: 'Website studio', exact: true }).tap();
      await expect(tray).toBeHidden();
      await expect(toolsTrigger).toContainText('Website');
      await expect(prompt).toHaveValue(question);
      await toolsTrigger.tap();
      await tray.getByRole('button', { name: 'Smart studio (auto-pick)', exact: true }).tap();
      await expect(toolsTrigger).toContainText('Smart');

      await buildIcon.tap();
      await expect(page.getByRole('heading', { name: 'Ask anything' })).toBeVisible();
      await askIcon.tap();
      await expect(hero.getByRole('button', { name: 'Build Project', exact: true })).toBeEnabled();
      expect(agentStatusChecks).toBe(0);
      await buildIcon.tap();
      await expect(askIcon).toBeInViewport({ ratio: 1 });
    } else {
      await expect(buildIcon).toBeHidden();
      await expect(build).toBeChecked();
      await ask.click();
      await expect(page.getByRole('heading', { name: 'Ask anything' })).toBeVisible();
      await ask.press('ArrowLeft');
      await expect(build).toBeFocused();
      await expect(hero.getByRole('button', { name: 'Build Project', exact: true })).toBeEnabled();
      await build.press('ArrowRight');
      await expect(ask).toBeChecked();
      const toolsTrigger = hero.locator('.prompt-tools-trigger');
      await toolsTrigger.click();
      const tray = page.locator('#prompt-tools-tray');
      await expect(tray).toBeVisible();
      await tray.getByRole('button', { name: 'Website studio', exact: true }).click();
      await expect(tray).toBeHidden();
      await expect(toolsTrigger).toContainText('Website');
    }
    await expect(prompt).toHaveValue(question);
    await expect(prompt).toHaveAttribute('placeholder', 'Ask a question…');
    if (mobile) await hero.getByRole('button', { name: 'Send', exact: true }).tap();
    else await prompt.press('Enter');
    await expect(page.getByText(answer, { exact: true })).toBeVisible();
    expect(askRequests).toEqual([question]);
    await expect(page.locator('.build-panel').getByRole('button', { name: 'Ask mode. Switch to Build' })).toBeVisible();
    await page.close();
  }
  console.log('Hero mode switching, mobile studio cycling, and first Ask replies passed.');
} finally {
  await browser.close();
}
