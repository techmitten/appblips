// What the Styler can lay out again. Splits a document into sections of pages
// that can be rebuilt from their text and pictures, and pages that have to
// stay as they are because something on them would be lost. Pure.
import { unsupportedLetters } from './fontCoverage.js';
import { applyCommand, safeUrl } from './model.js';
import { pageText } from './opLayout.js';

export const MAX_STYLED_PAGES = 100;

// Why a page stays as it is, as the window words it.
export const KEEP_REASONS = {
  form: 'form fields', redaction: 'redactions', edits: 'drawings, shapes, highlights or pictures you added', turned: 'turned or hidden text',
  scan: 'no readable text', picture: 'text over a picture', drawing: 'drawings or a chart', marks: 'comments or marks', links: 'a link that isn’t on text',
  blanks: 'blank lines or boxes to fill in', letters: 'letters the fonts don’t have', rtl: 'right-to-left text', size: 'an unusual page size',
};

const MARGIN_BAND = 0.1; // of the page's height, where headers and footers are
const PAGE_NUMBER = /^\W*(?:(?:page|pg?\.?|seite|página|pagina|s\.)\s*)?\d{1,4}(?:\s*(?:\/|of|von|de|di|sur|van)\s*\d{1,4})?\W*$/i;
const BULLET_ONLY = /^(?:[•◦▪‣●○■–—*-]|\(?(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4})[.)])$/;

// The picture behind the text of a page the Styler made.
export const isArtwork = (picture, page) => picture.w > page.width * 0.98 && picture.h > page.height * 0.98;

const inside = ([x, y], r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
const middle = (r) => [r.x + r.w / 2, r.y + r.h / 2];

// Symbol fonts write their bullets as private letters. One for one, so the
// lengths of runs stay right.
const clean = (text) => text.replace(/[\uf0b7\uf0a7\uf0d8\uf0a8\uf076\uf0fc]/g, '•').replace(/\t/g, ' ');

// The words of a paragraph a link lies over, one text per line.
function wordsUnder(paragraph, link) {
  return paragraph.lines.map((line) => {
    if (line.baseline < link.y - 1 || line.baseline - line.size * 0.5 > link.y + link.h) return '';
    let text = '';
    let e = 0;
    for (const c of line.text) {
      const [left, right] = line.edges[e] || [0, 0];
      e += 1;
      if ((left + right) / 2 > link.x - 0.5 && (left + right) / 2 < link.x + link.w + 0.5) text += c;
    }
    return text.trim();
  }).filter(Boolean);
}

// The look of a text that matters after a redesign: bold, italic, words in
// another color than the rest, and links. -> [{ n, bold, italic, marked, url? }]
function looksOf(item, links) {
  const style = item.op || { ...item.paragraph.style, runs: item.paragraph.runs };
  const runs = style.runs?.length ? style.runs : [{ ...style, n: item.text.length }];
  const byColor = new Map();
  for (const run of runs) byColor.set(run.color, (byColor.get(run.color) || 0) + run.n);
  const main = [...byColor].sort((a, b) => b[1] - a[1])[0]?.[0];
  const units = runs.flatMap((run) => Array(run.n).fill(null).map(() => ({ bold: run.bold === true, italic: run.italic === true, marked: run.color !== main })));
  for (const { words, url } of links) {
    let from = 0;
    for (const word of words) {
      const at = item.text.indexOf(word, from);
      if (at < 0) return null;
      for (let i = at; i < at + word.length; i += 1) units[i].url = url;
      from = at + word.length;
    }
  }
  const out = [];
  for (const unit of units) {
    const last = out.at(-1);
    if (last && last.bold === unit.bold && last.italic === unit.italic && last.marked === unit.marked && last.url === unit.url) last.n += 1;
    else out.push({ n: 1, ...unit });
  }
  return out;
}

export const joinRich = (parts, glue = ' ') => {
  const all = parts.filter((part) => part.text);
  if (!all.length) return { text: '', runs: [] };
  return all.slice(1).reduce((sum, part) => ({
    text: sum.text + glue + part.text,
    runs: [...sum.runs.slice(0, -1), { ...sum.runs.at(-1), n: sum.runs.at(-1).n + glue.length }, ...part.runs],
  }), { text: all[0].text, runs: all[0].runs });
};

export const cutRich = ({ text, runs }, n) => {
  let skip = n;
  const rest = [];
  for (const run of runs) {
    const gone = Math.min(skip, run.n);
    skip -= gone;
    if (run.n > gone) rest.push({ ...run, n: run.n - gone });
  }
  return { text: text.slice(n), runs: rest };
};

// A bullet or number set apart from its text belongs to that text.
function joinBullets(items) {
  const out = [];
  const used = new Set();
  for (const item of items) {
    if (used.has(item)) continue;
    if (BULLET_ONLY.test(item.text.trim())) {
      const next = items.find((one) => !used.has(one) && one !== item && !BULLET_ONLY.test(one.text.trim()) && Math.abs(one.first - item.first) < item.size * 0.5 && one.x > item.x && one.x - item.x - item.w < item.size * (/^[–—-]$/.test(item.text.trim()) ? 2 : 5));
      if (next && !out.includes(next)) {
        used.add(next);
        out.push({ ...next, ...joinRich([item, next]), x: item.x, w: next.x + next.w - item.x, y: Math.min(item.y, next.y) });
        continue;
      }
    }
    out.push(item);
  }
  return out;
}

// Lines and boxes that mean something by themselves: a line to write on, a box
// to tick, the bars of a chart.
function meaningful(boxes, texts, page) {
  const empty = (box) => !texts.some((t) => inside(middle(t), box) || inside([t.x + 1, t.y + t.h / 2], box));
  const uprights = boxes.filter((b) => b.w < 2 && b.h > 5);
  let bars = 0;
  for (const box of boxes) {
    const flat = box.h < 2.5;
    if (box.w < 2.5) continue;
    if (!flat) {
      if (!empty(box)) continue;
      if (!box.filled && box.w >= 5 && box.w <= 22 && Math.abs(box.w - box.h) < 3) return 'blanks';
      if (box.filled && box.h > 4 && box.w > 4 && box.w < page.width * 0.6) bars += 1;
      continue;
    }
    if (box.w < 60 || box.w > page.width * 0.7) continue;
    if (uprights.some((u) => u.y < box.y + 2 && u.y + u.h > box.y - 2 && (Math.abs(u.x - box.x) < 3 || Math.abs(u.x - box.x - box.w) < 3))) continue; // a table
    const across = (t) => t.x < box.x + box.w && t.x + t.w > box.x;
    if (texts.some((t) => across(t) && t.y + t.h > box.y - 14 && t.y < box.y - 1)) continue; // under text
    const under = texts.some((t) => across(t) && t.y >= box.y - 1 && t.y < box.y + 14);
    const beside = texts.some((t) => t.x + t.w <= box.x + 2 && box.x - t.x - t.w < 40 && Math.abs(t.y + t.h - box.y) < 7);
    if (under || beside) return 'blanks';
  }
  return bars >= 3 ? 'drawing' : null;
}

// One page. `read`: { paragraphs, fields }, `extras`: engine.inspect,
// `pictures`: engine.images without the pixels. -> { keep } or { items, pictures }
// `styled`: the page is from an earlier design, whose artwork may go.
export function readPageForStyle(page, ops, { read, extras, pictures = [], styled = false }, measure) {
  const own = ops.filter((op) => op.pageId === page.id);
  const has = (...types) => own.some((op) => types.includes(op.type));
  const keep = (reason) => ({ keep: reason });
  if (read.fields.length || has('field', 'fill')) return keep('form');
  if (has('redact')) return keep('redaction');
  if (has('image', 'ink', 'shape', 'highlight')) return keep('edits');
  if (page.width < 200 || page.height < 200 || page.width > 2000 || page.height > 2000) return keep('size');
  const texts = pageText(page, ops, read.paragraphs, measure).filter((item) => item.text.trim());
  if (!texts.length) return keep('scan');
  if (page.rotation || texts.some((t) => (t.op ? t.op.angle : !t.paragraph.editable))) return keep('turned');
  if (extras?.marks) return keep('marks');
  if (extras?.drawings) return keep('drawing');
  const shown = pictures.filter((p) => p.w >= 4 && p.h >= 4 && !(styled && isArtwork(p, page)));
  if (extras?.nested || pictures.length >= 100 || shown.some((p) => p.w * p.h > page.width * page.height * 0.7 || texts.some((t) => inside(middle(t), p) || inside([t.x + 2, t.y + t.h / 2], p)))) return keep('picture');
  const mark = meaningful(extras?.boxes || [], texts, page);
  if (mark) return keep(mark);

  const links = [...(extras?.links || []), ...own.filter((op) => op.type === 'link')].map((link) => ({ ...link, url: safeUrl(link.url) })).filter((link) => link.url);
  const linked = new Map();
  for (const link of links) {
    let found = false;
    for (const item of texts) {
      let words = [];
      if (item.paragraph) words = wordsUnder(item.paragraph, link);
      else if (inside(middle(item), link)) words = [item.text];
      if (!words.length) continue;
      found = true;
      linked.set(item, [...(linked.get(item) || []), { words, url: link.url }]);
    }
    if (!found) return keep('links');
  }
  let items = [];
  for (const item of texts) {
    if (/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(item.text)) return keep('rtl');
    if (unsupportedLetters(clean(item.text)).length) return keep('letters');
    const runs = looksOf(item, linked.get(item) || []);
    if (!runs) return keep('links');
    const firstLine = item.op ? item.y + item.size : item.paragraph.baseline;
    items.push({ text: clean(item.text), runs, x: item.x, y: item.y, w: item.w, h: item.h, size: item.size, first: firstLine });
  }
  items = joinBullets(items);
  return { items, pictures: shown.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h, at: pictures.indexOf(p) })) };
}

// `pages`: [{ page, ...readPageForStyle }] in document order.
// -> { sections: [{ width, height, pageIds, pages: [{ number, items }] }], kept: [{ number, reason }] }
// Every item gets an id, `${page number}.${n}`, and pictures `${number}.p${n}`.
export function planSections(pages) {
  const sections = [];
  const kept = [];
  let open = null;
  pages.forEach(({ page, keep, items, pictures }, i) => {
    const number = i + 1;
    if (keep) { kept.push({ number, reason: keep }); open = null; return; }
    if (!open || Math.abs(open.width - page.width) > 2 || Math.abs(open.height - page.height) > 2) {
      open = { width: page.width, height: page.height, pageIds: [], pages: [] };
      sections.push(open);
    }
    open.pageIds.push(page.id);
    open.pages.push({ number, pageId: page.id, items: items.map((item, k) => ({ ...item, id: `${number}.${k + 1}` })), pictures: pictures.map((p, k) => ({ ...p, id: `${number}.p${k + 1}` })) });
  });
  markMargins(sections);
  return { sections, kept };
}

// Notes which items may be a running header, footer or page number: they are
// in the page's margin, and are a number or come back on another page.
function markMargins(sections) {
  const shape = (item, page, section) => {
    const top = item.y + item.h < section.height * MARGIN_BAND;
    const bottom = item.y > section.height * (1 - MARGIN_BAND);
    return top || bottom ? `${top ? 't' : 'b'}/${item.text.replace(/\d+/g, '#').trim().toLowerCase()}` : null;
  };
  const seen = new Map();
  for (const section of sections) for (const page of section.pages) for (const key of new Set(page.items.map((item) => shape(item, page, section)).filter(Boolean))) seen.set(key, (seen.get(key) || 0) + 1);
  for (const section of sections) {
    for (const page of section.pages) {
      for (const item of page.items) {
        const key = shape(item, page, section);
        if (!key) continue;
        const repeats = seen.get(key) > 1;
        const number = PAGE_NUMBER.test(item.text) && (repeats || Number(item.text.match(/\d+/)[0]) === page.number);
        if (number) item.margin = 'number';
        else if (repeats) item.margin = 'running';
      }
    }
  }
}

// A running header without the page number that is part of it.
export function withoutNumber(rich) {
  const end = rich.text.match(/\s*[|·–—-]?\s*(?:page|seite|página)?\s*\d{1,4}(?:\s*(?:\/|of|von|de)\s*\d{1,4})?\s*$/i);
  const keep = end?.index ? end.index : rich.text.length;
  let left = keep;
  const runs = [];
  for (const run of rich.runs) { const n = Math.min(left, run.n); left -= n; if (n) runs.push({ ...run, n }); }
  return { text: rich.text.slice(0, keep), runs };
}

// The commands that put a composed redesign in the place of the old pages.
// `counts`: pages per section; `pages`: all of the new PDF's, in order.
export function styledCommands(sections, counts, pages, source) {
  let at = 0;
  const inserts = sections.map((section, i) => {
    const own = pages.slice(at, at + counts[i]);
    at += counts[i];
    return { kind: 'insertPages', pages: own, afterId: section.pageIds.at(-1), ...(i ? {} : { source }) };
  });
  return [...inserts, { kind: 'deletePages', pageIds: sections.flatMap((section) => section.pageIds) }];
}

export const previewOf = (doc, commands) => commands.reduce(applyCommand, doc);

export const plainRich = (text) => ({ text, runs: text ? [{ n: text.length, bold: false, italic: false, marked: false }] : [] });
