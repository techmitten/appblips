// The Document studio in a real browser, with the AI and the content check
// faked at the network: open a PDF, change and redact text, fill a field,
// reorder pages, accept one AI suggestion and reject another, reload, export
// and look inside the exported files.
//
// Run against a running app (the Vite dev server, or `npm start`):
//   DOCUMENT_UI_URL=http://127.0.0.1:5175 node testing/testDocumentStudio.mjs
// SHOTS=<folder> also saves screenshots there. PART=editor or PART=styler runs
// only that half (each opens its own browser); without it both run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { toParagraphs } from '../src/lib/document/textLayout.js';
import { everythingIn, pdfium, samplePdf } from './helpers/documentPdf.js';

const url = process.env.DOCUMENT_UI_URL || 'http://127.0.0.1:5175';
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const engine = await pdfium();
const pdf = { name: 'Invoice terms.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await samplePdf()) };

// The fake AI answers in the streamed form of /api/chat.
let callId = 0;
const sse = (delta, finish) => ({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\ndata: [DONE]\n\n` });
const calls = (...list) => sse({ tool_calls: list.map(([name, args], index) => ({ index, id: `c${callId += 1}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }, 'tool_calls');
const says = (content) => sse({ content }, 'stop');

const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
const problems = [];
let step = 'start';
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, colorScheme: 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (err) => problems.push(`${step}: ${err.message}`));
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.push(`${step}: ${message.text()}`); });
  await page.addInitScript(() => {
    if (window !== window.top || localStorage.getItem('document-ui-test')) return;
    localStorage.setItem('document-ui-test', '1');
    localStorage.setItem('appblips-tour-v2', 'dismissed');
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: false, onboardingComplete: true }));
    localStorage.setItem('orion-splash-screen', 'false'); // no title screen
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
  });
  const sent = [];
  let turns = [];
  await page.route(/^https:\/\/umami\./, (route) => route.fulfill(json({})));
  await page.route('**/api/moderation', (route) => route.fulfill(json({ allowed: true })));
  await page.route('**/api/chat', (route) => {
    const body = route.request().postDataJSON();
    // The policy check is the one request without tools or streaming.
    if (!body.stream) return route.fulfill(json({ choices: [{ message: { content: 'allow' }, finish_reason: 'stop' }] }));
    sent.push(body);
    const turn = turns.shift() || says('Nothing left to say.');
    return route.fulfill(typeof turn === 'function' ? turn(body) : turn);
  });

  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
  const count = (locator, n) => expect(locator).toHaveCount(n, { timeout: 5000 });
  const phase = (name) => { step = name; console.log(`- ${name}`); };
  const paper = (number) => page.locator(`.doc-page[data-page="${number}"]`);
  const drawn = (number) => paper(number).locator('canvas[data-ready="true"]').waitFor();
  const zoomNow = async () => (await paper(1).boundingBox()).width / 400;
  // A point of page 1, given in PDF points from its top left corner.
  const at = async (x, y, number = 1) => { const box = await paper(number).boundingBox(); const zoom = await zoomNow(); return [box.x + x * zoom, box.y + y * zoom]; };
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await page.mouse.move(...to); await page.mouse.up(); };
  const saveExport = async (choose = async () => {}) => {
    await page.getByRole('button', { name: 'Export', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await choose(dialog);
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 40_000 }), dialog.getByRole('button', { name: 'Export', exact: true }).click()]);
    return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) };
  };
  const textOf = (bytes, password = '') => {
    const { pages } = engine.open('check', bytes, password);
    return pages.map((_, i) => toParagraphs(engine.read('check', i).chars).map((p) => p.text).join(' | '));
  };

  const runs = (part) => !process.env.PART || process.env.PART === part;
  await page.goto(url);
  if (runs('editor')) {
    phase('open a PDF from the home page');
    await page.getByRole('button', { name: 'Document studio', exact: true }).click();
    await shot('home');
    await page.locator('input[type="file"][accept*="pdf"]').setInputFiles(pdf);
    await drawn(1);
    await page.locator('.doc-text-area').first().waitFor();
    assert.equal(await page.getByLabel('Document name').inputValue(), 'Invoice terms');
    await count(page.locator('.doc-thumb'), 3);

    phase('change text');
    await page.mouse.dblclick(...await at(100, 128));
    const editor = page.getByLabel('Edit text');
    assert.equal(await editor.inputValue(), 'Keep this line exactly as it is.');
    await editor.fill('This line was retyped.');
    await shot('editing');
    await page.mouse.click(...await at(300, 480));
    await page.locator('[data-op-type="text"]').waitFor();
    await page.keyboard.press('Control+z');
    await count(page.locator('[data-op-type="text"]'), 0);
    await page.keyboard.press('Control+y');
    await page.locator('[data-op-type="text"]').waitFor();

    phase('add, move and restyle text');
    await page.keyboard.press('t');
    await page.mouse.click(...await at(220, 30));
    await page.getByLabel('Edit text').fill('Added note');
    await page.mouse.click(...await at(300, 480));
    const note = page.locator('[data-op-type="text"]').last();
    const before = await note.boundingBox();
    await drag(await at(230, 38), await at(260, 58));
    await expect.poll(async () => { const now = await note.boundingBox(); return now.x - before.x > 20 && now.y - before.y > 10; }, { message: 'moved', timeout: 5000 }).toBe(true);
    await page.getByLabel('Bold').click();
    await shot('selected');

    phase('redact');
    await page.getByRole('button', { name: 'Redact', exact: true }).first().click();
    await drag(await at(140, 82), await at(190, 94));
    await count(page.locator('[data-op-type="redact"]'), 1);
    await page.keyboard.press('Escape');

    phase('fill in a field and add one');
    await page.getByLabel('client.name').fill('Grace Hopper');
    await page.getByRole('button', { name: 'Form fields' }).click();
    await page.getByRole('menuitem', { name: 'Text box' }).click();
    await drag(await at(230, 330), await at(360, 350));
    await page.locator('[data-op-type="field"]').waitFor();
    await page.locator('.doc-prop input[type="text"]').first().fill('Email');

    phase('reorder pages');
    await page.getByRole('button', { name: 'Page 3', exact: true }).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await shot('pages');

    phase('sign');
    await page.getByRole('button', { name: 'Page 1', exact: true }).click();
    await page.getByRole('button', { name: 'Sign', exact: true }).click();
    await page.getByRole('tab', { name: 'Type' }).click();
    await page.getByRole('textbox', { name: 'Your name' }).fill('G. Hopper');
    await page.getByRole('button', { name: 'Place signature' }).click();
    await page.locator('[data-op-type="image"] image').waitFor();
    await drag(await page.locator('[data-op-type="image"]').boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2]), await at(300, 430));

    phase('AI suggestions');
    await page.getByRole('tab', { name: /^AI/ }).click();
    turns = [
      calls(['read_pages', { pages: [1] }]),
      calls(['replace_text', { page: 1, id: 't1', replace: 'Contract terms' }], ['delete_text', { page: 1, id: 't4' }]),
      says('I suggested **two** changes.'),
    ];
    await page.getByLabel('Message the AI').fill('Rename the title and drop the nested text');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('2 suggested changes').waitFor();
    await page.getByText('I suggested two changes.').waitFor();
    const read = JSON.parse(sent[1].messages.at(-1).content);
    assert.ok(read.pages[0].texts.some((t) => t.text === 'This line was retyped.'), 'the AI sees the document as edited');
    assert.equal(read.pages[0].fields[0].value, 'Grace Hopper');
    await shot('proposals');
    await page.getByRole('button', { name: 'Accept: Change text' }).click();
    await page.getByRole('button', { name: 'Reject: Delete text' }).click();
    await count(page.locator('.doc-proposals'), 0);

    phase('find');
    await page.keyboard.press('Control+f');
    await page.getByLabel('Find in document').fill('retyped');
    await page.getByText('1 of 1').waitFor();
    await page.keyboard.press('Escape');

    phase('reload');
    await page.waitForTimeout(1200); // autosave
    await page.reload();
    await drawn(1);
    await page.locator('[data-op-type="image"] image').waitFor();
    assert.equal(await page.getByLabel('client.name').inputValue(), 'Grace Hopper');
    await count(page.locator('.doc-ai-message'), 2);

    phase('export a PDF');
    const out = await saveExport();
    assert.equal(out.name, 'Invoice terms.pdf');
    if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/export.pdf`, out.bytes);
    const texts = textOf(out.bytes);
    assert.equal(texts.length, 3);
    assert.match(texts[0], /Contract terms/);
    assert.match(texts[0], /This line was retyped\./);
    assert.match(texts[0], /Added note/);
    assert.match(texts[0], /Nested ACCOUNT-9 tail/, 'a rejected suggestion changes nothing');
    assert.match(texts[1], /Turned page text/, 'reordered');
    for (const gone of ['555-0142', 'Keep this line', 'Invoice terms', 'SECRETTITLE']) assert.ok(!everythingIn(out.bytes).replace(/\/Title[^\n]*/g, '').includes(gone), `${gone} is still in the file`);
    const fields = Object.fromEntries(engine.read('check', 0).fields.map((f) => [f.name, f.value]));
    assert.equal(fields['client.name'], 'Grace Hopper');
    assert.ok('Email' in fields);

    phase('export with a password, as Word and as pictures');
    const locked = await saveExport(async (dialog) => {
      await dialog.getByLabel('Protect with a password').check();
      await dialog.getByLabel('Password', { exact: true }).fill('sesame');
      await dialog.getByLabel('Password again').fill('sesame');
    });
    assert.throws(() => textOf(locked.bytes), { code: 'password' });
    assert.match(textOf(locked.bytes, 'sesame')[0], /Contract terms/);
    const word = await saveExport((dialog) => dialog.getByText('Word', { exact: true }).click());
    assert.match(word.name, /\.docx$/);
    const xml = strFromU8(unzipSync(word.bytes)['word/document.xml']);
    assert.match(xml, /Contract terms/);
    assert.doesNotMatch(xml, /555-0142/);
    const pictures = await saveExport((dialog) => dialog.getByText('PNG', { exact: true }).click());
    assert.deepEqual(Object.keys(unzipSync(pictures.bytes)), ['Invoice terms 1.png', 'Invoice terms 2.png', 'Invoice terms 3.png']);

    phase('open the protected file');
    await page.getByRole('button', { name: /^Exit|Home/ }).first().click();
    await page.getByRole('button', { name: 'Document studio', exact: true }).click();
    await page.locator('input[type="file"][accept*="pdf"]').setInputFiles({ ...pdf, name: 'locked.pdf', buffer: Buffer.from(locked.bytes) });
    await page.getByLabel('Password', { exact: true }).fill('wrong');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByText('not right').waitFor();
    await page.getByLabel('Password', { exact: true }).fill('sesame');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await drawn(1);

    await page.getByRole('button', { name: /^Exit|Home/ }).first().click();
  }

  if (runs('styler')) {
    phase('the AI writes a new document');
    await page.getByRole('button', { name: 'Document studio', exact: true }).click();
    turns = [
      calls(['write_pages', { title: 'Team handbook', accent: '#1d4ed8', blocks: [
        { type: 'heading', level: 1, text: 'Team handbook' }, { type: 'row', left: 'Version 1', right: 'May 2027' }, { type: 'paragraph', text: 'Welcome to the team. '.repeat(20) },
        { type: 'list', items: ['Be kind', 'Write things down'] }, { type: 'table', header: ['Day', 'Hours'], rows: [['Monday', '9–17'], ['Friday', '9–15']], column_align: ['left', 'right'] },
      ] }]),
      says('Your handbook is ready.'),
    ];
    await page.locator('#prompt').fill('Write a short team handbook');
    await page.keyboard.press('Enter');
    await page.getByText('Your handbook is ready.').waitFor();
    await drawn(1);
    assert.equal(await page.getByLabel('Document name').inputValue(), 'Team handbook');
    await count(page.locator('.doc-thumb'), 1);
    await shot('written');

    phase('the Styler: propose, look through, cancel, apply, undo');
    const structureOf = (body) => {
      const blocks = body.messages[1].content.split('\n').map((line) => JSON.parse(line)).flatMap(({ texts }) => texts.map(({ id, text }, i) => ({ type: i === 0 ? 'title' : /^Welcome/.test(text) ? 'paragraph' : 'small', ids: [id] })));
      return calls(['describe_structure', { blocks }]);
    };
    const directions = (names) => calls(['propose_directions', { directions: names.map((name, i) => ({ name, description: `Design ${name}.`, brief: `Design number ${i}.`, layout: ['stacked', 'stacked', 'side_left'][i], title_place: ['top', 'top', 'side'][i], side_parts: [] })) }]);
    // The three stylesheets are asked for at the same time.
    const sheet = (body) => calls(['write_stylesheet', { css: [
      ".page{font-family:'PT Serif';background:#fbf4ea}h1{font-family:'Playfair Display';color:#7a3b2e;text-align:center}",
      '.page{font-family:Lato}.masthead{background:linear-gradient(120deg,#0f5c5c,#123)}h1{font-family:Poppins;color:#fff;letter-spacing:-.02em}',
      '.page{font-family:Lato}.side{background:#1d4ed8;color:#fff;width:180px}',
    ][Number(body.messages[1].content.match(/Design number (\d)/)[1])] }]);
    const sheets = [sheet, sheet, sheet];
    const styler = page.getByRole('dialog', { name: 'Styler' });
    const openStyler = async () => { await page.getByRole('button', { name: 'Styler', exact: true }).first().click(); await styler.waitFor(); };
    const pageText = async () => textOf((await saveExport()).bytes).join(' ');
    const wordsOf = (text) => text.replace(/[•–|-]/g, ' ').split(/\s+/).filter(Boolean).sort();
    const wordsBefore = wordsOf(await pageText());
    const order = await page.locator('.hero-rail-item').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
    assert.equal(order.indexOf('Styler') + 1, order.indexOf('Extensions'), 'right above Extensions');
    sent.length = 0;
    await openStyler();
    await shot('styler-start');
    assert.equal(sent.length, 0, 'nothing is sent before it is asked for');
    turns = [structureOf, directions(['Ember', 'Harbor', 'Atlas']), ...sheets];
    await styler.getByLabel('Describe a look').fill('Warm');
    await styler.getByRole('button', { name: 'Propose styles' }).click();
    await styler.getByRole('radio', { name: /Atlas/ }).waitFor({ state: 'attached' });
    await count(styler.getByRole('radio'), 3);
    await expect(styler.getByRole('button', { name: 'Apply Ember' })).toBeEnabled();
    await styler.locator('.doc-styler-pages .doc-design-page h1').getByText('Team handbook').waitFor();
    await shot('styler-1');
    for (const [i, name] of ['Harbor', 'Atlas'].entries()) {
      await styler.getByText(name, { exact: true }).first().click();
      await styler.getByRole('region', { name: `The document in ${name}` }).locator('.doc-design-page h1').first().waitFor();
      await shot(`styler-${i + 2}`);
  }
  await styler.getByRole('button', { name: 'Original' }).click();
  await styler.getByRole('region', { name: 'The document now' }).locator('canvas[data-ready="true"]').first().waitFor();
  await shot('styler-original');
  turns = [directions(['Dune', 'Fern', 'Slate']), ...sheets];
  await styler.getByRole('button', { name: 'New ideas' }).click();
  await styler.getByRole('radio', { name: /Slate/ }).waitFor({ state: 'attached' });
  const asked = sent.map((body) => body.tools[0].function.name);
  assert.deepEqual([asked.length, asked.filter((name) => name === 'describe_structure').length], [9, 1], 'the document is read only once');
  assert.match(sent[5].messages[1].content, /Already shown.*Ember.*Harbor.*Atlas/);
  await expect(styler.getByRole('button', { name: 'Apply Dune' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await count(styler, 0);
  assert.deepEqual(wordsOf(await pageText()), wordsBefore, 'cancel changes nothing');

  await openStyler();
  turns = [structureOf, directions(['Ember', 'Harbor', 'Atlas']), ...sheets];
  await styler.getByRole('button', { name: 'Propose styles' }).click();
  await styler.getByText('Harbor', { exact: true }).first().click();
  await expect(styler.getByRole('button', { name: 'Apply Harbor' })).toBeEnabled();
  await styler.getByRole('button', { name: 'Apply Harbor' }).click();
  await count(styler, 0);
  await page.getByText('Harbor is applied.').waitFor();
  await drawn(1);
  await shot('styler-applied');
  assert.deepEqual(wordsOf(await pageText()), wordsBefore, 'the same words');
  const fontsIn = (bytes) => { const { pages } = engine.open('fonts', bytes); return new Set(pages.flatMap((_, i) => engine.read('fonts', i).chars.map((c) => c.font?.name).filter(Boolean))); };
  assert.ok([...fontsIn((await saveExport()).bytes)].some((font) => /Poppins/.test(font)));
  await page.getByRole('button', { name: 'Undo' }).click();
  await drawn(1);
  assert.ok(![...fontsIn((await saveExport()).bytes)].some((font) => /Poppins/.test(font)), 'one undo brings the old look back');
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.waitForTimeout(1200); // autosave
  await page.reload();
  await drawn(1);
  assert.ok([...fontsIn((await saveExport()).bytes)].some((font) => /Poppins/.test(font)), 'saved');

  phase('the Styler in dark, and on a phone');
  await openStyler();
  turns = [structureOf, directions(['Ember', 'Harbor', 'Atlas']), ...sheets];
  await styler.getByRole('button', { name: 'Propose styles' }).click();
  await expect(styler.getByRole('button', { name: 'Apply Ember' })).toBeEnabled();
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('styler-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await shot('styler-phone');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling');
  await page.keyboard.press('Escape');

  phase('phone');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling');
  await shot('phone');

  }

  assert.deepEqual(problems, []);
  console.log('Document studio: all passed.');
} catch (err) {
  console.error(`Failed at: ${step}\n${problems.join('\n')}`);
  if (process.env.SHOTS) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${process.env.SHOTS}/failure.png` }).catch(() => {});
  throw err;
} finally {
  await browser.close();
}
