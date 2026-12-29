// Shared by the Document studio's tests: PDFium in Node and a small PDF with
// the content the tests look for.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { init } from '@embedpdf/pdfium';
import { PDFDocument, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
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
