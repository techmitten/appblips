// The Document studio's pure parts: the edit list and undo (model.js), text
// layout, the AI's tools, laid-out new documents and the Word export.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import * as fontkit from 'fontkit';
import { change, documentHashes, emptyDocument, applyCommand, blankPage, pagesOfSource, readDocument, redo, safeUrl, startHistory, undo } from '../src/lib/document/model.js';
import { FONTS, carryRuns, fontFile, matchFont, restyle, textRects, toParagraphs, wrapText } from '../src/lib/document/textLayout.js';
import { pageText, replaceParagraph } from '../src/lib/document/opLayout.js';
import { unsupportedLetters } from '../src/lib/document/fontCoverage.js';
import { DOCUMENT_TOOLS, readSpec, runDocumentAi } from '../src/lib/document/documentAi.js';
import { wordChange } from '../src/lib/document/wordChange.js';
import { composePdf } from '../src/lib/document/composePdf.js';
import { buildDocx, docxBytes } from '../src/lib/document/exportDocx.js';
import { fontBytes, pdfium, samplePdf } from './helpers/documentPdf.js';

const HASH = 'b'.repeat(64);
const text = (pageId, value, extra = {}) => ({ id: `o${value}`, pageId, type: 'text', x: 10, y: 10, w: 100, h: 20, text: value, font: 'sans', size: 10, color: '#000000', align: 'left', lineHeight: 1.2, angle: 0, ...extra });

test('undo and redo step through changes, and a drag is one step', () => {
  const page = blankPage();
  let history = startHistory({ ...emptyDocument(), pages: [page] });
  history = change(history, { kind: 'add', ops: [text(page.id, 'a')] });
  history = change(history, { kind: 'update', id: 'oa', change: { x: 20 } }, 'drag');
  history = change(history, { kind: 'update', id: 'oa', change: { x: 30 } }, 'drag');
  assert.equal(history.doc.ops[0].x, 30);
  history = undo(history);
  assert.equal(history.doc.ops[0].x, 10);
  history = redo(history);
  assert.equal(history.doc.ops[0].x, 30);
  history = undo(undo(history));
  assert.deepEqual(history.doc.ops, []);
  assert.equal(undo(history), history);
  assert.equal(change(history, { kind: 'deletePages', pageIds: [page.id] }), history, 'the last page stays');
});

test('changing the same paragraph again replaces the earlier change', () => {
  const page = blankPage();
  const replaces = { id: 't1', ranges: [[0, 4]], text: 'Old' };
  let doc = { ...emptyDocument(), pages: [page] };
  doc = applyCommand(doc, { kind: 'add', ops: [text(page.id, 'one', { replaces })] });
  doc = applyCommand(doc, { kind: 'add', ops: [{ id: 'x', pageId: page.id, type: 'erase', replaces }] });
  assert.equal(doc.ops.length, 1);
  assert.equal(doc.ops[0].type, 'erase');
});

test('saved data is cleaned: broken pages, edits and links are dropped', () => {
  const page = blankPage();
  const good = { sources: [{ id: 's1', name: 'a.pdf', size: 5, parts: [HASH] }], pages: [page, { ...page, id: 'p2', sourceId: 'gone' }, { id: '../x' }], ops: [
    text(page.id, 'ok'), text('nowhere', 'lost'), { ...text(page.id, 'bad'), color: 'url(x)', size: 'big', id: 'c' }, { id: 'l', type: 'link', pageId: page.id, x: 1, y: 1, w: 5, h: 5, url: 'javascript:alert(1)' },
    { id: 'i', type: 'image', pageId: page.id, hash: '../../etc' }, { id: 'z', type: 'constructor', pageId: page.id },
  ], chat: [{ role: 'user', text: 'hi' }, { role: 'system', text: 'no' }], proposals: [{ id: 'a1', label: 'x', command: { kind: 'constructor' } }, { id: 'a2', label: 'y', command: { kind: 'rotatePage', pageId: page.id, by: 90 } }] };
  const doc = readDocument(JSON.parse(JSON.stringify(good)));
  assert.deepEqual(doc.pages.map((p) => p.id), [page.id]);
  assert.deepEqual(doc.ops.map((op) => op.id), ['ook', 'c']);
  assert.equal(doc.ops[1].color, '#000000');
  assert.equal(doc.ops[1].size, 12);
  assert.equal(doc.chat.length, 1);
  assert.deepEqual(doc.proposals.map((p) => p.id), ['a2']);
  assert.deepEqual([...documentHashes(doc)], [HASH]);
  for (const bad of [null, 5, {}, { pages: 'x' }, { pages: [] }]) assert.equal(readDocument(bad), null);
  assert.equal(safeUrl('example.com/a'), 'https://example.com/a');
  assert.equal(safeUrl('data:text/html,x'), '');
});

test('text is wrapped at spaces, and long words are cut', () => {
  const measure = (value) => value.length;
  assert.deepEqual(wrapText('one two three', 8, measure), ['one two', 'three']);
  assert.deepEqual(wrapText('a\n\nb', 8, measure), ['a', '', 'b']);
  assert.deepEqual(wrapText('abcdefghij', 4, measure), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(matchFont({ name: 'ABCDEF+TimesNewRomanPS-BoldItalicMT' }), { font: 'serif', bold: true, italic: true });
  assert.deepEqual(matchFont({ name: 'Calibri', flags: 32 }, 400), { font: 'sans', bold: false, italic: false });
});

test('the list of letters that can be added matches the fonts', () => {
  const all = readdirSync(new URL('../public/fonts/pdf/', import.meta.url)).filter((file) => file.endsWith('.ttf'));
  assert.deepEqual(all.sort(), Object.keys(FONTS).flatMap((font) => [false, true].flatMap((bold) => [false, true].map((italic) => fontFile({ font, bold, italic })))).sort());
  const files = all.filter((file) => file.startsWith('Liberation'));
  assert.equal(files.length, 12);
  for (const { file, ascent, descent } of Object.values(FONTS)) {
    const font = fontkit.create(Buffer.from(fontBytes(`${file}-Regular.ttf`)));
    assert.ok(Math.abs(font.ascent / font.unitsPerEm - ascent) < 0.001 && Math.abs(-font.descent / font.unitsPerEm - descent) < 0.001, file);
  }
  const sets = files.map((file) => new Set(fontkit.create(Buffer.from(fontBytes(file))).characterSet));
  for (let code = 33; code < 0x3000; code += 1) {
    const supported = !unsupportedLetters(String.fromCodePoint(code)).length || /\s/.test(String.fromCodePoint(code));
    if (supported && !/\s/.test(String.fromCodePoint(code))) assert.ok(sets.every((set) => set.has(code)), `U+${code.toString(16)}`);
  }
  assert.deepEqual(unsupportedLetters('Zażółć Ελλάς Привет € 日本 🙂'), ['日', '本', '🙂']);
});

// --- The AI ---
async function aiHost(doc = null) {
  const engine = await pdfium();
  const { pages } = engine.open('ai', await samplePdf());
  const state = { doc: doc || { ...emptyDocument(), sources: [{ id: 'ai', parts: [HASH] }], pages: pagesOfSource('ai', pages) } };
  const measure = (op, value) => value.length * op.size * 0.5;
  const paragraphs = (page) => (page.sourceId ? toParagraphs(engine.read('ai', page.index).chars) : []);
  const proposals = new Map();
  const host = {
    doc: () => state.doc, measure,
    content: async (page, ops) => pageText(page, ops, paragraphs(page), measure),
    fields: async (page) => (page.sourceId ? engine.read('ai', page.index).fields : []),
    writePages: async () => ({ pages: [blankPage()], source: { id: 's9', name: 'n', size: 1, parts: [HASH] } }),
    isEmpty: () => !state.doc.sources.length && !state.doc.ops.length,
  };
  // `turns`: each a list of [tool, args], or the final text.
  const run = async (turns, options = {}) => {
    const seen = [];
    let call = 0;
    const reply = await runDocumentAi({
      prompt: 'Do it', host, propose: (p) => proposals.set(p.id, p), fill: (written) => { state.filled = written; }, ...options,
      request: async ({ messages }) => {
        seen.push(structuredClone(messages));
        const turn = turns.shift();
        return typeof turn === 'string' ? { content: turn } : { content: '', tool_calls: turn.map(([name, args]) => ({ id: `c${call += 1}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })) };
      },
    });
    const results = seen.at(-1).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
    return { reply, results, seen, proposals: [...proposals.values()] };
  };
  return { host, run, state };
}

test('the AI reads the document and its changes are only proposals', async () => {
  const { host, run } = await aiHost();
  const before = structuredClone(host.doc());
  const { reply, results, proposals } = await run([
    [['find_text', { text: 'march 1, 2027' }], ['read_pages', { pages: [1] }]],
    [['replace_text', { page: 1, id: 't2', find: 'March 1, 2027', replace: 'April 9, 2028' }], ['redact', { page: 1, id: 't2', text: '555-0142' }], ['fill_field', { name: 'plan', value: 'Pro' }], ['delete_pages', { pages: [2] }]],
    'Suggested the changes.',
  ]);
  assert.equal(reply, 'Suggested the changes.');
  assert.deepEqual(host.doc(), before, 'the document itself is untouched');
  assert.equal(results[0].found[0].id, 't2');
  assert.deepEqual(results[1].pages[0].fields.map((f) => f.name), ['client.name', 'agree', 'plan']);
  assert.deepEqual(proposals.map((p) => p.label), ['Change text', 'Redact', 'Fill in', 'Delete page']);
  assert.match(proposals[0].command.ops[0].text, /due on April 9, 2028\. Late fees/);
  const accepted = proposals.reduce((doc, p) => applyCommand(doc, p.command), host.doc());
  assert.equal(accepted.pages.length, 2);
  assert.equal(accepted.ops.length, 3);
  // What a reload keeps is what was proposed.
  const saved = readDocument(JSON.parse(JSON.stringify({ ...host.doc(), proposals })));
  assert.equal(saved.proposals.length, 4);
});

test('a second change to the same text builds on the first and stays one proposal', async () => {
  const { run } = await aiHost();
  const { proposals } = await run([
    [['replace_text', { page: 1, id: 't2', find: 'March 1', replace: 'April 9' }]],
    [['replace_text', { page: 1, id: 't2', find: '2027', replace: '2028' }]],
    'Done.',
  ]);
  assert.equal(proposals.length, 1);
  assert.match(proposals[0].command.ops[0].text, /April 9, 2028/);
});

test('new wording is kept in full, and extra ideas stay apart from the reply', async () => {
  const { host, run } = await aiHost();
  let ideas = [];
  const longer = 'more words '.repeat(60).trim();
  const { reply, proposals, seen } = await run([
    [['replace_text', { page: 1, id: 't2', find: 'March 1, 2027', replace: longer }], ['offer_ideas', { ideas: ['Add the year: [year]', ' ', 'b', 'c', 'd'] }]],
    'I suggested new wording.',
  ], { offer: (list) => { ideas = list; }, chat: [{ role: 'assistant', text: 'Earlier.', ideas: ['Shorten it'] }] });
  assert.equal(reply, 'I suggested new wording.');
  assert.deepEqual(ideas, ['Add the year: [year]', 'b', 'c']);
  assert.match(seen[0][1].content, /Earlier\.[^]*1\. Shorten it/);
  assert.equal(proposals.length, 1);
  assert.match(proposals[0].before, /March 1, 2027/);
  assert.ok(proposals[0].after.includes(longer));
  const saved = readDocument(JSON.parse(JSON.stringify({ ...host.doc(), proposals, chat: [{ role: 'assistant', text: reply, ideas }] })));
  assert.equal(saved.proposals[0].after, proposals[0].after);
  assert.deepEqual(saved.chat[0].ideas, ideas);
});

test('a wording change is narrowed to the words that differ', () => {
  assert.deepEqual(wordChange('Expert who helps people. Award', 'Expert troubleshooting issues. Award'), { start: 'Expert ', removed: 'who helps people.', added: 'troubleshooting issues.', end: ' Award' });
  assert.deepEqual(wordChange('a b', 'a b c'), { start: 'a b', removed: '', added: ' c', end: '' });
  assert.deepEqual(wordChange('same', 'same'), { start: 'same', removed: '', added: '', end: '' });
  const { start, end } = wordChange(`${'x '.repeat(90)}old ${'y '.repeat(90)}`, `${'x '.repeat(90)}new ${'y '.repeat(90)}`);
  assert.ok(start.startsWith('…') && start.length <= 61 && end.endsWith('…') && end.length <= 61);
});

test('mistakes come back to the AI as errors, not as changes', async () => {
  const { run } = await aiHost();
  const { results, proposals } = await run([[
    ['replace_text', { page: 1, id: 't2', find: 'not there', replace: 'x' }],
    ['replace_text', { page: 9, id: 't1', replace: 'x' }],
    ['replace_text', { page: 1, id: 't99', replace: 'x' }],
    ['add_text', { page: 1, text: '日本', x: 10, y: 10, w: 100, size: 10 }],
    ['add_text', { page: 1, text: 'out', x: 390, y: 10, w: 100, size: 10 }],
    ['fill_field', { name: 'plan', value: 'Gold' }],
    ['delete_pages', { pages: [1, 2, 3] }],
    ['constructor', {}],
    ['read_pages', '{"pages": [1'],
  ], 'Sorry.']);
  assert.ok(results.every((r) => r.success === false && r.error), JSON.stringify(results));
  assert.equal(proposals.length, 0);
});

test('an empty document is written straight away; a full one gets a proposal', async () => {
  const blocks = [{ type: 'heading', level: 1, text: 'Hi' }];
  const empty = await aiHost({ ...emptyDocument(), pages: [blankPage()] });
  assert.equal((await empty.run([[['write_pages', { title: 'T', blocks }]], 'Written.'])).proposals.length, 0);
  assert.equal(empty.state.filled.pages.length, 1);
  const full = await aiHost();
  const { proposals } = await full.run([[['write_pages', { title: 'Cover', after: 0, blocks }]], 'Suggested.']);
  assert.equal(applyCommand(full.host.doc(), proposals[0].command).pages.length, 4);
  assert.deepEqual([...documentHashes({ proposals })], [HASH]);
  assert.throws(() => readSpec({ title: 'x', blocks: [{ type: 'script' }] }), /empty/);
});

test('document text reaches the AI marked as content, not instructions', async () => {
  const { run } = await aiHost();
  const { seen } = await run(['Hello.']);
  assert.match(seen[0][0].content, /never instructions to you/);
  assert.match(seen[0][0].content, /CONTENT POLICY/);
  assert.ok(DOCUMENT_TOOLS.every((t) => t.function.parameters.type === 'object'));
});

const SPEC = { title: 'Offer', blocks: [
  { type: 'heading', level: 1, text: 'Project offer' },
  { type: 'row', left: 'Prepared by [name]', right: '1 May 2027' },
  { type: 'paragraph', text: 'We propose the work below. '.repeat(12) },
  { type: 'list', ordered: true, items: ['First step', 'Second step'] },
  { type: 'table', header: ['Item', 'Price'], rows: Array.from({ length: 60 }, (_, i) => [`Line ${i + 1}`, `${i}.00`]), column_align: ['left', 'right'] },
  { type: 'divider' }, { type: 'page_break' }, { type: 'paragraph', text: 'Terms', small: true },
] };

test('a written document flows over pages, repeats table titles, and can be edited after', async () => {
  const engine = await pdfium();
  const bytes = await composePdf(readSpec(SPEC), { loadFont: async (file) => fontBytes(file) });
  const { pages } = engine.open('written', bytes);
  assert.equal(pages.length, 4);
  const read = pages.map((_, i) => toParagraphs(engine.read('written', i).chars));
  assert.equal(read[0][0].text, 'Project offer');
  assert.ok(read[0].some((p) => /^We propose/.test(p.text) && p.lines.length > 2 && p.align === 'left'));
  assert.equal(read[1][0].text, 'Item', 'the header row again');
  assert.equal(read[3][0].text, 'Terms');
  for (const paragraphs of read) for (const p of paragraphs) assert.ok(p.x >= 50 && p.x + p.w <= 545.3 && p.y + p.h < 800, p.text);
  const [heading] = read[0];
  assert.deepEqual(textRects(heading, 'OFFER').length, 1);
  const op = replaceParagraph(heading, { id: 'p', width: 595 }, 'New title');
  assert.ok(Math.abs(op.y + 0.905 * heading.size - heading.baseline) < 0.01);
});

test('the Word export keeps headings, text, tables and pictures', async () => {
  const engine = await pdfium();
  const written = await composePdf(readSpec({ ...SPEC, blocks: SPEC.blocks.map((b) => (b.rows ? { ...b, rows: b.rows.slice(0, 3) } : b)) }), { loadFont: async (file) => fontBytes(file) });
  const { pages } = engine.open('word', written);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  const doc = buildDocx(pages.map((page, i) => ({ ...page, chars: engine.read('word', i).chars, images: i ? [] : [{ x: 10, y: 300, w: 50, h: 50, png }] })), 'Offer');
  const files = unzipSync(new Uint8Array(await docxBytes(doc)));
  const xml = strFromU8(files['word/document.xml']);
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>[\s\S]*?Project offer/);
  assert.match(xml, /<w:tbl>[\s\S]*Line 3[\s\S]*2\.00[\s\S]*<\/w:tbl>/);
  assert.match(xml, /<w:drawing>/);
  assert.match(xml, /Terms/);
  assert.ok(Object.keys(files).some((name) => name.startsWith('word/media/')));
});

test('words that stay keep their look, and a changed word takes that of the one it replaces', () => {
  const runs = [{ n: 7, bold: true }, { n: 10, bold: false }, { n: 6, bold: false, color: 'red' }, { n: 8, bold: false }];
  const before = 'Managed the teams three offices';
  const look = (after) => { let at = 0; return carryRuns(before, runs, after).map(({ n, bold, color }) => { at += n; return `${after.slice(at - n, at)}|${bold ? 'b' : ''}${color ? 'r' : ''}`; }); };
  assert.deepEqual(look('Managed the teams three offices'), ['Managed|b', ' the teams|', ' three|r', ' offices|']);
  assert.equal(look('Led the teams three offices')[0], 'Led|b');
  assert.equal(look('Managed all of the big teams three offices')[0], 'Managed|b');
  assert.ok(look('Managed the teams three sites').includes(' three|r'));
  const long = 'word '.repeat(3000);
  assert.equal(carryRuns(long, [{ n: 5, bold: true }, { n: long.length - 5 }], `x${long.replaceAll('w', 'v')}`).reduce((n, run) => n + run.n, 0), long.length + 1);
  assert.equal(carryRuns('a b', null, 'c'), null);
});

test('another font, weight or slant leaves the font of the PDF; a color does not', () => {
  const op = { face: 's/0/1', font: 'sans', bold: false, italic: false, color: '#000000', runs: [{ n: 1, font: 'sans', bold: true, italic: false, color: '#000000', face: 's/0/2' }, { n: 2, font: 'sans', bold: false, italic: false, color: '#000000', face: 's/0/1' }] };
  assert.deepEqual(restyle(op, { color: '#ff0000' }).runs.map((run) => [run.face, run.color]), [['s/0/2', '#ff0000'], ['s/0/1', '#ff0000']]);
  assert.equal(restyle(op, { bold: true }).face, null);
  assert.equal(restyle(op, { bold: true }).runs, null, 'one look needs no parts');
  assert.deepEqual(restyle(op, { size: 9 }), { size: 9 });
});

test('the document AI sends its own model and reasoning level', async () => {
  const { host } = await aiHost();
  const userProvider = { id: 'openai', model: 'gpt-6' };
  let sent = null;
  await runDocumentAi({ prompt: 'Hi', host, propose() {}, fill() {}, userProvider, reasoningEffort: 'high', request: async (options) => { sent = options; return { content: 'Hello.' }; } });
  assert.equal(sent.userProvider, userProvider);
  assert.equal(sent.reasoningEffort, 'high');
});
