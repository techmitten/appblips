// The Document studio's finished PDFs (src/lib/document/buildPdf.js), built
// with the real PDF engine and read back: edits land where they should, and
// what was removed or redacted is really gone from the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '@cantoo/pdf-lib';
import { buildPdf } from '../src/lib/document/buildPdf.js';
import { applyCommand, blankPage, emptyDocument, pagesOfSource } from '../src/lib/document/model.js';
import { replaceParagraph } from '../src/lib/document/opLayout.js';
import { createPdfFonts } from '../src/lib/document/pdfFonts.js';
import { textRects, toParagraphs } from '../src/lib/document/textLayout.js';
import { RED_PNG, everythingIn, fontBytes, ownFontsPdf, pdfium, samplePdf } from './helpers/documentPdf.js';

const HASH = 'a'.repeat(64);

async function setup() {
  const engine = await pdfium();
  const bytes = await samplePdf();
  const { pages } = engine.open('src', bytes);
  const doc = { ...emptyDocument(), sources: [{ id: 'src', name: 'sample.pdf', size: bytes.length, parts: [HASH] }], pages: pagesOfSource('src', pages) };
  const paragraphs = pages.map((_, i) => toParagraphs(engine.read('src', i).chars));
  const find = (page, text) => paragraphs[page].find((p) => p.text.includes(text));
  const build = (next, options = {}) => buildPdf(next, { engine, sources: { src: { bytes } }, images: { [HASH]: RED_PNG }, loadFont: async (file) => fontBytes(file), ...options });
  const read = (out, password = '') => {
    const info = engine.open('out', out, password);
    return info.pages.map((page, i) => ({ ...page, ...engine.read('out', i), texts: toParagraphs(engine.read('out', i).chars).map((p) => p.text) }));
  };
  const render = (out, index, scale = 1) => { engine.open('out', out); return engine.render('out', index, { scale, forms: true }); };
  return { engine, bytes, doc, find, build, read, render };
}
const add = (doc, ...ops) => applyCommand(doc, { kind: 'add', ops: ops.map((op, i) => ({ id: `op${i}${op.type}`, pageId: doc.pages[0].id, ...op })) });
const replace = (p, text) => ({ type: 'text', x: p.x, y: p.baseline - 0.891 * p.size, w: p.w, h: p.h, text, size: p.size, lineHeight: p.lineHeight, align: 'left', angle: 0, ...p.style, replaces: { id: p.id, ranges: p.ranges, text: p.text } });
const pixel = ({ width, data }, x, y) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];

test('replacing a paragraph removes the old words and leaves its neighbours alone', async () => {
  const { doc, find, build, read } = await setup();
  const out = await build(add(doc, replace(find(0, 'Payment'), 'Payment is due on April 9, 2028. Ünïcode Привет')));
  const [page] = read(out);
  const text = page.texts.join(' | ');
  assert.match(text, /April 9, 2028/);
  assert.match(text, /Привет/);
  assert.match(text, /Invoice terms/);
  assert.match(text, /Keep this line exactly as it is\./);
  assert.doesNotMatch(text, /March|555-0142/);
  assert.doesNotMatch(everythingIn(out), /March 1|555-0142/);
});

test('a redaction removes the words, copies of them and the title, not just their look', async () => {
  const { doc, find, build, read, render } = await setup();
  const rects = [...textRects(find(0, 'Payment'), '555-0142').flat(), ...textRects(find(0, 'Nested'), 'ACCOUNT-9').flat()];
  const out = await build(add(doc, { type: 'redact', rects }));
  const text = read(out)[0].texts.join(' ');
  assert.match(text, /call/);
  assert.match(text, /Nested/);
  for (const gone of ['555-0142', 'ACCOUNT-9', 'SECRETTITLE']) assert.ok(!everythingIn(out).includes(gone), gone);
  assert.deepEqual(pixel(render(out, 0), Math.round(rects[0].x + rects[0].w / 2), Math.round(rects[0].y + 5)), [0, 0, 0]);
});

test('redacting part of a picture turns the page into one, with the area black', async () => {
  const { doc, build, read, render } = await setup();
  const out = await build(add(doc, { type: 'redact', rects: [{ x: 260, y: 230, w: 30, h: 30 }] }));
  assert.deepEqual(read(out)[0].texts, []);
  const image = render(out, 0);
  assert.deepEqual(pixel(image, 275, 245), [0, 0, 0]);
  const [r, g] = pixel(image, 320, 290);
  assert.ok(r > 200 && g < 80, 'the rest of the picture stays');
});

test('table lines and underlines do not turn a redacted page into a picture; a barcode does', async () => {
  const engine = await pdfium();
  const picturesOf = async (draw) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([300, 200]);
    page.drawText('CELL-SECRET and more', { x: 50, y: 100, size: 12 });
    draw(page);
    return engine.apply(await pdf.save(), '', { 0: { redact: [{ x: 45, y: 85, w: 90, h: 20 }] } }).pictures;
  };
  const line = (x1, y1, x2, y2) => (page) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 1 });
  assert.deepEqual(await picturesOf((page) => { line(20, 97, 280, 97)(page); line(60, 20, 60, 180)(page); line(50, 98, 120, 98)(page); page.drawRectangle({ x: 20, y: 60, width: 260, height: 90, borderWidth: 1, opacity: 0.1 }); }), {});
  // Bars fully under the box are deleted; ones that stick out can't be cut.
  assert.deepEqual(await picturesOf((page) => { for (let x = 60; x < 90; x += 3) line(x, 98, x, 110)(page); }), {});
  assert.ok((await picturesOf((page) => { for (let x = 60; x < 90; x += 3) line(x, 98, x, 140)(page); }))['0'], 'a picture');
});

test('a redaction also takes out what was added under it, on a turned page too', async () => {
  const { doc, build, read } = await setup();
  const text = { type: 'text', x: 20, y: 20, w: 200, h: 20, text: 'ADDEDSECRET', font: 'sans', size: 12, color: '#000000', align: 'left', lineHeight: 1.2, angle: 0, pageId: doc.pages[2].id };
  const next = applyCommand(add(doc, text, { type: 'redact', pageId: doc.pages[2].id, rects: [{ x: 15, y: 15, w: 120, h: 25 }] }), { kind: 'rotatePage', pageId: doc.pages[2].id, by: 90 });
  const out = await build(next);
  assert.ok(!everythingIn(out).includes('ADDEDSECRET'));
  const page = read(out)[2];
  assert.equal(page.baseRotation, 180);
  assert.match(page.texts.join(' '), /Turned page text/);
});

test('a redacted form field is removed with its value', async () => {
  const { doc, build, read } = await setup();
  const filled = add(doc, { type: 'fill', sourceId: 'src', name: 'client.name', value: 'HIDDENVALUE' }, { type: 'redact', rects: [{ x: 45, y: 332, w: 20, h: 10 }] });
  const out = await build(filled);
  assert.deepEqual(read(out)[0].fields.map((f) => f.name), ['agree', 'plan']);
  assert.ok(!everythingIn(out).includes('HIDDENVALUE'));
});

test('deleted pages leave nothing behind, and the others keep their order and turn', async () => {
  const { doc, build, read } = await setup();
  let next = applyCommand(doc, { kind: 'deletePages', pageIds: [doc.pages[1].id] });
  next = applyCommand(next, { kind: 'movePage', pageId: doc.pages[2].id, to: 0 });
  next = applyCommand(next, { kind: 'rotatePage', pageId: doc.pages[0].id, by: 90 });
  const out = await build(next);
  const pages = read(out);
  assert.equal(pages.length, 2);
  assert.match(pages[0].texts.join(' '), /Turned page text/);
  assert.equal(pages[0].baseRotation, 90);
  assert.equal(pages[1].baseRotation, 90);
  assert.ok(!everythingIn(out).includes('PRIVATEWORD'));
});

test('fields are filled and new ones added', async () => {
  const { doc, build, read } = await setup();
  const out = await build(add(
    doc,
    { type: 'fill', sourceId: 'src', name: 'client.name', value: 'Grace Hopper' },
    { type: 'fill', sourceId: 'src', name: 'agree', value: true },
    { type: 'fill', sourceId: 'src', name: 'plan', value: 'Pro' },
    { type: 'field', kind: 'text', name: 'Email', value: 'a@b.c', x: 200, y: 330, w: 120, h: 20, options: [] },
    { type: 'field', kind: 'dropdown', name: 'Size', value: 'L', x: 200, y: 360, w: 120, h: 20, options: ['S', 'L'] },
    { type: 'field', kind: 'checkbox', name: 'Email', value: true, x: 200, y: 390, w: 14, h: 14, options: [] },
  ));
  const fields = Object.fromEntries(read(out)[0].fields.map((f) => [f.name, f.value]));
  assert.deepEqual(fields, { 'client.name': 'Grace Hopper', agree: true, plan: 'Pro', Email: 'a@b.c', Size: 'L', 'Email 2': true });
});

test('added content is drawn where it was placed, also on a turned page', async () => {
  const { doc, build, render, read } = await setup();
  const box = { type: 'shape', shape: 'rect', x: 20, y: 30, w: 40, h: 20, fill: '#00ff00', stroke: null, strokeWidth: 0, opacity: 1, angle: 0 };
  const next = add(doc, { ...box, pageId: doc.pages[2].id }, { ...box, id: 'b', angle: 90 }, { type: 'image', hash: HASH, mime: 'image/png', x: 300, y: 20, w: 50, h: 40, opacity: 1, angle: 0 }, { type: 'link', x: 10, y: 10, w: 50, h: 20, url: 'https://example.com/a b' });
  const out = await build(next);
  const turned = render(out, 2);
  assert.equal(turned.width, 500);
  assert.deepEqual(pixel(turned, 40, 40), [0, 255, 0]);
  assert.deepEqual(pixel(turned, 40, 60), [255, 255, 255]);
  const first = render(out, 0);
  assert.deepEqual(pixel(first, 40, 57), [0, 255, 0], 'turned around its middle');
  assert.deepEqual(pixel(first, 24, 40), [255, 255, 255]);
  assert.deepEqual(pixel(first, 320, 40).map((c) => c > 128), [true, false, false]);
  assert.match(everythingIn(out), /example\.com\/a%20b/);
  assert.match(read(out)[2].texts.join(''), /Turned page text/);
});

test('a duplicated page keeps its own edits, and blank and merged pages work', async () => {
  const { engine, bytes, doc, find, build, read } = await setup();
  let next = applyCommand(doc, { kind: 'duplicatePage', pageId: doc.pages[0].id });
  next = applyCommand(next, { kind: 'add', ops: [{ ...replace(find(0, 'Keep'), 'Changed copy'), id: 'c1', pageId: next.pages[1].id }] });
  next = applyCommand(next, { kind: 'insertPages', at: 0, pages: [blankPage()] });
  const { pages } = engine.open('src2', bytes);
  next = applyCommand(next, { kind: 'insertPages', pages: [pagesOfSource('src2', pages)[1]], source: { id: 'src2' } });
  const out = await build(next, { sources: { src: { bytes }, src2: { bytes } } });
  const texts = read(out).map((page) => page.texts.join(' '));
  assert.equal(texts.length, 6);
  assert.equal(texts[0], '');
  assert.match(texts[1], /Keep this line/);
  assert.match(texts[2], /Changed copy/);
  assert.doesNotMatch(texts[2], /Keep this line/);
  assert.match(texts[5], /PRIVATEWORD/);
});

test('a password is needed to open a protected export, and to open it again here', async () => {
  const { engine, doc, build, read } = await setup();
  const out = await build(doc, { password: 'opensesame' });
  assert.throws(() => engine.open('locked', out), { code: 'password' });
  assert.throws(() => engine.open('locked', out, 'nope'), /not right/);
  await assert.rejects(PDFDocument.load(out));
  assert.match(read(out, 'opensesame')[0].texts.join(' '), /Invoice terms/);
  assert.ok(!everythingIn(out).includes('Invoice terms'));
});

test('letters the fonts do not have stop the export with a clear message', async () => {
  const { doc, build } = await setup();
  const text = { type: 'text', x: 10, y: 10, w: 100, h: 20, text: '漢字', font: 'sans', size: 12, color: '#000000', align: 'left', lineHeight: 1.2, angle: 0 };
  await assert.rejects(build(add(doc, text)), /漢 字/);
});

test('changed text keeps the fonts of the PDF, also those split into drawn letters', async () => {
  const engine = await pdfium();
  const source = await ownFontsPdf();
  const { pages } = engine.open('own', source);
  const fonts = createPdfFonts(engine);
  const { chars } = await fonts.describe('own', 0, engine.read('own', 0));
  const [mixed, drawn] = toParagraphs(chars, 'own/0');
  assert.equal(mixed.text, 'Remote phone help and notes');
  assert.deepEqual(mixed.runs.map((run) => [run.n, run.bold, run.color]), [[7, false, '#000000'], [5, true, '#ff0000'], [15, false, '#000000']]);
  assert.equal(drawn.text, 'ab c');
  assert.equal(drawn.style.bold, true, 'the weight of a drawn font is read from the file');
  assert.equal(drawn.runs, undefined, 'its two pieces count as one font');

  const loadFace = (face) => { const [id, page, n] = face.split('/'); return fonts.face(id, Number(page), Number(n)); };
  assert.deepEqual((await loadFace(drawn.style.face)).letters.sort((a, b) => a - b), [32, 97, 98, 99]);

  const doc = { ...emptyDocument(), sources: [{ id: 'own' }], pages: pagesOfSource('own', pages) };
  doc.ops = [
    { id: 'o1', ...replaceParagraph(mixed, doc.pages[0], 'Remote phones help and more notes') },
    // `z` is not in the PDF's font, so the bundled one writes it.
    { id: 'o2', ...replaceParagraph(drawn, doc.pages[0], 'cab z') },
  ];
  const bytes = await buildPdf(doc, { engine, sources: { own: { bytes: source } }, images: {}, loadFont: async (file) => fontBytes(file), loadFace });
  engine.open('out', bytes);
  const out = engine.read('out', 0).chars.filter((char) => char.font);
  const fontOf = (text) => { const at = out.map((char) => char.c).join('').indexOf(text); return out.slice(at, at + text.length).map((char) => char.font.name.replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '')); };
  assert.ok(fontOf('phones').every((name) => /LiberationMono-Bold/.test(name)), fontOf('phones').join());
  assert.ok(fontOf('more').every((name) => /LiberationMono(?!-Bold)/.test(name)), fontOf('more').join());
  assert.ok(fontOf('cab').every((name) => /Boxy/.test(name)), fontOf('cab').join());
  assert.match(fontOf('z')[0], /LiberationSans-Bold/);
  // As wide as in the original: 500 + 600 + 800 thousandths of 20 points.
  const at = (c) => out.find((char) => char.c === c && /Boxy/.test(char.font.name));
  assert.ok(Math.abs(at('b').origin[0] - at('c').origin[0] - 22) < 0.1);
});
