// The slide tour on computers, tablets and phones, and the "Your build is ready" toast.
// Run against the local dev server: TOUR_TEST_URL=http://127.0.0.1:5175 node testing/testGuidedTour.js
// Only some of it, while working on a change: node testing/testGuidedTour.js slides-1440x900 (or slides, setup, ready, 390x844)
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
    await page.locator('#hero-mobile-menu').getByRole('button', { name: { tour: 'Take the tour', settings: 'Settings' }[name] ?? /^All projects/ }).click();
  } else if (name === 'tour') {
    await page.locator('.hero-rail [data-tour="help"]').click();
    await page.getByRole('menu', { name: 'Help' }).getByRole('menuitem', { name: /tour/ }).click();
  } else {
    await page.locator(`.hero-rail [data-tour="${name === 'settings' ? 'settings' : 'apps'}"]`).click();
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
  const phone = width < 640 || height < 500;

  // Opens by itself.
  await tour.waitFor();
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0, 'No titles without setup');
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
  assert.equal(await tour.evaluate((el) => el.classList.contains('is-leaving')), true, `Introduction fades out ${at}`);
  await tour.locator('.mk-window').waitFor();
  const next = await tour.getByRole('button', { name: 'Continue', exact: true }).boundingBox();
  assert.ok(Math.abs(next.x + next.width - intro.button[2]) <= 1 && Math.abs(next.y + next.height / 2 - (intro.button[1] + intro.button[3]) / 2) <= 1, `Continue takes the start button's place ${at}`);
  assert.equal(await tour.locator('.splash-lockup').count(), 0);
  await heading('First, pick a studio').waitFor();
  assert.deepEqual(await page.locator('.slide-tour-stage').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }), intro.stage, `Picture stays put on starting ${at}`);
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), true);
  const total = await page.locator('.slide-tour-dot').count();
  assert.equal(total, hasTouch ? 8 : 9, `Slides ${at}`);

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
    assert.ok(layout.picture[2] - layout.picture[0] > (phone ? 150 : 250), `Slide ${index + 1} has a picture ${at}`);
    assert.ok(layout.picture[1] >= layout.stage[1] && layout.picture[3] <= layout.stage[3], `Slide ${index + 1} picture isn't cut off ${at}`);
    assert.equal(await tour.locator('.mk-window.is-phone').count(), phone ? 1 : 0, `Slide ${index + 1} is drawn for this screen ${at}`);
    assert.ok(layout.picture[0] >= layout.stage[0] && layout.picture[2] <= layout.stage[2], `Slide ${index + 1} picture inside its stage ${at}`);
    await tour.getByRole('button', { name: index === total - 1 ? 'Start building' : 'Continue', exact: true }).click();
  }
  // It fades away over the app before closing, but already counts as finished.
  assert.equal(await tour.evaluate((el) => el.classList.contains('is-finishing')), true, `Tour fades out ${at}`);
  assert.deepEqual(await seen(page), ['completed', 'completed'], 'Finished as soon as the button is pressed');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  assert.deepEqual(await seen(page), ['completed', 'completed'], 'Counts for both parts of the older tour');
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
  // when it ends, and on leaving the slide. Every slide
  // but the last has its own.
  const speaker = tour.getByRole('button', { name: 'Play narration', exact: true });
  const sounds = () => page.evaluate(() => window.tourAudio.map(({ audio }) => [new URL(audio.src).pathname, audio.paused]));
  const heard = () => page.waitForFunction(() => window.tourAudio.at(-1)?.audio.currentTime > 0);
  assert.deepEqual(await sounds(), [], `Silent until asked ${at}`);
  await speaker.click();
  await heard();
  assert.deepEqual(await sounds(), [['/tour_audio/0.mp3', false]]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Describe what you want').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual(await sounds(), [['/tour_audio/0.mp3', true], ['/tour_audio/1.mp3', false]], `Each slide plays its own narration ${at}`);
  assert.equal(await speaker.getAttribute('aria-pressed'), 'true');
  await speaker.click();
  assert.equal(await speaker.getAttribute('aria-pressed'), 'false');
  assert.equal((await sounds()).at(-1)[1], true, `Second click stops it ${at}`);
  await speaker.click();
  await heard();
  await page.evaluate(() => { const { audio } = window.tourAudio.at(-1); audio.currentTime = audio.duration - 0.1; });
  await tour.locator('.slide-tour-speaker[aria-pressed="false"]').waitFor();
  await speaker.click();
  await heard();
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Watch it come to life').waitFor();
  assert.ok((await sounds()).every(([, paused]) => paused), `Leaving the slide stops it ${at}`);
  await speaker.click();
  await heard();
  assert.deepEqual((await sounds()).at(-1), ['/tour_audio/2.mp3', false]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Keep refining').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual((await sounds()).at(-1), ['/tour_audio/3.mp3', false]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  if (!hasTouch) {
    await heading('Check every screen size').waitFor();
    await speaker.click();
    await heard();
    assert.deepEqual((await sounds()).at(-1), ['/tour_audio/4.mp3', false]);
    await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  }
  await heading('Every change is a version').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual((await sounds()).at(-1), ['/tour_audio/5.mp3', false]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Share it with anyone').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual((await sounds()).at(-1), ['/tour_audio/6.mp3', false]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Make it yours').waitFor();
  await speaker.click();
  await heard();
  assert.deepEqual((await sounds()).at(-1), ['/tour_audio/7.mp3', false]);
  await tour.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('You’re all set').waitFor();
  assert.match(await tour.locator('#slide-tour-text').textContent(), narrow ? /from the menu/ : /in the sidebar/, `Says where help is ${at}`);
  await tour.locator('.mk-help.is-on').getByText(narrow ? 'Documentation' : 'Help & Docs').waitFor();
  assert.equal(await speaker.count(), 0, `No narration on the last slide ${at}`);
  const skip = tour.getByRole('button', { name: 'Skip', exact: true });
  const topHeight = () => tour.locator('.slide-tour-top').evaluate((el) => el.offsetHeight);
  assert.equal(await skip.count(), 0, `No Skip on the last slide ${at}`);
  const lastTopHeight = await topHeight();
  await page.mouse.move(0, 0);
  assert.equal(await tour.getByRole('button', { name: 'Start building', exact: true }).evaluate((el) => { el.blur(); return getComputedStyle(el).animationName; }), 'slide-tour-blink', `Start building blinks ${at}`);
  assert.ok((await sounds()).every(([, paused]) => paused), `Leaving the slide stops it ${at}`);
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Make it yours').waitFor();
  assert.equal(await skip.count(), 1, `Skip comes back ${at}`);
  assert.equal(await topHeight(), lastTopHeight, `Nothing moves without Skip ${at}`);
  // Focus on Skip isn't lost when it goes away.
  await skip.focus();
  await page.keyboard.press('ArrowRight');
  await heading('You’re all set').waitFor();
  await page.waitForFunction(() => document.activeElement?.classList.contains('slide-tour'));
  await page.keyboard.press('ArrowLeft');
  await heading('Make it yours').waitFor();
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Share it with anyone').waitFor();
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Every change is a version').waitFor();
  if (!hasTouch) {
    await tour.getByRole('button', { name: 'Back', exact: true }).click();
    await heading('Check every screen size').waitFor();
  }
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Keep refining').waitFor();
  await tour.getByRole('button', { name: 'Back', exact: true }).click();
  await heading('Watch it come to life').waitFor();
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

  // Changing to a phone's size and back keeps the slide and redraws it.
  await page.setViewportSize(phone ? { width: 1000, height: 800 } : { width: 420, height: 800 });
  await heading('Every change is a version').waitFor();
  await page.waitForFunction((want) => Boolean(document.querySelector('.mk-window.is-phone')) === want, !phone);
  await page.setViewportSize({ width, height });
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-tour')), narrow ? 'menu' : 'help');
  assert.equal(await page.locator('#prompt').inputValue(), 'Keep my draft unchanged');

  // Skipping on a first visit counts too; so does having seen the older home tour.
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
      // It fades away over the app before closing.
      assert.equal(await tour.evaluate((el) => getComputedStyle(el).animationName), 'slide-tour-skip', `Skip fades out ${at}`);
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
  const phone = width < 640;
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
  if (reducedMotion === 'reduce') {
    // The still picture is the scene's end: the title rewritten, and on a
    // computer the preview widened.
    await tour.getByRole('button', { name: /^Go to step \d: Keep refining$/ }).click();
    await tour.locator(phone ? '.mp-page' : '.mk-device.is-desktop').getByText('Dinner Splitter').waitFor();
    await tour.locator('.mk-edit.is-on').waitFor();
    // Sharing stops on the live site, inside Publish's window.
    await tour.getByRole('button', { name: /^Go to step \d: Share it with anyone$/ }).click();
    await tour.locator('.mk-scrim.is-on').getByText('Your site is live').waitFor();
    // The conclusion stands still with all four creations and the prompt box.
    await tour.getByRole('button', { name: /^Go to step \d: You’re all set$/ }).click();
    await tour.locator('.mk-first.is-on').getByText('What will you build first?').waitFor();
    assert.equal(await tour.locator('.mk-creation.is-on').count(), 4);
    // And closes at once, with no fade.
    await tour.getByRole('button', { name: 'Start building', exact: true }).click();
    assert.equal(await tour.count(), 0, `No fade with reduced motion ${at}`);
  } else await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  // Replaying it from Help saves nothing, so there are no titles.
  await fromMenu(page, phone, 'tour');
  await tour.waitFor();
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0, `No titles on replay ${at}`);
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  // Settings → Workspace replays it too, closing Settings first.
  await fromMenu(page, phone, 'settings');
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('tab', { name: 'Workspace', exact: true }).click();
  await settings.getByRole('button', { name: 'Replay tour', exact: true }).click();
  await tour.getByRole('button', { name: 'Start the tour', exact: true }).waitFor();
  assert.equal(await settings.count(), 0, `Settings closes for the tour ${at}`);
  assert.equal(await tour.locator('.slide-tour-greeting').count(), 0, `No titles from Settings ${at}`);
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });
  assert.equal(await page.locator('#root').evaluate((el) => el.inert), false);
  assert.deepEqual(errors, []);
  console.log(`Tour passed ${at}`);
  await context.close();
}

// "Your build is ready" on phones: rests above the prompt box and opens Preview.
async function testBuildReady(browser, viewport) {
  const at = `at ${viewport.width}x${viewport.height}`;
  const { context, page, errors } = await open(browser, viewport);
  const tour = page.locator('.slide-tour');
  await tour.getByRole('button', { name: 'Skip', exact: true }).click();
  await tour.waitFor({ state: 'detached' });
  await openFixture(page, true);
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.tour-invite').count(), 0, `Skipping the tour suppresses it ${at}`);
  // Seen the older home tour but never a build.
  await page.evaluate(() => {
    localStorage.setItem('appblips-tour-home-v1', 'completed');
    localStorage.removeItem('appblips-tour-v2');
    localStorage.removeItem('orion-current-project-id');
  });
  await reloadHome(page);
  assert.equal(await tour.count(), 0, `The tour doesn't interrupt them ${at}`);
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
  assert.equal((await seen(page))[1], null, 'Opening preview leaves the build part unseen');
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  assert.equal(await page.locator('#prompt').inputValue(), 'Keep my draft unchanged');
  assert.deepEqual(errors, []);
  console.log(`Build ready toast passed ${at}`);
  await context.close();
}

const only = process.argv.slice(2);
const browser = await chromium.launch({ headless: true });
try {
  // Each has its own context, so a few can run side by side (more than that
  // only slows a small machine down). The long ones go first.
  const allRuns = [
    ['slides-1440x900', () => testSlides(browser, { width: 1440, height: 900, hasTouch: false })],
    ['slides-1024x768', () => testSlides(browser, { width: 1024, height: 768, hasTouch: false })],
    ['slides-768x1024', () => testSlides(browser, { width: 768, height: 1024, hasTouch: true })],
    ['slides-390x844', () => testSlides(browser, { width: 390, height: 844, hasTouch: true })],
    ['slides-360x640', () => testSlides(browser, { width: 360, height: 640, hasTouch: true })],
    ['slides-667x375', () => testSlides(browser, { width: 667, height: 375, hasTouch: true })],
    ['setup-1440x900', () => testAfterSetup(browser, { width: 1440, height: 900, reducedMotion: 'no-preference' })],
    ['setup-1024x768', () => testAfterSetup(browser, { width: 1024, height: 768, reducedMotion: 'reduce', skip: true })],
    ['setup-390x844', () => testAfterSetup(browser, { width: 390, height: 844, reducedMotion: 'reduce' })],
    ['ready-390x844', () => testBuildReady(browser, { width: 390, height: 844, hasTouch: true })],
    ['ready-667x375', () => testBuildReady(browser, { width: 667, height: 375, hasTouch: true })],
  ];
  const runs = allRuns.filter(([name]) => !only.length || only.some((part) => name.includes(part)));
  if (!runs.length) throw new Error(`No case matches ${only.join(' ')}. Cases: ${allRuns.map(([name]) => name).join(', ')}`);
  const results = [];
  const worker = async () => {
    while (runs.length) results.push(...await Promise.allSettled([runs.shift()[1]()]));
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const failed = results.filter((result) => result.status === 'rejected');
  for (const { reason } of failed) console.error(reason);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
