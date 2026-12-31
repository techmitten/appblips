// Lays a document out as HTML pages in one of the Styler's designs, and reads
// the finished pages for the PDF. The words come from `structure`
// (stylerAi.js) and are set as text, never as markup. Needs a browser.
import { baseCss, cleanCss, fontKey, guardCss } from './stylerCss.js';
import { partsOf } from './stylerParts.js';
import { bundledFonts, familyStack, fontBase64 } from './fonts.js';
import { FONTS } from './textLayout.js';

const ART_SCALE = 2.5;
const MIN_TEXT = 6.5;
const NUMERIC = /^[\s\d.,:%()+–—/€$£¥-]*\d[\s\d.,:%()+–—/€$£¥-]*(?:[A-Z]{3})?$/;

export class DesignError extends Error {
  constructor(message) { super(message); this.name = 'DesignError'; }
}

// --- The document's parts as elements ---
const el = (tag, className = '', ...children) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
};

function fill(parent, { text, runs }) {
  let at = 0;
  for (const run of runs) {
    let node = document.createTextNode(text.slice(at, at + run.n));
    at += run.n;
    if (run.italic) node = el('i', '', node);
    if (run.bold) node = el('b', '', node);
    if (run.url) { node = el('a', '', node); node.dataset.url = run.url; } else if (run.marked) node = el('span', 'mark', node);
    parent.append(node);
  }
  return parent;
}

function tableOf({ rows, header }) {
  const columns = Math.max(...rows.map((row) => row.length));
  const body = rows.slice(header ? 1 : 0);
  const amount = Array.from({ length: columns }, (_, c) => { const filled = body.map((row) => row[c]?.text || '').filter(Boolean); return c > 0 && filled.length > 0 && filled.filter((t) => NUMERIC.test(t)).length > filled.length * 0.6; });
  const line = (row, tag) => el('tr', '', ...Array.from({ length: row.length === 1 ? 1 : columns }, (_, c) => { const cell = fill(el(tag, amount[c] ? 'amount' : ''), row[c] || { text: '', runs: [] }); if (row.length === 1 && columns > 1) cell.colSpan = columns; return cell; }));
  const table = el('table');
  if (header) table.append(el('thead', '', line(rows[0], 'th')));
  table.append(el('tbody', '', ...body.map((row) => line(row, 'td'))));
  return table;
}

function blockOf(block, pictures, page) {
  switch (block.type) {
    case 'heading': return fill(el(`h${Math.min(4, block.depth + 1)}`), block.content);
    case 'subtitle': return fill(el('p', 'subtitle'), block.content);
    case 'small': return fill(el('p', 'small'), block.content);
    case 'list': return el('ul', '', ...block.items.map(({ content, mark }) => { const item = el('li', mark ? 'numbered' : ''); if (mark) item.append(el('span', 'num', mark), ' '); return fill(item, content); }));
    case 'row': return el('div', 'row', fill(el('span', 'left'), block.left), fill(el('span', 'right'), block.right));
    case 'table': return tableOf(block);
    case 'divider': return el('hr');
    case 'picture': {
      const image = el('img');
      const scale = Math.min(1, (page.width * 0.8) / block.picture.w, (page.height * 0.42) / block.picture.h);
      image.src = pictures[block.picture.id].url;
      image.dataset.picture = block.picture.id;
      image.alt = '';
      image.style.cssText = `width:${block.picture.w * scale}px;aspect-ratio:${block.picture.w}/${block.picture.h}`;
      return image;
    }
    default: return fill(el('p'), block.content);
  }
}

// --- A place to lay pages out, out of sight ---
function stage(css, size) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'all:initial;position:fixed;left:-20000px;top:0;contain:layout style';
  const root = host.attachShadow({ mode: 'open' });
  root.append(el('style', '', css), el('div'));
  document.body.append(host);
  return { box: root.lastChild, size, close: () => host.remove() };
}
export const pageCss = (css, size) => `${baseCss()}\n${css}\n${guardCss(size)}`;

// Makes a title, paragraph or table with a word wider than its column smaller,
// so the word isn't broken. Below that limit it may be.
function fitWords(node) {
  if (!node.isConnected || !/^(H[1-4]|P|TABLE|UL|DIV)$/.test(node.tagName)) return;
  // In text columns a table has a box in each; none may be wider than one.
  const spills = () => Math.max(...[...node.getClientRects()].map((r) => r.width)) > node.parentElement.getClientRects()[0].width + 1;
  const tooWide = () => {
    if (node.tagName === 'TABLE') {
      node.style.setProperty('overflow-wrap', 'normal', 'important');
      const wide = spills();
      node.style.removeProperty('overflow-wrap');
      return wide;
    }
    // Whether a word is on two lines. Only long ones are worth measuring.
    const width = node.getClientRects()[0]?.width || 0;
    const range = document.createRange();
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const size = parseFloat(getComputedStyle(text.parentElement).fontSize);
      for (const { 0: word, index } of text.data.matchAll(/[^\s–—/-]{4,}/g)) {
        if (word.length * size * 0.9 < width * 0.8) continue;
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        if (new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1) return true;
      }
    }
    return false;
  };
  if (node.tagName === 'TABLE') { if (!spills()) return; } else if (!tooWide()) return;
  const size = parseFloat(getComputedStyle(node).fontSize);
  const least = Math.max(7, size * (node.tagName === 'H1' ? 0.45 : /^H/.test(node.tagName) ? 0.6 : 0.75));
  for (let next = size * 0.94; next >= least; next *= 0.94) {
    node.style.setProperty('font-size', `${next.toFixed(2)}px`, 'important');
    if (!tooWide()) return;
  }
  node.classList.add('tight');
}

const wordStarts = (node) => {
  const starts = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) for (const { index } of walker.currentNode.data.matchAll(/\S+/g)) starts.push([walker.currentNode, index]);
  return starts;
};

// `node` cut before its nth word. -> [first part, rest], both copies
function cutAt(node, n) {
  const head = node.cloneNode(true);
  const [text, offset] = wordStarts(head)[n];
  const range = document.createRange();
  range.setStart(text, offset);
  range.setEnd(head, head.childNodes.length);
  const cell = head.tagName === 'TR' ? [...head.children].findIndex((one) => one.contains(text)) : -1;
  const total = head.children.length;
  const rest = range.extractContents();
  const tail = head.cloneNode(false);
  tail.classList.add('continued');
  if (cell >= 0) {
    // The rest of a row keeps its columns.
    for (let i = 0; i < cell; i += 1) tail.append(document.createElement(node.children[i].tagName));
    tail.append(rest);
    while (head.children.length < total) head.append(document.createElement('td'));
  } else tail.append(rest);
  return [head, tail];
}

// The most that fits, by halving. `fits(n)` for 1…count. -> 0 when nothing does
function most(count, fits) {
  let low = 0; let high = count;
  while (low < high) { const middle = Math.ceil((low + high) / 2); if (fits(middle)) low = middle; else high = middle - 1; }
  return low;
}

// --- Pages ---
// `design`: { css (already clean), layout, titlePlace, sideParts: [n…] }
// -> [{ width, height, html }]
function layOutSection(section, index, { design, running, numbered, pictures, start }) {
  const { width, height } = section;
  const place = stage(pageCss(design.css, { width, height }), { width, height });
  const { title, parts } = partsOf(section.blocks);
  const sided = design.layout !== 'stacked' && width >= 420;
  const inSide = new Set(sided && !index ? design.sideParts.filter((n) => n >= 0 && n < parts.length) : []);
  if (inSide.size === parts.length) inSide.clear();
  const pages = [];
  let page = null;

  const open = (extra = '') => {
    const flow = el('div', 'flow');
    const column = el('div', 'column', flow);
    const node = el('div', `page ${sided ? design.layout : 'stacked'}${extra}${pages.length ? '' : ' first'}`, column);
    page = { node, flow, column, side: null, section: null, used: false };
    if (sided && !extra) { page.side = el('div', 'side empty'); node.prepend(page.side); }
    if (!extra && (running.length || numbered)) {
      const foot = el('div', 'foot', el('span', 'running'), el('span', 'folio', numbered ? String(start + pages.length + 1) : ''));
      running.forEach((content, i) => { if (i) foot.firstChild.append(' · '); fill(foot.firstChild, content); });
      column.append(foot);
    }
    place.box.replaceChildren(node);
    pages.push(page);
  };

  // Whether `node` ends inside `area`. With text in columns, what doesn't fit
  // runs on to the right.
  const inside = (node, area) => {
    const box = area.getBoundingClientRect();
    const style = getComputedStyle(area);
    const bottom = box.bottom - parseFloat(style.paddingBottom); const right = box.right - parseFloat(style.paddingRight);
    return [...node.getClientRects()].every((r) => r.bottom <= bottom + 0.6 && r.right <= right + 1);
  };

  const flowParts = (list, areaOf, nextArea) => {
    for (const { part, number } of list) {
      let holder = null;
      const hold = (continued) => { holder = el('div', `sec sec-${number + 1}${continued ? ' continued' : ''}`); areaOf().append(holder); };
      hold(false);
      const queue = part.blocks.map((block) => blockOf(block, pictures, section));
      while (queue.length) {
        const node = queue.shift();
        holder.append(node);
        fitWords(node);
        const fits = () => inside(node, areaOf()) && inside(holder, areaOf());
        if (fits()) { page.used = true; continue; }
        const alone = areaOf().children.length === 1 && holder.children.length === 1;
        let rest = null;
        const rows = node.tagName === 'UL' ? node : node.tagName === 'TABLE' ? node.tBodies[0] : null;
        if (rows) {
          const all = [...rows.children];
          const count = most(all.length, (n) => { rows.replaceChildren(...all.slice(0, n)); return fits(); });
          if (count) {
            rows.replaceChildren(...all.slice(0, count));
            rest = node.cloneNode(true);
            rest.classList.add('continued');
            (rest.tagName === 'UL' ? rest : rest.tBodies[0]).replaceChildren(...all.slice(count));
          } else if (alone && all.length) {
            // One item is taller than a page.
            const words = wordStarts(all[0]).length;
            const show = (n) => { const [head] = cutAt(all[0], n); rows.replaceChildren(head); return fits(); };
            const n = words > 1 ? most(words - 1, show) : 0;
            if (n) {
              const [head, tail] = cutAt(all[0], n);
              rows.replaceChildren(head);
              rest = node.cloneNode(true);
              rest.classList.add('continued');
              (rest.tagName === 'UL' ? rest : rest.tBodies[0]).replaceChildren(tail, ...all.slice(1));
            }
          } else rows.replaceChildren(...all);
        } else if (node.tagName === 'P' || alone) {
          const words = wordStarts(node).length;
          let shown = node;
          const show = (n) => { const [head] = cutAt(node, n); shown.replaceWith(head); shown = head; return inside(head, areaOf()) && inside(holder, areaOf()); };
          const n = words > 1 ? most(words - 1, show) : 0;
          // A few stray words are not worth a break.
          if (n >= (alone ? 1 : 14)) { const [head, tail] = cutAt(node, n); shown.replaceWith(head); shown = head; rest = tail; } else shown.replaceWith(node);
        }
        if (rest) queue.unshift(rest);
        else {
          if (alone) throw new DesignError('The area for the text is too small: a single paragraph, picture or heading doesn’t fit on a page of its own. Use smaller margins, a smaller masthead or a wider column.');
          node.remove();
          queue.unshift(node);
          // A heading goes along with what follows it.
          while (/^H[2-4]$/.test(holder.lastElementChild?.tagName || '') && (holder.children.length > 1 || areaOf().children.length > 1)) { const heading = holder.lastElementChild; heading.remove(); queue.unshift(heading); }
        }
        const fresh = !holder.children.length;
        if (fresh) holder.remove();
        if (pages.length > 400) throw new DesignError('This design needs far too many pages.');
        nextArea();
        hold(!fresh || holder.classList.contains('continued'));
      }
    }
  };

  try {
    const masthead = title.length ? el('div', 'masthead', ...title.map((block, i) => (i ? blockOf(block, pictures, section) : fill(el('h1', 'title'), block.content)))) : null;
    if (masthead && design.titlePlace === 'cover') { open(' cover'); page.flow.remove(); page.column.prepend(masthead); page.used = true; open(); } else open();
    if (masthead && design.titlePlace === 'side' && sided) { page.side.append(masthead); page.side.classList.remove('empty'); }
    else if (masthead && design.titlePlace !== 'cover') page.column.prepend(masthead);
    if (masthead) { [...masthead.children].forEach(fitWords); if (design.titlePlace === 'cover') { place.box.replaceChildren(pages[0].node); [...masthead.children].forEach(fitWords); pages[0].node.remove(); place.box.replaceChildren(page.node); } }
    if (masthead && (masthead.getBoundingClientRect().height > height * 0.75)) throw new DesignError('The masthead takes up most of the page. Make the title smaller or its padding less.');

    const numbers = parts.map((part, number) => ({ part, number }));
    const sideStart = pages.length - 1;
    if (inSide.size) {
      // The side column has its own run of pages beside the text.
      let at = sideStart;
      const show = () => { page = pages[at]; if (page.node.parentNode !== place.box) place.box.replaceChildren(page.node); page.side.classList.remove('empty'); };
      show();
      flowParts(numbers.filter(({ number }) => inSide.has(number)), () => page.side, () => { at += 1; if (!pages[at]) open(); show(); });
    }
    let at = sideStart;
    page = pages[at];
    place.box.replaceChildren(page.node);
    flowParts(numbers.filter(({ number }) => !inSide.has(number)), () => page.flow, () => { at += 1; if (pages[at]) { page = pages[at]; place.box.replaceChildren(page.node); } else open(); });
    for (const one of pages) for (const image of one.node.querySelectorAll('img')) image.decoding = 'sync';
    return pages.map(({ node }) => ({ width, height, html: node.outerHTML }));
  } finally {
    place.close();
  }
}

// --- Reading a finished page ---
let pixel = null;
// Any CSS color as { hex, alpha }.
function colorOf(value) {
  pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = '#000';
  pixel.fillStyle = value;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
  return { hex: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, alpha: a / 255 };
}

const REGIONS = '.masthead,.side,.foot,.flow';
const nameOf = (node) => { const region = node.closest(REGIONS); const own = `${node.tagName.toLowerCase()}${[...node.classList].map((c) => `.${c}`).join('')}`; return region && region !== node ? `.${region.classList[0]} ${own}` : own; };

// The text of a page in pieces of one line and one look, where the browser has
// put them. -> [{ text, x, baseline, w, size, font, bold, italic, color, alpha, spacing, url?, node }]
function readRuns(node) {
  const origin = node.getBoundingClientRect();
  const out = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const text = walker.currentNode;
    const parent = text.parentElement;
    if (!text.data.trim()) continue;
    const style = getComputedStyle(parent);
    const size = parseFloat(style.fontSize);
    const font = fontKey(style.fontFamily);
    const { hex, alpha } = colorOf(style.color);
    const look = { size, font, bold: Number(style.fontWeight) >= 600, italic: style.fontStyle !== 'normal', color: hex, alpha, spacing: (parseFloat(style.letterSpacing) || 0) / size, url: parent.closest('a')?.dataset.url, node: parent };
    let run = null;
    let at = 0;
    for (const c of text.data) {
      range.setStart(text, at);
      at += c.length;
      range.setEnd(text, at);
      const box = [...range.getClientRects()].find((r) => r.width > 0);
      if (!box) continue;
      if (!run || Math.abs(box.top - run.top) > 1 || Math.abs(box.left - run.right) > 0.8) {
        run = { ...look, text: '', top: box.top, x: box.left - origin.left, y: box.top - origin.top, h: box.height, right: box.right };
        // The browser rounds the font's ascent to whole pixels.
        run.baseline = run.y + Math.round(FONTS[font].ascent * size);
        out.push(run);
      }
      run.text += c;
      run.right = box.right;
      run.w = box.right - origin.left - run.x;
    }
  }
  return out.filter((run) => run.text.trim());
}

const luminance = ([r, g, b]) => [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (light + 0.05) / (dark + 0.05); };
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Everything on the page but its text and pictures, as a canvas.
async function drawArt(node, css, { width, height }, runs, scale) {
  const copy = node.cloneNode(true);
  const images = [...node.querySelectorAll('img')];
  copy.querySelectorAll('img').forEach((image, i) => { const box = images[i].getBoundingClientRect(); image.removeAttribute('src'); image.style.cssText = `width:${box.width}px;height:${box.height}px;visibility:hidden`; });
  const letters = `${node.textContent}${css}`; // the stylesheet may hold symbols
  const faces = new Map();
  for (const { font, bold, italic } of runs) for (const key of [font, FONTS[font].fallback]) if (key) faces.set(`${key}${bold}${italic}`, { font: key, bold, italic });
  const fonts = (await Promise.all([...faces.values()].map(async (face) => `@font-face{font-family:${familyStack(face.font).split(',')[0]};font-weight:${face.bold ? 700 : 400};font-style:${face.italic ? 'italic' : 'normal'};src:url(data:font/ttf;base64,${await fontBase64(face, letters)})}`))).join('');
  const hidden = '*{-webkit-text-fill-color:transparent!important}*::before,*::after{-webkit-text-fill-color:currentcolor!important}';
  const holder = el('div', '', el('style', '', `${fonts}${css}${hidden}`), copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">${new XMLSerializer().serializeToString(holder)}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

// What is wrong with where the words are, for the AI.
function placeProblems(runs, { width, height }) {
  const problems = new Set();
  for (const run of runs) {
    if (run.x < -1 || run.y < -run.size * 0.4 || run.x + run.w > width + 1 || run.y + run.h > height + run.size * 0.4) problems.add(`"${nameOf(run.node)}" runs off the page.`);
    if (run.size < MIN_TEXT) problems.add(`"${nameOf(run.node)}" is too small to read (${run.size}px).`);
  }
  const boxes = runs.map((run) => ({ run, l: run.x, r: run.x + run.w, t: run.baseline - run.size * 0.68, b: run.baseline })).sort((a, b) => a.t - b.t);
  boxes.forEach((a, i) => {
    for (let k = i + 1; k < boxes.length && boxes[k].t < a.b; k += 1) {
      const b = boxes[k];
      const across = Math.min(a.r, b.r) - Math.max(a.l, b.l); const down = Math.min(a.b, b.b) - b.t;
      if (across > 2 && down > Math.min(a.b - a.t, b.b - b.t) * 0.3) problems.add(`"${nameOf(a.run.node)}" and "${nameOf(b.run.node)}" lie over each other.`);
    }
  });
  return [...problems];
}

const mount = async (page, css) => {
  const size = { width: page.width, height: page.height };
  const place = stage(pageCss(css, size), size);
  place.box.innerHTML = page.html; // made by layOutSection from text nodes
  await Promise.all([...place.box.querySelectorAll('img')].map((image) => image.decode().catch(() => {})));
  return { ...place, node: place.box.firstChild };
};

// Lays the whole document out. `structure`: describeDocument's; `design`:
// { css, layout, titlePlace, sideParts }. -> { css, pages: [{ width, height,
// html }], counts: pages per section, problems: [text for the AI…] }
export async function layOutDesign({ design, structure, pictures = {} }) {
  await bundledFonts();
  const clean = { ...design, css: cleanCss(design.css) };
  if (!clean.css) throw new DesignError('The stylesheet is empty or could not be read.');
  const pages = [];
  const counts = [];
  let kept = 0; let rebuilt = 0;
  for (const [i, section] of structure.sections.entries()) {
    kept = section.first - 1 - rebuilt;
    rebuilt += section.pageIds.length;
    const made = layOutSection(section, i, { design: clean, running: structure.running, numbered: structure.numbered, pictures, start: pages.length + kept });
    counts.push(made.length);
    pages.push(...made);
    await new Promise((resolve) => { setTimeout(resolve); }); // the window stays responsive
  }
  const problems = new Set();
  // Text that can't be read on what is behind it gets another color, the same
  // for its kind on all pages. A few pages show every kind.
  const fixes = new Map();
  const looked = new Set([0, 1, 2, Math.floor(pages.length / 2), pages.length - 1]);
  for (const [i, page] of pages.entries()) {
    const shown = await mount(page, clean.css);
    try {
      const runs = readRuns(shown.node);
      for (const problem of placeProblems(runs, page)) problems.add(problem);
      if (!looked.has(i)) continue;
      const { context, canvas } = await drawArt(shown.node, pageCss(clean.css, page), page, runs, 1);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      for (const run of runs) {
        const spots = [];
        for (let k = 0; k < 9; k += 1) {
          const x = Math.max(0, Math.min(canvas.width - 1, Math.round(run.x + (run.w * (k + 0.5)) / 9))); const y = Math.max(0, Math.min(canvas.height - 1, Math.round(run.baseline - run.size * (0.1 + 0.25 * (k % 3)))));
          const p = (y * canvas.width + x) * 4;
          spots.push([data[p], data[p + 1], data[p + 2]]);
        }
        const worst = (color, alpha) => Math.min(...spots.map((spot) => contrast(color.map((v, c) => v * alpha + spot[c] * (1 - alpha)), spot)));
        const wanted = run.size >= 18 || (run.size >= 14 && run.bold) ? 3 : 4.3;
        const now = worst(rgbOf(run.color), run.alpha);
        if (now >= wanted) continue;
        const name = nameOf(run.node);
        const best = worst([255, 255, 255], 1) > worst([27, 31, 39], 1) ? '#ffffff' : '#1b1f27';
        if (now < wanted - 0.8) problems.add(`"${name}" is hard to read: its color has too little contrast with what is behind it (${now.toFixed(1)}, needs ${wanted}).`);
        if (!fixes.has(name)) fixes.set(name, best);
      }
    } finally { shown.close(); }
  }
  const fixed = fixes.size ? pages.map((page) => {
    const box = el('template');
    box.innerHTML = page.html;
    for (const node of box.content.querySelectorAll('*')) if (fixes.has(nameOf(node))) node.style.setProperty('color', fixes.get(nameOf(node)), 'important');
    return { ...page, html: box.innerHTML };
  }) : pages;
  const contrastOnly = [...problems].every((problem) => problem.includes('hard to read'));
  return { css: clean.css, pages: fixed, counts, problems: [...problems], usable: contrastOnly };
}

// A finished page for composeDesign.js: its artwork, and its words and
// pictures with their places.
export async function readPage(page, css) {
  await bundledFonts();
  const shown = await mount(page, css);
  try {
    const runs = readRuns(shown.node);
    const { canvas } = await drawArt(shown.node, pageCss(css, page), page, runs, ART_SCALE);
    const origin = shown.node.getBoundingClientRect();
    const images = [...shown.node.querySelectorAll('img')].map((image) => { const box = image.getBoundingClientRect(); return { id: image.dataset.picture, x: box.left - origin.left, y: box.top - origin.top, w: box.width, h: box.height }; });
    const file = (type, quality) => new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('A page of the design could not be drawn.'))), type, quality); });
    let art = await file('image/png');
    if (art.size > 250_000) { const photo = await file('image/jpeg', 0.92); if (photo.size < art.size) art = photo; }
    return {
      width: page.width, height: page.height, images,
      art: { mime: art.type, bytes: new Uint8Array(await art.arrayBuffer()) },
      runs: runs.map(({ text, x, baseline, w, h, y, size, font, bold, italic, color, alpha, spacing, url }) => ({ text, x, baseline, w, h, y, size, font, bold, italic, color, alpha, spacing, ...(url ? { url } : {}) })),
    };
  } finally { shown.close(); }
}
