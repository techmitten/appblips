// The page's side of the Document studio's worker (pdfWorker.js). One engine
// per open workspace; dispose() frees everything it holds.
import { PdfError } from './pdfErrors.js';

export function createPdfEngine() {
  const opened = new Map(); // id -> { bytes, password }, to open again after a crash
  const waiting = new Map();
  let worker = null;
  let calls = 0;
  let disposed = false;

  const failAll = (message) => {
    for (const { reject } of waiting.values()) reject(new PdfError(message, 'crash'));
    waiting.clear();
  };

  function stop(message) {
    worker?.terminate();
    worker = null;
    failAll(message);
  }

  function start() {
    worker = new Worker(new URL('./pdfWorker.js', import.meta.url), { type: 'module' });
    worker.postMessage({ fontBase: new URL(`${import.meta.env.BASE_URL}fonts/pdf/`, window.location.href).href });
    worker.onmessage = ({ data }) => {
      const pending = waiting.get(data.call);
      if (!pending) return;
      if (data.progress) { pending.onProgress?.(...data.progress); return; }
      waiting.delete(data.call);
      if (data.error) pending.reject(new PdfError(data.error.message, data.crashed ? 'crash' : data.error.code));
      else pending.resolve(data.result);
      if (data.crashed) stop('The PDF engine had to restart. Try again.');
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      stop('The PDF engine could not be started. Reload the page and try again.');
    };
    // After a crash, what was open is opened again in the new worker.
    for (const [id, { bytes, password }] of opened) send('open', { id, bytes, password }).catch(() => {});
  }

  function send(method, args, onProgress) {
    return new Promise((resolve, reject) => {
      const call = calls += 1;
      waiting.set(call, { resolve, reject, onProgress });
      worker.postMessage({ call, method, args });
    });
  }

  const request = (method, args, onProgress) => {
    if (disposed) return Promise.reject(new PdfError('This document is closed.', 'closed'));
    if (!worker) start();
    return send(method, args, onProgress);
  };

  return {
    async open(id, bytes, password = '') {
      const info = await request('open', { id, bytes, password });
      opened.set(id, { bytes, password });
      return info;
    },
    close(id) {
      opened.delete(id);
      return worker ? request('close', { id }) : Promise.resolve();
    },
    isOpen: (id) => opened.has(id),
    bytesOf: (id) => opened.get(id)?.bytes || null,
    render: (id, index, options) => request('render', { id, index, options }),
    read: (id, index) => request('read', { id, index }),
    // One of a PDF's own fonts (pdfFonts.js), named `${id}/${page}/${n}`.
    face: (face) => request('face', { face }),
    images: (id, index) => request('images', { id, index }),
    // What else is on a page (pdfiumCore.js readExtras).
    inspect: (id, index) => request('inspect', { id, index }),
    // A redesign (composeStyled.js). -> { bytes, counts }
    composeStyled: (spec) => request('composeStyled', { spec }),
    compose: (spec) => request('compose', { spec }),
    build: (doc, options, onProgress) => request('build', { doc, ...options }, onProgress),
    dispose() {
      disposed = true;
      opened.clear();
      stop('This document is closed.');
    },
  };
}
