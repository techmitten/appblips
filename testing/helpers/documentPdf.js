// Shared by the Document studio's tests: PDFium in Node and a small PDF with
// the content the tests look for.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { init } from '@embedpdf/pdfium';
import { PDFDocument, PDFName, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import * as fontkit from 'fontkit';
import { createPdfium } from '../../src/lib/document/pdfiumCore.js';

let engine = null;
export async function pdfium() {
  if (!engine) {
    const lib = await init({ wasmBinary: readFileSync(new URL('../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url)) });
    lib.PDFiumExt_Init();
    engine = createPdfium(lib);
  }
  return engine;
}

export const fontBytes = (file) => new Uint8Array(readFileSync(new URL(`../../public/fonts/pdf/${file}`, import.meta.url)));

export const RED_PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64'));

// Page 1: a paragraph with tight lines, punctuation and a phone number, a
// nested form object, a picture and form fields. Page 2: private text.
// Page 3: turned a quarter turn.
export async function samplePdf() {
  const inner = await PDFDocument.create();
  inner.addPage([300, 60]).drawText('Nested ACCOUNT-9 tail', { x: 5, y: 20, size: 14, font: await inner.embedFont(StandardFonts.Helvetica) });
  const doc = await PDFDocument.create();
  doc.setTitle('Sample SECRETTITLE');
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const page = doc.addPage([400, 500]);
  page.drawText('Invoice terms', { x: 40, y: 450, size: 20, font: await doc.embedFont(StandardFonts.HelveticaBold), color: rgb(0.8, 0, 0) });
  page.drawText('Payment is due on March 1, 2027. Late fees', { x: 40, y: 420, size: 12, font });
  page.drawText('apply; "gyp_j" call 555-0142 (don\'t wait).', { x: 40, y: 409, size: 12, font });
  page.drawText('Keep this line exactly as it is.', { x: 40, y: 370, size: 12, font });
  const [form] = await doc.embedPdf(await inner.save());
  page.drawPage(form, { x: 40, y: 290 });
  page.drawImage(await doc.embedPng(RED_PNG), { x: 250, y: 200, width: 100, height: 80 });
  const fields = doc.getForm();
  const name = fields.createTextField('client.name');
  name.setText('Ada');
  name.addToPage(page, { x: 40, y: 150, width: 150, height: 20 });
  fields.createCheckBox('agree').addToPage(page, { x: 40, y: 120, width: 14, height: 14 });
  const plan = fields.createDropdown('plan');
  plan.setOptions(['Basic', 'Pro']);
  plan.addToPage(page, { x: 40, y: 80, width: 100, height: 20 });
  doc.addPage([400, 500]).drawText('Page two PRIVATEWORD here', { x: 40, y: 400, size: 12, font });
  const turned = doc.addPage([400, 500]);
  turned.setRotation(degrees(90));
  turned.drawText('Turned page text', { x: 100, y: 100, size: 12, font, rotate: degrees(90) });
  return doc.save();
}

// A page in fonts of its own, holding only the letters used: a line in an
// embedded font with a bold word, and one in a Type 3 font split over two
// pieces, as browsers write variable fonts. There every letter is a box, `a`
// and `b` in the first piece, `c` and the space in the second.
export async function ownFontsPdf() {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const embed = (file) => doc.embedFont(fontBytes(file), { subset: true });
  const [regular, bold] = [await embed('LiberationMono-Regular.ttf'), await embed('LiberationMono-Bold.ttf')];
  const page = doc.addPage([400, 300]);
  page.drawText('Remote ', { x: 40, y: 250, size: 10, font: regular });
  page.drawText('phone', { x: 82, y: 250, size: 10, font: bold, color: rgb(1, 0, 0) });
  page.drawText(' help and notes', { x: 112, y: 250, size: 10, font: regular });
  const { context } = doc;
  const descriptor = context.register(context.obj({ Type: 'FontDescriptor', FontName: 'AAAAAA+Boxy', FontWeight: 700, Flags: 4, ItalicAngle: 0 }));
  const piece = (letters) => context.register(context.obj({
    Type: 'Font', Subtype: 'Type3', FontMatrix: [0.001, 0, 0, -0.001, 0, 0], FontBBox: [0, 0, 1000, -1000], FirstChar: 1, LastChar: letters.length, FontDescriptor: descriptor,
    Widths: letters.map(([, width]) => width),
    Encoding: { Type: 'Encoding', Differences: [1, ...letters.map((_, i) => PDFName.of(`g${i}`))] },
    CharProcs: Object.fromEntries(letters.map(([c, width], i) => [`g${i}`, context.register(context.stream(`${width} 0 0 -700 ${width} 0 d1\n${c === ' ' ? '' : `50 -700 ${width - 100} 700 re\nf`}`))])),
    ToUnicode: context.register(context.stream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /X def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n${letters.length} beginbfchar\n${letters.map(([c], i) => `<0${i + 1}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')}\nendbfchar\nendcmap\nend\nend`)),
  }));
  page.node.setFontDictionary(PDFName.of('T1'), piece([['a', 600], ['b', 800]]));
  page.node.setFontDictionary(PDFName.of('T2'), piece([['c', 500], [' ', 300]]));
  const content = context.register(context.stream('BT /T1 20 Tf 40 200 Td <0102> Tj /T2 20 Tf 28 0 Td <0201> Tj ET'));
  page.node.addContentStream(content);
  return doc.save();
}

// Everything readable in a file: its bytes plus every compressed stream, with
// hex strings decoded, so a removed word can be shown to be really gone.
export function everythingIn(bytes) {
  const buffer = Buffer.from(bytes);
  let all = buffer.toString('latin1');
  for (let at = buffer.indexOf('stream'); at >= 0; at = buffer.indexOf('stream', at + 6)) {
    let start = at + 6;
    if (buffer[start] === 13) start += 1;
    if (buffer[start] === 10) start += 1;
    try { all += `\n${inflateSync(buffer.subarray(start), { finishFlush: 2 }).toString('latin1')}`; } catch { /* not compressed */ }
  }
  const decoded = all.replace(/<([0-9A-Fa-f\s]{2,})>/g, (_, digits) => Buffer.from(digits.replace(/\s/g, ''), 'hex').toString('latin1').replaceAll('\0', ''));
  return `${all}\n${decoded}`;
}
