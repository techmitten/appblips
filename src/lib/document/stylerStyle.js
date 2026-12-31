// A Styler design: settings only, never words. The AI's values are checked
// here, so whatever it answers can be laid out and read. Pure.
import { FONTS } from './textLayout.js';

export const STYLE_CHOICES = {
  layout: ['single', 'side_headings'],
  title: ['plain', 'centered', 'rule', 'band', 'bar'],
  heading: ['plain', 'underline', 'bar', 'tint'],
  table: ['lines', 'header_band', 'striped', 'grid'],
  bullet: ['dot', 'square', 'dash'],
  divider: ['thin', 'thick', 'short'],
  spacing: ['compact', 'normal', 'airy'],
};

const MIN_CONTRAST = 4.5;
const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const format = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const luminance = (hex) => {
  const [r, g, b] = parse(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
const mix = (from, to, amount) => { const [a, b] = [parse(from), parse(to)]; return format(a.map((v, i) => v + (b[i] - v) * amount)); };

// The same color, darkened until it can be read on `paper`.
const readable = (color, paper) => {
  let out = color;
  for (let i = 0; i < 40 && contrast(out, paper) < MIN_CONTRAST; i += 1) out = mix(out, '#000000', 0.08);
  return out;
};

const color = (value, fallback) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback);
const number = (value, min, max, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.max(min, Math.min(max, Number(value))) : fallback);
const words = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// -> a style composeStyled.js can use, whatever `raw` holds.
export function readStyle(raw) {
  const from = raw && typeof raw === 'object' ? raw : {};
  let soft = color(from.soft, '#eef1f6');
  // The tint lies behind text, so it has to stay light.
  for (let i = 0; i < 40 && luminance(soft) < 0.8; i += 1) soft = mix(soft, '#ffffff', 0.15);
  return {
    name: words(from.name, 40) || 'New look',
    description: words(from.description, 140),
    headingFont: Object.hasOwn(FONTS, from.heading_font) ? from.heading_font : 'sans',
    bodyFont: Object.hasOwn(FONTS, from.body_font) ? from.body_font : 'sans',
    accent: readable(color(from.accent, '#1d4ed8'), soft),
    ink: readable(color(from.ink, '#1f2430'), soft),
    muted: readable(color(from.muted, '#5b6472'), soft),
    soft,
    size: number(from.body_size, 9, 13, 10.5),
    scale: number(from.heading_scale, 1.1, 1.5, 1.25),
    lineHeight: number(from.line_height, 1.2, 1.8, 1.45),
    margin: number(from.margin, 36, 90, 56),
    ...Object.fromEntries(Object.entries(STYLE_CHOICES).map(([key, allowed]) => [key, allowed.includes(from[key]) ? from[key] : key === 'spacing' ? 'normal' : allowed[0]])),
  };
}

export const styleTool = {
  type: 'function',
  function: {
    name: 'propose_styles',
    description: 'Proposes three designs for the document.',
    parameters: {
      type: 'object',
      properties: {
        styles: {
          type: 'array',
          description: 'Exactly three designs that differ clearly from each other.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Two or three words, in the language of the user’s request, or English.' },
              description: { type: 'string', description: 'One short sentence on how it looks and what it suits.' },
              heading_font: { type: 'string', enum: Object.keys(FONTS), description: Object.entries(FONTS).map(([key, { label }]) => `${key}: ${label}`).join(', ') },
              body_font: { type: 'string', enum: Object.keys(FONTS) },
              accent: { type: 'string', description: 'Color of titles and lines, like #1d4ed8. Dark enough to read on white.' },
              ink: { type: 'string', description: 'Color of the text.' },
              muted: { type: 'string', description: 'Color of small print and page numbers.' },
              soft: { type: 'string', description: 'A very light tint for areas behind text.' },
              body_size: { type: 'number', description: 'Points, 9 to 13.' },
              heading_scale: { type: 'number', description: 'How much each heading level grows, 1.1 to 1.5.' },
              line_height: { type: 'number', description: '1.2 to 1.8.' },
              margin: { type: 'number', description: 'Points, 36 to 90.' },
              layout: { type: 'string', enum: STYLE_CHOICES.layout, description: 'side_headings puts headings in a narrow column left of the text.' },
              title: { type: 'string', enum: STYLE_CHOICES.title, description: 'band: white on a full-width block of the accent color. bar: a thick upright bar beside it.' },
              heading: { type: 'string', enum: STYLE_CHOICES.heading },
              table: { type: 'string', enum: STYLE_CHOICES.table },
              bullet: { type: 'string', enum: STYLE_CHOICES.bullet },
              divider: { type: 'string', enum: STYLE_CHOICES.divider },
              spacing: { type: 'string', enum: STYLE_CHOICES.spacing },
            },
            required: ['name', 'description', 'heading_font', 'body_font', 'accent', 'ink', 'muted', 'soft', 'body_size', 'heading_scale', 'line_height', 'margin', ...Object.keys(STYLE_CHOICES)],
            additionalProperties: false,
          },
        },
      },
      required: ['styles'],
      additionalProperties: false,
    },
  },
};
