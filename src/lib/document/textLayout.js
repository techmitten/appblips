// Turns the characters PDFium reports (pdfiumCore.js read) into paragraphs a
// person would recognise, and wraps text the way the finished PDF will. Pure.

export const FONTS = {
  sans: { label: 'Sans', family: 'Liberation Sans', file: 'LiberationSans', ascent: 0.905, descent: 0.212 },
  serif: { label: 'Serif', family: 'Liberation Serif', file: 'LiberationSerif', ascent: 0.891, descent: 0.216 },
  mono: { label: 'Mono', family: 'Liberation Mono', file: 'LiberationMono', ascent: 0.833, descent: 0.3 },
};
export const fontStyleName = ({ bold, italic }) => (bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular');
export const fontFile = (style) => `${(FONTS[style.font] || FONTS.sans).file}-${fontStyleName(style)}.ttf`;

const round = (n) => Math.round(n * 100) / 100;

// The bundled family and style closest to a PDF font.
export function matchFont({ name = '', flags = 0 } = {}, weight = 0) {
  const plain = name.replace(/^[A-Z]{6}\+/, '');
  const mono = /mono|courier|consol|menlo|typewriter|fixed/i.test(plain) || Boolean(flags & 1);
  const sans = /sans|arial|helvet|calibri|verdana|tahoma|roboto|inter\b|open|lato|gothic|segoe/i.test(plain);
  const serif = !sans && (/serif|times|roman|georgia|garamond|cambria|minion|tinos|palatino|bookman|baskerville|caslon|didot|century|cmr|nimbusrom/i.test(plain) || Boolean(flags & 2));
  return {
    font: mono ? 'mono' : serif ? 'serif' : 'sans',
    bold: /bold|black|heavy|semibold|demi/i.test(plain) || weight >= 600,
    italic: /italic|oblique|slanted/i.test(plain) || Boolean(flags & 64),
  };
}

const hex = (color) => `#${(color || [0, 0, 0]).map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;

// The most common value of `pick(char)`.
const common = (chars, pick) => {
  const counts = new Map();
  for (const char of chars) {
    const key = JSON.stringify(pick(char));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return JSON.parse([...counts].sort((a, b) => b[1] - a[1])[0][0]);
};

const BULLET = /^(?:[•◦▪‣●○■–—*-]|\(?(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4})[.)])\s/;

// One line of text on the page: a run of characters on the same baseline with
// no gap wide enough to be a column or a table cell.
function toLine(chars) {
  const shown = chars.filter((char) => char.box);
  const size = common(shown, (char) => round(char.size));
  const xs = chars.map((char) => (char.loose || char.box || [0, 0, 0, 0]));
  const box = {
    x: Math.min(...shown.map((c) => (c.loose || c.box)[0])),
    right: Math.max(...shown.map((c) => (c.loose || c.box)[2])),
    top: Math.min(...shown.map((c) => c.box[1])),
    bottom: Math.max(...shown.map((c) => c.box[3])),
  };
  return {
    text: chars.map((char) => char.c).join(''),
    // Where each character starts and ends, for marking part of a line.
    edges: xs.map((b) => [round(b[0]), round(b[2])]),
    start: chars[0].i,
    end: chars.at(-1).i + 1,
    ranges: rangesOf(chars),
    baseline: shown[0].origin[1],
    size,
    angle: shown[0].angle,
    hidden: shown.every((char) => char.font?.hidden),
    style: { ...common(shown, (char) => matchFont(char.font, char.weight)), color: hex(common(shown, (char) => char.color || [0, 0, 0])) },
    ...box,
  };
}

const rangesOf = (chars) => {
  const ranges = [];
  for (const { i } of chars) {
    const last = ranges.at(-1);
    if (last && last[1] === i) last[1] = i + 1;
    else ranges.push([i, i + 1]);
  }
  return ranges;
};

const mergeRanges = (lists) => {
  const out = [];
  for (const [start, end] of lists.flat().sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
};

const HYPHEN = String.fromCharCode(2); // how PDFium reports one at a line's end

function splitLines(chars) {
  const lines = [];
  let current = [];
  const finish = () => {
    while (current.length && !current.at(-1).c.trim()) current.pop();
    while (current.length && !current[0].c.trim()) current.shift();
    if (current.some((char) => char.box)) lines.push(toLine(current));
    current = [];
  };
  let last = null; // the previous character with a place on the page
  for (const char of chars) {
    if (char.c === HYPHEN) char.c = '-';
    if (!char.c || char.c === '\r' || char.c === '\n') { finish(); last = null; continue; }
    if (!char.origin) { if (current.length) current.push({ ...char, c: ' ' }); continue; }
    if (last) {
      const sideways = char.angle !== last.angle;
      const upright = char.angle === 0;
      const moved = upright && Math.abs(char.origin[1] - last.origin[1]) > last.size * 0.45;
      const end = (last.loose || last.box || [0, 0, last.origin[0]])[2];
      const gap = char.origin[0] - end;
      if (sideways || moved || (upright && (gap > last.size * 1.6 || gap < -last.size * 1.5))) finish();
    }
    current.push(char);
    last = char;
  }
  finish();
  return lines;
}

function belongsTogether(paragraph, line) {
  const last = paragraph.at(-1);
  if (last.angle !== 0 || line.angle !== 0) return false;
  if (Math.abs(last.size - line.size) > last.size * 0.08) return false;
  if (last.style.font !== line.style.font || last.style.bold !== line.style.bold || last.style.color !== line.style.color) return false;
  const leading = line.baseline - last.baseline;
  if (leading < last.size * 0.8 || leading > last.size * 1.75) return false;
  if (paragraph.length > 1 && Math.abs(leading - (last.baseline - paragraph.at(-2).baseline)) > last.size * 0.25) return false;
  if (BULLET.test(line.text)) return false;
  if (line.x > last.right || line.right < last.x) return false;
  const first = paragraph[0];
  const left = Math.abs(line.x - last.x) < last.size * 0.8;
  const hanging = paragraph.length === 1 && (BULLET.test(first.text) || last.x - line.x < last.size * 3) && Math.abs(line.x - last.x) < last.size * 3;
  const center = Math.abs((line.x + line.right) / 2 - (last.x + last.right) / 2) < last.size * 0.4;
  const right = Math.abs(line.right - last.right) < last.size * 0.4;
  if (!(left || hanging || center || right)) return false;
  // A line that stops well short of the widest one ends its paragraph, when
  // the next word would have fitted.
  if (left && paragraph.length) {
    const widest = Math.max(line.right, ...paragraph.map((l) => l.right));
    const firstWord = (line.text.match(/^\S+/) || [''])[0].length * line.size * 0.5;
    if (!center && widest - last.right > firstWord + last.size * 1.2) return false;
  }
  return true;
}

const alignOf = (lines) => {
  if (lines.length < 2) return 'left';
  const spread = (values) => Math.max(...values) - Math.min(...values);
  const slack = lines[0].size * 0.5;
  if (spread(lines.map((l) => l.x)) <= slack) return 'left';
  if (spread(lines.map((l) => (l.x + l.right) / 2)) <= slack) return 'center';
  if (spread(lines.map((l) => l.right)) <= slack) return 'right';
  return 'left';
};

// -> [{ id, text, lines, x, y, w, h, size, lineHeight, align, angle, editable,
//       style: { font, bold, italic, color }, ranges }]
// `ranges` are the characters to remove when the paragraph is changed.
export function toParagraphs(chars) {
  const groups = [];
  for (const line of splitLines(chars)) {
    const group = groups.at(-1);
    if (group && belongsTogether(group, line)) group.push(line);
    else groups.push([line]);
  }
  return groups.map((lines, index) => {
    const first = lines[0];
    const leading = lines.length > 1 ? (lines.at(-1).baseline - first.baseline) / (lines.length - 1) : first.size * 1.2;
    const x = Math.min(...lines.map((l) => l.x));
    const y = Math.min(...lines.map((l) => l.top));
    // A line that ends in a hyphen mid-word is joined back together.
    const text = lines.reduce((all, line) => (!all ? line.text : /[a-z]-$/.test(all) && /^[a-z]/.test(line.text) ? all.slice(0, -1) + line.text : `${all} ${line.text}`), '')
      .replace(/[\u00a0\u2000-\u200a]/g, ' ').replace(/[\u00ad\ufffe]/g, '').replace(/ {2,}/g, ' ');
    return {
      id: `t${index + 1}`,
      text,
      lines,
      x: round(x),
      y: round(y),
      w: round(Math.max(...lines.map((l) => l.right)) - x),
      h: round(Math.max(...lines.map((l) => l.bottom)) - y),
      baseline: round(first.baseline),
      size: first.size,
      lineHeight: Math.max(0.8, Math.min(3, round(leading / first.size))),
      align: alignOf(lines),
      angle: first.angle,
      // Text that runs up, down or at a slant can be removed and marked, not retyped.
      editable: first.angle === 0 && !first.hidden,
      hidden: lines.every((line) => line.hidden),
      style: first.style,
      ranges: mergeRanges(lines.map((line) => line.ranges)),
    };
  });
}

// The areas of the page `query` covers in a paragraph, one per line it is on.
// Lines are searched joined with spaces, so a phrase that wraps is found.
export function textRects(paragraph, query, { all = true } = {}) {
  const fold = (s) => s.toLowerCase();
  const chars = [];
  paragraph.lines.forEach((line, l) => {
    if (l) chars.push({ c: ' ', l: -1 });
    let e = 0;
    for (const c of line.text) { chars.push({ c: /\s/.test(c) ? ' ' : c, l, edge: line.edges[e] }); e += 1; }
  });
  const wanted = [...fold(query.trim().replace(/\s+/g, ' '))];
  if (!wanted.length) return [];
  const found = [];
  for (let i = 0; i + wanted.length <= chars.length; i += 1) {
    if (!wanted.every((c, k) => fold(chars[i + k].c) === c)) continue;
    const byLine = new Map();
    for (const { l, edge } of chars.slice(i, i + wanted.length)) {
      if (l < 0 || !edge) continue;
      const span = byLine.get(l) || [Infinity, -Infinity];
      byLine.set(l, [Math.min(span[0], edge[0]), Math.max(span[1], edge[1])]);
    }
    found.push([...byLine].map(([l, [left, right]]) => {
      const line = paragraph.lines[l];
      return lineRect(line, left, right);
    }));
    if (!all) break;
    i += wanted.length - 1;
  }
  return found;
}

const lineRect = (line, left, right) => {
  const top = Math.min(line.top, line.baseline - line.size * 0.72);
  const bottom = Math.max(line.bottom, line.baseline + line.size * 0.2);
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
};

export const paragraphRects = (paragraph) => paragraph.lines.map((line) => (line.angle === 0
  ? lineRect(line, line.x, line.right)
  : { x: round(line.x), y: round(line.top), w: round(line.right - line.x), h: round(line.bottom - line.top) }));

// Splits text into the lines it will be drawn as. `measure(text)` gives a
// width in points at the text's own size.
export function wrapText(text, width, measure) {
  const lines = [];
  for (const block of String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let line = '';
    for (const word of block.split(/(?<= )/)) {
      const next = line + word;
      if (measure(next.trimEnd()) <= width + 0.01) { line = next; continue; }
      if (line) lines.push(line.trimEnd());
      line = word;
      // A word wider than the box is cut to fit.
      while (measure(line.trimEnd()) > width + 0.01 && [...line].length > 1) {
        const letters = [...line];
        let n = letters.length - 1;
        while (n > 1 && measure(letters.slice(0, n).join('')) > width + 0.01) n -= 1;
        lines.push(letters.slice(0, n).join(''));
        line = letters.slice(n).join('');
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
