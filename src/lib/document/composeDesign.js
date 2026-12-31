// Turns the pages of a Styler design (stylerHtml.js readPage) into a PDF: the
// artwork behind, and the document's words and pictures on it as real text and
// images, so they can be selected, searched and edited. Runs in the studio's
// worker, and in Node for the tests.
import { PDFDocument, popGraphicsState, pushGraphicsState } from '@cantoo/pdf-lib';
import { addLink, fontLoader, textWriter } from './buildPdf.js';

// `pages`: [{ width, height, art, runs, images }], `pictures`: { [id]: { bytes, mime } }
export async function composeDesign({ pages, pictures = {} }, { loadFont }) {
  const pdf = await PDFDocument.create();
  const fontFor = fontLoader(pdf, loadFont);
  const embed = ({ bytes, mime }) => (mime === 'image/jpeg' ? pdf.embedJpg(bytes) : pdf.embedPng(bytes));
  const placed = new Map();
  for (const { width, height, art, runs, images = [] } of pages) {
    const page = pdf.addPage([width, height]);
    // A hair over the edges, where the picture's last pixels are half white.
    if (art) page.drawImage(await embed(art), { x: -0.4, y: -0.4, width: width + 0.8, height: height + 0.8 });
    for (const { id, x, y, w, h } of images) {
      if (!placed.has(id)) placed.set(id, await embed(pictures[id]));
      page.drawImage(placed.get(id), { x, y: height - y - h, width: w, height: h });
    }
    for (const run of runs) {
      const { text, size, font, bold, italic, color, alpha = 1, spacing = 0 } = run;
      const { lines, draw } = await textWriter({ text, x: run.x, y: 0, w: 1e6, size, font, bold, italic, color, opacity: alpha, spacing, align: 'left', lineHeight: 1 }, fontFor, async () => null);
      page.pushOperators(pushGraphicsState()); // the letter spacing ends with the run
      for (const line of lines) draw(page, line, run.baseline);
      page.pushOperators(popGraphicsState());
      if (run.url) addLink(pdf, page, { url: run.url, x: run.x, y: run.y, w: run.w, h: run.h }, { box: [0, 0, width, height], baseRotation: 0 });
    }
  }
  pdf.setProducer('AppBlips');
  return pdf.save();
}
