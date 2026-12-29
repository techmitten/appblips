// The bundled PDF fonts in the page, so the editor shows and measures text
// exactly as the finished PDF has it.
import { FONTS, fontFile, fontStyleName } from './textLayout.js';

const loaded = new Map(); // file -> 'loading' | 'ready'
const listeners = new Set();
let version = 0;

const familyOf = (style) => `AppBlips Doc ${FONTS[style.font] ? style.font : 'sans'}`;

export const subscribeFonts = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const fontsVersion = () => version;

export function loadFont(style) {
  const file = fontFile(style);
  if (loaded.has(file)) return;
  loaded.set(file, 'loading');
  const face = new FontFace(familyOf(style), `url("${new URL(`${import.meta.env.BASE_URL}fonts/pdf/${file}`, window.location.href).href}")`, {
    weight: style.bold ? '700' : '400', style: style.italic ? 'italic' : 'normal',
  });
  face.load().then(() => {
    document.fonts.add(face);
    loaded.set(file, 'ready');
    version += 1;
    widths.clear();
    listeners.forEach((listener) => listener());
  }).catch(() => loaded.delete(file)); // tried again the next time it is needed
}

// CSS for text drawn in one of them, without the spacing tricks a browser adds.
export const fontCss = (style) => ({
  fontFamily: `"${familyOf(style)}", ${style.font === 'serif' ? 'serif' : style.font === 'mono' ? 'monospace' : 'sans-serif'}`,
  fontWeight: style.bold ? 700 : 400,
  fontStyle: style.italic ? 'italic' : 'normal',
  fontKerning: 'none',
  fontVariantLigatures: 'none',
  letterSpacing: 0,
});

const widths = new Map();
let context = null;
const UNIT = 100;

// A text's width in points at the item's size.
export function measureText(op, text) {
  if (!text) return 0;
  loadFont(op);
  const key = `${fontStyleName(op)}/${op.font}/${text}`;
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
