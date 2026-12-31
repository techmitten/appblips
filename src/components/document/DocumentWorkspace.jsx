import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, FileWarning, Loader2, Lock, Sparkles, SlidersHorizontal, X } from 'lucide-react';
import '../../styles/app/document.css';
import Modal from '../Modal';
import AiPanel from './AiPanel';
import DocumentToolbar from './DocumentToolbar';
import ExportDialog from './ExportDialog';
import PageThumbnails from './PageThumbnails';
import PageView from './PageView';
import PropertiesPanel from './PropertiesPanel';
import SignatureDialog from './SignatureDialog';
import StylerDialog from './StylerDialog';
import useDocument from './useDocument';
import useDocumentAi from './useDocumentAi';
import { useFontsVersion } from './useFontsVersion';
import { loadFont, measureText, missingLetters } from '../../lib/document/fonts';
import { blankPage, newId } from '../../lib/document/model';
import { eraseParagraph, movedOp, opTextRects, pageText, replaceParagraph, uprightBox } from '../../lib/document/opLayout';
import { loadImages, storeImage } from '../../lib/document/storage';
import { FONTS, paragraphRects, restyle as restyleText, textRects, withText } from '../../lib/document/textLayout';
import { saveFile } from '../../lib/saveFile';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const MAX_IMAGE_SIDE = 3000;
const TOOL_KEYS = { v: 'select', t: 'text', h: 'highlight', d: 'draw', r: 'redact' };
const NO_LIST = [];

const wide = () => window.matchMedia('(min-width: 1024px)').matches;
const typingIn = (node) => Boolean(node?.closest?.('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]'));
const fileName = (name) => name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Document';

// A picked picture as PNG or JPEG, upright and not needlessly large.
async function readPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.naturalWidth || 300, image.naturalHeight || 150));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((image.naturalWidth || 300) * scale));
    canvas.height = Math.max(1, Math.round((image.naturalHeight || 150) * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.92));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime, width: canvas.width, height: canvas.height };
  } catch {
    throw new Error(`${file.name || 'That file'} can’t be read as a picture.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The Document studio's PDF editor. `saved`: the project's stored document;
// `start`: for a new one, { file }, { prompt } or {} (see useDocument).
// `onStyler`: told how the side rail can open the Styler, { open, off }, with
// `off` the reason it can't be used right now; null when no document is open.
export default function DocumentWorkspace({ projectId = null, saved = null, start = null, name, onSave, onRename, onStyler = null }) {
  const session = useDocument({ projectId, saved, start, onSave });
  const { id, doc, status, askingPassword, apply, patch, readPage, mergeFile, docRef, engine, notice, setNotice } = session;
  useFontsVersion();

  const [tool, setTool] = useState('select');
  const [toolOptions, setToolOptions] = useState({ color: '#111827', width: 2, highlight: '#ffe14d', size: 12, font: 'sans' });
  const [selection, setSelection] = useState(null); // { kind: 'op' | 'text', id, pageId }
  const [editing, setEditing] = useState(null); // { kind: 'new' | 'op' | 'text', op }
  const [paragraph, setParagraph] = useState(null); // the selected original text
  const [picked, setPicked] = useState(() => new Set());
  const [currentPageId, setCurrentPageId] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [pagesOpen, setPagesOpen] = useState(wide);
  const [panelOpen, setPanelOpen] = useState(wide);
  const [panel, setPanel] = useState('ai');
  const [dialog, setDialog] = useState(null); // 'export' | 'sign' | 'styler'
  const [busy, setBusy] = useState('');
  const [images, setImages] = useState({});
  const [find, setFind] = useState(null); // { query, matches, index }
  const [activeProposal, setActiveProposal] = useState(null);
  const [aiDraft, setAiDraft] = useState(start?.draft || '');
  const scrollRef = useRef(null);
  const pageNodes = useRef(new Map());
  const imageInputRef = useRef(null);
  const findInputRef = useRef(null);
  const lastPointRef = useRef(0);

  // On a narrow screen the side panels cover the pages, so they start closed.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const onChange = () => { setPagesOpen(query.matches); setPanelOpen(query.matches); };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const pages = doc?.pages || NO_LIST;
  const currentPage = pages.find((page) => page.id === currentPageId) || pages[0] || null;
  const currentId = currentPage?.id || null;
  const pageNumberOf = useCallback((pageId) => (docRef.current?.pages.findIndex((page) => page.id === pageId) ?? -1) + 1, [docRef]);
  const say = useCallback((message) => setNotice(message), [setNotice]);
  const closeDialog = useCallback(() => setDialog(null), []);
  const onError = useCallback((err) => setNotice(err.message), [setNotice]);

  const ai = useDocumentAi({ session, name, onRename, measure: measureText });

  const openStyler = useCallback(() => { setSelection(null); setParagraph(null); setTool('select'); setDialog('styler'); }, []);
  const ready = status.kind === 'ready' && !askingPassword;
  const stylerOff = ai.isEmpty ? 'Add some text to the document first' : ai.running ? 'Wait until the AI has finished' : '';
  useEffect(() => {
    if (!ready || !onStyler) return undefined;
    onStyler({ open: openStyler, off: stylerOff });
    return () => onStyler(null);
  }, [ready, onStyler, openStyler, stylerOff]);

  // --- Pages on screen ---
  const registerPage = useCallback((pageId, node) => { if (node) pageNodes.current.set(pageId, node); else pageNodes.current.delete(pageId); }, []);
  const goTo = useCallback((pageId, y = null) => {
    const node = pageNodes.current.get(pageId);
    const scroller = scrollRef.current;
    if (!node || !scroller) return;
    setCurrentPageId(pageId);
    scroller.scrollTo({ top: node.offsetTop - 16 + (y === null ? 0 : Math.max(0, y - scroller.clientHeight / 3)), behavior: 'auto' });
  }, []);
  const onScroll = () => {
    const middle = scrollRef.current.scrollTop + scrollRef.current.clientHeight / 2;
    for (const page of pages) {
      const node = pageNodes.current.get(page.id);
      if (node && node.offsetTop + node.offsetHeight >= middle) { if (page.id !== currentId) setCurrentPageId(page.id); return; }
    }
  };
  const widest = Math.max(1, ...pages.map((page) => (page.rotation % 180 ? page.height : page.width)));
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !fit) return undefined;
    const update = () => setZoom(Math.max(MIN_ZOOM, Math.min(wide() ? 1.6 : 3, (scroller.clientWidth - (wide() ? 64 : 20)) / widest)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [fit, widest, status.kind]);
  // Zooming keeps the middle of the view in place.
  const zoomTo = useCallback((next) => {
    const scroller = scrollRef.current;
    lastPointRef.current = scroller ? (scroller.scrollTop + scroller.clientHeight / 2) / Math.max(1, scroller.scrollHeight) : 0;
    setFit(false);
    setZoom(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next)));
  }, []);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !lastPointRef.current) return;
    scroller.scrollTop = lastPointRef.current * scroller.scrollHeight - scroller.clientHeight / 2;
    lastPointRef.current = 0;
  }, [zoom]);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return undefined;
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(zoom * Math.exp(-event.deltaY * 0.003));
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [zoom, zoomTo, status.kind]);

  // --- Pictures ---
  const urlsRef = useRef({});
  useEffect(() => {
    const missing = (doc?.ops || []).filter((op) => op.hash && !urlsRef.current[op.hash]);
    if (!missing.length) return;
    loadImages(id, missing).then((found) => {
      for (const op of missing) if (found[op.hash]) urlsRef.current[op.hash] ||= URL.createObjectURL(new Blob([found[op.hash]], { type: op.mime }));
      setImages({ ...urlsRef.current });
    }).catch(onError);
  }, [doc?.ops, id, onError]);
  useEffect(() => () => {
    for (const url of Object.values(urlsRef.current)) URL.revokeObjectURL(url);
    urlsRef.current = {};
  }, []);

  // --- Selecting and editing ---
  const select = useCallback((next) => {
    setSelection(next);
    if (next?.kind !== 'text') setParagraph(null);
    if (next && wide()) setPanel('item');
    if (!next) setPanel((current) => (current === 'item' ? 'ai' : current));
    if (next) setCurrentPageId(next.pageId);
  }, []);
  useEffect(() => {
    if (selection?.kind !== 'text') return undefined;
    let stale = false;
    const page = docRef.current?.pages.find((item) => item.id === selection.pageId);
    if (page) readPage(page).then(({ paragraphs }) => { if (!stale) setParagraph(paragraphs.find((p) => p.id === selection.id) || null); }).catch(onError);
    return () => { stale = true; };
  }, [selection, readPage, docRef, onError]);
  const selectedOp = selection?.kind === 'op' ? doc?.ops.find((op) => op.id === selection.id) || null : null;
  const selectedPage = pages.find((page) => page.id === selection?.pageId) || null;
  const selectedParagraph = selection?.kind === 'text' ? paragraph : null;
  // Its font is fetched before it is needed, so editing starts in it.
  useEffect(() => { if (selectedParagraph?.editable) loadFont({ ...selectedParagraph.style, runs: selectedParagraph.runs }); }, [selectedParagraph]);

  const create = useCallback((op, { keepTool = false } = {}) => {
    const full = { id: newId('o'), ...op };
    if (full.type === 'field' && !full.name) {
      const label = { text: 'Text', checkbox: 'Checkbox', dropdown: 'Choice' }[full.kind];
      const names = new Set(docRef.current.ops.filter((o) => o.type === 'field').map((o) => o.name));
      let n = 1;
      while (names.has(`${label} ${n}`)) n += 1;
      full.name = `${label} ${n}`;
    }
    apply({ kind: 'add', ops: [full] });
    if (keepTool) return;
    setTool('select');
    // A change to a paragraph already changed keeps its id (model.js).
    const before = full.replaces && docRef.current.ops.find((o) => o.pageId === full.pageId && o.replaces?.id === full.replaces.id);
    select({ kind: 'op', id: before?.id || full.id, pageId: full.pageId });
  }, [apply, docRef, select]);

  // `text`: what was typed when an editor closes; null when it was dismissed.
  const edit = async (next, text = null) => {
    if (next) {
      setSelection(null);
      setEditing(next.kind === 'new' ? { ...next, op: { ...next.op, fresh: true } } : next);
      return;
    }
    const done = editing;
    setEditing(null);
    if (!done || text === null) { if (done?.kind === 'new') setTool('select'); return; }
    const op = { ...done.op };
    delete op.fresh; // only tells the editor to select everything
    const missing = await missingLetters(op, text);
    if (missing.length) say(`These characters can’t be added to a PDF, so they were left out: ${missing.slice(0, 12).join(' ')}`);
    const clean = missing.length ? [...text].filter((c) => !missing.includes(c)).join('') : text;
    if (done.kind === 'op') {
      if (clean === op.text) return;
      if (clean.trim()) apply({ kind: 'update', id: op.id, change: { text: clean } });
      else removeOp(op);
    } else if (done.kind === 'text') {
      if (clean === op.text) return;
      if (clean.trim()) create(withText(op, clean));
      else apply({ kind: 'add', ops: [{ id: newId('o'), type: 'erase', pageId: op.pageId, replaces: op.replaces }] });
    } else if (clean.trim()) create({ ...op, text: clean });
    else setTool('select');
  };

  const removeOp = (op) => {
    // Deleting changed original text deletes the text, not just the change.
    if (op.type === 'text' && op.replaces) apply({ kind: 'add', ops: [{ id: newId('o'), type: 'erase', pageId: op.pageId, replaces: op.replaces }] });
    else apply({ kind: 'remove', ids: [op.id] });
  };
  const deleteSelection = () => {
    if (selectedOp) removeOp(selectedOp);
    else if (selectedParagraph && selectedPage) apply({ kind: 'add', ops: [{ id: newId('o'), ...eraseParagraph(selectedParagraph, selectedPage) }] });
    select(null);
  };
  const markParagraph = (type) => {
    apply({ kind: 'add', ops: [{ id: newId('o'), type, pageId: selectedPage.id, rects: paragraphRects(selectedParagraph), ...(type === 'highlight' ? { color: toolOptions.highlight } : {}) }] });
    select(null);
  };
  const restyle = (change) => {
    const op = replaceParagraph(selectedParagraph, selectedPage, selectedParagraph.text, change);
    create({ ...op, ...(change.align ? { align: change.align, w: selectedParagraph.lines.length === 1 ? selectedParagraph.w + 2 : op.w } : {}) });
  };
  const changeOp = (change) => {
    // The first line stays where it is when the font or its size changes.
    if (selectedOp.type === 'text') change = restyleText(selectedOp, change);
    const next = { ...selectedOp, ...change };
    if (selectedOp.type === 'text' && (change.font || change.size)) change = { ...change, y: selectedOp.y + FONTS[selectedOp.font].ascent * selectedOp.size - FONTS[next.font].ascent * next.size };
    apply({ kind: 'update', id: selectedOp.id, change }, `props/${selectedOp.id}/${Object.keys(change).join()}`);
  };
  const duplicateOp = () => create({ ...selectedOp, ...movedOp(selectedOp, 12, 12), id: newId('o') });

  // --- Pictures and signatures ---
  const centerOfView = (w, h) => {
    const node = pageNodes.current.get(currentPage.id);
    const scroller = scrollRef.current;
    const sideways = currentPage.rotation % 180 !== 0;
    const seen = sideways ? [currentPage.height, currentPage.width] : [currentPage.width, currentPage.height];
    const middle = Math.max(h / 2, Math.min(seen[1] - h / 2, (scroller.scrollTop + scroller.clientHeight / 2 - node.offsetTop) / zoom));
    const [left, top] = [(seen[0] - w) / 2, middle - h / 2];
    const corner = { 0: [left, top], 90: [top, currentPage.height - left], 180: [currentPage.width - left, currentPage.height - top], 270: [currentPage.width - top, left] }[currentPage.rotation];
    return uprightBox(corner, w, h, currentPage.rotation);
  };
  const placePicture = async ({ bytes, mime, width, height }) => {
    const limit = [currentPage.width * 0.5, currentPage.height * 0.4];
    const scale = Math.min(1, limit[0] / width, limit[1] / height);
    const hash = await storeImage(id, bytes);
    create({ type: 'image', pageId: currentPage.id, hash, mime, opacity: 1, ...centerOfView(width * scale, height * scale) });
  };
  const addImageFile = async (file) => {
    setDialog(null);
    try {
      const picture = await readPicture(file);
      await placePicture({ ...picture, width: picture.width * 0.75, height: picture.height * 0.75 });
    } catch (err) { onError(err); }
  };

  const pickTool = (key) => {
    if (key === 'image') { imageInputRef.current.click(); return; }
    if (key === 'sign') { setDialog('sign'); return; }
    select(null);
    setTool(key);
  };

  // --- Finding text ---
  const runFind = async (query) => {
    setFind({ query, matches: [], index: 0 });
    if (!query.trim()) return;
    const matches = [];
    for (const page of docRef.current.pages) {
      const { paragraphs } = await readPage(page);
      for (const item of pageText(page, docRef.current.ops, paragraphs, measureText)) {
        const groups = item.op ? opTextRects(item.op, query, measureText) : textRects(item.paragraph, query);
        for (const rects of groups) matches.push({ pageId: page.id, rects });
      }
    }
    setFind((now) => (now?.query === query ? { query, matches, index: 0 } : now));
    if (matches[0]) goTo(matches[0].pageId, matches[0].rects[0].y * zoom);
  };
  const stepFind = (by) => {
    if (!find?.matches.length) return;
    const index = (find.index + by + find.matches.length) % find.matches.length;
    setFind({ ...find, index });
    goTo(find.matches[index].pageId, find.matches[index].rects[0].y * zoom);
  };
  const foundOn = useMemo(() => {
    const byPage = new Map();
    find?.matches.forEach((match, i) => {
      const rects = match.rects.map((r) => ({ ...r, current: i === find.index }));
      byPage.set(match.pageId, [...(byPage.get(match.pageId) || []), ...rects]);
    });
    return byPage;
  }, [find]);

  // --- Export ---
  const buildPdf = async (which, options = {}, onProgress = undefined) => engine().build(which, { images: await loadImages(id, which.ops), title: name, ...options }, onProgress);
  const exportAs = async ({ format, dpi, password }, onProgress) => {
    const bytes = await buildPdf(docRef.current, { password }, onProgress);
    const base = fileName(name);
    if (format === 'pdf') { await saveFile(new Blob([bytes], { type: 'application/pdf' }), `${base}.pdf`); return ''; }
    const { exportImages, exportWord } = await import('../../lib/document/exportFiles');
    if (format === 'docx') {
      const { blob, empty } = await exportWord(engine(), bytes, { title: name, onProgress, artwork: new Set(docRef.current.pages.flatMap((page, i) => (docRef.current.sources.some((source) => source.id === page.sourceId && source.styled) ? [i] : []))) });
      await saveFile(blob, `${base}.docx`);
      return empty ? 'Exported, but these pages have no readable text (they look like scans or pictures), so the Word file holds only pictures.' : '';
    }
    const { blob, extension } = await exportImages(engine(), bytes, { format, dpi, baseName: base, onProgress });
    await saveFile(blob, `${base}.${extension}`);
    return '';
  };
  const extract = async (ids) => {
    const keep = new Set(ids);
    const now = docRef.current;
    setBusy('Saving the pages…');
    try {
      const part = { ...now, pages: now.pages.filter((page) => keep.has(page.id)), ops: now.ops.filter((op) => keep.has(op.pageId) || op.type === 'fill') };
      const numbers = ids.map(pageNumberOf);
      await saveFile(new Blob([await buildPdf(part)], { type: 'application/pdf' }), `${fileName(name)} - page${numbers.length === 1 ? '' : 's'} ${numbers.length > 4 ? `${numbers[0]}-${numbers.at(-1)}` : numbers.join(', ')}.pdf`);
    } catch (err) { onError(err); }
    setBusy('');
  };
  const merge = async (file, at) => {
    setBusy('Adding the pages…');
    try { say(`Added ${await mergeFile(file, at)} page(s) from ${file.name}.`); } catch (err) { if (err.code !== 'cancelled') onError(err); }
    setBusy('');
  };

  // --- Keyboard ---
  const keyRef = useRef(null);
  useEffect(() => {
    keyRef.current = (event) => {
      if (event.defaultPrevented || dialog || askingPassword || document.querySelector('[aria-modal="true"]')) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === 'f') {
        event.preventDefault();
        setFind((now) => now || { query: '', matches: [], index: 0 });
        requestAnimationFrame(() => findInputRef.current?.select());
        return;
      }
      if (typingIn(event.target)) return;
      if (command && key === 'z') { event.preventDefault(); if (event.shiftKey) session.redo(); else session.undo(); return; }
      if (command && key === 'y') { event.preventDefault(); session.redo(); return; }
      if (command && key === 'd' && selectedOp && !selectedOp.replaces && selectedOp.type !== 'field') { event.preventDefault(); duplicateOp(); return; }
      if (command && (key === '=' || key === '+')) { event.preventDefault(); zoomTo(zoom * 1.2); return; }
      if (command && key === '-') { event.preventDefault(); zoomTo(zoom / 1.2); return; }
      if (command || event.altKey) return;
      if (key === 'escape') { setTool('select'); select(null); setFind(null); return; }
      if ((key === 'delete' || key === 'backspace') && (selectedOp || selectedParagraph)) { event.preventDefault(); deleteSelection(); return; }
      if (key === 'enter' && event.target === document.body) {
        if (selectedOp?.type === 'text') { event.preventDefault(); edit({ kind: 'op', op: selectedOp }); } else if (selectedParagraph?.editable) { event.preventDefault(); edit({ kind: 'text', op: replaceParagraph(selectedParagraph, selectedPage, selectedParagraph.text) }); }
        return;
      }
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      if (step && selectedOp) {
        event.preventDefault();
        const by = event.shiftKey ? 10 : 1;
        apply({ kind: 'update', id: selectedOp.id, change: movedOp(selectedOp, step[0] * by, step[1] * by) }, `nudge/${selectedOp.id}`);
        return;
      }
      if (TOOL_KEYS[key]) pickTool(TOOL_KEYS[key]);
    };
  });
  useEffect(() => {
    const onKeyDown = (event) => keyRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // A prompt from the home page starts the AI once the blank page is ready.
  const promptedRef = useRef(false);
  const sendRef = useRef(ai.send);
  useEffect(() => { sendRef.current = ai.send; }, [ai.send]);
  useEffect(() => {
    if (status.kind !== 'ready' || !start?.prompt || promptedRef.current) return;
    promptedRef.current = true;
    sendRef.current(start.prompt);
  }, [status.kind, start]);

  if (askingPassword) return <PasswordPrompt key={askingPassword.message} asking={askingPassword} />;
  if (status.kind === 'error') {
    return (
      <div className="doc-state" role="alert"><FileWarning size={30} aria-hidden="true" /><h2>This document can’t be opened</h2><p>{status.message}</p></div>
    );
  }
  if (!doc) return <div className="doc-state" role="status"><Loader2 size={24} className="animate-spin" aria-hidden="true" /><p>Opening the document…</p></div>;

  const showProposal = (proposal) => {
    setActiveProposal(proposal.id);
    const op = proposal.command.ops?.[0];
    if (proposal.pageId) goTo(proposal.pageId, op ? (op.y ?? op.rects?.[0]?.y ?? 0) * zoom : null);
    if (!wide()) setPanelOpen(false);
  };
  const showItem = panel === 'item' && (selectedOp || selectedParagraph);

  return (
    <div className="doc-workspace" data-pages-open={pagesOpen} data-panel-open={panelOpen}>
      <DocumentToolbar
        name={name} onRename={onRename}
        tool={tool} onTool={pickTool} options={toolOptions} onOptions={(next) => setToolOptions((now) => ({ ...now, ...next }))}
        zoom={zoom} onZoom={zoomTo} onFit={() => setFit(true)}
        canUndo={session.canUndo} canRedo={session.canRedo} onUndo={session.undo} onRedo={session.redo}
        onFind={() => { setFind((now) => now || { query: '', matches: [], index: 0 }); requestAnimationFrame(() => findInputRef.current?.focus()); }}
        onExport={() => setDialog('export')}
        pagesOpen={pagesOpen} panelOpen={panelOpen}
        onTogglePages={() => { setPagesOpen((v) => !v); if (!wide()) setPanelOpen(false); }}
        onTogglePanel={() => { setPanelOpen((v) => !v); if (!wide()) setPagesOpen(false); }}
        pageNumber={pages.indexOf(currentPage) + 1} pageCount={pages.length}
      />
      <div className="doc-body">
        {pagesOpen && (
          <PageThumbnails
            doc={doc} engine={engine} images={images} currentPageId={currentId}
            picked={pages.some((page) => picked.has(page.id)) ? picked : new Set([currentId])}
            onPick={setPicked} onGo={(pageId) => goTo(pageId)} onApply={apply} onMerge={merge} busy={Boolean(busy)}
            onBlank={(at) => apply({ kind: 'insertPages', at, pages: [blankPage(currentPage ? [currentPage.width, currentPage.height] : undefined)] })}
            onExtract={extract} onClose={() => setPagesOpen(false)}
          />
        )}
        <div className="doc-main">
          {find && (
            <div className="doc-find" role="search">
              <input ref={findInputRef} type="text" value={find.query} placeholder="Find in document" aria-label="Find in document" autoFocus onChange={(e) => runFind(e.target.value).catch(onError)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { e.stopPropagation(); setFind(null); } }} />
              <span aria-live="polite">{find.query.trim() ? `${find.matches.length ? find.index + 1 : 0} of ${find.matches.length}` : ''}</span>
              <button type="button" className="doc-icon-btn" aria-label="Previous" onClick={() => stepFind(-1)}><ChevronUp size={16} /></button>
              <button type="button" className="doc-icon-btn" aria-label="Next" onClick={() => stepFind(1)}><ChevronDown size={16} /></button>
              <button type="button" className="doc-icon-btn" aria-label="Close" onClick={() => setFind(null)}><X size={16} /></button>
            </div>
          )}
          {(notice || busy) && (
            <div className="doc-notice" role="status">{busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}<span>{busy || notice}</span>{!busy && <button type="button" className="doc-icon-btn" aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button>}</div>
          )}
          <div ref={scrollRef} className="doc-scroll chat-scrollbar" onScroll={onScroll}>
            <div className="doc-pages">
              {pages.map((page, i) => (
                <PageView
                  key={page.id} page={page} number={i + 1} zoom={zoom} doc={doc} engine={engine} readPage={readPage} images={images}
                  tool={tool} toolOptions={toolOptions} selection={selection} editing={editing}
                  found={foundOn.get(page.id) || NO_LIST}
                  proposals={doc.proposals.length ? doc.proposals.filter((p) => p.pageId === page.id) : NO_LIST} activeProposal={activeProposal}
                  onSelect={select} onEdit={edit} onCreate={create} onToolDone={() => setTool('select')}
                  onApply={(commands, merging) => { if (merging === 'delete-selection') deleteSelection(); else apply(commands, merging); }}
                  onOpenDetails={() => { setPanel('item'); setPanelOpen(true); setPagesOpen(false); }}
                  onError={onError} registerPage={registerPage}
                />
              ))}
            </div>
          </div>
        </div>
        {panelOpen && (
          <aside className="doc-panel" aria-label="Assistant and options">
            <header className="doc-panel-head">
              <div className="doc-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={!showItem} onClick={() => setPanel('ai')}><Sparkles size={14} aria-hidden="true" /> AI{doc.proposals.length > 0 && <b>{doc.proposals.length}</b>}</button>
                <button type="button" role="tab" aria-selected={Boolean(showItem)} disabled={!selectedOp && !selectedParagraph} onClick={() => setPanel('item')}><SlidersHorizontal size={14} aria-hidden="true" /> Selected</button>
              </div>
              <button type="button" className="doc-icon-btn doc-only-narrow" aria-label="Close" onClick={() => setPanelOpen(false)}><X size={18} /></button>
            </header>
            {showItem ? (
              <div className="doc-panel-scroll chat-scrollbar">
                <PropertiesPanel
                  key={selection.id} op={selectedOp} paragraph={selectedOp ? null : selectedParagraph}
                  onChange={changeOp} onRestyle={restyle} onDelete={deleteSelection} onDuplicate={duplicateOp} onMark={markParagraph}
                  onRevert={() => { apply({ kind: 'remove', ids: [selectedOp.id] }); select(null); }}
                  onOrder={(to) => apply({ kind: 'order', id: selectedOp.id, to })}
                  onCopyText={(text) => { navigator.clipboard?.writeText(text).then(() => say('Copied.')).catch(() => say('The text could not be copied.')); }}
                />
              </div>
            ) : (
              <AiPanel
                chat={doc.chat} proposals={doc.proposals} draft={aiDraft} onDraft={setAiDraft}
                onSend={(text) => { setAiDraft(''); ai.send(text); }} onStop={ai.stop} running={ai.running} status={ai.status} empty={ai.isEmpty}
                activeProposal={activeProposal} onShowProposal={showProposal} pageNumberOf={pageNumberOf}
                onAccept={(list) => { const skipped = ai.accept(list); if (skipped) say(`${skipped} change(s) no longer fit the document and were left out.`); }}
                onReject={(list) => patch((now) => ({ proposals: now.proposals.filter((p) => !list.some((gone) => gone.id === p.id)) }))}
              />
            )}
          </aside>
        )}
      </div>
      <input ref={imageInputRef} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) addImageFile(file); }} />
      {dialog === 'export' && <ExportDialog onExport={exportAs} onClose={() => setDialog(null)} hasRedactions={doc.ops.some((op) => op.type === 'redact')} openProposals={doc.proposals.length} />}
      {dialog === 'styler' && (
        <StylerDialog
          session={session} measure={measureText} images={images} name={name} onClose={closeDialog}
          onApplied={(style) => { setDialog(null); setPicked(new Set()); say(`${style} is applied. Undo (Ctrl+Z) brings the old look back.`); scrollRef.current?.scrollTo({ top: 0 }); }}
        />
      )}
      {dialog === 'sign' && (
        <SignatureDialog
          onClose={() => setDialog(null)}
          onPickImage={() => imageInputRef.current.click()}
          onDone={async ({ blob, width, height }) => {
            setDialog(null);
            const scale = Math.min(1, 180 / width);
            try { await placePicture({ bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png', width: width * scale, height: height * scale }); } catch (err) { onError(err); }
          }}
        />
      )}
    </div>
  );
}

function PasswordPrompt({ asking }) {
  const [password, setPassword] = useState('');
  return (
    <Modal cardProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Password needed' }}>
      <form className="doc-dialog" onSubmit={(e) => { e.preventDefault(); if (password) asking.resolve(password); }}>
        <header><h2><Lock size={16} aria-hidden="true" /> Password needed</h2></header>
        <p>{asking.name}: {asking.message}</p>
        <div className="doc-passwords"><input type="password" autoComplete="off" autoFocus aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <p className="doc-note">The password is not saved. You will be asked again when you reopen this project.</p>
        <footer>
          <button type="button" className="doc-small-btn" onClick={() => asking.resolve(null)}>Cancel</button>
          <button type="submit" className="doc-small-btn is-primary" disabled={!password}>Open</button>
        </footer>
      </form>
    </Modal>
  );
}
