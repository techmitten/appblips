// Turns the characters PDFium reports (pdfiumCore.js read) into paragraphs a
// person would recognise, and wraps text the way the finished PDF will. Pure.

// `fallback`: the family that writes the letters this one doesn't have. Sans,
// Serif and Mono have every letter fontCoverage.js lists.
export const FONTS = {
  sans: { label: 'Sans', family: 'Liberation Sans', file: 'LiberationSans', ascent: 0.905, descent: 0.212 },
  serif: { label: 'Serif', family: 'Liberation Serif', file: 'LiberationSerif', ascent: 0.891, descent: 0.216 },
  mono: { label: 'Mono', family: 'Liberation Mono', file: 'LiberationMono', ascent: 0.833, descent: 0.3 },
  lato: { label: 'Lato', family: 'Lato', file: 'Lato', ascent: 0.987, descent: 0.213, fallback: 'sans' },
  poppins: { label: 'Poppins', family: 'Poppins', file: 'Poppins', ascent: 1.05, descent: 0.35, fallback: 'sans' },
  ptserif: { label: 'PT Serif', family: 'PT Serif', file: 'PTSerif', ascent: 1.039, descent: 0.286, fallback: 'serif' },
  playfair: { label: 'Playfair Display', family: 'Playfair Display', file: 'PlayfairDisplay', ascent: 1.082, descent: 0.251, fallback: 'serif' },
};
export const fontStyleName = ({ bold, italic }) => (bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular');
// The same style in the family that stands in for missing letters, or null.
export const fallbackStyle = (style) => (FONTS[style.font]?.fallback ? { ...style, font: FONTS[style.font].fallback } : null);
export const fontFile = (style) => `${(FONTS[style.font] || FONTS.sans).file}-${fontStyleName(style)}.ttf`;

const round = (n) => Math.round(n * 100) / 100;

// The bundled family and style closest to a PDF font.
export function matchFont({ name = '', flags = 0 } = {}, weight = 0) {
  const plain = name.replace(/^[A-Z]{6}\+/, '');
  const bundled = [[/^lato\b/i, 'lato'], [/^poppins/i, 'poppins'], [/^pt[ _-]?serif/i, 'ptserif'], [/^playfair ?display/i, 'playfair']].find(([re]) => re.test(plain))?.[1];
  const mono = /mono|courier|consol|menlo|typewriter|fixed/i.test(plain) || Boolean(flags & 1);
  const sans = /sans|arial|helvet|calibri|verdana|tahoma|roboto|inter\b|open|lato|gothic|segoe/i.test(plain);
  const serif = !sans && (/serif|times|roman|georgia|garamond|cambria|minion|tinos|palatino|bookman|baskerville|caslon|didot|century|cmr|nimbusrom/i.test(plain) || Boolean(flags & 2));
  return {
    font: bundled || (mono ? 'mono' : serif ? 'serif' : 'sans'),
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

// How a character looks. `face`: which of the PDF's own fonts it is in.
// `slanted`: that font is upright, and only drawn leaning.
const styleOf = (char) => ({ ...matchFont(char.font, char.weight), ...(char.slanted ? { italic: true, slanted: true } : {}), color: hex(char.color), ...(Number.isInteger(char.font?.n) ? { face: char.font.n } : {}) });

// The same text with the style of every UTF-16 unit, kept as one shared key
// per style. Spaces PDFium made up take the style before them.
function styledUnits(chars) {
  const units = [];
  const known = new Map(); // font -> `${weight}${color}` -> key
  let key = null;
  for (const char of chars) {
    if (char.font) {
      if (!known.has(char.font)) known.set(char.font, new Map());
      const look = `${char.weight}/${char.color}/${char.slanted}`;
      if (!known.get(char.font).has(look)) known.get(char.font).set(look, JSON.stringify(styleOf(char)));
      key = known.get(char.font).get(look);
    }
    for (let i = 0; i < char.c.length; i += 1) units.push([char.c[i], key]);
  }
  const first = units.find(([, k]) => k)?.[1];
  return units.map(([c, k]) => [c, k || first]);
}

// The space the PDF adds between letters beyond their own width, in ems:
// tracking, or the average of its kerning. Text set again needs it to come out
// as wide as it was. The gaps between words don't count in justified text,
// which stretches them.
function letterSpacing(lines) {
  const justified = lines.length > 2 && lines.slice(0, -1).every((line) => Math.abs(line.right - lines[0].right) < line.size * 0.1);
  let sum = 0; let count = 0;
  for (const { gaps } of lines) for (const { gap, word } of gaps) if (!(word && justified)) { sum += gap; count += 1; }
  const mean = count ? Math.round((sum / count) * 1e4) / 1e4 : 0;
  return Math.abs(mean) < 0.0005 ? 0 : mean;
}
const gapsOf = (chars, size) => chars.slice(1).flatMap((b, i) => {
  const a = chars[i];
  if (!a.loose || !b.origin || a.angle !== 0) return [];
  const gap = (b.origin[0] - a.loose[2]) / size;
  return Math.abs(gap) < 0.6 ? [{ gap, word: !a.c.trim() || !b.c.trim() }] : [];
});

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
    style: common(shown, styleOf),
    units: styledUnits(chars),
    gaps: gapsOf(chars, size),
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

// The lines as one text. A line that ends in a hyphen mid-word is joined back
// together.
function joinLines(lines) {
  let units = [];
  for (const { units: next } of lines) {
    if (units.length && units.at(-1)[0] === '-' && /[a-z]/.test(units.at(-2)?.[0] || '') && /[a-z]/.test(next[0][0])) units.pop();
    else if (units.length) units.push([' ', units.at(-1)[1]]);
    units = units.concat(next);
  }
  const text = [];
  for (const [c, key] of units) {
    if (/[\u00ad\ufffe]/.test(c)) continue;
    const clean = /[\u00a0\u2000-\u200a]/.test(c) ? ' ' : c;
    if (clean !== ' ' || text.at(-1)?.[0] !== ' ') text.push([clean, key]);
  }
  return text;
}

// Neighbours with the same style as one run: [{ n: how many units, …style }]
const toRuns = (units) => {
  const runs = [];
  let last = null;
  for (const [, key] of units) {
    if (key === last) runs.at(-1).n += 1;
    else runs.push({ n: 1, ...JSON.parse(key) });
    last = key;
  }
  return runs;
};

// -> [{ id, text, lines, x, y, w, h, size, lineHeight, align, angle, editable,
//       style: { font, bold, italic, color, face? }, runs?, spacing, ranges }]
// `ranges` are the characters to remove when the paragraph is changed. `runs`:
// the styles of its parts, when it has more than one. `source`: names the page
// the characters are from; without it the PDF's own fonts aren't noted.
export function toParagraphs(chars, source = '') {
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
    const units = joinLines(lines);
    const text = units.map(([c]) => c).join('');
    const named = ({ face, ...style }) => (source && face !== undefined ? { ...style, face: `${source}/${face}` } : style);
    const runs = toRuns(units).map(named);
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
      style: named(first.style),
      ...(runs.length > 1 ? { runs } : {}),
      spacing: letterSpacing(lines),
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

export const plainText = (text) => String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ');

// Splits plain text into the lines it will be drawn as. `measure(text, start)`
// gives a width in points; `start` is where the text begins in the whole.
// -> [{ text, start }]
export function wrapLines(text, width, measure) {
  const lines = [];
  let start = 0; // of the line being filled
  for (const block of text.split('\n')) {
    let line = '';
    const push = (part) => { lines.push({ text: part.trimEnd(), start }); start += part.length; };
    for (const word of block.split(/(?<= )/)) {
      const next = line + word;
      if (measure(next.trimEnd(), start) <= width + 0.01) { line = next; continue; }
      if (line) push(line);
      line = word;
      // A word wider than the box is cut to fit.
      while (measure(line.trimEnd(), start) > width + 0.01 && [...line].length > 1) {
        const letters = [...line];
        let n = letters.length - 1;
        while (n > 1 && measure(letters.slice(0, n).join(''), start) > width + 0.01) n -= 1;
        push(letters.slice(0, n).join(''));
        line = letters.slice(n).join('');
      }
    }
    push(line);
    start += 1; // the line break
  }
  return lines;
}

export const wrapText = (text, width, measure) => wrapLines(plainText(text), width, measure).map((line) => line.text);

// --- Text with several styles ---
const MAX_COMPARED = 600; // words, on each side

// The styles for `after`, when `before` with `runs` was changed into it: words
// that stayed keep theirs, and a changed word takes that of the one it
// replaces, or else of the text before it.
export function carryRuns(before, runs, after) {
  if (!runs?.length || !after) return null;
  const styles = runs.flatMap((run) => Array(run.n).fill(run));
  const words = (text) => text.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu) || [];
  const [a, b] = [words(before), words(after)];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail += 1;
  const [rows, columns] = [a.length - head - tail, b.length - head - tail];
  // How many words both have in common, in the part that differs.
  const table = rows <= MAX_COMPARED && columns <= MAX_COMPARED ? Array.from({ length: rows + 1 }, () => new Uint16Array(columns + 1)) : null;
  for (let r = rows - 1; table && r >= 0; r -= 1) {
    for (let c = columns - 1; c >= 0; c -= 1) table[r][c] = a[head + r] === b[head + c] ? table[r + 1][c + 1] + 1 : Math.max(table[r + 1][c], table[r][c + 1]);
  }
  const common = (row, column) => (table ? table[row - head][column - head] : 0); // from here on
  const out = [];
  let i = 0; let at = 0; // the word of `before`, and where it starts
  const skip = () => { at += a[i].length; i += 1; };
  b.forEach((word, j) => {
    const middle = j >= head && j < b.length - tail;
    if (middle) while (i < head + rows && common(i, j) === common(i + 1, j) && common(i, j) > common(i, j + 1)) skip();
    if (j >= b.length - tail) while (i < a.length - tail) skip();
    const kept = i < a.length && a[i] === word && (!middle || (i < head + rows && common(i, j) === common(i + 1, j + 1) + 1));
    if (kept) {
      out.push(...styles.slice(at, at + word.length));
      skip();
      return;
    }
    const replaces = i < head + rows && Boolean(word.trim()) === Boolean(a[i].trim()) && common(i, j) === common(i + 1, j);
    const style = (replaces ? styles[at] : null) || out.at(-1) || styles[at] || styles[0];
    for (let k = 0; k < word.length; k += 1) out.push(style);
    if (replaces) skip();
  });
  const next = [];
  for (const style of out) if (next.length && next.at(-1).from === style) next.at(-1).n += 1; else next.push({ from: style, n: 1 });
  return next.map(({ from, n }) => ({ ...from, n }));
}

// A text item saying something else.
export const withText = (op, text) => ({ ...op, text, ...(op.runs ? { runs: carryRuns(op.text, op.runs, text) } : {}) });

// What choosing another look changes in a text item, all through its text.
export function restyle(op, change) {
  const look = Object.fromEntries(['font', 'bold', 'italic', 'color'].filter((key) => key in change).map((key) => [key, change[key]]));
  if (!Object.keys(look).length) return change;
  // The PDF's own font is only there in the look it has.
  if ('font' in look || 'bold' in look || 'italic' in look) { look.face = null; look.slanted = false; }
  const runs = op.runs?.map((run) => ({ ...run, ...look }));
  const lookOf = ({ font, bold, italic, color, face }) => JSON.stringify([font, bold, italic, color, face || null]);
  return { ...change, ...look, ...(runs ? { runs: runs.every((run) => lookOf(run) === lookOf(runs[0])) ? null : runs } : {}) };
}

// The PDF's own fonts to look for a letter in: the one of this part, and,
// for letters the bundled fonts don't have either, the rest of the text's.
export const facesOf = (style) => ({ own: style.face || null, others: [...new Set([style.face, ...(style.runs || []).map((run) => run.face)])].filter((face) => face && face !== style.face) });
