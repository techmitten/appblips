// The fonts inside a PDF, rebuilt so changed text can keep them. A PDF mostly
// holds only the letters it uses, so a rebuilt font ("face") has those, and
// anything else is written in the closest bundled font. Used by the studio's
// worker, and in Node by the tests.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from '@cantoo/pdf-lib';
import { buildGlyphFont } from './glyphFont.js';
import { FONTS, matchFont } from './textLayout.js';

const name = (text) => PDFName.of(text);
// Scripts whose letters change shape with their neighbours, which one glyph
// per letter can't write.
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Thai}\p{Script=Lao}]/u;
const usable = (c) => c >= ' ' && !/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}]/u.test(c) && !JOINED.test(c);

// --- Type 3 fonts: every letter is a small drawing in the file. Browsers
// write variable fonts (Inter, Roboto Flex…) this way. ---

// Which letter each code of a font stands for. Codes for several letters
// (ligatures) are left out.
export function readToUnicode(text) {
  const map = new Map();
  const letter = (hex) => {
    const units = (hex.match(/.{4}/g) || []).map((h) => parseInt(h, 16));
    const c = units.length ? String.fromCharCode(...units) : '';
    return [...c].length === 1 ? c.codePointAt(0) : null;
  };
  const set = (code, point) => { if (point !== null) map.set(code, point); };
  for (const [, body] of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, to] of body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) set(parseInt(code, 16), letter(to));
  }
  for (const [, body] of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, start, list] of body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
      const first = parseInt(from, 16); const last = Math.min(parseInt(to, 16), first + 0xffff);
      const points = list?.match(/[0-9a-f]+/gi);
      const base = start ? letter(start) : null;
      for (let code = first; code <= last; code += 1) set(code, points ? letter(points[code - first] || '') : base === null ? null : base + code - first);
    }
  }
  return map;
}

// The outline of a Type 3 letter, through the font's matrix. -> path, or null
// for anything but one filled shape (a picture, strokes, colors).
export function readGlyphDrawing(text, matrix) {
  const path = [];
  const stack = [];
  const saved = [];
  let current = matrix;
  let [x, y] = [0, 0];
  const at = (px, py) => [current[0] * px + current[2] * py + current[4], current[1] * px + current[3] * py + current[5]];
  for (const token of text.trim().split(/\s+/)) {
    const value = Number(token);
    if (token && Number.isFinite(value)) { stack.push(value); continue; }
    const n = stack.splice(0);
    const wanted = { m: 2, l: 2, c: 6, v: 4, y: 4, re: 4, cm: 6 }[token];
    if (wanted && n.length !== wanted) return null;
    if (token === 'm') path.push(['M', ...at(n[0], n[1])]);
    else if (token === 'l') path.push(['L', ...at(n[0], n[1])]);
    else if (token === 'c') path.push(['C', ...at(n[0], n[1]), ...at(n[2], n[3]), ...at(n[4], n[5])]);
    else if (token === 'v') path.push(['C', ...at(x, y), ...at(n[0], n[1]), ...at(n[2], n[3])]);
    else if (token === 'y') path.push(['C', ...at(n[0], n[1]), ...at(n[2], n[3]), ...at(n[2], n[3])]);
    else if (token === 're') {
      const [left, bottom, w, h] = n;
      path.push(['M', ...at(left, bottom)], ['L', ...at(left + w, bottom)], ['L', ...at(left + w, bottom + h)], ['L', ...at(left, bottom + h)]);
    } else if (token === 'cm') {
      const [a, b, c, d, e, f] = n; const [A, B, C, D, E, F] = current;
      current = [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
    } else if (token === 'q') saved.push(current);
    else if (token === 'Q') current = saved.pop() || current;
    else if (token && !['d1', 'h', 'f', 'F', 'n'].includes(token)) return null;
    if (['m', 'l', 'c', 'v', 'y'].includes(token)) [x, y] = n.slice(-2);
  }
  return path;
}

const latin1 = (stream) => {
  const bytes = stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
};

// A file's Type 3 fonts. -> [{ family, look, letters: Map(code point -> { width, drawing }), matrix }]
// `family`: the same for the pieces one font was split into.
function type3Fonts(pdf) {
  const fonts = [];
  const { context } = pdf;
  const numbers = (array) => array.asArray().map((n) => context.lookup(n)?.asNumber?.() ?? 0);
  for (const [ref, dict] of context.enumerateIndirectObjects()) {
    if (!(dict instanceof PDFDict) || context.lookup(dict.get(name('Subtype'))) !== name('Type3')) continue;
    try {
      const toUnicode = dict.lookup(name('ToUnicode'));
      const drawings = dict.lookup(name('CharProcs'), PDFDict);
      const differences = dict.lookup(name('Encoding'), PDFDict).lookup(name('Differences'), PDFArray).asArray();
      const matrix = numbers(dict.lookup(name('FontMatrix'), PDFArray));
      const widths = numbers(dict.lookup(name('Widths'), PDFArray));
      const first = dict.lookup(name('FirstChar'), PDFNumber).asNumber();
      const point = readToUnicode(latin1(toUnicode));
      const letters = new Map();
      let code = 0;
      for (const item of differences) {
        const entry = context.lookup(item);
        if (entry instanceof PDFNumber) { code = entry.asNumber(); continue; }
        const letter = point.get(code);
        const drawing = letter !== undefined && drawings.lookup(entry);
        if (drawing && !letters.has(letter)) letters.set(letter, { width: (widths[code - first] || 0) * matrix[0], drawing });
        code += 1;
      }
      const descriptorRef = dict.get(name('FontDescriptor'));
      const descriptor = context.lookup(descriptorRef);
      const read = (key) => (descriptor instanceof PDFDict ? descriptor.lookup(name(key)) : undefined);
      fonts.push({
        family: (descriptorRef instanceof PDFRef ? descriptorRef : ref).toString(),
        look: {
          name: read('FontName')?.decodeText?.() || '',
          flags: (read('Flags')?.asNumber?.() || 0) | (read('ItalicAngle')?.asNumber?.() ? 64 : 0),
          weight: read('FontWeight')?.asNumber?.() || 0,
        },
        letters, matrix,
      });
    } catch { /* an unusual font: its text gets the bundled one */ }
  }
  return fonts;
}

const plainName = (text) => text.replace(/^[A-Z]{6}\+/, '');

// `engine`: pdfiumCore, with `id` open in it. `page` and `n` say which font:
// the nth one used on that page (readPage's `font.n`).
export function createPdfFonts(engine) {
  const files = new WeakMap(); // the PDF's bytes -> { type3, faces }
  const fileOf = (id) => {
    const bytes = engine.bytesOf(id);
    if (!files.has(bytes)) files.set(bytes, { type3: null, faces: new Map() });
    return files.get(bytes);
  };
  const type3Of = (id) => {
    const file = fileOf(id);
    file.type3 ??= (async () => {
      const password = engine.passwordOf(id);
      const bytes = password ? engine.apply(engine.bytesOf(id), password, {}).bytes : engine.bytesOf(id);
      return type3Fonts(await PDFDocument.load(bytes, { updateMetadata: false }));
    })().catch(() => []);
    return file.type3;
  };

  // PDFium doesn't say which font of the file it is showing, so it is found by
  // its letters and their widths.
  const findType3 = (fonts, used, id, page, n) => {
    const possible = fonts.filter(({ letters }) => used.every((c) => letters.has(c)));
    const codes = [...new Set(possible.flatMap(({ letters }) => [...letters.keys()]))];
    const widths = engine.glyphWidths(id, page, n, codes);
    const widthOf = new Map(codes.map((c, i) => [c, widths[i]]));
    return possible.find(({ letters }) => [...letters].every(([c, { width }]) => Math.abs(widthOf.get(c) - width) < 0.002));
  };

  async function makeFace(id, page, n) {
    const known = engine.font(id, page, n);
    if (!known) return null;
    let { look, glyphs } = known;
    if (known.type3) {
      const fonts = await type3Of(id);
      const found = findType3(fonts, known.used, id, page, n);
      if (!found) return null;
      const letters = new Map();
      for (const font of fonts) if (font.family === found.family) for (const [code, letter] of font.letters) if (!letters.has(code)) letters.set(code, { ...letter, matrix: font.matrix });
      look = found.look;
      glyphs = [...letters].map(([code, { width, drawing, matrix }]) => ({ code, width, path: readGlyphDrawing(latin1(drawing), matrix) })).filter((g) => g.path);
    }
    glyphs = glyphs.filter(({ code, width, path }) => usable(String.fromCodePoint(code)) && width > 0 && (path.length || code === 32 || code === 160));
    const space = glyphs.find((g) => g.code === 160);
    if (space && !glyphs.some((g) => g.code === 32)) glyphs.push({ ...space, code: 32 });
    if (!glyphs.some((g) => g.path.length)) return null;
    const style = matchFont(look, look.weight);
    const base = plainName(look.name) || 'Font';
    // The name says what it looks like, for whoever opens the export.
    const suffix = `${style.bold && !matchFont({ name: base }).bold ? 'Bold' : ''}${style.italic && !matchFont({ name: base }).italic ? 'Italic' : ''}`;
    const { ascent, descent } = FONTS[style.font];
    return {
      bytes: buildGlyphFont({ name: suffix ? `${base}-${suffix}` : base, glyphs, ascent, descent, bold: style.bold, italic: style.italic }),
      letters: glyphs.map((g) => g.code),
    };
  }

  return {
    // -> { bytes: an OpenType font, letters: [code point…] }, or null when the
    // PDF's font can't be used.
    face(id, page, n) {
      const { faces } = fileOf(id);
      const key = `${page}/${n}`;
      if (!faces.has(key)) faces.set(key, makeFace(id, page, n).catch(() => null));
      return faces.get(key);
    },

    // Fills in what PDFium can't tell about Type 3 fonts: their name and
    // weight, and which of them are pieces of the same font.
    async describe(id, page, result) {
      const fonts = new Map();
      for (const { c, font } of result.chars) if (font?.type3) { if (!fonts.has(font.n)) fonts.set(font.n, new Set()); if (c) fonts.get(font.n).add(c.codePointAt(0)); }
      if (!fonts.size) return result;
      const known = await type3Of(id);
      const families = new Map(); // family -> the first n that is part of it
      const looks = new Map();
      for (const [n, used] of fonts) {
        const found = findType3(known, [...used], id, page, n);
        if (!found) continue;
        if (!families.has(found.family)) families.set(found.family, n);
        looks.set(n, { ...found.look, n: families.get(found.family) });
      }
      for (const char of result.chars) {
        const look = char.font?.type3 && looks.get(char.font.n);
        if (look) { char.font = { ...char.font, ...look }; char.weight = look.weight; }
      }
      return result;
    },
  };
}
