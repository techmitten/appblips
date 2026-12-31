// Regenerates the screenshots in docs/images/screens/ from the running dev
// server, with seeded projects (scripts/docsScreenshots/fixtures.js), so no AI
// provider or tokens are needed.
//
//   npm run dev                          (in another terminal)
//   node scripts/docs-screenshots.mjs    [shot names to only redo those]
//
// DOCS_SHOTS_URL overrides the server address and DOCS_SHOTS_OUT the output
// folder (to preview shots before replacing the docs images). Each shot is
// written as WebP; a shot that fails leaves the existing image alone.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { seedProjects } from './docsScreenshots/fixtures.js';
import { documentPdf, fakeDocumentAi } from './docsScreenshots/documentPdf.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.DOCS_SHOTS_OUT ? path.resolve(process.env.DOCS_SHOTS_OUT) : path.join(root, 'docs/images/screens');
const url = process.env.DOCS_SHOTS_URL || 'http://127.0.0.1:5175';
const only = process.argv.slice(2);
const VIEWPORT = { width: 1280, height: 800 };
// An open project: any narrower and the prompt box's keys overlap.
const WORKSPACE = { width: 1600, height: 1000 };
// The website toolbar (page picker, Edit Mode) needs more room than an app's.
const WIDE = { width: 1920, height: 1200 };
const SCALE = 2;

const settle = (page, ms = 600) => page.waitForTimeout(ms);
const frame = (page) => page.frameLocator('.preview-canvas iframe:not(.pointer-events-none)').first();

// `railOpen` keeps the side rail expanded so its labels show; otherwise it is
// collapsed to icons, leaving more room for the workspace.
async function openPage(browser, { projectId = '', viewport = VIEWPORT, railOpen = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: SCALE, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => console.warn('  page error:', error.message));
  await page.addInitScript(([projects, current, pinRail]) => {
    if (window !== window.top || sessionStorage.getItem('docs-seeded')) return;
    sessionStorage.setItem('docs-seeded', '1');
    localStorage.clear();
    localStorage.setItem('orion-theme', 'dark');
    localStorage.setItem('appblips-tour-v1', 'dismissed');
    localStorage.setItem('appblips-tour-v2', 'dismissed');
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
    localStorage.setItem('appblips-hero-rail-collapsed', pinRail ? 'false' : 'true');
    localStorage.setItem('orion-splash-screen', 'false'); // no title screen
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '9999-12-31', privacy: '9999-12-31', agreedAt: new Date().toISOString() }));
    localStorage.setItem('orion-profile', JSON.stringify({ name: 'Sam', avatar: 'rocket' }));
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
    localStorage.setItem('orion-projects', JSON.stringify(projects));
    if (current) localStorage.setItem('orion-current-project-id', current);
  }, [seedProjects(), projectId, railOpen]);
  await page.goto(url, { waitUntil: 'networkidle' });
  await settle(page, 1200);
  return page;
}

async function openProject(page, name) {
  await page.locator('.hero-rail [data-tour="apps"]').click();
  await page.locator('.projects-modal-card').getByRole('button', { name: new RegExp(name) }).first().click();
  await page.locator('.preview-canvas iframe').first().waitFor();
  await settle(page, 2000);
}

async function save(page, name, clip, { park = true } = {}) {
  // Park the pointer off every control so no tooltip or hover peek shows.
  if (park) {
    const { width, height } = page.viewportSize();
    await page.mouse.move(width - 2, height - 2);
    await settle(page, 500);
  }
  const png = await page.screenshot(clip ? { clip } : {});
  await sharp(png).webp({ quality: 86 }).toFile(path.join(outDir, `${name}.webp`));
  const meta = await sharp(png).metadata();
  console.log(`  ${name}.webp  ${meta.width / SCALE}x${meta.height / SCALE}`);
}

async function openSettings(page, tab) {
  await page.locator('.hero-rail [data-tour="settings"]').click();
  await settle(page, 800);
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('tab', { name: tab, exact: true }).click().catch(() => dialog.getByRole('button', { name: tab, exact: true }).first().click());
  await settle(page, 800);
  return dialog;
}

// The Document studio with the sample PDF open.
async function openDocument(browser) {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } });
  await fakeDocumentAi(page);
  await page.getByRole('button', { name: 'Document studio', exact: true }).click();
  await page.locator('input[type="file"][accept*="pdf"]').setInputFiles(await documentPdf());
  await page.locator('.doc-page canvas[data-ready="true"]').first().waitFor();
  await page.locator('.doc-text-area').first().waitFor();
  await settle(page, 1500);
  const textBox = async (words) => {
    // Found by searching, which marks exactly those words.
    await page.keyboard.press('Control+f');
    await page.getByLabel('Find in document').fill(words);
    await page.locator('.doc-found').first().waitFor();
    const box = await page.locator('.doc-found').first().boundingBox();
    await page.keyboard.press('Escape');
    await settle(page, 200);
    return box;
  };
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await page.mouse.move(...to); await page.mouse.up(); await settle(page, 200); };
  return { page, textBox, drag };
}

// A clip around several elements, padded and kept inside the viewport.
async function around(page, locators, pad = 16) {
  const boxes = (await Promise.all(locators.map((l) => l.boundingBox()))).filter(Boolean);
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const right = Math.min(page.viewportSize().width, Math.max(...boxes.map((b) => b.x + b.width)) + pad);
  const bottom = Math.min(page.viewportSize().height, Math.max(...boxes.map((b) => b.y + b.height)) + pad);
  return { x, y, width: right - x, height: bottom - y };
}

const shots = {
  async 'start-screen'(browser) {
    const page = await openPage(browser, { railOpen: true });
    await save(page, 'start-screen');
    return page;
  },

  async 'new-app-prompt'(browser) {
    const page = await openPage(browser, { railOpen: true });
    await page.locator('[data-tour="studios"]').getByRole('button', { name: 'App studio', exact: true }).click();
    await page.locator('#prompt').fill('A tip calculator. I enter the bill, pick a tip percentage and the number of people, and it shows the tip and the total per person.');
    await settle(page);
    await save(page, 'new-app-prompt');
    return page;
  },

  async workspace(browser) {
    const page = await openPage(browser, { viewport: WORKSPACE });
    await openProject(page, 'Tip Splitter');
    await save(page, 'workspace');
    return page;
  },

  async 'code-tab'(browser) {
    const page = await openPage(browser, { viewport: WORKSPACE });
    await openProject(page, 'Tip Splitter');
    await page.getByRole('button', { name: 'Code', exact: true }).click();
    await settle(page, 1200);
    await save(page, 'code-tab');
    return page;
  },

  async 'history-drawer'(browser) {
    const page = await openPage(browser, { viewport: WORKSPACE });
    await openProject(page, 'Tip Splitter');
    await page.locator('.hero-rail [data-tour="history"]').click();
    await settle(page, 900);
    await save(page, 'history-drawer');
    return page;
  },

  async 'website-desktop'(browser) {
    const page = await openPage(browser, { viewport: WIDE });
    await openProject(page, 'Ray’s Ski Resort');
    // The hero photo comes from Unsplash; the site itself may keep connections open.
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await settle(page, 2000);
    await save(page, 'website-desktop');
    return page;
  },

  async 'edit-mode'(browser) {
    const page = await openPage(browser, { viewport: WIDE });
    await openProject(page, 'Hearth & Crumb');
    await page.locator('[data-tour="edit"]').click();
    await settle(page);
    await frame(page).locator('.hero h1').click();
    await settle(page, 900);
    await save(page, 'edit-mode');
    return page;
  },

  async 'right-click-menu'(browser) {
    const page = await openPage(browser, { viewport: WIDE });
    await openProject(page, 'Hearth & Crumb');
    await page.locator('[data-tour="edit"]').click();
    await settle(page);
    await frame(page).locator('.hero p').click({ button: 'right' });
    await settle(page, 900);
    await save(page, 'right-click-menu', null, { park: false });
    return page;
  },

  async 'publish-dialog'(browser) {
    const page = await openPage(browser, { viewport: WIDE });
    await openProject(page, 'Hearth & Crumb');
    await page.locator('[data-tour="publish"]').click();
    await settle(page, 1200);
    await save(page, 'publish-dialog', await around(page, [page.getByRole('dialog').last()], 24));
    return page;
  },

  async 'settings-ai'(browser) {
    const page = await openPage(browser);
    await page.locator('.hero-rail [data-tour="settings"]').click();
    await settle(page, 800);
    await page.getByRole('tab', { name: 'AI', exact: true }).click().catch(() => page.getByRole('button', { name: 'AI', exact: true }).click());
    await settle(page, 800);
    await save(page, 'settings-ai', await around(page, [page.getByRole('dialog').last()], 24));
    return page;
  },

  async extensions(browser) {
    const page = await openPage(browser);
    await page.locator('.hero-rail').getByRole('button', { name: 'Extensions', exact: true }).click();
    await settle(page, 1000);
    await save(page, 'extensions', await around(page, [page.getByRole('dialog').last()], 24));
    return page;
  },

  async 'import-dialog'(browser) {
    const page = await openPage(browser, { railOpen: true });
    await page.locator('.hero-rail').getByRole('button', { name: /Import & Export/ }).first().click();
    await settle(page, 500);
    await page.getByRole('menuitem', { name: /Import a site/ }).click();
    await settle(page, 900);
    await save(page, 'import-dialog', await around(page, [page.getByRole('dialog').last()], 24));
    return page;
  },

  async 'projects-list'(browser) {
    const page = await openPage(browser);
    await page.locator('.hero-rail [data-tour="apps"]').click();
    await settle(page, 1000);
    await save(page, 'projects-list', await around(page, [page.getByRole('dialog').last()], 24));
    return page;
  },

  async 'settings-tools'(browser) {
    const page = await openPage(browser);
    const dialog = await openSettings(page, 'Tools');
    await save(page, 'settings-tools', await around(page, [dialog], 24));
    return page;
  },

  async 'settings-skills'(browser) {
    const page = await openPage(browser);
    const dialog = await openSettings(page, 'Skills');
    await save(page, 'settings-skills', await around(page, [dialog], 24));
    return page;
  },

  async 'settings-mcp'(browser) {
    const page = await openPage(browser);
    const dialog = await openSettings(page, 'MCP');
    await save(page, 'settings-mcp', await around(page, [dialog], 24));
    return page;
  },

  async 'agent-studio'(browser) {
    const page = await openPage(browser, { railOpen: true });
    await page.getByRole('button', { name: /^Agent/ }).first().click();
    await settle(page, 1200);
    await save(page, 'agent-studio');
    return page;
  },

  async 'document-start'(browser) {
    const page = await openPage(browser, { railOpen: true });
    await page.getByRole('button', { name: 'Document studio', exact: true }).click();
    await settle(page, 1200);
    await save(page, 'document-start');
    return page;
  },

  async 'document-editor'(browser) {
    const { page, textBox, drag } = await openDocument(browser);
    const marked = await textBox('freshly baked on the day');
    await page.keyboard.press('h');
    await drag([marked.x + 1, marked.y + 6], [marked.x + marked.width - 1, marked.y + 6]);
    await page.keyboard.press('v');
    const text = await textBox('A deposit of');
    await page.mouse.click(text.x + 20, text.y + 6);
    await settle(page);
    await save(page, 'document-editor');
    return page;
  },

  async 'document-ai'(browser) {
    const { page } = await openDocument(browser);
    await page.getByLabel('Message the AI').fill('Move the deposit date back a week and redact the phone numbers');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('3 suggested changes').waitFor();
    await page.getByText(/Check each one/).waitFor();
    await save(page, 'document-ai');
    return page;
  },

  async 'document-redact'(browser) {
    const { page, textBox, drag } = await openDocument(browser);
    for (const words of ['555-0142', 'maya@example.com', '555-0199']) {
      const box = await textBox(words);
      await page.keyboard.press('r');
      await drag([box.x - 1, box.y], [box.x + box.width + 1, box.y + box.height]);
      await page.keyboard.press('v');
    }
    await page.locator('[data-op-type="redact"]').first().click();
    await settle(page);
    await save(page, 'document-redact');
    return page;
  },

  async 'document-forms'(browser) {
    const { page, textBox, drag } = await openDocument(browser);
    const line = await textBox('By signing below');
    const [x, y] = [line.x, line.y + 30];
    const field = async (kind, from, to, name) => {
      await page.getByRole('button', { name: 'Form fields' }).click();
      await page.getByRole('menuitem', { name: kind }).click();
      await drag(from, to);
      await page.locator('.doc-prop input[type="text"]').first().fill(name);
    };
    await field('Text box', [x, y], [x + 190, y + 24], 'Full name');
    await field('Checkbox', [x, y + 38], [x + 15, y + 53], 'I agree');
    await page.getByRole('button', { name: 'Add text', exact: true }).click();
    await page.mouse.click(x + 24, y + 38);
    await page.getByLabel('Edit text').fill('I agree to the terms');
    await page.mouse.click(x + 300, y + 90);
    await field('Dropdown', [x + 215, y], [x + 390, y + 24], 'Payment method');
    await settle(page);
    await save(page, 'document-forms');
    return page;
  },

  async 'document-pages'(browser) {
    const { page } = await openDocument(browser);
    await page.getByRole('button', { name: 'Page 2', exact: true }).click();
    await page.keyboard.down('Control');
    await page.getByRole('button', { name: 'Page 3', exact: true }).click();
    await page.keyboard.up('Control');
    await settle(page);
    await save(page, 'document-pages', await around(page, [page.locator('.doc-thumbs')], 0));
    return page;
  },

  async 'document-export'(browser) {
    const { page } = await openDocument(browser);
    await page.getByRole('button', { name: 'Export', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByLabel('Protect with a password').check();
    await settle(page);
    await save(page, 'document-export', await around(page, [dialog], 24));
    return page;
  },
};

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
let failed = 0;
try {
  for (const [name, run] of Object.entries(shots)) {
    if (only.length && !only.includes(name)) continue;
    console.log(name);
    let page;
    try {
      page = await run(browser);
    } catch (error) {
      failed += 1;
      console.error(`  failed: ${error.message.split('\n')[0]}`);
    } finally {
      await page?.context().close();
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;

