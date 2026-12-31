// The Styler's stylesheets. The AI writes one per design; this keeps what makes
// a page look different and takes out what could load something, hide or change
// words, or draw text in a way a PDF can't repeat. Needs a browser.
import { familyStack } from './fonts.js';
import { FONTS } from './textLayout.js';

const MAX_CSS = 40_000;

const BLOCKED = /^(animation|transition|font-(variant|feature|kerning|synthesis|variation|stretch|size-adjust|optical|palette|language)|text-(transform|rendering|overflow|wrap|shadow|orientation|combine|emphasis|indent|security)|writing-mode|direction|unicode-bidi|hyphen|-webkit-(text|line|user|mask|box|font|locale|rtl|print)|line-clamp|cursor|pointer|content-visibility|visibility|zoom|word-spacing|white-space|overflow(?!-wrap)|will-change|contain|view-transition|offset|scroll|resize|user-|initial-letter|page$|all$)/;
// Allowed on ::before and ::after only: decoration may be turned, faded or
// clipped, text may not.
const DECORATION_ONLY = /^(opacity|transform|rotate|scale|translate|perspective|clip|mask|filter|backdrop-filter|mix-blend-mode|max-height|height$|block-size|max-block-size)/;

export const fontKey = (list) => {
  const first = String(list).split(',')[0].replace(/["']/g, '').trim().toLowerCase();
  const known = Object.entries(FONTS).find(([key, { label, family }]) => [key, label.toLowerCase(), family.toLowerCase(), `appblips doc ${key}`].includes(first));
  if (known) return known[0];
  if (/mono|courier|consol|code/.test(first)) return 'mono';
  return /serif|georgia|times|garamond|caslon|baskerville/.test(first) && !/sans/.test(first) ? 'serif' : 'sans';
};

// Values set as --names are put in where they are used, so they are checked
// like any other.
function withoutVariables(css) {
  const values = new Map();
  for (const [, name, value] of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)) if (!values.has(name)) values.set(name, value.trim());
  let out = css;
  for (let pass = 0; pass < 6 && /var\(/.test(out) && out.length < MAX_CSS * 4; pass += 1) {
    out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (_, name, other) => values.get(name) ?? other ?? 'unset');
  }
  return out;
}

const safeValue = (value) => {
  if (/image-set|attr\(|env\(|element\(|paint\(|expression|javascript:/i.test(value)) return false;
  if (/\d(?:\.\d+)?(?:[sld]?v(?:w|h|min|max|i|b)|cq\w+)\b/i.test(value)) return false; // the app's window, not the page
  for (const [, inner] of value.matchAll(/url\(\s*("[^"]*"|'[^']*'|[^)]*)\s*\)/gi)) {
    let source = inner.replace(/^["']|["']$/g, '');
    if (!/^data:image\/svg\+xml[;,]/i.test(source)) return false;
    if (/;base64/i.test(source)) return false;
    try { source = decodeURIComponent(source); } catch { return false; }
    if (/<\s*(text|image|foreignobject|script|use|style|animate|a)\b|href|\bon\w+\s*=/i.test(source)) return false;
  }
  return true;
};

function declaration(name, value, decoration) {
  if (!value || name.startsWith('--') || BLOCKED.test(name) || !safeValue(value)) return null;
  if (!decoration && DECORATION_ONLY.test(name)) return null;
  if (name === 'content') return decoration && !/[\p{L}\p{N}]/u.test(value.replace(/\b(none|normal)\b|counter\([^)]*\)/g, '')) ? value : null;
  if (name === 'font-family') return familyStack(fontKey(value));
  if (name === 'font-weight') return Number(value) >= 600 || /bold/.test(value) ? '700' : '400';
  if (name === 'font-style') return /italic|oblique/.test(value) ? 'italic' : 'normal';
  if (name === 'text-align' && /justify/.test(value)) return 'start';
  if (name === 'display' && /none|contents/.test(value)) return decoration ? value : null;
  if (name === 'position' && /fixed|sticky/.test(value)) return 'relative';
  if (/background-clip/.test(name) && /text/.test(value)) return null;
  return value;
}

// -> the stylesheet that may be used, and whether anything is left of it.
export function cleanCss(raw) {
  const text = withoutVariables(String(raw ?? '').slice(0, MAX_CSS).replace(/\/\*[\s\S]*?\*\//g, ''))
    // A page is laid out with one CSS pixel per PDF point.
    .replace(/(\d*\.?\d+)rem\b/g, (_, n) => `${Number(n) * 10.5}px`).replace(/(\d)pt\b/g, '$1px');
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(text);
  const rules = [];
  for (const rule of [...sheet.cssRules].slice(0, 600)) {
    if (!(rule instanceof CSSStyleRule)) continue;
    const selector = rule.selectorText.replace(/:root|:host|\bhtml\b|(^|[\s,>])body(?![\w-])/g, (all, lead) => `${lead || ''}.page`);
    const decoration = selector.split(',').every((one) => /::?(before|after)\s*$/.test(one));
    const out = [];
    for (const name of rule.style) {
      const value = declaration(name, rule.style.getPropertyValue(name), decoration);
      if (value) out.push(`${name}:${value}${rule.style.getPropertyPriority(name) ? '!important' : ''}`);
    }
    if (out.length) rules.push(`${selector}{${out.join(';')}}`);
  }
  return rules.join('\n');
}

// What every design starts from.
export const baseCss = () => `
.page{font-family:${familyStack('lato')};font-size:10.5px;line-height:1.5;font-weight:400;color:#1f2430;background-color:#fff}
.masthead{padding:52px 52px 18px}.flow{padding:22px 52px}.side{width:170px;padding:44px 20px}.foot{padding:6px 52px 24px;font-size:8px;color:#5b6472}
.side .masthead{padding:0 0 20px}
.page>.column>.flow:first-child{padding-top:52px}
.cover .masthead{padding:220px 60px 60px}
h1,h2,h3,h4{font-weight:700;line-height:1.2}h1{font-size:32px}h2{font-size:17px;margin-top:20px;margin-bottom:7px}h3{font-size:13px;margin-top:14px;margin-bottom:5px}h4{font-size:11px;margin-top:10px;margin-bottom:3px}
.subtitle{font-size:13px;margin-top:6px}p{margin-bottom:8px}.small{font-size:8.5px}
ul{margin-bottom:9px}li{position:relative;padding-left:16px;margin-bottom:3px}li:not(.numbered,.continued)::before{content:"";position:absolute;left:4px;top:.6em;width:4px;height:4px;border-radius:50%;background-color:currentColor}
li .num{display:inline-block;min-width:16px;margin-left:-16px;padding-right:5px;font-weight:700}
.row{display:flex;justify-content:space-between;gap:14px;margin-bottom:5px}.row .right{text-align:right}
table{width:100%;border-collapse:collapse;margin-bottom:12px}th,td{padding:5px 7px;text-align:left;vertical-align:top;border-bottom:1px solid #d5d9e0}th{font-weight:700}.amount{text-align:right}
img{margin-bottom:12px}hr{border:0;border-top:1px solid #d5d9e0;margin:14px 0}.flow>.sec:first-child>:first-child{margin-top:0}
.foot{display:flex;justify-content:space-between;gap:16px}`;

// What no design may change: the page's size, and that its parts share it.
export const guardCss = ({ width, height }) => `
*,*::before,*::after{box-sizing:border-box!important;font-kerning:none!important;font-variant-ligatures:none!important;font-synthesis:none!important;text-rendering:geometricPrecision!important;overflow-wrap:break-word!important}
.tight *{overflow-wrap:anywhere!important}
h1,h2,h3,h4,p,ul,li,figure{margin-left:0;margin-right:0}h1,p,ul{margin-top:0}ul{padding-left:0;list-style:none!important}li.numbered::before,li.continued::before{content:none!important}
.page{position:relative!important;display:flex!important;flex-direction:row!important;width:${width}px!important;height:${height}px!important;min-width:0!important;max-width:none!important;margin:0!important;overflow:hidden!important;isolation:isolate}
.page.side_right{flex-direction:row-reverse!important}
.column{position:relative;display:flex!important;flex-direction:column!important;flex:1 1 0!important;min-width:0!important;min-height:0!important;height:100%!important}
.flow{position:relative!important;flex:1 1 0!important;min-height:0!important;height:auto!important;column-fill:auto!important}
.side{position:relative!important;flex:none!important;height:100%!important;max-width:46%!important}.masthead,.foot{flex:none!important}
.cover .column{justify-content:center}
img{display:block!important;max-width:100%!important;object-fit:contain!important}`;
