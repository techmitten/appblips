// How an added or changed text sits on the page, shared by the editor, the
// finished PDF and the AI's tools so all three agree. Pure.
import { turnedBox } from './geometry.js';
import { FONTS, carryRuns, plainText, restyle, withText, wrapLines } from './textLayout.js';

const PADDING = 18; // kept free at the page's right edge

// The edit that retypes a paragraph of the original in the same place and look.
export function replaceParagraph(paragraph, page, text, change = {}) {
  const kept = { ...paragraph.style, ...(paragraph.runs ? { runs: paragraph.runs } : {}) };
  const { runs, ...style } = { ...kept, ...restyle(kept, change) };
  const size = change.size ?? paragraph.size;
  const single = paragraph.lines.length === 1;
  const op = {
    type: 'text', pageId: page.id, text: paragraph.text, size,
    font: style.font, bold: style.bold, italic: style.italic, color: style.color,
    align: paragraph.align, lineHeight: paragraph.lineHeight, angle: 0,
    ...(style.face ? { face: style.face } : {}), ...(style.slanted ? { slanted: true } : {}), ...(runs ? { runs } : {}), ...(paragraph.spacing ? { spacing: paragraph.spacing } : {}),
    x: paragraph.x,
    y: paragraph.baseline - FONTS[style.font].ascent * size,
    // One line may grow to the page's edge before it wraps; a paragraph keeps
    // its width (and a hair more, as the font is only a close match).
    w: single ? Math.max(paragraph.w + 2, page.width - paragraph.x - PADDING) : paragraph.w * 1.01 + 1,
    h: Math.max(paragraph.h, size * paragraph.lineHeight * paragraph.lines.length),
    replaces: { id: paragraph.id, ranges: paragraph.ranges, text: paragraph.text },
  };
  return text === op.text ? op : withText(op, text);
}

export const eraseParagraph = (paragraph, page) => ({
  type: 'erase', pageId: page.id, replaces: { id: paragraph.id, ranges: paragraph.ranges, text: paragraph.text },
});

// `measure(style, text)`: a width in points, without the item's letter spacing.
// -> { lines: [{ text, x, baseline, w, parts, widthTo }], height } inside the
// item's box, before it is turned. `parts`: [{ text, style, x }], one for each
// change of look, with x from the line's start. `widthTo(n)`: of its first n units.
export function layoutText(op, measure) {
  const { ascent, descent } = FONTS[op.font] || FONTS.sans;
  const text = plainText(op.text);
  const runs = text === op.text ? op.runs : carryRuns(op.text, op.runs, text);
  const styles = runs?.map((run) => ({ ...op, ...run }));
  const spacing = (op.spacing || 0) * op.size;
  const split = (from, to) => {
    if (!styles) return to > from ? [{ text: text.slice(from, to), style: op }] : [];
    const parts = [];
    let at = 0;
    for (const style of styles) {
      const part = text.slice(Math.max(from, at), Math.min(to, at + style.n));
      if (at < to && at + style.n > from && part) parts.push({ text: part, style });
      at += style.n;
      if (at >= to) break;
    }
    return parts;
  };
  const widthOf = (part) => measure(part.style, part.text) + (spacing ? [...part.text].length * spacing : 0);
  const width = (from, to) => split(from, to).reduce((sum, part) => sum + widthOf(part), 0);
  const lines = wrapLines(text, op.w, (part, start) => width(start, start + part.length)).map(({ text: line, start }, i) => {
    let w = 0;
    const parts = split(start, start + line.length).map((part) => { const x = w; w += widthOf(part); return { ...part, x }; });
    const spare = op.w - w;
    return {
      text: line, w, parts, widthTo: (n) => width(start, start + n),
      x: op.align === 'center' ? spare / 2 : op.align === 'right' ? spare : 0, baseline: ascent * op.size + i * op.lineHeight * op.size,
    };
  });
  return { lines, height: (lines.length - 1) * op.lineHeight * op.size + (ascent + descent) * op.size };
}

// The areas `query` covers in an added text, one list of lines per match.
export function opTextRects(op, query, measure) {
  const wanted = query.trim().toLowerCase();
  if (!wanted || op.angle) return [];
  const found = [];
  for (const line of layoutText(op, measure).lines) {
    const lower = line.text.toLowerCase();
    for (let at = lower.indexOf(wanted); at >= 0; at = lower.indexOf(wanted, at + wanted.length)) {
      const left = line.widthTo(at);
      found.push([{ x: op.x + line.x + left, y: op.y + line.baseline - op.size * 0.8, w: line.widthTo(at + wanted.length) - left, h: op.size * 1.02 }]);
    }
  }
  return found;
}

// What a page says now: its original paragraphs with the user's changes, then
// what was added. -> [{ id, text, x, y, w, h, size, paragraph?, op? }]
export function pageText(page, ops, paragraphs, measure) {
  const own = ops.filter((op) => op.pageId === page.id);
  const changed = new Map(own.filter((op) => op.replaces).map((op) => [op.replaces.id, op]));
  const items = [];
  const shown = (op, id, paragraph) => ({ id, text: op.text, x: op.x, y: op.y, w: op.w, h: layoutText(op, measure).height, size: op.size, op, paragraph });
  for (const paragraph of paragraphs) {
    const op = changed.get(paragraph.id);
    if (!op) items.push({ id: paragraph.id, text: paragraph.text, x: paragraph.x, y: paragraph.y, w: paragraph.w, h: paragraph.h, size: paragraph.size, paragraph });
    else if (op.type === 'text') items.push(shown(op, paragraph.id, paragraph));
  }
  for (const op of own) if (op.type === 'text' && !op.replaces) items.push(shown(op, op.id, null));
  return items;
}

// --- Placing and moving items ---
const unionBox = (rects) => {
  const x = Math.min(...rects.map((r) => r.x)); const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
};

// The space an item takes up on the page, turned as it is shown.
export function opBox(op, measure) {
  if (op.rects) return unionBox(op.rects);
  if (op.strokes) {
    const points = op.strokes.flat();
    const pad = op.width / 2;
    const x = Math.min(...points.map((p) => p[0])) - pad; const y = Math.min(...points.map((p) => p[1])) - pad;
    return { x, y, w: Math.max(...points.map((p) => p[0])) + pad - x, h: Math.max(...points.map((p) => p[1])) + pad - y };
  }
  return turnedBox(op.type === 'text' && measure ? { ...op, h: layoutText(op, measure).height } : op);
}

export function movedOp(op, dx, dy) {
  if (op.rects) return { rects: op.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
  if (op.strokes) return { strokes: op.strokes.map((s) => s.map(([x, y]) => [x + dx, y + dy])) };
  return { x: op.x + dx, y: op.y + dy };
}

// Fits an item into `to` (as opBox reports it). `from`: its box before.
export function resizedOp(op, from, to) {
  const sx = to.w / Math.max(from.w, 0.1); const sy = to.h / Math.max(from.h, 0.1);
  if (op.rects) return { rects: op.rects.map((r) => ({ x: to.x + (r.x - from.x) * sx, y: to.y + (r.y - from.y) * sy, w: r.w * sx, h: r.h * sy })) };
  if (op.strokes) return { strokes: op.strokes.map((s) => s.map(([x, y]) => [to.x + (x - from.x) * sx, to.y + (y - from.y) * sy])) };
  if ((op.angle || 0) % 180 === 0) return { x: to.x, y: to.y, w: to.w, h: to.h };
  return { x: to.x + (to.w - to.h) / 2, y: to.y + (to.h - to.w) / 2, w: to.h, h: to.w };
}

// Turns a distance on the screen into one on the page, for a page turned by
// `rotation`.
export function screenToPage([a, b], rotation) {
  if (rotation === 90) return [b, -a];
  if (rotation === 180) return [-a, -b];
  if (rotation === 270) return [-b, a];
  return [a, b];
}

// A box of w by h that looks upright on a turned page with its top left corner
// (as seen) at `point`. -> { x, y, w, h, angle }
export function uprightBox([px, py], w, h, rotation) {
  const [dx, dy] = screenToPage([w / 2, h / 2], rotation);
  return { x: px + dx - w / 2, y: py + dy - h / 2, w, h, angle: (360 - rotation) % 360 };
}

// The words between two points of a page, line by line, the way dragging over
// text selects it. -> [{ x, y, w, h }]
export function dragRects(paragraphs, from, to) {
  const [start, end] = from[1] <= to[1] ? [from, to] : [to, from];
  const lines = paragraphs.flatMap((p) => (p.angle === 0 ? p.lines : []))
    .map((line) => ({ line, top: line.baseline - line.size * 0.8, bottom: line.baseline + line.size * 0.25 }))
    .filter(({ top, bottom }) => bottom > start[1] && top < end[1]);
  if (!lines.length) return [];
  const rows = lines.sort((a, b) => a.top - b.top);
  const firstBottom = rows[0].bottom; const lastTop = rows.at(-1).top;
  const single = rows.every(({ line }) => Math.abs(line.baseline - rows[0].line.baseline) < line.size * 0.6);
  return rows.map(({ line }) => {
    let left = -Infinity; let right = Infinity;
    if (single) { left = Math.min(start[0], end[0]); right = Math.max(start[0], end[0]); } else {
      if (line.baseline - line.size * 0.8 < firstBottom - line.size * 0.3) left = start[0];
      if (line.baseline + line.size * 0.25 > lastTop + line.size * 0.3) right = end[0];
    }
    const inside = line.edges.filter(([l, r]) => (l + r) / 2 >= left && (l + r) / 2 <= right && r > l);
    if (!inside.length) return null;
    const x = inside[0][0];
    return { x, y: line.baseline - line.size * 0.78, w: inside.at(-1)[1] - x, h: line.size * 1.02 };
  }).filter((r) => r && r.w > 0.5);
}
