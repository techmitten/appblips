// Writes a small OpenType font from glyph outlines, so letters taken out of a
// PDF (pdfFonts.js) can be typed with on screen and embedded in the export.
// One glyph per letter, no kerning or ligatures. Pure.

const EM = 1000;

const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
};
const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
// Big-endian numbers: fields('u16', 1, 'i32', -5…)
const SIZES = { u8: 1, u16: 2, i16: 2, u32: 4 };
function fields(...items) {
  let size = 0;
  for (let i = 0; i < items.length; i += 2) size += SIZES[items[i]];
  const view = new DataView(new ArrayBuffer(size));
  for (let i = 0, at = 0; i < items.length; at += SIZES[items[i]], i += 2) {
    if (items[i] === 'u8') view.setUint8(at, items[i + 1]);
    else if (items[i] === 'u16') view.setUint16(at, items[i + 1]);
    else if (items[i] === 'i16') view.setInt16(at, items[i + 1]);
    else view.setUint32(at, items[i + 1]);
  }
  return new Uint8Array(view.buffer);
}

// --- CFF, the outlines ---
// A list of byte strings, as CFF stores them.
function cffIndex(items) {
  if (!items.length) return fields('u16', 0);
  const offsets = new DataView(new ArrayBuffer((items.length + 1) * 4));
  let at = 1;
  items.forEach((item, i) => { offsets.setUint32(i * 4, at); at += item.length; });
  offsets.setUint32(items.length * 4, at);
  return join([fields('u16', items.length, 'u8', 4), new Uint8Array(offsets.buffer), ...items]);
}
const dictInt = (value) => fields('u8', 29, 'u32', value >>> 0);

// A number in a glyph's drawing program; fractions are kept as 16.16.
function drawNumber(out, value) {
  if (Number.isInteger(value) && Math.abs(value) <= 107) { out.push(value + 139); return; }
  if (Number.isInteger(value) && Math.abs(value) < 32768) { out.push(28, (value >> 8) & 255, value & 255); return; }
  const fixed = Math.round(value * 65536);
  out.push(255, (fixed >> 24) & 255, (fixed >> 16) & 255, (fixed >> 8) & 255, fixed & 255);
}

const MOVE = 21; const LINE = 5; const CURVE = 8; const END = 14;

// `path`: [['M', x, y], ['L', x, y], ['C', x1, y1, x2, y2, x, y]…], 1 = the em.
function charString({ width, path }) {
  const out = [];
  drawNumber(out, Math.round(width * EM));
  let [x, y] = [0, 0];
  const snap = (value) => Math.max(-16000, Math.min(16000, Math.round(value * EM * 256) / 256));
  for (const [op, ...points] of path) {
    for (let i = 0; i < points.length; i += 2) {
      const [nx, ny] = [snap(points[i]), snap(points[i + 1])];
      drawNumber(out, nx - x);
      drawNumber(out, ny - y);
      [x, y] = [nx, ny];
    }
    out.push(op === 'M' ? MOVE : op === 'L' ? LINE : CURVE);
  }
  out.push(END);
  return Uint8Array.from(out);
}

function cffTable(name, glyphs, box) {
  const charStrings = cffIndex(glyphs.map(charString));
  const strings = cffIndex(glyphs.slice(1).map((_, i) => ascii(`g${i + 1}`)));
  const names = cffIndex([ascii(name)]);
  const charset = glyphs.length > 1 ? fields('u8', 2, 'u16', 391, 'u16', glyphs.length - 2) : fields('u8', 0);
  const privateDict = join([dictInt(0), fields('u8', 20), dictInt(0), fields('u8', 21)]);
  const top = (charsetAt, charStringsAt, privateAt) => cffIndex([join([
    ...box.map(dictInt), fields('u8', 5),
    dictInt(charsetAt), fields('u8', 15), dictInt(charStringsAt), fields('u8', 17),
    dictInt(privateDict.length), dictInt(privateAt), fields('u8', 18),
  ])]);
  const start = 4 + names.length + top(0, 0, 0).length + strings.length + 2;
  const charStringsAt = start + charset.length;
  return join([
    fields('u8', 1, 'u8', 0, 'u8', 4, 'u8', 4), names, top(start, charStringsAt, charStringsAt + charStrings.length), strings, cffIndex([]),
    charset, charStrings, privateDict,
  ]);
}

// --- The other tables ---
function cmapTable(codes) {
  const groups = [];
  codes.forEach((code, i) => {
    const last = groups.at(-1);
    if (last && last[1] + 1 === code) last[1] = code;
    else groups.push([code, code, i + 1]);
  });
  const bytes = fields(...groups.flatMap(([from, to, glyph]) => ['u32', from, 'u32', to, 'u32', glyph]));
  return join([
    fields('u16', 0, 'u16', 1, 'u16', 3, 'u16', 10, 'u32', 12),
    fields('u16', 12, 'u16', 0, 'u32', 16 + bytes.length, 'u32', 0, 'u32', groups.length), bytes,
  ]);
}

function nameTable(name, style) {
  const texts = [[1, name], [2, style], [4, name], [6, name]].map(([id, text]) => [id, fields(...[...text].flatMap((c) => ['u16', c.charCodeAt(0)]))]);
  let at = 0;
  const records = texts.map(([id, bytes]) => { at += bytes.length; return fields('u16', 3, 'u16', 1, 'u16', 0x409, 'u16', id, 'u16', bytes.length, 'u16', at - bytes.length); });
  return join([fields('u16', 0, 'u16', texts.length, 'u16', 6 + texts.length * 12), ...records, ...texts.map(([, bytes]) => bytes)]);
}

const checksum = (bytes) => {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) sum = (sum + (((bytes[i] << 24) | ((bytes[i + 1] || 0) << 16) | ((bytes[i + 2] || 0) << 8) | (bytes[i + 3] || 0)) >>> 0)) >>> 0;
  return sum;
};

// `glyphs`: [{ code, width, path }], widths and outlines in ems. `ascent` and
// `descent`: above and below the baseline, in ems. -> the font file's bytes.
export function buildGlyphFont({ name, glyphs, ascent, descent, bold = false, italic = false }) {
  const psName = name.replace(/[^A-Za-z0-9-]/g, '').slice(0, 60) || 'Font';
  const sorted = [...glyphs].sort((a, b) => a.code - b.code);
  const all = [{ width: 0.5, path: [] }, ...sorted];
  const xs = []; const ys = [];
  for (const { path } of all) for (const [, ...points] of path) points.forEach((value, i) => (i % 2 ? ys : xs).push(value * EM));
  const edge = (list, pick, round) => (list.length ? Math.max(-16000, Math.min(16000, round(list.reduce((a, b) => pick(a, b))))) : 0);
  const box = [edge(xs, Math.min, Math.floor), edge(ys, Math.min, Math.floor), edge(xs, Math.max, Math.ceil), edge(ys, Math.max, Math.ceil)];
  const [up, down] = [Math.round(ascent * EM), Math.round(descent * EM)];
  const widths = all.map(({ width }) => Math.max(0, Math.min(65535, Math.round(width * EM))));
  const top = (code) => { const glyph = sorted.find((g) => g.code === code); return glyph?.path.length ? Math.round(Math.max(...glyph.path.flatMap(([, ...p]) => p.filter((_, i) => i % 2))) * EM) : 0; };
  const first = Math.min(0xffff, sorted[0]?.code ?? 0); const last = Math.min(0xffff, sorted.at(-1)?.code ?? 0);
  const style = bold && italic ? 'Bold Italic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';

  const tables = {
    'CFF ': cffTable(psName, all, box),
    'OS/2': fields(
      'u16', 4, 'i16', Math.round(widths.reduce((a, b) => a + b, 0) / widths.length), 'u16', bold ? 700 : 400, 'u16', 5, 'u16', 0,
      ...[650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0].flatMap((n) => ['i16', n]),
      ...Array(10).fill(['u8', 0]).flat(), 'u32', 1, 'u32', 0, 'u32', 0, 'u32', 0, 'u32', 0x20202020,
      'u16', (bold ? 0x20 : 0) | (italic ? 1 : 0) | (bold || italic ? 0 : 0x40), 'u16', first, 'u16', last,
      'i16', up, 'i16', -down, 'i16', 0, 'u16', up, 'u16', down, 'u32', 1, 'u32', 0,
      'i16', top(120), 'i16', top(72), 'u16', 0, 'u16', 32, 'u16', 1,
    ),
    cmap: cmapTable(sorted.map(({ code }) => code)),
    head: fields(
      'u32', 0x10000, 'u32', 0x10000, 'u32', 0, 'u32', 0x5f0f3cf5, 'u16', 3, 'u16', EM, 'u32', 0, 'u32', 0, 'u32', 0, 'u32', 0,
      ...box.flatMap((n) => ['i16', n]), 'u16', (bold ? 1 : 0) | (italic ? 2 : 0), 'u16', 6, 'i16', 2, 'i16', 0, 'i16', 0,
    ),
    hhea: fields('u32', 0x10000, 'i16', up, 'i16', -down, 'i16', 0, 'u16', Math.max(...widths), 'i16', box[0], 'i16', 0, 'i16', box[2], 'i16', 1, ...Array(7).fill(['i16', 0]).flat(), 'u16', all.length),
    hmtx: fields(...all.flatMap(({ path }, i) => ['u16', widths[i], 'i16', edge(path.flatMap(([, ...p]) => p.filter((_, k) => !(k % 2)).map((v) => v * EM)), Math.min, Math.floor)])),
    maxp: fields('u32', 0x5000, 'u16', all.length),
    name: nameTable(psName, style),
    post: fields('u32', 0x30000, 'u32', 0, 'i16', -100, 'i16', 50, 'u32', 0, 'u32', 0, 'u32', 0, 'u32', 0, 'u32', 0),
  };

  const tags = Object.keys(tables); // already in the order the format wants
  const range = 2 ** Math.floor(Math.log2(tags.length));
  let at = 12 + tags.length * 16;
  const headAt = tags.slice(0, tags.indexOf('head')).reduce((n, tag) => n + Math.ceil(tables[tag].length / 4) * 4, at);
  const records = []; const bodies = [];
  for (const tag of tags) {
    const bytes = tables[tag];
    records.push(ascii(tag), fields('u32', checksum(bytes), 'u32', at, 'u32', bytes.length));
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    bodies.push(padded);
    at += padded.length;
  }
  const font = join([ascii('OTTO'), fields('u16', tags.length, 'u16', range * 16, 'u16', Math.log2(range), 'u16', (tags.length - range) * 16), ...records, ...bodies]);
  new DataView(font.buffer).setUint32(headAt + 8, (0xb1b0afba - checksum(font)) >>> 0);
  return font;
}
