// The Document studio's worker: PDFium, pdf-lib and the fonts, away from the
// page so it stays responsive. Called through pdfEngine.js.
import { init } from '@embedpdf/pdfium';
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { createPdfium } from './pdfiumCore.js';

let ready = null;
let fontBase = '';
const fonts = new Map();

const start = () => {
  ready ??= (async () => {
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error('The PDF engine could not be loaded. Check your connection and try again.');
    const lib = await init({ wasmBinary: await response.arrayBuffer() });
    lib.PDFiumExt_Init();
    return createPdfium(lib);
  })().catch((err) => { ready = null; throw err; });
  return ready;
};

const loadFont = async (file) => {
  if (!fonts.has(file)) {
    const response = await fetch(fontBase + file);
    if (!response.ok) throw new Error('A font could not be loaded. Check your connection and try again.');
    fonts.set(file, new Uint8Array(await response.arrayBuffer()));
  }
  return fonts.get(file);
};

// The fonts inside the open PDFs. `face`: `${source}/${page}/${n}`.
let pdfFonts = null;
const fontsOf = async (engine) => {
  pdfFonts ??= (await import('./pdfFonts.js')).createPdfFonts(engine);
  return pdfFonts;
};
const loadFace = async (engine, face) => {
  const [, id, page, n] = face.match(/^(.+)\/(\d+)\/(\d+)$/);
  return (await fontsOf(engine)).face(id, Number(page), Number(n));
};

const methods = {
  async open(engine, { id, bytes, password }) { return engine.open(id, bytes, password); },
  async close(engine, { id }) { engine.close(id); },
  async render(engine, { id, index, options }) { return engine.render(id, index, options); },
  async read(engine, { id, index }) {
    const result = engine.read(id, index);
    if (!result.chars.some((char) => char.font?.type3)) return result;
    return (await fontsOf(engine)).describe(id, index, result);
  },
  // Copied, as the export needs the font here too.
  async face(engine, { face }) {
    const loaded = await loadFace(engine, face);
    return loaded && { bytes: loaded.bytes.slice(), letters: loaded.letters };
  },
  async images(engine, { id, index }) { return engine.images(id, index); },
  async inspect(engine, { id, index }) { return engine.inspect(id, index); },
  async compose(_engine, { spec }) {
    const { composePdf } = await import('./composePdf.js');
    return composePdf(spec, { loadFont });
  },
  async composeDesign(_engine, { spec }) {
    const { composeDesign } = await import('./composeDesign.js');
    return composeDesign(spec, { loadFont });
  },
  async build(engine, { doc, images, title, password }, progress) {
    const { buildPdf } = await import('./buildPdf.js');
    const sources = Object.fromEntries([...new Set(doc.pages.map((page) => page.sourceId).filter(Boolean))].map((id) => [id, { bytes: engine.bytesOf(id), password: engine.passwordOf(id) }]));
    return buildPdf(doc, { engine, sources, images, loadFont, loadFace: (face) => loadFace(engine, face), title, password, onProgress: progress });
  },
};

// The memory of anything big in a result moves to the page instead of being copied.
const transfers = (result) => {
  if (result instanceof Uint8Array) return [result.buffer];
  if (result?.bytes instanceof Uint8Array) return [result.bytes.buffer];
  if (result?.data?.buffer) return [result.data.buffer];
  if (Array.isArray(result)) return result.map((item) => item?.data?.buffer).filter(Boolean);
  return [];
};

// One call at a time: pdf-lib's work is asynchronous, and the engine's
// documents must not change under it.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.fontBase) { fontBase = data.fontBase; return; }
  const { call, method, args } = data;
  queue = queue.then(async () => {
    try {
      const result = await methods[method](await start(), args, (done, total) => self.postMessage({ call, progress: [done, total] }));
      self.postMessage({ call, result }, transfers(result));
    } catch (err) {
      // A crash inside WebAssembly leaves the engine unusable.
      const crashed = err instanceof WebAssembly.RuntimeError || /abort\(|out of memory/i.test(String(err?.message));
      self.postMessage({ call, crashed, error: { message: crashed ? 'The PDF engine stopped on this file.' : String(err?.message || err), code: err?.code || '' } });
    }
  });
};
