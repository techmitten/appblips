// Lays out a document the AI wrote (documentAi.js write_document) as a PDF:
// blocks of headings, paragraphs, lists, tables and so on, flowing down the
// pages. It opens in the editor like any other PDF. Runs in the studio's
// worker, and in Node for the tests.
import { PDFDocument, rgb } from '@cantoo/pdf-lib';
import { fontLoader } from './buildPdf.js';
import { PAGE_SIZES } from './model.js';
import { FONTS, wrapText } from './textLayout.js';

const MARGIN = 56;
const INK = '#1f2430';
const MUTED = '#5b6472';
const HEADINGS = { 1: 24, 2: 16, 3: 13 };
const toRgb = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

// `spec`: { title, pageSize, font, accent, blocks }, already checked by
// readSpec in documentAi.js. -> the PDF's bytes.
export async function composePdf(spec, { loadFont }) {
  const pdf = await PDFDocument.create();
  const fontFor = fontLoader(pdf, loadFont);
  const family = spec.font || 'sans';
  const accent = spec.accent || INK;
  const [pageWidth, pageHeight] = PAGE_SIZES[spec.pageSize] || PAGE_SIZES.a4;
  const width = pageWidth - MARGIN * 2;
  const bottom = pageHeight - MARGIN;
  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = MARGIN;

  const newPage = () => { page = pdf.addPage([pageWidth, pageHeight]); y = MARGIN; };
  const room = (height) => { if (y + height > bottom && y > MARGIN) newPage(); };
  const rule = (x1, x2, at, color = '#d5d9e0', thickness = 0.75) => page.drawLine({ start: { x: x1, y: pageHeight - at }, end: { x: x2, y: pageHeight - at }, thickness, color: toRgb(color) });
  const lay = async (text, { size, bold = false, italic = false, w }) => {
    const font = await fontFor({ font: family, bold, italic });
    const measure = (t) => font.widthOfTextAtSize(t, size);
    return { font, size, measure, lines: wrapText(text, w, measure) };
  };
  const put = (laid, i, x, w, top, { color = INK, align = 'left' } = {}) => {
    const line = laid.lines[i];
    if (!line) return;
    const spare = w - laid.measure(line);
    page.drawText(line, { x: x + (align === 'center' ? spare / 2 : align === 'right' ? spare : 0), y: pageHeight - top - FONTS[family].ascent * laid.size, size: laid.size, font: laid.font, color: toRgb(color) });
  };
  // Text that may run over several pages.
  const flow = async (text, style, { x = MARGIN, w = width, lineHeight = 1.4, first = null, ...look } = {}) => {
    const laid = await lay(text, { ...style, w });
    for (let i = 0; i < laid.lines.length; i += 1) {
      room(laid.size * lineHeight);
      if (i === 0) first?.(y);
      put(laid, i, x, w, y, look);
      y += laid.size * lineHeight;
    }
  };

  for (const block of spec.blocks) {
    if (block.type === 'heading') {
      const size = HEADINGS[block.level] || HEADINGS[2];
      if (y > MARGIN) y += size * 0.7;
      room(size * 1.25 + 40); // not alone at the foot of a page
      await flow(block.text, { size, bold: true }, { lineHeight: 1.25, color: block.level === 3 ? INK : accent, align: block.align });
      y += size * 0.35;
    } else if (block.type === 'paragraph') {
      await flow(block.text, { size: block.small ? 9 : 11, bold: block.bold, italic: block.italic }, { align: block.align, color: block.small ? MUTED : INK });
      y += 8;
    } else if (block.type === 'list') {
      const marker = await fontFor({ font: family });
      for (const [i, item] of block.items.entries()) {
        const label = block.ordered ? `${i + 1}.` : '•';
        await flow(item, { size: 11 }, { x: MARGIN + 20, w: width - 20, first: (top) => page.drawText(label, { x: MARGIN + 4, y: pageHeight - top - FONTS[family].ascent * 11, size: 11, font: marker, color: toRgb(accent) }) });
        y += 3;
      }
      y += 6;
    } else if (block.type === 'row') {
      // Two texts on one line: the left and the right edge.
      const half = (width - 16) / 2;
      const left = await lay(block.left, { size: 11, bold: block.bold, w: half });
      const right = await lay(block.right, { size: 11, bold: block.bold, w: half });
      const count = Math.max(left.lines.length, right.lines.length);
      for (let i = 0; i < count; i += 1) {
        room(11 * 1.4);
        put(left, i, MARGIN, half, y);
        put(right, i, MARGIN + half + 16, half, y, { align: 'right' });
        y += 11 * 1.4;
      }
      y += 4;
    } else if (block.type === 'table') {
      await drawTable(block);
    } else if (block.type === 'divider') {
      y += 6;
      room(12);
      rule(MARGIN, MARGIN + width, y);
      y += 14;
    } else if (block.type === 'space') {
      y = Math.min(bottom, y + block.height);
    } else if (block.type === 'page_break') {
      if (y > MARGIN) newPage();
    }
  }

  async function drawTable({ header, rows, align = [] }) {
    const all = [...(header.length ? [header] : []), ...rows];
    const columns = Math.max(...all.map((row) => row.length));
    const regular = await fontFor({ font: family });
    // Columns share the width by how much text they hold, within limits.
    const wants = Array.from({ length: columns }, (_, c) => Math.max(36, Math.min(260, ...[Math.max(...all.map((row) => regular.widthOfTextAtSize(row[c] || '', 10))) + 16])));
    const total = wants.reduce((a, b) => a + b, 0);
    const widths = wants.map((want) => (want / total) * width);
    const drawRow = async (row, isHeader) => {
      const cells = [];
      for (let c = 0; c < columns; c += 1) cells.push(await lay(row[c] || '', { size: 10, bold: isHeader, w: widths[c] - 12 }));
      const height = Math.max(...cells.map((cell) => cell.lines.length)) * 13.5 + 9;
      if (y + height > bottom && y > MARGIN) {
        newPage();
        if (header.length && !isHeader) await drawRow(header, true);
      }
      if (isHeader) page.drawRectangle({ x: MARGIN, y: pageHeight - y - height, width, height, color: toRgb(accent), opacity: 0.1 });
      let x = MARGIN;
      cells.forEach((cell, c) => {
        // A row taller than a page is cut off at its foot.
        cell.lines.forEach((_, i) => { if (y + 5 + (i + 1) * 13.5 <= pageHeight - 10) put(cell, i, x + 6, widths[c] - 12, y + 5 + i * 13.5, { align: align[c], color: isHeader ? accent : INK }); });
        x += widths[c];
      });
      y += height;
      rule(MARGIN, MARGIN + width, y, isHeader ? accent : '#d5d9e0');
    };
    y += 4;
    if (header.length) await drawRow(header, true);
    for (const row of rows) await drawRow(row, false);
    y += 12;
  }

  if (spec.title) pdf.setTitle(spec.title);
  pdf.setProducer('AppBlips');
  return pdf.save();
}
