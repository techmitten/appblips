import { useCallback, useEffect, useRef, useState } from 'react';
import { createPdfEngine } from '../../lib/document/pdfEngine';
import {
  MAX_DOCUMENT_BYTES, blankPage, change, emptyDocument, documentHashes, newId, pagesOfSource, readDocument, redo, setExtras, startHistory, storedHashes, undo,
} from '../../lib/document/model';
import { PdfError } from '../../lib/document/pdfErrors';
import { loadSource, storeSource } from '../../lib/document/storage';
import { setFaceSource } from '../../lib/document/fonts';
import { toParagraphs } from '../../lib/document/textLayout';
import { deleteBlobs } from '../../lib/blobStore';
import { isDesktop } from '../../lib/desktop';
import { logError } from '../../lib/errorLog';

const SAVE_DELAY_MS = 800;

// Everything behind the Document workspace that isn't on screen: the PDF
// engine, opening and storing PDFs, the edit history and saving.
// `saved`: the project's stored document, or null for a new one from `start`:
// { file } (a PDF the user picked), { prompt } or {} (a blank page).
export default function useDocument({ projectId, saved, start, onSave }) {
  const [id] = useState(() => projectId || String(Date.now()));
  const [history, setHistory] = useState(null);
  const [status, setStatus] = useState({ kind: 'loading' });
  const [askingPassword, setAskingPassword] = useState(null); // { name, message, resolve }
  const [notice, setNotice] = useState('');
  const engineRef = useRef(null);
  const contentRef = useRef(new Map()); // `${sourceId}/${index}` -> Promise<{ paragraphs, fields }>
  const docRef = useRef(null);
  const pendingRef = useRef(false);
  const onSaveRef = useRef(onSave);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);
  useEffect(() => { docRef.current = history?.doc || null; }, [history]);

  const save = useCallback((adopt = true) => {
    if (!pendingRef.current || !docRef.current) return;
    pendingRef.current = false;
    const doc = docRef.current;
    onSaveRef.current(id, { ...doc, files: [...storedHashes(doc)] }, adopt);
  }, [id]);

  // Opens a PDF in the engine, asking for its password as often as it takes.
  const openSource = useCallback(async (engine, sourceId, bytes, name) => {
    let password = '';
    for (;;) {
      try {
        return await engine.open(sourceId, bytes, password);
      } catch (err) {
        if (err.code !== 'password') throw err;
        password = await new Promise((resolve) => setAskingPassword({ name, message: err.message, resolve }));
        setAskingPassword(null);
        if (password === null) throw new PdfError(`“${name}” was not opened.`, 'cancelled');
      }
    }
  }, []);

  // A picked file as a source of this project. -> { source, pages, signatures }
  const addFile = useCallback(async (engine, file, usedBytes = 0) => {
    if (usedBytes + file.size > MAX_DOCUMENT_BYTES) throw new PdfError(`A document project can hold up to ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB of PDFs.`, 'size');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sourceId = newId('s');
    const name = file.name || 'Document.pdf';
    const info = await openSource(engine, sourceId, bytes, name);
    const source = { ...(await storeSource(id, bytes, name)), id: sourceId };
    return { source, pages: pagesOfSource(sourceId, info.pages), signatures: info.signatures };
  }, [id, openSource]);

  useEffect(() => {
    let closed = false;
    const engine = createPdfEngine();
    const content = new Map();
    engineRef.current = engine;
    setFaceSource(engine.face);
    contentRef.current = content;
    (async () => {
      try {
        let doc;
        if (saved) {
          doc = readDocument(saved);
          if (!doc) throw new PdfError('This document’s saved data can’t be read.', 'format');
          for (const source of doc.sources) await openSource(engine, source.id, await loadSource(id, source), source.name);
          // Files only undo needed last time.
          const used = documentHashes(doc);
          const unused = doc.files.filter((hash) => !used.has(hash));
          if (unused.length && !isDesktop && !closed) deleteUnused(unused);
          doc = { ...doc, files: [...used] };
        } else if (start?.file) {
          const { source, pages, signatures } = await addFile(engine, start.file);
          doc = { ...emptyDocument(), sources: [source], pages };
          if (signatures && !closed) setNotice('This PDF carries a digital signature. Exporting a changed copy makes that signature invalid.');
        } else {
          doc = { ...emptyDocument(), pages: [blankPage()] };
        }
        if (closed) return;
        setHistory(startHistory(doc));
        if (!saved) pendingRef.current = true;
        setStatus({ kind: 'ready' });
      } catch (err) {
        if (closed) return;
        if (!err.code) logError('Could not open a document', err);
        setStatus({ kind: 'error', message: err.message });
      }
    })();
    return () => {
      closed = true;
      setAskingPassword((asking) => { asking?.resolve(null); return null; });
      setFaceSource(null);
      engine.dispose();
    };
    // A session is opened once: the workspace is remounted for another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Saves a moment after the last change, and at once when the page or the
  // workspace goes away.
  const doc = history?.doc;
  const savedDocRef = useRef(null);
  const savedOnceRef = useRef(Boolean(saved));
  useEffect(() => {
    if (!doc) return undefined;
    if (savedDocRef.current && savedDocRef.current !== doc) pendingRef.current = true;
    savedDocRef.current = doc;
    if (!pendingRef.current) return undefined;
    // A new document is saved at once, so it exists as a project from the start.
    const timer = setTimeout(() => save(), savedOnceRef.current ? SAVE_DELAY_MS : 0);
    savedOnceRef.current = true;
    return () => clearTimeout(timer);
  }, [doc, save]);
  useEffect(() => {
    const flush = () => save();
    const hidden = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      save(false);
    };
  }, [save]);

  const apply = useCallback((commands, merge = null) => setHistory((h) => (h ? change(h, commands, merge) : h)), []);
  const patch = useCallback((extras) => setHistory((h) => (h ? setExtras(h, typeof extras === 'function' ? extras(h.doc) : extras) : h)), []);

  const readPage = useCallback((page) => {
    if (!page.sourceId) return Promise.resolve({ paragraphs: [], fields: [] });
    const key = `${page.sourceId}/${page.index}`;
    const cache = contentRef.current;
    if (!cache.has(key)) {
      const reading = engineRef.current.read(page.sourceId, page.index).then(({ chars, fields }) => ({ paragraphs: toParagraphs(chars, key), fields }));
      reading.catch(() => cache.delete(key));
      cache.set(key, reading);
    }
    return cache.get(key);
  }, []);

  const mergeFile = useCallback(async (file, at) => {
    const used = (docRef.current?.sources || []).reduce((n, source) => n + source.size, 0);
    const { source, pages } = await addFile(engineRef.current, file, used);
    apply({ kind: 'insertPages', at, pages, source });
    return pages.length;
  }, [addFile, apply]);

  // A PDF made here, stored and opened as a source. -> { pages, source }
  const storePdf = useCallback(async (bytes, name, extra = {}) => {
    const source = await storeSource(id, bytes, `${name || 'Document'}.pdf`, extra);
    const info = await engineRef.current.open(source.id, bytes);
    return { source, pages: pagesOfSource(source.id, info.pages) };
  }, [id]);

  // Pages the AI wrote, laid out.
  const writePages = useCallback(async (spec) => storePdf(await engineRef.current.compose(spec), spec.title), [storePdf]);

  return {
    id, doc, status, notice, setNotice, askingPassword, apply, patch, readPage, mergeFile, writePages, storePdf, docRef,
    engine: useCallback(() => engineRef.current, []),
    undo: useCallback(() => setHistory((h) => (h ? undo(h) : h)), []),
    redo: useCallback(() => setHistory((h) => (h ? redo(h) : h)), []),
    canUndo: Boolean(history?.past.length),
    canRedo: Boolean(history?.future.length),
  };
}

// Another project may hold the same file, so only those no saved row uses go.
async function deleteUnused(hashes) {
  try {
    const [{ readProjectRows }, { orphanedDocumentHashes }] = await Promise.all([import('../../lib/projectsStorage'), import('../../lib/document/cleanup')]);
    const used = readProjectRows().map((row) => (row.data?.document ? { ...row, data: { ...row.data, document: { ...row.data.document, files: [] } } } : row));
    await deleteBlobs(orphanedDocumentHashes([{ data: { document: { files: hashes } } }], used));
  } catch (err) {
    logError('Could not clean up unused document files', err);
  }
}
