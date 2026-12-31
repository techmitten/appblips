// A Document studio project: the PDFs it was made from, its pages, and the
// list of edits on them. The source PDFs never change; every edit is an entry
// in `ops`, so undo, saving and the AI's proposals all work on plain data, and
// the finished PDF is only put together on export (buildPdf.js). Pure.
import { HASH_RE } from '../projectPaths.js';
import { FONTS, withText } from './textLayout.js';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const MAX_PAGES = 2000;
const MAX_OPS = 20_000;
const MAX_TEXT = 100_000;
const MAX_HISTORY = 200;

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

let counter = 0;
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(counter += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyDocument = () => ({ sources: [], pages: [], ops: [], chat: [], proposals: [], files: [] });

export const blankPage = ([width, height] = PAGE_SIZES.a4) => ({
  id: newId('p'), sourceId: null, index: 0, rotation: 0, width, height, box: [0, 0, width, height], baseRotation: 0,
});

export const pagesOfSource = (sourceId, infos) => infos.map((info, index) => ({
  id: newId('p'), sourceId, index, rotation: 0, width: info.width, height: info.height, box: info.box, baseRotation: info.baseRotation,
}));

// Whether two edits are about the same thing, so the newer one replaces the older.
const sameTarget = (a, b) => {
  if (a.type === 'fill' && b.type === 'fill') return a.sourceId === b.sourceId && a.name === b.name;
  return Boolean(a.replaces && b.replaces && a.pageId === b.pageId && a.replaces.id === b.replaces.id);
};

// Every change to a document. -> the new document, or the same one when the
// command doesn't apply (its page or item is gone).
export function applyCommand(doc, command) {
  switch (command.kind) {
    case 'add': {
      const added = command.ops.filter((op) => doc.pages.some((page) => page.id === op.pageId));
      if (!added.length) return doc;
      const ops = [...doc.ops];
      for (const op of added) {
        const at = ops.findIndex((other) => sameTarget(other, op));
        if (at >= 0) ops[at] = { ...op, id: ops[at].id };
        else ops.push(op);
      }
      return { ...doc, ops };
    }
    case 'update': {
      if (!doc.ops.some((op) => op.id === command.id)) return doc;
      const { text } = command.change;
      const changed = (op) => ({ ...(op.type === 'text' && text !== undefined ? withText(op, text) : op), ...command.change });
      return { ...doc, ops: doc.ops.map((op) => (op.id === command.id ? changed(op) : op)) };
    }
    case 'remove': {
      const gone = new Set(command.ids);
      const ops = doc.ops.filter((op) => !gone.has(op.id));
      return ops.length === doc.ops.length ? doc : { ...doc, ops };
    }
    case 'order': { // to the front or the back
      const op = doc.ops.find((item) => item.id === command.id);
      if (!op) return doc;
      const rest = doc.ops.filter((item) => item !== op);
      return { ...doc, ops: command.to === 'back' ? [op, ...rest] : [...rest, op] };
    }
    case 'rotatePage': {
      if (!doc.pages.some((page) => page.id === command.pageId)) return doc;
      return { ...doc, pages: doc.pages.map((page) => (page.id === command.pageId ? { ...page, rotation: (((page.rotation + command.by) % 360) + 360) % 360 } : page)) };
    }
    case 'deletePages': {
      const gone = new Set(command.pageIds);
      const pages = doc.pages.filter((page) => !gone.has(page.id));
      if (!pages.length || pages.length === doc.pages.length) return doc;
      return { ...doc, pages, ops: doc.ops.filter((op) => !gone.has(op.pageId)) };
    }
    case 'movePage': {
      const from = doc.pages.findIndex((page) => page.id === command.pageId);
      const to = Math.max(0, Math.min(doc.pages.length - 1, command.to));
      if (from < 0 || from === to) return doc;
      const pages = [...doc.pages];
      pages.splice(to, 0, ...pages.splice(from, 1));
      return { ...doc, pages };
    }
    case 'duplicatePage': {
      const at = doc.pages.findIndex((page) => page.id === command.pageId);
      if (at < 0 || doc.pages.length >= MAX_PAGES) return doc;
      const copy = { ...doc.pages[at], id: newId('p') };
      const pages = [...doc.pages];
      pages.splice(at + 1, 0, copy);
      // Form fields can't exist twice under one name, so new ones stay on the first page.
      const ops = doc.ops.filter((op) => op.pageId === command.pageId && op.type !== 'field' && op.type !== 'fill').map((op) => ({ ...op, id: newId('o'), pageId: copy.id }));
      return { ...doc, pages, ops: [...doc.ops, ...ops] };
    }
    case 'insertPages': {
      const pages = [...doc.pages];
      // `afterId`: the page they follow, wherever it has moved to since.
      const after = command.afterId ? pages.findIndex((page) => page.id === command.afterId) : -1;
      const at = after >= 0 ? after + 1 : command.at ?? pages.length;
      pages.splice(Math.max(0, Math.min(pages.length, at)), 0, ...command.pages);
      if (pages.length > MAX_PAGES) return doc;
      return { ...doc, pages, sources: command.source ? [...doc.sources, command.source] : doc.sources };
    }
    default:
      return doc;
  }
}

// --- Undo ---
// Only pages, edits and sources take part; the chat and the proposals don't.
const content = ({ sources, pages, ops }) => ({ sources, pages, ops });

export const startHistory = (doc) => ({ doc, past: [], future: [], merge: null });

// `merge`: changes with the same key in a row (dragging, typing a value) are
// one undo step.
export function change(history, commands, merge = null) {
  const doc = [commands].flat().reduce(applyCommand, history.doc);
  if (doc === history.doc) return history;
  const joined = merge !== null && merge === history.merge;
  return {
    doc,
    past: joined ? history.past : [...history.past, content(history.doc)].slice(-MAX_HISTORY),
    future: [],
    merge,
  };
}

export function undo(history) {
  if (!history.past.length) return history;
  return {
    doc: { ...history.doc, ...history.past.at(-1) },
    past: history.past.slice(0, -1),
    future: [content(history.doc), ...history.future],
    merge: null,
  };
}

export function redo(history) {
  if (!history.future.length) return history;
  return {
    doc: { ...history.doc, ...history.future[0] },
    past: [...history.past, content(history.doc)],
    future: history.future.slice(1),
    merge: null,
  };
}

// Changes outside undo: the chat and the AI's proposals.
export const setExtras = (history, extras) => ({ ...history, doc: { ...history.doc, ...extras } });

// --- Reading saved data ---
const num = (value, min, max, fallback = 0) => (Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);
const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const color = (value, fallback = '#000000') => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
const list = (value) => (Array.isArray(value) ? value : []);
const quarter = (value) => ([0, 90, 180, 270].includes(value) ? value : 0);
const isId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const pick = (value, allowed) => (allowed.includes(value) ? value : allowed[0]);
const box = (op) => ({ x: num(op.x, -1e5, 1e5), y: num(op.y, -1e5, 1e5), w: num(op.w, 0.1, 1e5, 10), h: num(op.h, 0.1, 1e5, 10) });
const ranges = (value) => list(value).filter((r) => Array.isArray(r) && Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] >= 0 && r[1] > r[0] && r[1] < 5e6).map((r) => [r[0], r[1]]);
const target = (value) => (value && typeof value === 'object' && ranges(value.ranges).length ? { id: str(value.id, 40), ranges: ranges(value.ranges), text: str(value.text, MAX_TEXT) } : null);
export const safeUrl = (value) => {
  const text = str(value, 2000).trim();
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(text)) return text;
  return /^[^\s:/]+\.[^\s:]{2,}\S*$/.test(text) && !text.includes(':') ? `https://${text}` : '';
};

// One of the PDF's own fonts: source, page and place on it (pdfFonts.js).
const look = (value) => ({
  font: pick(value.font, Object.keys(FONTS)), bold: value.bold === true, italic: value.italic === true, color: color(value.color),
  ...(value.slanted === true ? { slanted: true } : {}),
  ...(typeof value.face === 'string' && /^[A-Za-z0-9_-]{1,64}\/\d{1,5}\/\d{1,4}$/.test(value.face) ? { face: value.face } : {}),
});
const runsOf = (op) => {
  const runs = list(op.runs).filter((run) => Number.isInteger(run?.n) && run.n > 0).map((run) => ({ n: run.n, ...look(run) }));
  return runs.length > 1 && runs.reduce((sum, run) => sum + run.n, 0) === str(op.text, MAX_TEXT).length ? { runs } : {};
};

const READERS = {
  text: (op) => ({
    ...box(op), text: str(op.text, MAX_TEXT), size: num(op.size, 1, 500, 12), ...look(op), ...runsOf(op),
    ...(num(op.spacing, -0.6, 2) ? { spacing: num(op.spacing, -0.6, 2) } : {}), align: pick(op.align, ['left', 'center', 'right']),
    lineHeight: num(op.lineHeight, 0.7, 4, 1.2), angle: quarter(op.angle), ...(target(op.replaces) ? { replaces: target(op.replaces) } : {}),
  }),
  erase: (op) => (target(op.replaces) ? { replaces: target(op.replaces) } : null),
  image: (op) => (HASH_RE.test(op.hash || '') ? { ...box(op), hash: op.hash, mime: pick(op.mime, ['image/png', 'image/jpeg']), angle: quarter(op.angle), opacity: num(op.opacity, 0.05, 1, 1) } : null),
  shape: (op) => ({
    ...box(op), shape: pick(op.shape, ['rect', 'ellipse', 'line', 'arrow']), stroke: op.stroke === null ? null : color(op.stroke), fill: op.fill == null ? null : color(op.fill),
    strokeWidth: num(op.strokeWidth, 0, 100, 1.5), opacity: num(op.opacity, 0.05, 1, 1), flip: op.flip === true, back: op.back === true, angle: quarter(op.angle),
  }),
  highlight: (op) => ({ rects: list(op.rects).slice(0, 5000).map((r) => box(r || {})), color: color(op.color, '#ffe14d') }),
  ink: (op) => ({
    strokes: list(op.strokes).slice(0, 2000).map((s) => list(s).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).slice(0, 20_000).map((p) => [p[0], p[1]])).filter((s) => s.length),
    color: color(op.color), width: num(op.width, 0.1, 100, 2),
  }),
  link: (op) => (safeUrl(op.url) ? { ...box(op), url: safeUrl(op.url) } : null),
  redact: (op) => ({ rects: list(op.rects).slice(0, 5000).map((r) => box(r || {})) }),
  field: (op) => ({
    ...box(op), kind: pick(op.kind, ['text', 'checkbox', 'dropdown']), name: str(op.name, 100) || 'Field', value: op.kind === 'checkbox' ? op.value === true : str(op.value, 10_000),
    multiline: op.multiline === true, options: list(op.options).filter((o) => typeof o === 'string').slice(0, 500).map((o) => o.slice(0, 500)),
  }),
  fill: (op) => (isId(op.sourceId) && str(op.name, 1000) ? { sourceId: op.sourceId, name: str(op.name, 1000), value: typeof op.value === 'boolean' ? op.value : str(op.value, 100_000) } : null),
};

export function readOp(op, pageIds) {
  if (!op || typeof op !== 'object' || !Object.hasOwn(READERS, op.type) || !pageIds.has(op.pageId)) return null;
  const fields = READERS[op.type](op);
  if (!fields || (fields.rects && !fields.rects.length) || (fields.strokes && !fields.strokes.length)) return null;
  return { id: isId(op.id) ? op.id : newId('o'), pageId: op.pageId, type: op.type, ...fields, ...(op.by === 'ai' ? { by: 'ai' } : {}) };
}

const COMMAND_READERS = {
  add: (c, ids) => {
    const ops = list(c.ops).map((op) => readOp(op, ids)).filter(Boolean);
    return ops.length ? { kind: 'add', ops } : null;
  },
  update: (c) => (isId(c.id) && typeof c.change?.text === 'string' ? { kind: 'update', id: c.id, change: { text: c.change.text.slice(0, MAX_TEXT) } } : null),
  rotatePage: (c, ids) => (ids.has(c.pageId) ? { kind: 'rotatePage', pageId: c.pageId, by: quarter(c.by) || 90 } : null),
  deletePages: (c, ids) => ({ kind: 'deletePages', pageIds: list(c.pageIds).filter((id) => ids.has(id)) }),
  insertPages: (c, ids) => {
    const source = c.source ? readSource(c.source) : null;
    const pages = readPages(c.pages, new Set(source ? [source.id] : []));
    return pages.length ? { kind: 'insertPages', pages, ...(source ? { source } : {}), ...(ids.has(c.afterId) ? { afterId: c.afterId } : { at: num(c.at, 0, MAX_PAGES) }) } : null;
  },
  movePage: (c, ids) => (ids.has(c.pageId) && Number.isInteger(c.to) ? { kind: 'movePage', pageId: c.pageId, to: c.to } : null),
};

// `styled`: made by the Styler, so each page has a picture of its artwork
// behind the text.
const readSource = (s) => (s && isId(s.id) && list(s.parts).length && s.parts.every((h) => HASH_RE.test(h))
  ? { id: s.id, name: str(s.name, 200) || 'Document.pdf', size: num(s.size, 0, 1e9), parts: [...s.parts], ...(s.styled === true ? { styled: true } : {}) }
  : null);

const readPages = (pages, sourceIds) => list(pages).filter((p) => p && isId(p.id) && (p.sourceId === null || sourceIds.has(p.sourceId)) && Number.isInteger(p.index) && p.index >= 0
  && list(p.box).length === 4 && p.box.every(Number.isFinite)).slice(0, MAX_PAGES)
  .map((p) => ({ id: p.id, sourceId: p.sourceId, index: p.index, rotation: quarter(p.rotation), width: num(p.width, 1, 20_000, 595), height: num(p.height, 1, 20_000, 842), box: [...p.box], baseRotation: quarter(p.baseRotation) }));

// A saved document, or one from a backup file, which may hold anything:
// whatever is malformed is dropped. -> the document, or null without pages.
export function readDocument(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sources = list(raw.sources).map(readSource).filter(Boolean).slice(0, 200);
  const pages = readPages(raw.pages, new Set(sources.map((s) => s.id)));
  if (!pages.length) return null;
  const pageIds = new Set(pages.map((p) => p.id));
  const seen = new Set();
  const ops = list(raw.ops).slice(0, MAX_OPS).map((op) => readOp(op, pageIds)).filter((op) => op && !seen.has(op.id) && seen.add(op.id));
  const chat = list(raw.chat).filter((m) => m && ['user', 'assistant', 'error'].includes(m.role) && typeof m.text === 'string').slice(-200).map((m) => {
    const ideas = m.role === 'assistant' ? list(m.ideas).filter((idea) => typeof idea === 'string' && idea).slice(0, 3).map((idea) => idea.slice(0, 300)) : [];
    return { role: m.role, text: m.text.slice(0, 50_000), ...(ideas.length ? { ideas } : {}) };
  });
  const proposals = list(raw.proposals).slice(0, 2000).map((p) => {
    const command = p?.command && Object.hasOwn(COMMAND_READERS, p.command.kind) ? COMMAND_READERS[p.command.kind](p.command, pageIds) : null;
    return command && isId(p.id) ? { id: p.id, label: str(p.label, 500), detail: str(p.detail, 2000), ...(typeof p.before === 'string' ? { before: p.before.slice(0, 50_000) } : {}), ...(typeof p.after === 'string' ? { after: p.after.slice(0, 50_000) } : {}), pageId: pageIds.has(p.pageId) ? p.pageId : null, command } : null;
  }).filter(Boolean);
  const doc = { sources, pages, ops, chat, proposals };
  return { ...doc, files: [...storedHashes({ ...doc, files: raw.files })] };
}

// Every stored file a project's document needs: the pieces of its PDFs and
// the pictures placed on its pages.
export function documentHashes(document) {
  const hashes = new Set();
  const add = (hash) => { if (typeof hash === 'string' && HASH_RE.test(hash)) hashes.add(hash); };
  for (const source of list(document?.sources)) list(source?.parts).forEach(add);
  for (const op of list(document?.ops)) add(op?.hash);
  // Pages the AI wrote and the user hasn't accepted yet.
  for (const proposal of list(document?.proposals)) list(proposal?.command?.source?.parts).forEach(add);
  return hashes;
}

// Also the files of undone or removed edits (`files`), which undo may bring
// back while the project is open: the desktop cleanup keeps them, and deleting
// the project deletes them.
export function storedHashes(document) {
  const hashes = documentHashes(document);
  for (const hash of list(document?.files)) if (typeof hash === 'string' && HASH_RE.test(hash)) hashes.add(hash);
  return hashes;
}
