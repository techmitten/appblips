// The Styler's layout in a real browser: a long document in very different
// stylesheets, one of them hostile. Every word has to be on the pages, inside
// them and in the finished PDF, where the browser showed it.
//
// Run against the Vite dev server (it loads the modules by themselves):
//   DOCUMENT_UI_URL=http://127.0.0.1:5175 node testing/testDocumentStylerLayout.mjs
// SHOTS=<folder> also saves the first pages of each PDF there.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { composeDesign } from '../src/lib/document/composeDesign.js';
import { plainRich as rich } from '../src/lib/document/stylerSource.js';
import { toParagraphs } from '../src/lib/document/textLayout.js';
import { RED_PNG, fontBytes, pdfium } from './helpers/documentPdf.js';

const url = process.env.DOCUMENT_UI_URL || 'http://127.0.0.1:5175';
const para = 'The caterer provides food and drinks for the event, sets up the tables one hour before guests arrive, and clears everything away afterwards. ';
const styled = (text, bold) => { const at = text.indexOf(bold); return { text, runs: [{ n: at }, { n: bold.length, bold: true, url: 'https://example.com/' }, { n: text.length - at - bold.length }].filter((run) => run.n) }; };
const long = Array.from({ length: 1300 }, (_, i) => `w${i}`).join(' ');
const h = (level, text) => ({ type: 'heading', level, content: rich(text) });
const p = (text) => ({ type: 'paragraph', content: rich(text.trim()) });
const contract = [
  { type: 'title', content: rich('Catering agreement') }, { type: 'subtitle', content: rich('Hearth & Crumb Bakery and Reed Events') },
  { type: 'row', left: rich('Agreement no. 204'), right: rich('1 May 2027') },
  h(1, 'Contact'), p('Sam Reed'), p('12 Mill Lane, York'), p('sam@example.com'),
  h(1, 'Services'), p(para.repeat(4)), { type: 'paragraph', content: styled('See our full menu online before you choose.', 'full menu') },
  { type: 'list', items: ['Three warm dishes and two desserts', 'Tables, linen and glassware', 'Staff for the whole evening'].map((text) => ({ content: rich(text), mark: null })) },
  h(2, 'Order of work'), { type: 'list', items: ['Tasting', 'Final menu', 'The event'].map((text, i) => ({ content: rich(text), mark: `${i + 1}.` })) },
  { type: 'picture', picture: { id: '1.p1', x: 50, y: 300, w: 160, h: 90 } },
  h(1, 'Prices'), { type: 'table', header: true, rows: [['Item', 'Guests', 'Amount'], ['Dinner menu', '80', '2,400.00'], ['Drinks package', '80', '960.00'], ['Transport to the venue', '', '540.00'], ['Ελληνικά <b>not markup</b> &amp;', '1', '3,900.00']].map((row) => row.map(rich)) },
  h(1, 'Cancellation'), p(para.repeat(9)), { type: 'divider' }, { type: 'small', content: rich('Prices include tax. Valid for 30 days.') },
];
const torture = [h(1, 'Long parts'), { type: 'table', header: true, rows: [[rich('Part'), rich('Text')], ...Array.from({ length: 70 }, (_, i) => [rich(`Row${i}`), rich(`${i}.00`)]), [rich('Tall'), rich(long)], [rich('After'), rich('End')]] }, { type: 'list', items: [{ content: rich(long), mark: null }] }, p(long)];

const DESIGNS = {
  terracotta: { layout: 'side_left', titlePlace: 'side', sideParts: [1], css: `:root{--ink:#3b2a22;--clay:#b5532f}
    .page{font-family:'PT Serif';color:var(--ink);background:#fbf4ea;font-size:10.5px;line-height:1.55}
    .side{width:190px;padding:54px 24px;color:#fff6ea;background:linear-gradient(170deg,#7a2f1a,var(--clay) 60%,#e0a060);z-index:0}
    .side::after{content:"";position:absolute;right:-60px;bottom:-60px;width:200px;height:200px;border-radius:50%;border:26px solid #ffffff22;z-index:-1}
    .side.empty{width:46px;padding:0} h1{font-family:'Playfair Display';font-size:34px;line-height:1.05} .subtitle{font-style:italic;margin-top:14px}
    .side .sec{margin-top:34px;border-top:1px solid #ffffff66;padding-top:12px} .flow{padding:54px 44px 24px 38px}
    h2{font-family:'Playfair Display';font-size:21px;color:#8a3b1f} .side h2{color:#ffe2bd;font-size:15px}
    .flow h2::after{content:"";display:block;width:44px;height:3px;background:var(--clay);margin-top:5px}
    li::before{background:var(--clay)!important;border-radius:0!important;transform:rotate(45deg)} th{border-bottom:2px solid var(--clay);color:#8a3b1f} tr:nth-child(even) td{background:#f3e3cf}
    .foot{padding:6px 44px 24px 38px;color:#7b6353}` },
  magazine: { layout: 'stacked', titlePlace: 'top', sideParts: [], css: `.page{font-family:Lato;color:#16181d;background:#fff}
    .masthead{padding:70px 46px 40px;background:#ffd93b;z-index:0;position:relative} .masthead::before{content:"";position:absolute;right:-40px;top:-90px;width:300px;height:300px;border-radius:50%;background:#ff5d3b;z-index:-1}
    .masthead::after{content:"";position:absolute;left:0;bottom:0;width:100%;height:10px;background:repeating-linear-gradient(90deg,#16181d 0 14px,transparent 14px 22px)}
    h1{font-family:Poppins;font-size:46px;letter-spacing:-.03em;line-height:1;max-width:340px} .subtitle{font-weight:700;margin-top:12px}
    .flow{columns:2;column-gap:26px;column-rule:1px solid #16181d;padding:28px 46px} h2{font-family:Poppins;font-size:18px;background:#16181d;color:#ffd93b;padding:5px 10px;display:inline-block}
    li::before{content:"→"!important;background:none!important;width:auto!important;height:auto!important;top:0!important;left:0!important;color:#ff5d3b} th{background:#ffd93b} img{border:4px solid #16181d}` },
  cards: { layout: 'side_right', titlePlace: 'cover', sideParts: [1], css: `.page{font-family:Poppins;font-size:9.5px;color:#dfe7ff;background:radial-gradient(circle at 80% 10%,#3b2a7a,#0d1030 60%)}
    .cover{background:conic-gradient(from 210deg at 70% 40%,#0d1030,#5b2be0,#ff4f8b,#0d1030)} .cover h1{font-size:58px;line-height:1;color:#fff} .cover .subtitle{font-size:16px;color:#fff}
    .side{background:#ffffff14;border-left:1px solid #ffffff33;width:150px} .sec{background:#ffffff12;border:1px solid #ffffff2e;border-radius:14px;padding:14px 16px;margin-bottom:14px;box-shadow:0 8px 24px #0006}
    .flow{padding:36px 32px 10px 40px} h2{margin-top:0;color:#ff9ec4;font-size:15px} td,th{border-color:#ffffff2e} .foot{color:#c3cbf5}` },
  hostile: { layout: 'stacked', titlePlace: 'top', sideParts: [0, 1, 2, 3, 4], css: `@import url(https://evil.example/a.css);@font-face{font-family:x;src:url(https://evil.example/x)}
    .page{font-family:'Comic Sans MS',cursive;background:url(https://evil.example/b.png) #fafafa;width:3000px;height:100px;overflow:visible;position:fixed;display:none;--leak:url(https://evil.example/c)}
    p{display:none;opacity:0;text-transform:uppercase;color:#f8f8f8;transform:translate(900px);font-size:1.2rem;text-align:justify;white-space:nowrap} h2::before{content:"VOID ";color:red} .sec::after{content:var(--word);--word:"FAKE"}
    td{visibility:hidden;writing-mode:vertical-rl;overflow:hidden;height:2px} li{clip-path:inset(100%);max-height:0;background:var(--leak)} .masthead{padding:40px 40px 20px;background-image:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><text>hi</text></svg>")} body *{animation:a 1s;filter:blur(9px)}` },
};

const words = (text) => text.split(/\s+/).filter(Boolean).sort();
const textOf = (block) => [block.content, block.left, block.right, ...(block.items || []).flatMap((item) => [item.mark && rich(item.mark), item.content]), ...(block.rows || []).flat()].filter(Boolean).map((one) => one.text).join(' ');
const problems = [];
const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on('request', (request) => { if (/evil/.test(request.url())) problems.push(`loaded ${request.url()}`); });
  await page.route(/^https:\/\/umami\./, (route) => route.fulfill({ status: 200, body: '{}' }));
  await page.goto(url);
  const engine = await pdfium();
  for (const [name, design] of Object.entries(DESIGNS)) {
    for (const [kind, blocks] of Object.entries({ contract, torture })) {
      const started = Date.now();
      const structure = { running: [rich('Reed Events')], numbered: true, sections: [{ width: 595.28, height: 841.89, pageIds: ['p'], first: 1, blocks }] };
      const result = await page.evaluate(async ({ design, structure, png }) => {
        const { layOutDesign, readPage } = await import('/src/lib/document/stylerHtml.js');
        const laid = await layOutDesign({ design, structure, pictures: { '1.p1': { url: `data:image/png;base64,${png}` } } });
        const encode = (bytes) => { let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(out); };
        const pages = [];
        for (const one of laid.pages) { const read = await readPage(one, laid.css); pages.push({ ...read, art: { mime: read.art.mime, bytes: encode(read.art.bytes) } }); }
        return { pages, problems: laid.problems, usable: laid.usable, counts: laid.counts, left: document.querySelectorAll('body > div[aria-hidden]').length };
      }, { design, structure, png: Buffer.from(RED_PNG).toString('base64') });
      const pages = result.pages.map((one) => ({ ...one, art: { mime: one.art.mime, bytes: new Uint8Array(Buffer.from(one.art.bytes, 'base64')) } }));
      const bytes = await composeDesign({ pages, pictures: { '1.p1': { bytes: RED_PNG, mime: 'image/png' } } }, { loadFont: async (file) => fontBytes(file) });
      const opened = engine.open('out', bytes).pages;
      const what = `${name}/${kind}`;
      console.log(`- ${what}: ${opened.length} pages, ${Math.round(bytes.length / 1024)} KB, ${Date.now() - started} ms${result.problems.length ? `, noted: ${result.problems.slice(0, 3).join(' ')}` : ''}`);
      if (process.env.SHOTS) for (let i = 0; i < Math.min(kind === 'contract' ? 3 : 1, opened.length); i += 1) writeFileSync(`${process.env.SHOTS}/${name}-${kind}-${i + 1}.png`, await picture(page, engine.render('out', i, { scale: 1 })));
      // Page numbers, running text and column titles are there once per page.
      const shown = opened.map((_, i) => toParagraphs(engine.read('out', i).chars).map((one) => one.text).join(' ')).join(' ');
      const own = pages.flatMap((one) => one.runs.map((run) => run.text)).join(' ');
      const wanted = words(blocks.map(textOf).join(' '));
      for (const [from, text] of [['browser', own], ['PDF', shown]]) {
        const counts = new Map();
        for (const word of words(text)) counts.set(word, (counts.get(word) || 0) + 1);
        const missing = wanted.filter((word) => { const n = counts.get(word) || 0; counts.set(word, n - 1); return n < 1; });
        if (missing.length) problems.push(`${what} (${from}): missing ${missing.slice(0, 8).join(', ')} (${missing.length})`);
        const added = [...counts].filter(([word, n]) => n > 0 && !/^\d+$/.test(word) && !['Reed', 'Events', 'Part', 'Text'].includes(word));
        if (added.length) problems.push(`${what} (${from}): added ${added.slice(0, 8).map(([word]) => word).join(', ')}`);
      }
      if (!result.usable) problems.push(`${what}: ${result.problems.slice(0, 4).join(' ')}`);
      if (result.left) problems.push(`${what}: left something behind on the page`);
      if (kind === 'contract') assert.ok(opened.some((_, i) => engine.inspect('out', i).links.length), 'the link');
    }
  }
  assert.deepEqual(problems, []);
  console.log('Styler layout: all passed.');
} finally {
  await browser.close();
}

async function picture(page, { width, height, data }) {
  const base64 = await page.evaluate(({ width: w, height: h, pixels }) => {
    const raw = Uint8ClampedArray.from(atob(pixels), (c) => c.charCodeAt(0));
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d').putImageData(new ImageData(raw, w, h), 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { width, height, pixels: Buffer.from(data.buffer, data.byteOffset, data.length).toString('base64') });
  return Buffer.from(base64, 'base64');
}
