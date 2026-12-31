// A TrueType font without the outlines of letters that aren't needed, and
// without kerning and hinting. Glyph numbers and widths stay, so text set in it
// is laid out exactly as in the whole font, at a tenth of the size. Pure.

const KEPT = ['OS/2', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'post'];

// -> a function from code point to glyph number
function readCmap(view, start) {
  const tables = Array.from({ length: view.getUint16(start + 2) }, (_, i) => start + view.getUint32(start + 4 + i * 8 + 4));
  const wide = tables.find((at) => view.getUint16(at) === 12);
  if (wide !== undefined) {
    const groups = Array.from({ length: view.getUint32(wide + 12) }, (_, i) => [0, 4, 8].map((o) => view.getUint32(wide + 16 + i * 12 + o)));
    return (code) => { const group = groups.find(([first, last]) => code >= first && code <= last); return group ? group[2] + code - group[0] : 0; };
  }
  const at = tables.find((one) => view.getUint16(one) === 4);
  if (at === undefined) return () => 0;
  const size = view.getUint16(at + 6); // twice the number of segments
  return (code) => {
    for (let i = 0; i < size; i += 2) {
      if (code > view.getUint16(at + 14 + i)) continue;
      const first = view.getUint16(at + 16 + size + i);
      if (code < first) return 0;
      const delta = view.getUint16(at + 16 + size * 2 + i);
      const offsetAt = at + 16 + size * 3 + i;
      const offset = view.getUint16(offsetAt);
      const glyph = offset ? view.getUint16(offsetAt + offset + (code - first) * 2) : code;
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
}

// The glyphs an accented letter is put together from.
function partsOfGlyph(view, at) {
  if (view.getInt16(at) >= 0) return [];
  const parts = [];
  for (let p = at + 10, more = true; more;) {
    const flags = view.getUint16(p);
    parts.push(view.getUint16(p + 2));
    p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
    more = Boolean(flags & 0x20);
  }
  return parts;
}

// `bytes`: a .ttf file; `letters`: a string with every letter needed.
export function sparseFont(bytes, letters) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map(Array.from({ length: view.getUint16(4) }, (_, i) => {
    const at = 12 + i * 16;
    return [String.fromCharCode(...bytes.subarray(at, at + 4)), { offset: view.getUint32(at + 8), length: view.getUint32(at + 12) }];
  }));
  if (!tables.has('glyf') || !tables.has('loca')) return bytes;
  const glyphs = view.getUint16(tables.get('maxp').offset + 4);
  const long = view.getInt16(tables.get('head').offset + 50) === 1;
  const loca = tables.get('loca').offset;
  const glyf = tables.get('glyf').offset;
  const place = (n) => (long ? view.getUint32(loca + n * 4) : view.getUint16(loca + n * 2) * 2);

  const glyphOf = readCmap(view, tables.get('cmap').offset);
  const needed = new Set([0]);
  const queue = [...new Set(letters)].map((c) => glyphOf(c.codePointAt(0)));
  while (queue.length) {
    const n = queue.pop();
    if (needed.has(n) || n >= glyphs) continue;
    needed.add(n);
    if (place(n + 1) > place(n)) queue.push(...partsOfGlyph(view, glyf + place(n)));
  }

  const places = new DataView(new ArrayBuffer((glyphs + 1) * 4));
  const outlines = [];
  let end = 0;
  for (let n = 0; n < glyphs; n += 1) {
    places.setUint32(n * 4, end);
    if (!needed.has(n)) continue;
    const outline = bytes.subarray(glyf + place(n), glyf + place(n + 1));
    outlines.push([end, outline]);
    end += (outline.length + 3) & ~3;
  }
  places.setUint32(glyphs * 4, end);
  const drawn = new Uint8Array(Math.max(4, end));
  for (const [at, outline] of outlines) drawn.set(outline, at);

  const parts = new Map(KEPT.filter((tag) => tables.has(tag)).map((tag) => { const { offset, length } = tables.get(tag); return [tag, bytes.slice(offset, offset + length)]; }));
  parts.set('glyf', drawn);
  parts.set('loca', new Uint8Array(places.buffer));
  new DataView(parts.get('head').buffer).setInt16(50, 1); // long places
  const sorted = [...parts].sort(([a], [b]) => (a < b ? -1 : 1));

  const count = sorted.length;
  const log = Math.floor(Math.log2(count));
  const out = new Uint8Array(sorted.reduce((sum, [, data]) => sum + ((data.length + 3) & ~3), 12 + count * 16));
  const head = new DataView(out.buffer);
  head.setUint32(0, 0x10000);
  [count, 16 << log, log, count * 16 - (16 << log)].forEach((value, i) => head.setUint16(4 + i * 2, value));
  let at = 12 + count * 16;
  sorted.forEach(([tag, data], i) => {
    out.set(data, at);
    const size = (data.length + 3) & ~3;
    let sum = 0;
    for (let k = 0; k < size; k += 4) sum = (sum + head.getUint32(at + k)) >>> 0;
    const entry = 12 + i * 16;
    for (let k = 0; k < 4; k += 1) out[entry + k] = tag.charCodeAt(k);
    head.setUint32(entry + 4, sum);
    head.setUint32(entry + 8, at);
    head.setUint32(entry + 12, data.length);
    at += size;
  });
  return out;
}
