// Puts the finished PDF together from a document (model.js): PDFium takes out
// what was removed or redacted, then pdf-lib arranges the pages and draws what
// was added. Runs in the studio's worker, and in Node for the tests.
import {
  BlendMode, LineCapStyle, PDFArray, PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFRef, PDFStream, PDFString, PDFTextField, StandardFonts,
  concatTransformationMatrix, degrees, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing,
} from '@cantoo/pdf-lib';
import * as fontkit from 'fontkit';
import { drawMatrix, viewRectToUser } from './geometry.js';
import { layoutText } from './opLayout.js';
import { facesOf, fallbackStyle, fontFile } from './textLayout.js';
import { PdfError } from './pdfErrors.js';
import { arrowWings, lineEnds } from './shapes.js';

export const toRgb = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
const name = (text) => PDFName.of(text);

// Fonts are subset to the letters used, without ligatures or kerning, so the
// text is exactly as wide as the editor measured it.
const FONT_FEATURES = { liga: false, clig: false, dlig: false, kern: false, calt: false };

export function fontLoader(pdf, loadFont) {
  const fonts = new Map();
  pdf.registerFontkit(fontkit);
  return async (style) => {
    const file = fontFile(style);
    if (!fonts.has(file)) fonts.set(file, await pdf.embedFont(await loadFont(file), { subset: true, features: FONT_FEATURES }));
    return fonts.get(file);
  };
}

// The font for form fields. Whoever fills the form in later needs all its
// letters, so it is one every PDF viewer has, or, for a value it can't write,
// a whole embedded font.
export function fieldFontLoader(pdf, loadFont) {
  const fonts = {};
  pdf.registerFontkit(fontkit);
  return async (text) => {
    fonts.plain ??= await pdf.embedFont(StandardFonts.Helvetica);
    const known = new Set(fonts.plain.getCharacterSet());
    if ([...text].every((c) => /\s/.test(c) || known.has(c.codePointAt(0)))) return fonts.plain;
    fonts.full ??= await pdf.embedFont(await loadFont(fontFile({ font: 'sans' })), { features: FONT_FEATURES });
    return fonts.full;
  };
}

export const missingLetters = (font, text) => {
  const known = new Set(font.getCharacterSet());
  return [...new Set([...text])].filter((c) => !/\s/.test(c) && !known.has(c.codePointAt(0)));
};

// The PDF's own fonts, as text items name them. `loadFace(face)`: see
// pdfFonts.js. -> { font, letters: Set } or null
export function faceLoader(pdf, loadFace) {
  const fonts = new Map();
  return async (face) => {
    const loaded = face && await loadFace?.(face);
    if (!loaded) return null;
    if (!fonts.has(loaded)) fonts.set(loaded, { font: await pdf.embedFont(loaded.bytes, { subset: true, features: FONT_FEATURES }), letters: new Set(loaded.letters) });
    return fonts.get(loaded);
  };
}

const SLANT = 14; // degrees, as browsers lean a font without an italic

// A text item ready to be drawn: its lines, and the fonts to write each part
// with. `draw(page, line, baseline)`: `baseline` counts from the page's top.
export async function textWriter(op, fontFor, faceFor) {
  // The fonts for each look, in the order the editor looks for a letter
  // (fonts.js fontCss).
  const known = new Map();
  const keyOf = (style) => `${style.face || ''}|${fontFile(style)}`;
  const bundled = async (style) => { const font = await fontFor(style); return { font, letters: lettersOf(font), bundled: true }; };
  for (const style of [op, ...(op.runs || []).map((run) => ({ ...op, ...run }))]) {
    if (known.has(keyOf(style))) continue;
    const { own, others } = facesOf(style);
    const fallback = fallbackStyle(style);
    known.set(keyOf(style), [await faceFor(own), await bundled(style), ...await Promise.all(others.map(faceFor)), fallback && await bundled(fallback)].filter(Boolean));
  }
  const missing = new Set();
  const bundledFonts = new Set([...known.values()].flat().filter((one) => one.bundled).map(({ font }) => font));
  // -> [{ font, text }], split where the font changes
  const pieces = (style, text) => {
    const out = [];
    for (const c of text) {
      const code = c.codePointAt(0);
      const found = known.get(keyOf(style)).find(({ letters }) => letters.has(code));
      if (!found && !/\s/.test(c)) missing.add(c);
      const { font } = found || known.get(keyOf(style)).at(-1);
      if (out.at(-1)?.font === font) out.at(-1).text += c; else out.push({ font, text: c });
    }
    return out;
  };
  const measure = (style, text) => pieces(style, text).reduce((sum, piece) => sum + piece.font.widthOfTextAtSize(piece.text, op.size), 0);
  const { lines, height } = layoutText(op, measure);
  if (missing.size) throw new PdfError(`These characters can’t be added to a PDF here: ${[...missing].slice(0, 8).join(' ')}. Remove them from “${op.text.slice(0, 40)}”.`, 'letters');
  const spacing = (op.spacing || 0) * op.size;
  const draw = (page, line, baseline) => {
    if (spacing) page.pushOperators(setCharacterSpacing(spacing));
    for (const part of line.parts) {
      let x = op.x + line.x + part.x;
      for (const { font, text } of pieces(part.style, part.text)) {
        page.drawText(text, { x, y: page.getHeight() - baseline, size: op.size, font, color: toRgb(part.style.color), ...(part.style.opacity < 1 ? { opacity: part.style.opacity } : {}), ...(part.style.slanted && !bundledFonts.has(font) ? { ySkew: degrees(SLANT) } : {}) });
        x += font.widthOfTextAtSize(text, op.size) + [...text].length * spacing;
      }
    }
  };
  return { lines, height, draw };
}

const letterSets = new WeakMap();
const lettersOf = (font) => {
  if (!letterSets.has(font)) letterSets.set(font, new Set(font.getCharacterSet()));
  return letterSets.get(font);
};

async function drawText(page, op, pageHeight, fontFor, faceFor) {
  const { lines, draw } = await textWriter(op, fontFor, faceFor);
  for (const line of lines) draw(page, line, op.y + line.baseline + page.getHeight() - pageHeight);
}

function drawShape(page, op, pageHeight) {
  const y = pageHeight - op.y - op.h;
  const color = op.stroke ? toRgb(op.stroke) : undefined;
  if (op.shape === 'rect') {
    page.drawRectangle({ x: op.x, y, width: op.w, height: op.h, color: op.fill ? toRgb(op.fill) : undefined, borderColor: color, borderWidth: color ? op.strokeWidth : 0, opacity: op.opacity, borderOpacity: op.opacity });
    return;
  }
  if (op.shape === 'ellipse') {
    page.drawEllipse({ x: op.x + op.w / 2, y: y + op.h / 2, xScale: op.w / 2, yScale: op.h / 2, color: op.fill ? toRgb(op.fill) : undefined, borderColor: color, borderWidth: color ? op.strokeWidth : 0, opacity: op.opacity, borderOpacity: op.opacity });
    return;
  }
  const [from, to] = lineEnds(op);
  const line = (a, b) => page.drawLine({ start: { x: a[0], y: pageHeight - a[1] }, end: { x: b[0], y: pageHeight - b[1] }, thickness: op.strokeWidth, color: color || rgb(0, 0, 0), opacity: op.opacity, lineCap: LineCapStyle.Round });
  line(from, to);
  if (op.shape === 'arrow') for (const wing of arrowWings(from, to, op.strokeWidth)) line(to, wing);
}

// Turns drawing around the middle of an item by its `angle` (clockwise).
function turned(op, pageHeight) {
  const cx = op.x + op.w / 2; const cy = pageHeight - (op.y + op.h / 2);
  const [cos, sin] = { 90: [0, -1], 180: [-1, 0], 270: [0, 1] }[op.angle];
  return concatTransformationMatrix(cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy);
}

export function addLink(pdf, page, op, geometry) {
  const annotation = pdf.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: viewRectToUser(op, geometry), Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(decodeSafely(op.url))) },
  });
  page.node.addAnnot(pdf.context.register(annotation));
}
const decodeSafely = (url) => { try { return decodeURI(url); } catch { return url; } };

async function addField(form, page, op, geometry, taken, fontFor) {
  const options = [...new Set(op.options.map((option) => option.trim()).filter(Boolean))];
  let fieldName = op.name.replace(/\./g, '-').trim() || 'Field';
  for (let n = 2; taken.has(fieldName); n += 1) fieldName = `${op.name.replace(/\./g, '-').trim() || 'Field'} ${n}`;
  taken.add(fieldName);
  const [left, bottom, right, top] = viewRectToUser(op, geometry);
  const look = { x: left, y: bottom, width: right - left, height: top - bottom, borderWidth: 1, borderColor: rgb(0.45, 0.5, 0.58), backgroundColor: rgb(1, 1, 1) };
  if (geometry.baseRotation) {
    // A field on a turned page is turned with it, around its own corner.
    look.rotate = degrees(geometry.baseRotation);
    look.width = op.w; look.height = op.h;
    if (geometry.baseRotation === 90) look.x = right;
    if (geometry.baseRotation === 180) { look.x = right; look.y = top; }
    if (geometry.baseRotation === 270) look.y = top;
  }
  if (op.kind === 'checkbox') {
    const box = form.createCheckBox(fieldName);
    box.addToPage(page, look);
    if (op.value) box.check();
    return;
  }
  const font = await fontFor([op.value, ...options].join(''));
  checkLetters(font, { name: op.name, value: [op.value, ...options].join('') });
  if (op.kind === 'dropdown') {
    const dropdown = form.createDropdown(fieldName);
    dropdown.setOptions(options);
    if (options.includes(op.value)) dropdown.select(op.value);
    dropdown.addToPage(page, { ...look, font });
    dropdown.updateAppearances(font);
    return;
  }
  const field = form.createTextField(fieldName);
  if (op.multiline) field.enableMultiline();
  if (op.value) field.setText(op.value);
  field.addToPage(page, { ...look, font });
  field.setFontSize(op.multiline ? 11 : Math.max(6, Math.min(12, op.h * 0.6)));
  field.updateAppearances(font);
}

const checkLetters = (font, { name: fieldName, value }) => {
  const missing = missingLetters(font, String(value));
  if (missing.length) throw new PdfError(`These characters can’t be put in the field “${fieldName}”: ${missing.slice(0, 8).join(' ')}.`, 'letters');
};

async function fillFields(pdf, fills, loadFont) {
  if (!fills.length) return;
  const form = pdf.getForm();
  const fontFor = fieldFontLoader(pdf, loadFont);
  for (const { name: fieldName, value } of fills) {
    const field = form.getFieldMaybe(fieldName);
    if (!field) continue;
    const font = await fontFor(String(value));
    if (field instanceof PDFTextField) {
      checkLetters(font, { name: fieldName, value });
      const limit = field.getMaxLength();
      if (limit !== undefined && String(value).length > limit) throw new PdfError(`The field “${fieldName}” takes at most ${limit} characters.`, 'field');
      field.setText(String(value));
      field.updateAppearances(font);
    } else if (field instanceof PDFCheckBox) {
      if (value === true) field.check(); else field.uncheck();
    } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      const option = field.getOptions().includes(value);
      if (option) field.select(value);
      else if (!value) field.clear();
      field.updateAppearances(font);
    } else if (field instanceof PDFRadioGroup) {
      if (field.getOptions().includes(value)) field.select(value);
    }
  }
}

// Takes annotations under redacted areas off a page: notes and form fields
// keep their words apart from the page's own content.
function removeAnnotations(pdf, page, rects, geometry) {
  const annots = page.node.Annots();
  if (!annots) return;
  const areas = rects.map((rect) => viewRectToUser(rect, geometry));
  const widgets = new Set();
  const gone = new Set();
  const each = () => annots.asArray().map((ref, i) => ({ i, ref, dict: pdf.context.lookup(ref) })).filter(({ dict }) => dict instanceof PDFDict);
  for (const { ref, dict } of each()) {
    const rect = dict.lookupMaybe(name('Rect'), PDFArray)?.asArray().map((n) => pdf.context.lookup(n)?.asNumber?.() ?? 0);
    if (!rect) continue;
    const [x0, x1] = [Math.min(rect[0], rect[2]), Math.max(rect[0], rect[2])]; const [y0, y1] = [Math.min(rect[1], rect[3]), Math.max(rect[1], rect[3])];
    if (!areas.some(([l, b, r, t]) => x0 < r && x1 > l && y0 < t && y1 > b)) continue;
    gone.add(ref);
    if (dict.get(name('Popup')) instanceof PDFRef) gone.add(dict.get(name('Popup')));
    if (dict.lookup(name('Subtype')) === name('Widget')) widgets.add(ref);
  }
  if (!gone.size) return;
  if (widgets.size) {
    const form = pdf.getForm();
    for (const field of form.getFields()) {
      const kids = field.acroField.Kids()?.asArray() || [field.ref];
      if (field.ref && (widgets.has(field.ref) || kids.some((kid) => widgets.has(kid)))) {
        for (const kid of [field.ref, ...kids]) gone.add(kid);
        dropField(pdf, form, field);
      }
    }
  }
  // Replies and pop-ups that belong to a removed note.
  for (const { ref, dict } of each()) {
    if (gone.has(dict.get(name('Parent'))) || gone.has(dict.get(name('IRT')))) gone.add(ref);
  }
  for (const { i, ref } of each().reverse()) if (gone.has(ref)) annots.remove(i);
}

// Takes a field out of the form's own list, wherever it is nested.
function dropField(pdf, form, field) {
  const parent = field.acroField.getParent?.();
  const siblings = parent ? parent.Kids() : form.acroForm.dict.lookupMaybe(name('Fields'), PDFArray);
  const at = siblings?.asArray().indexOf(field.ref) ?? -1;
  if (at >= 0) siblings.remove(at);
}

// Fields that no longer have a place on any page.
function dropLostFields(pdf, removedPages) {
  if (!pdf.catalog.getAcroForm()) return;
  const lost = new Set();
  for (const node of removedPages) for (const ref of node.Annots()?.asArray() || []) lost.add(ref);
  if (!lost.size) return;
  const form = pdf.getForm();
  for (const field of form.getFields()) {
    const kids = field.acroField.Kids()?.asArray() || [field.ref];
    if (kids.every((kid) => lost.has(kid))) dropField(pdf, form, field);
  }
}

// Drops every object nothing refers to any more. pdf-lib writes them all, so
// the content of a deleted page would otherwise still be in the file.
export function sweep(pdf) {
  const { context } = pdf;
  const reached = new Set();
  const queue = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.ID, context.trailerInfo.Encrypt].filter(Boolean);
  while (queue.length) {
    const item = queue.pop();
    if (item instanceof PDFRef) {
      if (reached.has(item)) continue;
      reached.add(item);
      const value = context.lookup(item);
      if (value) queue.push(value);
    } else if (item instanceof PDFDict) queue.push(...item.values());
    else if (item instanceof PDFStream) queue.push(...item.dict.values());
    else if (item instanceof PDFArray) queue.push(...item.asArray());
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref);
}

// Copies of the words on a page that a PDF can keep elsewhere: the reading
// aids, bookmarks, title and description, and each page's private data.
function dropCopies(pdf) {
  for (const key of ['StructTreeRoot', 'MarkInfo', 'Outlines', 'Metadata', 'PieceInfo', 'Names', 'Collection', 'AF', 'Dests']) pdf.catalog.delete(name(key));
  pdf.context.trailerInfo.Info = undefined;
  for (const page of pdf.getPages()) for (const key of ['PieceInfo', 'Thumb', 'Metadata', 'B', 'AF', 'StructParents']) page.node.delete(name(key));
}

// `doc`: the document. `engine`: pdfiumCore. `sources`: { [id]: { bytes,
// password } }. `images`: { [hash]: bytes }. `loadFont(file)`: a font's bytes.
// `loadFace(face)`: one of the PDFs' own fonts. `onProgress?.(done, total)`.
// -> the PDF's bytes.
export async function buildPdf(doc, { engine, sources, images, loadFont, loadFace = null, title = '', password = '', onProgress = null }) {
  const opsOf = new Map(doc.pages.map((page) => [page.id, []]));
  for (const op of doc.ops) opsOf.get(op.pageId)?.push(op);
  const redactions = (page) => opsOf.get(page.id).filter((op) => op.type === 'redact').flatMap((op) => op.rects);

  // The first use of each source page goes in that source's first pass; a
  // duplicate, which may have other edits, needs a pass of its own.
  const passes = new Map(); // `${sourceId}/${n}` -> { sourceId, n, pages: Map(index -> page) }
  const passOf = new Map();
  for (const page of doc.pages) {
    if (!page.sourceId) continue;
    let n = 0;
    while (passes.get(`${page.sourceId}/${n}`)?.pages.has(page.index)) n += 1;
    const key = `${page.sourceId}/${n}`;
    if (!passes.has(key)) passes.set(key, { sourceId: page.sourceId, n, pages: new Map() });
    passes.get(key).pages.set(page.index, page);
    passOf.set(page.id, key);
  }

  // The first PDF is changed in place and keeps its form, bookmarks and
  // reading aids; pages from others are copied into it.
  const baseKey = doc.pages.filter((page) => page.sourceId).map((page) => passOf.get(page.id)).find((key) => key.endsWith('/0')) || null;
  const files = new Map();
  for (const [key, pass] of passes) {
    const source = sources[pass.sourceId];
    let { bytes, password: sourcePassword = '' } = source;
    const fills = doc.ops.filter((op) => op.type === 'fill' && op.sourceId === pass.sourceId);
    if (fills.length && key !== baseKey) {
      // Filled in before its fields are turned into plain content below.
      if (sourcePassword) { bytes = engine.apply(bytes, sourcePassword, {}).bytes; sourcePassword = ''; }
      const filled = await PDFDocument.load(bytes, { updateMetadata: false });
      await fillFields(filled, fills, loadFont);
      bytes = await filled.save();
    }
    const edits = {};
    for (const [index, page] of pass.pages) {
      const erase = opsOf.get(page.id).filter((op) => op.replaces).flatMap((op) => op.replaces.ranges);
      if (erase.length) edits[index] = { erase };
    }
    files.set(key, engine.apply(bytes, sourcePassword, edits, { flatten: key !== baseKey }).bytes);
  }

  const pdf = baseKey ? await PDFDocument.load(files.get(baseKey), { updateMetadata: false }) : await PDFDocument.create();
  const basePages = baseKey ? pdf.getPages() : [];
  if (baseKey) await fillFields(pdf, doc.ops.filter((op) => op.type === 'fill' && op.sourceId === passes.get(baseKey).sourceId), loadFont);
  const copied = new Map();
  for (const [key, pass] of passes) {
    if (key === baseKey) continue;
    const from = await PDFDocument.load(files.get(key), { updateMetadata: false });
    const indexes = [...pass.pages.keys()];
    const pages = await pdf.copyPages(from, indexes);
    indexes.forEach((index, i) => copied.set(pass.pages.get(index).id, pages[i]));
  }

  // Values a page takes from the page tree have to be its own before it moves.
  for (const { node } of basePages) {
    for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      if (node.get(name(key))) continue;
      const inherited = node.getInheritableAttribute(name(key));
      if (inherited) node.set(name(key), inherited);
    }
  }
  const kept = new Set();
  const order = doc.pages.map((page) => {
    if (page.sourceId && passOf.get(page.id) === baseKey) { kept.add(basePages[page.index]); return basePages[page.index]; }
    return copied.get(page.id) || null;
  });
  if (order.some((page, i) => !page && doc.pages[i].sourceId)) throw new PdfError('A page of the original PDF is missing.', 'page');
  const removed = basePages.filter((page) => !kept.has(page)).map((page) => page.node);
  for (let i = pdf.getPageCount() - 1; i >= 0; i -= 1) pdf.removePage(i);
  // removePage also forgets the page itself; the kept ones are put back below.
  for (const page of kept) pdf.context.assign(page.ref, page.node);
  dropLostFields(pdf, removed);
  // A link or bookmark may still point at a deleted page: leave nothing on it.
  for (const node of removed) for (const key of node.keys()) if (key !== name('Type')) node.delete(key);

  // Pages are turned last when there is something to redact, so the areas
  // still fit them.
  const anyRedaction = doc.ops.some((op) => op.type === 'redact');
  const fontFor = fontLoader(pdf, loadFont);
  const faceFor = faceLoader(pdf, loadFace);
  const embedded = new Map();
  const pageRefs = [];
  for (const [i, model] of doc.pages.entries()) {
    const page = order[i] ? pdf.addPage(order[i]) : pdf.addPage([model.width, model.height]);
    pageRefs.push(page);
    const ops = opsOf.get(model.id);
    const drawn = ops.filter((op) => ['text', 'image', 'shape', 'highlight', 'ink'].includes(op.type));
    if (drawn.length) {
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...drawMatrix(model)));
      for (const op of drawn) {
        page.pushOperators(pushGraphicsState());
        if (op.angle) page.pushOperators(turned(op, model.height));
        if (op.type === 'text') await drawText(page, op, model.height, fontFor, faceFor);
        else if (op.type === 'shape') drawShape(page, op, model.height);
        else if (op.type === 'image') {
          if (!embedded.has(op.hash)) {
            if (!images[op.hash]) throw new PdfError('A picture placed on this document is missing.', 'image');
            embedded.set(op.hash, await (op.mime === 'image/jpeg' ? pdf.embedJpg(images[op.hash]) : pdf.embedPng(images[op.hash])));
          }
          page.drawImage(embedded.get(op.hash), { x: op.x, y: model.height - op.y - op.h, width: op.w, height: op.h, opacity: op.opacity });
        } else if (op.type === 'highlight') {
          for (const r of op.rects) page.drawRectangle({ x: r.x, y: model.height - r.y - r.h, width: r.w, height: r.h, color: toRgb(op.color), blendMode: BlendMode.Multiply });
        } else if (op.type === 'ink') {
          for (const stroke of op.strokes) {
            const path = stroke.length === 1 ? `M${stroke[0][0]} ${stroke[0][1]}l0.01 0` : `M${stroke.map((p) => p.join(' ')).join('L')}`;
            page.drawSvgPath(path, { x: 0, y: model.height, borderColor: toRgb(op.color), borderWidth: op.width, borderLineCap: LineCapStyle.Round });
          }
        }
        page.pushOperators(popGraphicsState());
      }
      page.pushOperators(popGraphicsState());
    }
    for (const op of ops) if (op.type === 'link') addLink(pdf, page, op, model);
    page.setRotation(degrees((model.baseRotation + (anyRedaction ? 0 : model.rotation)) % 360));
    onProgress?.(i + 1, doc.pages.length);
  }

  const newFields = doc.pages.flatMap((model, i) => opsOf.get(model.id).filter((op) => op.type === 'field').map((op) => ({ op, model, page: pageRefs[i] })));
  if (newFields.length) {
    const form = pdf.getForm();
    const taken = new Set(form.getFields().map((field) => field.getName()));
    const fieldFontFor = fieldFontLoader(pdf, loadFont);
    for (const { op, model, page } of newFields) await addField(form, page, op, model, taken, fieldFontFor);
  }

  if (removed.length) for (const key of ['StructTreeRoot', 'MarkInfo']) pdf.catalog.delete(name(key));
  // An XFA copy of the form would still show the old values.
  pdf.catalog.getAcroForm()?.dict.delete(name('XFA'));
  let bytes = await finish(pdf, title, anyRedaction);
  if (anyRedaction) bytes = await redactPdf(bytes, doc, redactions, engine, title);
  if (password) bytes = engine.encrypt(bytes, password);
  return bytes;
}

// `draft`: a file only read again here, written the quicker way.
async function finish(pdf, title, draft = false) {
  if (title) pdf.setTitle(title);
  pdf.setModificationDate(new Date());
  pdf.setProducer('AppBlips');
  await pdf.flush();
  sweep(pdf);
  return pdf.save({ updateFieldAppearances: false, useObjectStreams: !draft });
}

// Runs over the finished pages, so it also takes out what the user added
// under a redaction box.
async function redactPdf(built, doc, redactions, engine, title) {
  const edits = {};
  doc.pages.forEach((page, i) => { if (redactions(page).length) edits[i] = { redact: redactions(page) }; });
  const { bytes: cut, pictures } = engine.apply(built, '', edits);
  const pdf = await PDFDocument.load(cut, { updateMetadata: false });
  const pages = pdf.getPages();
  for (const [i, model] of doc.pages.entries()) {
    const page = pages[i];
    const rects = edits[i]?.redact;
    if (rects) {
      if (pictures[i]) {
        removeAnnotations(pdf, page, [{ x: 0, y: 0, w: model.width, h: model.height }], model);
        await replaceWithPicture(pdf, page, pictures[i], model);
      } else {
        removeAnnotations(pdf, page, rects, model);
      }
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...drawMatrix(model)));
      for (const { x, y, w, h } of rects) page.drawRectangle({ x, y: model.height - y - h, width: w, height: h, color: rgb(0, 0, 0) });
      page.pushOperators(popGraphicsState());
    }
    page.setRotation(degrees((model.baseRotation + model.rotation) % 360));
  }
  dropCopies(pdf);
  const bytes = await finish(pdf, title);
  for (const [i, { redact }] of Object.entries(edits)) {
    if (engine.hasTextUnder(bytes, Number(i), redact, doc.pages[i].baseRotation)) {
      throw new PdfError(`The redaction on page ${Number(i) + 1} could not be made permanent, so nothing was exported.`, 'redact');
    }
  }
  return bytes;
}

async function replaceWithPicture(pdf, page, picture, model) {
  const { node } = page;
  const image = await pdf.embedPng(await encodePng(picture));
  node.set(name('Contents'), pdf.context.obj([]));
  node.set(name('Resources'), pdf.context.obj({}));
  node.delete(name('Annots'));
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...drawMatrix(model)));
  page.drawImage(image, { x: 0, y: 0, width: model.width, height: model.height });
  page.pushOperators(popGraphicsState());
}

// A PNG file from RGBA pixels, without a canvas (the tests run in Node).
export async function encodePng({ width, height, data }) {
  const { zlibSync } = await import('fflate');
  const raw = new Uint8Array(height * (width * 3 + 1));
  for (let y = 0, to = 0, from = 0; y < height; y += 1) {
    to += 1;
    for (let x = 0; x < width; x += 1, from += 4) { raw[to++] = data[from]; raw[to++] = data[from + 1]; raw[to++] = data[from + 2]; }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (type, body) => {
    const out = new Uint8Array(body.length + 12);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(body, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < body.length + 8; i += 1) crc = crcTable[(crc ^ out[i]) & 255] ^ (crc >>> 8);
    view.setUint32(body.length + 8, (crc ^ 0xffffffff) >>> 0);
    return out;
  };
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { png.set(p, at); return at + p.length; }, 0);
  return png;
}

