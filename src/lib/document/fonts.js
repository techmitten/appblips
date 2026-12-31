// The bundled PDF fonts in the page, so the editor shows and measures text
// exactly as the finished PDF has it.
import { unsupportedLetters } from './fontCoverage.js';
import { sparseFont } from './sparseFont.js';
import { FONTS, facesOf, fallbackStyle, fontFile, fontStyleName } from './textLayout.js';

const loaded = new Map(); // file -> 'loading' | 'ready'
const listeners = new Set();
let version = 0;

const fontUrl = (file) => new URL(`${import.meta.env.BASE_URL}fonts/pdf/${file}`, window.location.href).href;
const familyOf = (style) => `AppBlips Doc ${FONTS[style.font] ? style.font : 'sans'}`;

export const subscribeFonts = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const fontsVersion = () => version;

const changed = () => {
  version += 1;
  widths.clear();
  listeners.forEach((listener) => listener());
};

// --- The PDFs' own fonts (pdfFonts.js) ---
const faces = new Map(); // face -> { family, ready: Promise, letters: Set | null, font }
let faceSource = null;
let faceCount = 0;

// `source(face)` gives a font of an open PDF. The workspace sets it, and null
// when it closes, which forgets the fonts.
export function setFaceSource(source) {
  faceSource = source;
  for (const { font } of faces.values()) if (font) document.fonts.delete(font);
  faces.clear();
  widths.clear();
}

function loadFace(face) {
  if (faces.has(face)) return faces.get(face).ready;
  if (!faceSource) return Promise.resolve();
  const entry = { family: `AppBlips PDF ${faceCount += 1}`, letters: null, font: null };
  faces.set(face, entry);
  entry.ready = faceSource(face).then(async (loaded) => {
    if (!loaded) return;
    // One file for every weight, so the browser doesn't thicken or slant it.
    const font = await new FontFace(entry.family, loaded.bytes, { weight: '1 1000' }).load();
    if (faces.get(face) !== entry) return;
    document.fonts.add(font);
    entry.font = font;
    entry.letters = new Set(loaded.letters);
    changed();
  }).catch(() => { if (faces.get(face) === entry && !entry.letters) faces.delete(face); });
  return entry.ready;
}
const familiesOf = (list) => list.filter((face) => faces.get(face)?.letters).map((face) => `"${faces.get(face).family}", `).join('');
const allFaces = (style) => { const { own, others } = facesOf(style); return own ? [own, ...others] : others; };

// The letters of `text` that can be written neither with a bundled font nor
// with the PDF's own.
export async function missingLetters(op, text) {
  const missing = unsupportedLetters(text);
  if (!missing.length) return missing;
  await Promise.all(allFaces(op).map(loadFace));
  return missing.filter((c) => !allFaces(op).some((face) => faces.get(face)?.letters?.has(c.codePointAt(0))));
}

// The CSS name of a bundled family, with the one that fills in for it.
export const familyStack = (font) => [font, FONTS[font]?.fallback].filter(Boolean).map((key) => `"${familyOf({ font: key })}"`).join(',');

const LOOKS = [false, true].flatMap((bold) => [false, true].map((italic) => ({ bold, italic })));
const EVERY = Object.keys(FONTS).flatMap((font) => LOOKS.map((look) => ({ font, ...look })));
// Waits until the bundled fonts for `styles` can be used; all of them, for
// laying out a whole document.
export function bundledFonts(styles = EVERY) {
  styles.forEach(loadBundled);
  const wanted = styles.map(fontFile);
  return new Promise((resolve, reject) => {
    const check = () => {
      if (wanted.some((file) => !loaded.has(file))) { stop(); reject(new Error('A font could not be loaded. Check your connection and try again.')); } else if (wanted.every((file) => loaded.get(file) === 'ready')) { stop(); resolve(); }
    };
    const timer = setInterval(check, 60);
    const stop = () => clearInterval(timer);
    check();
  });
}

const files = new Map(); // file -> Promise<bytes>
// A bundled font as base64, with only the outlines `letters` needs.
export async function fontBase64(style, letters) {
  const file = fontFile(style);
  if (!files.has(file)) {
    files.set(file, (async () => {
      const response = await fetch(fontUrl(file));
      if (!response.ok) throw new Error('A font could not be loaded. Check your connection and try again.');
      return new Uint8Array(await response.arrayBuffer());
    })().catch((err) => { files.delete(file); throw err; }));
  }
  const bytes = sparseFont(await files.get(file), letters);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function loadFont(style) {
  allFaces(style).forEach(loadFace);
  loadBundled(style);
  if (fallbackStyle(style)) loadBundled(fallbackStyle(style));
}

function loadBundled(style) {
  const file = fontFile(style);
  if (loaded.has(file)) return;
  loaded.set(file, 'loading');
  const face = new FontFace(familyOf(style), `url("${fontUrl(file)}")`, {
    weight: style.bold ? '700' : '400', style: style.italic ? 'italic' : 'normal',
  });
  face.load().then(() => {
    document.fonts.add(face);
    loaded.set(file, 'ready');
    changed();
  }).catch(() => loaded.delete(file)); // tried again the next time it is needed
}

// CSS for text drawn in one of them, without the spacing tricks a browser adds.
export const fontCss = (style) => ({
  fontFamily: `${familiesOf([facesOf(style).own])}"${familyOf(style)}", ${familiesOf(facesOf(style).others)}${fallbackStyle(style) ? `"${familyOf(fallbackStyle(style))}", ` : ''}${(FONTS[style.font]?.fallback || style.font) === 'serif' ? 'serif' : style.font === 'mono' ? 'monospace' : 'sans-serif'}`,
  fontWeight: style.bold ? 700 : 400,
  fontStyle: style.italic ? 'italic' : 'normal',
  fontKerning: 'none',
  fontVariantLigatures: 'none',
  // Only the PDF's own upright font leans over by itself.
  fontSynthesis: style.slanted && style.face ? 'style' : 'none',
});

const widths = new Map();
let context = null;
const UNIT = 100;

// A text's width in points at the item's size, without its letter spacing.
export function measureText(op, text) {
  if (!text) return 0;
  loadFont(op);
  const key = `${fontStyleName(op)}/${op.font}/${allFaces(op)}/${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    context ??= document.createElement('canvas').getContext('2d');
    const css = fontCss(op);
    context.font = `${css.fontStyle} ${css.fontWeight} ${UNIT}px ${css.fontFamily}`;
    context.fontKerning = 'none';
    width = context.measureText(text).width;
    if (widths.size > 20_000) widths.clear();
    widths.set(key, width);
  }
  return (width / UNIT) * op.size;
}
