import { useCallback, useEffect, useRef, useState } from 'react';
import { documentAiSettings } from '../../lib/document/aiSettings';
import { MAX_DOCUMENT_BYTES, newId, pagesOfSource } from '../../lib/document/model';
import { MAX_STYLED_PAGES, planSections, previewOf, readPageForStyle, styledCommands } from '../../lib/document/stylerSource';
import { logError } from '../../lib/errorLog';
import { startUserMessage } from '../../lib/messageId';

const PHOTO_PIXELS = 250_000;

// A picture of the document as a file the layout can place.
async function pictureFile({ width, height, data }) {
  const { canvasBlob } = await import('../../lib/document/exportFiles');
  let clear = false;
  for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 255;
  const mime = !clear && width * height > PHOTO_PIXELS ? 'image/jpeg' : 'image/png';
  return { mime, bytes: new Uint8Array(await (await canvasBlob({ width, height, data }, mime, 0.92)).arrayBuffer()) };
}

// The Styler behind its window (StylerDialog.jsx). Designs are real PDFs,
// opened in the engine under a name of their own; nothing reaches the document
// or the project's storage before `applyStyle`.
export default function useStyler({ session, measure }) {
  const { docRef, engine, readPage, apply, patch, storePdf } = session;
  const [state, setState] = useState({ running: false, status: '', error: '', styles: [], kept: null });
  const abortRef = useRef(null);
  const openedRef = useRef(new Set()); // temporary PDFs in the engine
  const planRef = useRef(null); // { sections, kept, pictures, structure }, worked out once
  const shownRef = useRef([]); // names of every style shown so far
  const update = useCallback((change) => setState((now) => ({ ...now, ...(typeof change === 'function' ? change(now) : change) })), []);

  const closeStyles = useCallback(() => {
    const pdf = engine();
    for (const id of openedRef.current) pdf?.close(id).catch(() => {});
    openedRef.current.clear();
  }, [engine]);
  useEffect(() => () => { abortRef.current?.abort(); closeStyles(); }, [closeStyles]);

  // What can be laid out again, and the pictures on those pages.
  const readDocument = useCallback(async (signal) => {
    const doc = docRef.current;
    const pictures = {};
    const pages = [];
    for (const [i, page] of doc.pages.entries()) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const read = await readPage(page);
      const extras = page.sourceId ? await engine().inspect(page.sourceId, page.index) : null;
      const images = page.sourceId ? await engine().images(page.sourceId, page.index) : [];
      const found = readPageForStyle(page, doc.ops, { read, extras, pictures: images }, measure);
      for (const [k, picture] of (found.pictures || []).entries()) pictures[`${i + 1}.p${k + 1}`] = await pictureFile(images[picture.at]);
      pages.push({ page, ...found });
    }
    return { ...planSections(pages), pictures };
  }, [docRef, engine, measure, readPage]);

  const propose = useCallback(async (look) => {
    if (abortRef.current || !docRef.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    abortRef.current = controller;
    const status = (text) => { if (!signal.aborted) update({ status: text }); };
    update({ running: true, status: look ? 'Checking your request…' : 'Reading the document…', error: '' });
    startUserMessage();
    try {
      const { userProvider, reasoningEffort } = await documentAiSettings();
      // The same checks as a message to the AI panel, for what the user typed.
      if (look) {
        const [{ checkContent }, { checkRequestPolicy }] = await Promise.all([import('../../lib/moderation'), import('../../lib/llm')]);
        const check = await checkContent({ text: look, signal });
        if (!check.allowed) throw new Error(check.message);
        const policy = await checkRequestPolicy({ prompt: `Give my document a new visual design, without changing its words. The look I want: ${look}`, signal, studioMode: 'document', userProvider });
        if (!policy.allowed) throw new Error(policy.reason);
      }
      const { describeDocument, proposeStyles } = await import('../../lib/document/stylerAi');
      status('Reading the document…');
      planRef.current ??= await readDocument(signal);
      const plan = planRef.current;
      update({ kept: plan.kept });
      if (!plan.sections.length) return;
      const count = plan.sections.reduce((sum, section) => sum + section.pageIds.length, 0);
      if (count > MAX_STYLED_PAGES) throw new Error(`The Styler can redesign up to ${MAX_STYLED_PAGES} pages at once, and this document has ${count}. Save part of it as a new PDF and restyle that.`);
      plan.structure ??= await describeDocument({ sections: plan.sections, signal, userProvider, reasoningEffort, onStatus: status });
      status('Designing three styles…');
      const styles = await proposeStyles({ structure: plan.structure, look, avoid: shownRef.current, signal, userProvider, reasoningEffort });
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

      closeStyles();
      update({ styles: [] });
      // Pages that stay as they are, before each section, for the page numbers.
      let rebuilt = 0;
      const sections = plan.structure.sections.map((section) => {
        const before = section.first - 1 - rebuilt;
        rebuilt += section.pageIds.length;
        return { ...section, before };
      });
      let failed = null;
      let made = 0;
      for (const [i, style] of styles.entries()) {
        status(`Laying out style ${i + 1} of ${styles.length}: ${style.name}…`);
        try {
          const { bytes, counts } = await engine().composeStyled({ style, sections, running: plan.structure.running, numbered: plan.structure.numbered, pictures: plan.pictures });
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const id = newId('s');
          openedRef.current.add(id);
          const { pages: infos } = await engine().open(id, bytes);
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const pages = pagesOfSource(id, infos);
          const commands = styledCommands(plan.sections, counts, pages, { id, name: 'Preview.pdf', size: bytes.length, parts: [] });
          const entry = { id, style, bytes, counts, pages, preview: previewOf(docRef.current, commands) };
          made += 1;
          shownRef.current = [...shownRef.current, style.name].slice(-12);
          update((now) => ({ styles: [...now.styles, entry] }));
        } catch (err) {
          if (err?.name === 'AbortError' || err?.code === 'closed') throw err;
          logError('Could not lay out a style', err);
          failed = err;
        }
      }
      if (!made) throw failed || new Error('No style could be laid out. Try again.');
    } catch (err) {
      if (err?.name !== 'AbortError' && !signal.aborted) update({ error: err?.message || 'Something went wrong. Please try again.' });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      update({ running: false, status: '' });
    }
  }, [closeStyles, docRef, engine, readDocument, update]);

  // Puts a style's pages in the document as one undo step.
  const applyStyle = useCallback(async (entry, name) => {
    const doc = docRef.current;
    const used = doc.sources.reduce((sum, source) => sum + source.size, 0);
    if (used + entry.bytes.length > MAX_DOCUMENT_BYTES) throw new Error(`A document project can hold up to ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB of PDFs, and this redesign would go over it.`);
    const { source, pages } = await storePdf(entry.bytes, name);
    const { sections } = planRef.current;
    apply(styledCommands(sections, entry.counts, pages, source));
    const gone = new Set(sections.flatMap((section) => section.pageIds));
    patch((now) => ({ proposals: now.proposals.filter((p) => !gone.has(p.pageId)) }));
  }, [apply, docRef, patch, storePdf]);

  return { ...state, propose, applyStyle, stop: useCallback(() => abortRef.current?.abort(), []) };
}
