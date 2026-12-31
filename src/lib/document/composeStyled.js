// Lays a document out again in one of the Styler's designs (stylerStyle.js),
// from the blocks stylerAi.js worked out. Every word of the blocks ends up on a
// page: long blocks and tall table rows run on to the next one. Runs in the
// studio's worker, and in Node for the tests.
import { PDFDocument } from '@cantoo/pdf-lib';
import { addLink, fontLoader, textWriter, toRgb } from './buildPdf.js';
import { FONTS } from './textLayout.js';

const GAPS = { compact: 0.7, normal: 1, airy: 1.4 };
const LINE = '#d5d9e0';
const CELL_PAD = 6;
const NUMERIC = /^[\s\d.,:%()+–—/€$£¥-]*\d[\s\d.,:%()+–—/€$£¥-]*(?:[A-Z]{3})?$/;

// `spec`: { style, sections: [{ width, height, blocks, before }], running,
// numbered, pictures: { [id]: { bytes, mime } } }. `before`: how many pages
// that stay as they are come before the section.
// -> { bytes, counts: pages per section }
export async function composeStyled({ style, sections, running = [], numbered = false, pictures = {} }, { loadFont }) {
  const pdf = await PDFDocument.create();
  const fontFor = fontLoader(pdf, loadFont);
  const images = new Map();
  for (const [id, { bytes, mime }] of Object.entries(pictures)) images.set(id, await (mime === 'image/jpeg' ? pdf.embedJpg(bytes) : pdf.embedPng(bytes)));
  const counts = [];
  let made = 0;
  for (const section of sections) {
    const pages = await composeSection(section, { pdf, fontFor, images, style, running, numbered, start: made + (section.before || 0) });
    counts.push(pages);
    made += pages;
  }
  pdf.setProducer('AppBlips');
  return { bytes: await pdf.save(), counts };
}

async function composeSection({ width: pageWidth, height: pageHeight, blocks }, { pdf, fontFor, images, style, running, numbered, start }) {
  const { size, accent, ink, muted, soft } = style;
  const margin = Math.min(style.margin, pageWidth * 0.13, pageHeight * 0.13);
  const gap = size * 0.75 * GAPS[style.spacing];
  const fullWidth = pageWidth - margin * 2;
  const side = style.layout === 'side_headings' && pageWidth >= 420 ? Math.round(fullWidth * 0.27) : 0;
  const column = side ? { x: margin + side + 18, w: fullWidth - side - 18 } : { x: margin, w: fullWidth };
  const whole = { x: margin, w: fullWidth };
  const pages = [];
  let page = null;
  let y = 0;
  let sideBottom = 0; // of the heading beside the text

  // --- Drawing ---
  const box = (x, top, w, h, color) => page.drawRectangle({ x, y: pageHeight - top - h, width: w, height: h, color: toRgb(color) });
  const write = async (content, look, w) => {
    const { bold = false, italic = false, color = ink, font = style.bodyFont, align = 'left', lineHeight = style.lineHeight, plain = false } = look;
    const runs = content.runs.map((run) => ({
      n: run.n, font, bold: bold || run.bold, italic: italic || run.italic,
      color: !plain && (run.url || run.marked) ? accent : color, ...(run.url ? { url: run.url } : {}),
    }));
    const { ascent, descent } = FONTS[font];
    const op = { text: content.text, runs, x: 0, y: 0, w, size: look.size, font, bold, italic, color, align, lineHeight };
    const laid = await textWriter(op, fontFor, async () => null);
    const step = look.size * lineHeight;
    // Each line sits in the middle of its own strip of `step` points.
    const drop = (step - (ascent + descent) * look.size) / 2 + ascent * look.size;
    return {
      step, count: laid.lines.length, height: laid.lines.length * step, size: look.size,
      put(i, x, top) {
        const line = laid.lines[i];
        if (!line) return;
        const placed = { ...line, x: line.x + x };
        laid.draw(page, placed, top + drop);
        for (const part of line.parts) {
          if (!part.style.url || !part.text.trim()) continue;
          const next = line.parts[line.parts.indexOf(part) + 1];
          addLink(pdf, page, { url: part.style.url, x: placed.x + part.x, y: top, w: Math.max(2, (next ? next.x : line.w) - part.x), h: step }, { box: [0, 0, pageWidth, pageHeight], baseRotation: 0 });
        }
      },
    };
  };

  // --- Pages ---
  const footer = [];
  let footerHeight = 0;
  for (const content of running) { const laid = await write(content, { size: 8, color: muted, lineHeight: 1.3, plain: true }, fullWidth - 50); footer.push(laid); footerHeight += laid.height; }
  const roomForFooter = Math.min(footerHeight || (numbered ? 10 : 0), pageHeight * 0.2);
  const bottom = pageHeight - margin - Math.max(0, roomForFooter - margin * 0.4);
  const newPage = () => { page = pdf.addPage([pageWidth, pageHeight]); pages.push(page); y = margin; sideBottom = 0; };
  const fits = (height) => y + height <= bottom + 0.01;
  const atTop = () => y <= margin + 0.01;
  const room = (height) => { if (!fits(height) && !atTop()) newPage(); };
  const clearSide = () => { y = Math.max(y, sideBottom); sideBottom = 0; };
  const space = (height) => { if (!atTop()) y += height; };
  newPage();

  // Text that may run over several pages. Two lines at least stay together.
  const flow = async (content, look, { x, w }, first = null) => {
    const laid = await write(content, look, w);
    if (laid.count > 1) room(laid.step * Math.min(2, laid.count));
    for (let i = 0; i < laid.count; i += 1) {
      room(laid.step);
      if (i === 0) first?.(y, laid);
      laid.put(i, x, y);
      y += laid.step;
    }
  };

  // --- Blocks ---
  const headingSize = (level) => size * style.scale ** (4 - level) * (level === 3 ? 0.95 : 1);
  const titleSize = Math.min(size * style.scale ** 4.6, pageWidth * 0.075);

  async function drawTitle(content, subtitles, onTop) {
    clearSide();
    const align = style.title === 'centered' ? 'center' : 'left';
    const banded = style.title === 'band';
    const inset = style.title === 'bar' ? 16 : banded && !onTop ? 14 : 0;
    const w = fullWidth - inset * (banded ? 2 : 1);
    const title = await write(content, { size: titleSize, bold: true, font: style.headingFont, color: banded ? '#ffffff' : style.title === 'plain' ? ink : accent, align, lineHeight: 1.2, plain: banded }, w);
    const under = [];
    for (const one of subtitles) under.push(await write(one, { size: size * 1.15, color: banded ? '#ffffff' : muted, align, plain: banded }, w));
    const height = title.height + under.reduce((sum, one) => sum + one.height, 0) + (under.length ? 6 : 0);
    if (height > (bottom - margin) * 0.6) {
      // Too long for a decorated block.
      await flow(content, { size: titleSize * 0.7, bold: true, font: style.headingFont, color: accent, align, lineHeight: 1.25 }, whole);
      for (const one of subtitles) await flow(one, { size: size * 1.1, color: muted, align }, whole);
      y += gap * 2;
      return;
    }
    let pad = 0;
    if (banded) {
      pad = onTop ? margin * 0.75 : 14;
      room(height + pad * 2);
      if (onTop) y = 0;
      box(onTop ? 0 : margin, y, onTop ? pageWidth : fullWidth, height + pad * 2, accent);
      y += pad;
    } else room(height + 24);
    const top = y;
    for (const [k, laid] of [title, ...under].entries()) {
      if (k === 1) y += 6;
      for (let i = 0; i < laid.count; i += 1) { laid.put(i, margin + inset, y); y += laid.step; }
    }
    if (style.title === 'bar') box(margin, top + 2, 5, y - top - 4, accent);
    if (style.title === 'rule') { y += 8; box(margin, y, fullWidth, 2, accent); y += 2; }
    if (style.title === 'centered') { y += 10; box(margin + fullWidth / 2 - 24, y, 48, 1.5, accent); y += 1.5; }
    y += pad + gap * 2.2;
  }

  async function drawHeading({ content, level }) {
    const beside = side && level < 3;
    const look = { size: beside ? Math.min(headingSize(level), size * 1.35) : headingSize(level), bold: true, font: style.headingFont, color: level === 3 ? ink : accent, lineHeight: 1.25 };
    if (beside) {
      const laid = await write(content, look, side);
      clearSide();
      space(gap * 1.8);
      if (laid.height < bottom - margin) {
        room(Math.max(laid.height, 60));
        if (style.heading === 'underline') { box(margin, y, fullWidth, 0.75, LINE); y += 8; }
        for (let i = 0; i < laid.count; i += 1) laid.put(i, margin, y + i * laid.step);
        sideBottom = y + laid.height + gap;
        return;
      }
    }
    const mark = level < 3 ? style.heading : 'plain';
    const inset = mark === 'bar' ? 11 : mark === 'tint' ? 9 : 0;
    const pad = mark === 'tint' ? 5 : 0;
    const area = side && level === 3 ? column : whole;
    if (area === whole) clearSide();
    const laid = await write(content, look, area.w - inset * (mark === 'tint' ? 2 : 1));
    space(gap * (level === 3 ? 1.1 : 1.8));
    if (laid.height + pad * 2 > bottom - margin) { await flow(content, look, area); y += gap; return; }
    // Not alone at the foot of a page.
    room(Math.min(bottom - margin, laid.height + pad * 2 + size * style.lineHeight * 2 + gap));
    if (mark === 'tint') box(area.x, y, area.w, laid.height + pad * 2, soft);
    if (mark === 'bar') box(area.x, y + 1, 3.5, laid.height - 2, accent);
    y += pad;
    for (let i = 0; i < laid.count; i += 1) { laid.put(i, area.x + inset, y); y += laid.step; }
    y += pad;
    if (mark === 'underline') { y += 3; box(area.x, y, area.w, 1, accent); y += 1; }
    y += gap * 0.7;
  }

  async function drawList({ items }) {
    const marks = [];
    for (const item of items) marks.push(item.mark ? await write({ text: item.mark, runs: [{ n: item.mark.length }] }, { size, color: accent, bold: true }, 80) : null);
    const indent = Math.min(60, Math.max(16, ...items.map((item) => (item.mark ? item.mark.length * size * 0.62 + 8 : 0))));
    for (const [i, { content }] of items.entries()) {
      await flow(content.text ? content : { text: ' ', runs: [{ n: 1 }] }, { size }, { x: column.x + indent, w: column.w - indent }, (top, laid) => {
        if (marks[i]) { marks[i].put(0, column.x, top); return; }
        const centre = top + laid.step / 2;
        if (style.bullet === 'dash') box(column.x + 3, centre, 7, 1.2, accent);
        else if (style.bullet === 'square') box(column.x + 4, centre - 1.5, 4, 4, accent);
        else page.drawEllipse({ x: column.x + 6, y: pageHeight - centre - 0.5, xScale: 1.9, yScale: 1.9, color: toRgb(accent) });
      });
      y += gap * 0.35;
    }
    y += gap * 0.65;
  }

  async function drawRow({ left, right }) {
    const area = column;
    const natural = right.text ? await write(right, { size }, 10_000) : null;
    const want = natural ? Math.min(area.w * 0.5, right.text.length * size * 0.6 + 8) : 0;
    const cells = [
      { laid: left.text ? await write(left, { size }, area.w - (want ? want + 14 : 0)) : null, x: area.x },
      { laid: right.text ? await write(right, { size, align: 'right' }, want) : null, x: area.x + area.w - want },
    ].filter((cell) => cell.laid);
    await drawCells(cells);
    y += gap * 0.5;
  }

  // Texts beside each other, line by line, over as many pages as they need.
  async function drawCells(cells) {
    const step = Math.max(...cells.map((cell) => cell.laid.step));
    const lines = Math.max(...cells.map((cell) => cell.laid.count));
    for (let i = 0; i < lines; i += 1) {
      room(step);
      for (const { laid, x } of cells) laid.put(i, x, y);
      y += step;
    }
  }

  async function drawTable({ rows, header }) {
    const columns = Math.max(...rows.map((row) => row.length));
    const area = side && columns <= 3 ? column : whole;
    if (area === whole) clearSide();
    const cellSize = Math.max(7, size * (columns > 8 ? 0.72 : columns > 5 ? 0.82 : 0.93));
    const look = { size: cellSize, lineHeight: 1.35 };
    const lengths = Array.from({ length: columns }, (_, c) => rows.filter((row) => row.length > 1 || columns === 1).map((row) => row[c]?.text || ''));
    const wants = lengths.map((texts) => Math.max(34, Math.min(260, Math.max(0, ...texts.map((t) => t.length)) * cellSize * 0.52 + CELL_PAD * 2)));
    // A column is at least as wide as its longest word, when they all fit.
    const least = lengths.map((texts) => Math.min(150, Math.max(0, ...texts.flatMap((t) => t.split(/\s+/)).map((word) => word.length)) * cellSize * 0.6 + CELL_PAD * 2));
    const leastSum = least.reduce((a, b) => a + b, 0);
    const spare = area.w - leastSum;
    const extra = wants.map((want, c) => Math.max(1, want - least[c]));
    const extraSum = extra.reduce((a, b) => a + b, 0);
    const total = wants.reduce((a, b) => a + b, 0);
    const widths = spare >= 0 ? least.map((w, c) => w + (extra[c] / extraSum) * spare) : wants.map((want) => (want / total) * area.w);
    const body = rows.slice(header ? 1 : 0);
    const aligns = lengths.map((_, c) => { const filled = body.map((row) => row[c]?.text || '').filter(Boolean); return filled.length && filled.filter((t) => NUMERIC.test(t)).length > filled.length * 0.6 && c > 0 ? 'right' : 'left'; });
    const banded = style.table === 'header_band';
    const pad = 4 * GAPS[style.spacing] + 1;
    const layRow = async (row, isHeader) => {
      const spans = row.length === 1 && columns > 1;
      const cells = [];
      let x = area.x;
      for (const [c, cell] of row.entries()) {
        const w = spans ? area.w : widths[c];
        if (cell.text) cells.push({ x: x + CELL_PAD, laid: await write(cell, { ...look, bold: isHeader, align: aligns[c], color: isHeader ? (banded ? '#ffffff' : accent) : ink, plain: isHeader && banded }, w - CELL_PAD * 2) });
        x += w;
      }
      return { cells, isHeader, step: cellSize * look.lineHeight, lines: Math.max(1, ...cells.map((cell) => cell.laid.count)) };
    };
    // Lines `from` to `to` of a row.
    const drawPart = ({ cells, isHeader, step }, from, to, striped) => {
      const height = (to - from) * step + pad * 2;
      if (isHeader && style.table !== 'lines') box(area.x, y, area.w, height, banded ? accent : soft);
      else if (striped && style.table === 'striped') box(area.x, y, area.w, height, soft);
      for (let i = from; i < to; i += 1) for (const { laid, x } of cells) laid.put(i, x, y + pad + (i - from) * step);
      if (style.table === 'grid') {
        let x = area.x;
        for (const w of [0, ...(cells.length > 1 || columns === 1 ? widths : [area.w])]) { x += w; box(Math.min(x, area.x + area.w) - 0.35, y, 0.7, height, LINE); }
        box(area.x, y, area.w, 0.7, LINE);
      }
      y += height;
      if (style.table !== 'striped') box(area.x, y - 0.35, area.w, isHeader ? 1 : 0.7, isHeader ? accent : LINE);
    };
    const top = header ? await layRow(rows[0], true) : null;
    const heightOf = (row) => row.lines * row.step + pad * 2;
    const repeats = top && heightOf(top) < (bottom - margin) * 0.25;
    const drawRowOf = (row, striped) => {
      if (!fits(heightOf(row)) && !atTop()) { newPage(); if (repeats && !row.isHeader) drawPart(top, 0, top.lines, false); }
      let from = 0;
      while (from < row.lines) {
        const count = Math.max(1, Math.min(row.lines - from, Math.floor((bottom - y - pad * 2 + 0.01) / row.step)));
        drawPart(row, from, from + count, striped);
        from += count;
        if (from < row.lines) newPage();
      }
    };
    space(gap * 0.3);
    const laidOut = [];
    for (const row of body) laidOut.push(await layRow(row, false));
    if (top) { room(heightOf(top) + (laidOut[0] ? Math.min(heightOf(laidOut[0]), 60) : 0)); drawRowOf(top, false); }
    laidOut.forEach((row, i) => drawRowOf(row, i % 2 === 1));
    y += gap * 1.3;
  }

  function drawPicture({ picture }) {
    const image = images.get(picture.id);
    if (!image) throw new Error('A picture of this document could not be read.');
    const small = picture.w < pageWidth * 0.3;
    const area = side ? column : whole;
    const scale = Math.min(1, area.w / picture.w, (bottom - margin) * 0.8 / picture.h);
    const [w, h] = [picture.w * scale, picture.h * scale];
    room(h);
    const middle = picture.x + picture.w / 2;
    const x = small && middle < pageWidth * 0.4 ? area.x : small && middle > pageWidth * 0.6 ? area.x + area.w - w : area.x + (area.w - w) / 2;
    page.drawImage(image, { x, y: pageHeight - y - h, width: w, height: h });
    y += h + gap * 1.2;
  }

  function drawDivider() {
    clearSide();
    y += gap * 0.6;
    room(12);
    if (style.divider === 'short') box(margin + fullWidth / 2 - 20, y, 40, 1.5, accent);
    else box(margin, y, fullWidth, style.divider === 'thick' ? 2 : 0.75, style.divider === 'thick' ? accent : LINE);
    y += gap * 1.6;
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.type === 'title') {
      const under = [];
      while (blocks[i + 1]?.type === 'subtitle') { i += 1; under.push(blocks[i].content); }
      await drawTitle(block.content, under, !pages[1] && atTop());
    } else if (block.type === 'subtitle') { await flow(block.content, { size: size * 1.15, color: muted }, column); y += gap; }
    else if (block.type === 'heading') await drawHeading(block);
    else if (block.type === 'paragraph') { await flow(block.content, { size }, column); y += gap; }
    else if (block.type === 'small') { await flow(block.content, { size: Math.max(7.5, size * 0.82), color: muted }, column); y += gap * 0.8; }
    else if (block.type === 'list') await drawList(block);
    else if (block.type === 'row') await drawRow(block);
    else if (block.type === 'table') await drawTable(block);
    else if (block.type === 'picture') drawPicture(block);
    else if (block.type === 'divider') drawDivider();
  }

  // --- Footers ---
  for (const [i, one] of pages.entries()) {
    page = one;
    let at = pageHeight - margin * 0.6 - roomForFooter;
    if (numbered) {
      const text = String(start + i + 1);
      const laid = await write({ text, runs: [{ n: text.length }] }, { size: 8, color: muted, lineHeight: 1.3, align: footer.length ? 'right' : 'center' }, fullWidth);
      laid.put(0, margin, at);
    }
    for (const laid of footer) for (let k = 0; k < laid.count; k += 1) { laid.put(k, margin, at); at += laid.step; }
  }
  return pages.length;
}
