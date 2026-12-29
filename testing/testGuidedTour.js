// The slide tour (computers and tablets) and both parts of the phone tour.
// Run against the local dev server: TOUR_TEST_URL=http://127.0.0.1:5175 node testing/testGuidedTour.js
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const url = process.env.TOUR_TEST_URL || 'http://127.0.0.1:5175';

async function waitAnimations(locator) {
  await locator.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished.catch(() => {})));
  });
}

async function open(browser, { width, height, hasTouch }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch });
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const RealAudio = window.Audio;
    window.tourAudio = [];
    window.Audio = function Audio(src) { const audio = new RealAudio(src); if (src?.includes('tour_audio')) window.tourAudio.push({ audio }); return audio; };
    localStorage.setItem('orion-show-code-view', 'true');
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
    const code = '<!doctype html><html><body><h1>Tour fixture</h1></body></html>';
    localStorage.setItem('orion-projects', JSON.stringify([{ id: 'tour-fixture', name: 'Tour fixture', studioMode: 'app', updatedAt: new Date().toISOString(), data: { versions: [{ id: '1', code, prompt: 'hi', reply: 'ok', timestamp: '12:00', chatSessionId: 's1' }], currentVersionIndex: 0 } }]));
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { context, page, errors };
}

const seen = (page) => page.evaluate(() => [localStorage.getItem('appblips-tour-home-v1'), localStorage.getItem('appblips-tour-v2')]);

async function reloadHome(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#prompt').waitFor();
  await page.getByRole('status', { name: 'Loading AppBlips' }).waitFor({ state: 'detached' });
  await page.waitForTimeout(1000);
}

// The rail on the desktop layout, the drawer below it.
async function fromMenu(page, narrow, name) {
  if (narrow) {
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    await page.locator('#hero-mobile-menu').getByRole('button', { name: name === 'tour' ? 'Take the tour' : /^All projects/ }).click();
  } else if (name === 'tour') {
    await page.locator('.hero-rail [data-tour="help"]').click();
    await page.getByRole('menu', { name: 'Help' }).getByRole('menuitem', { name: /tour/ }).click();
  } else {
    await page.locator('.hero-rail [data-tour="apps"]').click();
  }
}

async function openFixture(page, narrow) {
  await fromMenu(page, narrow, 'projects');
  await page.locator('.modal-card').getByRole('button', { name: /Tour fixture/ }).first().click();
  await page.locator('.build-panel-composer').waitFor();
}

async function testSlides(browser, viewport) {
  const { width, height, hasTouch } = viewport;
  const at = `at ${width}x${height}`;
  const { context, page, errors } = await open(browser, viewport);
  const tour = page.locator('.slide-tour');
  const heading = (name) => tour.getByRole('heading', { level: 1, name, exact: true });
  const narrow = width < 1024 || hasTouch;

  // Opens by itself, without the phone's question.
  await tour.waitFor();
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0, 'No titles without setup');
  assert.equal(await page.locator('.tour-prompt').count(), 0);
  // It waits on the introduction until the button is pressed.
  const start = tour.getByRole('button', { name: 'Start the tour', exact: true });
  await heading('Welcome to AppBlips').waitFor();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  assert.equal(await heading('Welcome to AppBlips').count(), 1, `Arrow keys don't start it ${at}`);
  assert.equal(await page.locator('.slide-tour-dot').count(), 0);
  await waitAnimations(page.locator('.slide-tour-words'));
  const intro = await tour.evaluate((el) => {
    const copy = el.querySelector('.slide-tour-copy');
    const bounds = (selector) => { const r = el.querySelector(selector).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
    return { overflow: copy.scrollHeight - copy.clientHeight, button: bounds('.is-start'), stage: bounds('.slide-tour-stage') };
  });
  assert.ok(intro.overflow <= 1, `Introduction fits ${at}`);
  assert.ok(intro.button[0] >= 0 && intro.button[2] <= width && intro.button[3] <= height, `Start button fits ${at}`);
  assert.ok(intro.button[3] - intro.button[1] >= 50, `Start button size ${at}: ${JSON.stringify(intro)}`);
  // The still splash picture, with no tour scene playing behind the button.
  assert.equal(await tour.locator('.slide-tour-stage .splash-lockup').isVisible(), true, `Splash picture ${at}`);
  assert.equal(await tour.locator('.mk-window').count(), 0, `No scene before starting ${at}`);
  assert.equal(await tour.locator('.slide-tour-stage').evaluate((el) => el.getAnimations({ subtree: true }).length), 0, `Introduction stands still ${at}`);
  await start.click();
  await tour.locator('.mk-window').waitFor();
  const next = await tour.getByRole('button', { name: 'Continue', exact: true }).boundingBox();
  assert.ok(Math.abs(next.x + next.width - intro.button[2]) <= 1 && Math.abs(next.y + next.height / 2 - (intro.button[1] + intro.button[3]) / 2) <= 1, `Continue takes the start button's place ${at}`);
  assert.equal(await tour.locator('.splash-lockup').count(), 0);
  await heading('First, pick a studio').waitFor();
  assert.deepEqual(await page.locator('.slide-tour-stage').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }), intro.stage, `Picture stays put on starting ${at}`);
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), true);
  const total = await page.locator('.slide-tour-dot').count();
  assert.equal(total, hasTouch ? 7 : 8, `Slides ${at}`);

  for (let index = 0; index < total; index++) {
    await page.getByText(`Step ${index + 1} of ${total}`, { exact: true }).waitFor({ state: 'attached' });
    await waitAnimations(page.locator('.slide-tour-words'));
    // Nothing is cut off: every part is inside the window, the words don't
    // scroll, and the picture has a real size inside its stage.
    const layout = await tour.evaluate((el) => {
      const box = (selector) => { const r = el.querySelector(selector).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      const copy = el.querySelector('.slide-tour-copy');
      return {
        parts: ['.slide-tour-top', '.slide-tour-words', '.slide-tour-stage', '.slide-tour-nav'].map(box),
        overflow: copy.scrollHeight - copy.clientHeight, dots: box('.slide-tour-dots'), keys: box('.slide-tour-keys'), stage: box('.slide-tour-stage'), picture: box('.mk-box'),
      };
    });
    for (const [left, top, right, bottom] of layout.parts) {
      assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height, `Slide ${index + 1} fits ${at}: ${JSON.stringify(layout)}`);
    }
    assert.ok(layout.overflow <= 1, `Slide ${index + 1} words fit ${at}`);
    assert.ok(layout.keys[1] < layout.dots[3], `Slide ${index + 1} dots and buttons share a line ${at}`);
    assert.ok(layout.picture[2] - layout.picture[0] > 250, `Slide ${index + 1} has a picture ${at}`);
    assert.ok(layout.picture[0] >= layout.stage[0] && layout.picture[2] <= layout.stage[2], `Slide ${index + 1} picture inside its stage ${at}`);
    await tour.getByRole('button', { name: index === total - 1 ? 'Start building' : 'Continue', exact: true }).click();
  }
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  assert.deepEqual(await seen(page), ['completed', 'completed'], 'Counts for both phone parts');
  await reloadHome(page);
  assert.equal(await tour.count(), 0, `Doesn't reopen ${at}`);

  // Inside a project: no second offer, and replaying it leaves the draft alone.
  await openFixture(page, narrow);
  await page.locator('#prompt').fill('Keep my draft unchanged');
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('.tour-invite').count(), 0, `No second tour offer ${at}`);
  await fromMenu(page, narrow, 'tour');
  await start.focus();
  await page.keyboard.press('Enter');
  await heading('First, pick a studio').waitFor();

  // Narration: silent until the speaker is clicked, stops on a second click,
  // when it ends, and on leaving the slide. Only the prompt slide has it.
  const speaker = tour.getByRole('button', { name: 'Play narration', exact: true });
  const sounds = () => page.evaluate(() => window.tourAudio.map(({ audio }) => [new URL(audio.src).pathname, audio.paused]));
  const heard = () => page.waitForFunction(() => window.tourAudio.at(-1)?.audio.currentTime > 0);
  assert.deepEqual(await sounds(), [], `Silent until asked ${at}`);
  assert.equal(await speaker.count(), 0, `No narration on the studio slide ${at}`);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Describe what you want').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual(await sounds(), [['/tour_audio/1.mp3', false]]);
  assert.equal(await speaker.getAttribute('aria-pressed'), 'true');
  await speaker.click();
  assert.equal(await speaker.getAttribute('aria-pressed'), 'false');
  assert.equal((await sounds())[0][1], true, `Second click stops it ${at}`);
  await speaker.click();
  await heard();
  await page.evaluate(() => { const { audio } = window.tourAudio.at(-1); audio.currentTime = audio.duration - 0.1; });
  await tour.locator('.slide-tour-speaker[aria-pressed="false"]').waitFor();
  await speaker.click();
  await heard();
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Watch it come to life').waitFor();
  assert.ok((await sounds()).every(([, paused]) => paused), `Leaving the slide stops it ${at}`);
  assert.equal(await speaker.count(), 0);
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Describe what you want').waitFor();
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('First, pick a studio').waitFor();
  await tour.evaluate((el) => el.focus());

  // Keyboard: arrows, dots, focus kept inside, Escape.
  await page.waitForFunction(() => document.activeElement?.classList.contains('slide-tour'));
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Continue');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Skip');
  await page.keyboard.press('ArrowRight');
  await heading('Describe what you want').waitFor();
  // Back goes away on the first slide; the arrow keys must still work.
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('First, pick a studio').waitFor();
  await page.keyboard.press('ArrowRight');
  await heading('Describe what you want').waitFor();
  await page.keyboard.press('ArrowLeft');
  await heading('First, pick a studio').waitFor();
  await page.getByRole('button', { name: /^Go to step \d: Every change is a version$/ }).click();
  await heading('Every change is a version').waitFor();

  // Shrinking to a phone size keeps the slide.
  await page.setViewportSize({ width: 420, height: 800 });
  await heading('Every change is a version').waitFor();
  assert.equal(await page.locator('.tour-card').count(), 0);
  await page.setViewportSize({ width, height });
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-tour')), narrow ? 'menu' : 'help');
  assert.equal(await page.locator('#prompt').inputValue(), 'Keep my draft unchanged');

  // Skipping on a first visit counts too; so does having seen a phone part.
  for (const home of [null, 'dismissed']) {
    await page.evaluate((state) => {
      localStorage.removeItem('appblips-tour-v2');
      localStorage.removeItem('orion-current-project-id');
      if (state) localStorage.setItem('appblips-tour-home-v1', state); else localStorage.removeItem('appblips-tour-home-v1');
    }, home);
    if (home) {
      await reloadHome(page);
      assert.equal(await tour.count(), 0, `Not shown to someone who dismissed the old tour ${at}`);
    } else {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await tour.getByRole('button', { name: 'Skip', exact: true }).click();
      await tour.waitFor({ state: 'detached' });
      assert.deepEqual(await seen(page), ['dismissed', 'dismissed']);
    }
  }
  assert.deepEqual(errors, []);
  console.log(`Slides passed ${at}`);
  await context.close();
}

// First-run setup hands over to the tour through two full-screen titles.
async function testAfterSetup(browser, { width, height, reducedMotion, skip = false }) {
  const at = `after setup at ${width}x${height} (${reducedMotion})`;
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  for (const name of ['I agree', 'Continue', 'I understand', 'Skip for now', 'Start building']) {
    await page.locator('.onboarding-footer').getByRole('button', { name, exact: true }).click();
  }
  const tour = page.locator('.slide-tour');
  const title = tour.locator('.slide-tour-greeting h1.is-in');
  await title.filter({ hasText: 'Your preferences are saved' }).waitFor();
  assert.equal(await tour.getByRole('button').count(), 0, `Titles come alone ${at}`);
  await page.keyboard.press('Tab');
  if (skip) await page.keyboard.press('Escape');
  else await title.filter({ hasText: 'quick tour' }).waitFor();
  await tour.getByRole('heading', { name: 'Welcome to AppBlips', exact: true }).waitFor();
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0);
  await page.waitForFunction(() => document.activeElement?.classList.contains('slide-tour'));
  await tour.getByRole('button', { name: 'Start the tour', exact: true }).click();
  await tour.getByRole('heading', { name: 'First, pick a studio', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  // Replaying it from Help saves nothing, so there are no titles.
  await fromMenu(page, false, 'tour');
  await tour.waitFor();
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0, `No titles on replay ${at}`);
  assert.deepEqual(errors, []);
  console.log(`Tour passed ${at}`);
  await context.close();
}

async function testPhone(browser, viewport) {
  const { width, height } = viewport;
  const at = `at ${width}x${height}`;
  const { context, page, errors } = await open(browser, viewport);

  // Part one: wait for an explicit choice before starting the home tour.
  const homeInvitation = page.getByRole('dialog', { name: 'Would you like a guided tour?' });
  await homeInvitation.waitFor();
  assert.equal(await page.locator('.tour-card, .slide-tour').count(), 0);

  if (width === 390) {
    await page.keyboard.press('Escape');
    await homeInvitation.waitFor({ state: 'detached' });
    assert.equal((await seen(page))[0], 'dismissed');
    await reloadHome(page);
    assert.equal(await homeInvitation.count(), 0);
    assert.equal(await page.locator('.tour-card').count(), 0);
    // Opening a built project after declining the home tour must not offer anything again.
    await openFixture(page, true);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.tour-invite').count(), 0, 'Declining the home tour suppresses the invitation');
    await page.evaluate(() => {
      localStorage.removeItem('appblips-tour-home-v1');
      localStorage.removeItem('orion-current-project-id');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }

  await homeInvitation.getByRole('button', { name: 'Yes, start tour' }).click();
  await homeInvitation.waitFor({ state: 'detached' });
  await page.getByRole('dialog', { name: 'First, pick a studio', exact: true }).waitFor();

  const card = page.locator('.tour-card');
  const walk = async (total) => {
    assert.equal(await page.locator('.tour-dot').count(), total, `Steps ${at}`);
    for (let index = 0; index < total; index++) {
      await page.getByText(`Step ${index + 1} of ${total}`, { exact: true }).waitFor();
      await page.locator('.tour-spotlight').waitFor();
      // The card may change sides a frame after the step does, and then slides
      // in from off screen, so wait for it to come to rest inside the window.
      await page.waitForFunction(() => {
        const el = document.querySelector('.tour-card');
        const r = el?.getBoundingClientRect();
        return r && el.getAnimations().length === 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
      }, null, { timeout: 5000 }).catch(() => {});
      const box = await card.boundingBox();
      assert.ok(
        box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
        `Card fits ${at}, step ${index + 1}: ${JSON.stringify(box)}`,
      );
      assert.equal(await page.locator('.tour-spotlight-empty').count(), 0, `Step ${index + 1} has a visible spotlight ${at}`);
      await card.getByRole('button', { name: index === total - 1 ? 'Finish' : 'Next', exact: true }).click();
    }
    await card.waitFor({ state: 'detached' });
  };
  await walk(3);
  assert.deepEqual(await seen(page), ['completed', null], 'The home tour leaves the build tour unseen');

  // Part two: a project with a build. The toast offers the preview.
  await openFixture(page, true);
  await page.locator('#prompt').fill('Keep my draft unchanged');
  const invite = page.locator('.tour-invite');
  await invite.waitFor();
  await waitAnimations(invite);
  const inviteBox = await invite.boundingBox();
  const composerBox = await page.locator('.build-panel-composer').boundingBox();
  assert.ok(inviteBox.y + inviteBox.height <= composerBox.y + 1, `Invitation clears composer ${at}: invite=${JSON.stringify(inviteBox)} composer=${JSON.stringify(composerBox)}`);
  assert.match(await invite.textContent(), /view it live/i);
  await invite.getByRole('button', { name: 'Preview', exact: true }).click();
  await invite.waitFor({ state: 'detached' });
  await page.locator('[data-tour="preview"]').waitFor({ state: 'visible' });
  assert.equal((await seen(page))[1], null, 'Opening preview leaves the build tour unseen');
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await fromMenu(page, true, 'tour');

  await page.getByRole('dialog', { name: 'Keep refining', exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.classList.contains('tour-card'));
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Next');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Close tour');
  await walk(8);
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  assert.equal(await page.locator('#prompt').inputValue(), 'Keep my draft unchanged');
  assert.equal(await page.locator('#prompt').isVisible(), true);

  // Relaunch from the drawer, jump steps, and close with Escape.
  await fromMenu(page, true, 'tour');
  await card.waitFor();
  await page.getByRole('button', { name: 'Go to step 4: Every change is a version' }).click();
  await page.getByText('Step 4 of 8', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByText('Step 3 of 8', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-tour')), 'menu');

  // A window that outgrows the phone layout mid-tour gets the slides.
  await fromMenu(page, true, 'tour');
  await card.waitFor();
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.locator('.slide-tour').waitFor();
  assert.equal(await card.count(), 0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width, height });

  await reloadHome(page);
  assert.equal(await page.locator('.tour-invite, .tour-card, .slide-tour').count(), 0, 'Nothing starts again once seen');
  assert.deepEqual(errors, []);
  console.log(`Phone tour passed ${at}`);
  await context.close();
}

const browser = await chromium.launch({ headless: true });
try {
  // Each size has its own context, so they can run side by side.
  const results = await Promise.allSettled([
    testSlides(browser, { width: 1440, height: 900, hasTouch: false }),
    testSlides(browser, { width: 1024, height: 768, hasTouch: false }),
    testSlides(browser, { width: 768, height: 1024, hasTouch: true }),
    testAfterSetup(browser, { width: 1440, height: 900, reducedMotion: 'no-preference' }),
    testAfterSetup(browser, { width: 1024, height: 768, reducedMotion: 'reduce', skip: true }),
    testPhone(browser, { width: 390, height: 844, hasTouch: true }),
    testPhone(browser, { width: 667, height: 375, hasTouch: true }),
  ]);
  const failed = results.filter((result) => result.status === 'rejected');
  for (const { reason } of failed) console.error(reason);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
