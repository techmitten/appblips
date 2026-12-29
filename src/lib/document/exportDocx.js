// Rebuilds a finished PDF as a Word document: paragraphs with their look,
// headings, simple tables and pictures, page by page. A PDF doesn't say what
// belongs together, so this follows what the text looks like.
import {
  AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { toParagraphs } from './textLayout.js';

const FONT_NAMES = { sans: 'Arial', serif: 'Times New Roman', mono: 'Courier New' };
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER };
const twips = (points) => Math.round(points * 20);

// The size most letters have: larger text is a heading.
const bodySize = (pages) => {
  const letters = new Map();
  for (const { paragraphs } of pages) for (const p of paragraphs) letters.set(Math.round(p.size), (letters.get(Math.round(p.size)) || 0) + p.text.length);
  return [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
};

// Groups what stands on one line (a table's row, a label and its value).
// -> [{ row: [paragraph…] } | { paragraph }]
export function groupRows(paragraphs) {
  const out = [];
  for (const paragraph of paragraphs) {
    const last = out.at(-1);
    const previous = last?.row?.at(-1) || last?.paragraph;
    const sameLine = previous && previous.angle === 0 && paragraph.angle === 0
      && Math.abs(previous.baseline - paragraph.baseline) < 2 && paragraph.x > previous.x + previous.w * 0.5;
    if (!sameLine) out.push({ paragraph });
    else if (last.row) last.row.push(paragraph);
    else { last.row = [last.paragraph, paragraph]; delete last.paragraph; }
  }
  return out;
}

// `pages`: [{ width, height, chars, images: [{ x, y, w, h, png }] }]. -> a Word document.
export function buildDocx(pages, title = '') {
  const read = pages.map((page) => ({ ...page, paragraphs: toParagraphs(page.chars).filter((p) => !p.hidden) }));
  const body = bodySize(read);
  const sizes = [...new Set(read.flatMap((page) => page.paragraphs).filter((p) => p.text.length < 160).map((p) => Math.round(p.size)).filter((size) => size > body * 1.15))].sort((a, b) => b - a);

  const run = (p, extra = {}) => new TextRun({ text: p.text, font: FONT_NAMES[p.style.font], size: Math.max(2, Math.round(p.size * 2)), bold: p.style.bold, italics: p.style.italic, color: p.style.color.slice(1), ...extra });
  const paragraph = (p, options = {}) => {
    const level = p.text.length < 160 ? sizes.indexOf(Math.round(p.size)) : -1;
    return new Paragraph({ alignment: ALIGN[p.align], spacing: { after: twips(p.size * 0.5) }, ...(level >= 0 && level < 3 ? { heading: HEADINGS[level] } : {}), children: [run(p)], ...options });
  };

  const sections = read.map((page) => {
    const margin = 54;
    const width = page.width - margin * 2;
    const children = [];
    const pictures = [...page.images].sort((a, b) => a.y - b.y);
    const place = (until) => {
      while (pictures.length && pictures[0].y <= until) {
        const { w, h, png } = pictures.shift();
        const fit = Math.min(1, width / w, (page.height - margin * 2) / h);
        // Word counts a picture in pixels of 1/96 inch.
        children.push(new Paragraph({ children: [new ImageRun({ type: 'png', data: png, transformation: { width: Math.max(1, Math.round((w * fit * 96) / 72)), height: Math.max(1, Math.round((h * fit * 96) / 72)) } })] }));
      }
    };
    let rows = [];
    const flush = () => {
      if (!rows.length) return;
      const columns = Math.max(...rows.map((row) => row.length));
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: rows.map((row) => new TableRow({
          children: Array.from({ length: columns }, (_, c) => new TableCell({ children: [row[c] ? paragraph(row[c], { heading: undefined, spacing: { after: 40 } }) : new Paragraph({})] })),
        })),
      }), new Paragraph({}));
      rows = [];
    };
    for (const group of groupRows(page.paragraphs)) {
      const first = group.row?.[0] || group.paragraph;
      if (pictures[0]?.y <= first.y) { flush(); place(first.y); }
      if (group.row && (!rows.length || rows[0].length === group.row.length)) rows.push(group.row);
      else if (group.row) { flush(); rows.push(group.row); } else { flush(); children.push(paragraph(group.paragraph)); }
    }
    flush();
    place(Infinity);
    return {
      properties: { page: { size: { width: twips(page.width), height: twips(page.height) }, margin: { top: twips(margin), bottom: twips(margin), left: twips(margin), right: twips(margin) } } },
      children: children.length ? children : [new Paragraph({})],
    };
  });
  return new Document({ title, creator: 'AppBlips', sections });
}

export const docxBlob = (doc) => Packer.toBlob(doc);
export const docxBytes = (doc) => Packer.toBuffer(doc);
