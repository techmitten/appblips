import { useCallback, useEffect, useRef, useState } from 'react';
import { documentAiSettings } from '../../lib/document/aiSettings';
import { MAX_DOCUMENT_BYTES, newId } from '../../lib/document/model';
import { MAX_STYLED_PAGES, planSections, readPageForStyle, styledCommands } from '../../lib/document/stylerSource';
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

// All pages of the document as they would be: those that stay ({ page }) and
// the new ones ({ html, width, height }).
function pagesWith(doc, sections, { pages, counts }) {
  const out = [];
  const starts = new Map();
  let at = 0;
  sections.forEach((section, i) => { starts.set(section.pageIds[0], pages.slice(at, at + counts[i])); at += counts[i]; });
  const gone = new Set(sections.flatMap((section) => section.pageIds));
  for (const page of doc.pages) {
    if (starts.has(page.id)) out.push(...starts.get(page.id));
    if (!gone.has(page.id)) out.push({ page });
  }
  return out;
}

// The Styler behind its window (StylerDialog.jsx). A design is a stylesheet on
// HTML pages while the user compares; it becomes a PDF in `applyStyle`, and
// nothing reaches the document or the project's storage before that.
export default function useStyler({ session, measure }) {
  const { docRef, engine, readPage, apply, patch, storePdf } = session;
  const [state, setState] = useState({ running: false, status: '', error: '', styles: [], kept: null });
  const abortRef = useRef(null);
  const planRef = useRef(null); // { sections, kept, pictures, structure }, worked out once
  const shownRef = useRef([]); // every direction shown so far
  const urlsRef = useRef([]);
  const goneRef = useRef(false);
  const update = useCallback((change) => setState((now) => ({ ...now, ...(typeof change === 'function' ? change(now) : change) })), []);
  useEffect(() => {
    goneRef.current = false;
    return () => { goneRef.current = true; abortRef.current?.abort(); urlsRef.current.forEach((url) => URL.revokeObjectURL(url)); urlsRef.current = []; };
  }, []);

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
      const found = readPageForStyle(page, doc.ops, { read, extras, pictures: images, styled: doc.sources.some((source) => source.id === page.sourceId && source.styled) }, measure);
      for (const [k, picture] of (found.pictures || []).entries()) {
        const file = await pictureFile(images[picture.at]);
        const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mime }));
        urlsRef.current.push(url);
        pictures[`${i + 1}.p${k + 1}`] = { ...file, url };
      }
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
      const [{ describeDocument, proposeDirections, writeDesign }, { layOutDesign }] = await Promise.all([import('../../lib/document/stylerAi'), import('../../lib/document/stylerHtml')]);
      status('Reading the document…');
      planRef.current ??= await readDocument(signal);
      const plan = planRef.current;
      update({ kept: plan.kept });
      if (!plan.sections.length) return;
      const count = plan.sections.reduce((sum, section) => sum + section.pageIds.length, 0);
      if (count > MAX_STYLED_PAGES) throw new Error(`The Styler can redesign up to ${MAX_STYLED_PAGES} pages at once, and this document has ${count}. Save part of it as a new PDF and restyle that.`);
      plan.structure ??= await describeDocument({ sections: plan.sections, signal, userProvider, reasoningEffort, onStatus: status });
      status('Thinking up three designs…');
      const ai = { structure: plan.structure, signal, userProvider, reasoningEffort };
      const directions = await proposeDirections({ ...ai, look, avoid: shownRef.current });
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      shownRef.current = [...shownRef.current, ...directions.map((one) => `${one.name} (${one.description})`)].slice(-12);

      // Each design comes into the list as soon as it is ready.
      let done = 0;
      let made = 0;
      let failed = null;
      const progress = () => status(`Designing: ${done} of ${directions.length} ready…`);
      progress();
      await Promise.all(directions.map(async (direction, order) => {
        try {
          const laid = await writeDesign({ ...ai, direction, layOut: (css) => layOutDesign({ design: { ...direction, css }, structure: plan.structure, pictures: plan.pictures }) });
          if (signal.aborted) return;
          const entry = { id: newId('d'), order, name: direction.name, description: direction.description, css: laid.css, pages: laid.pages, counts: laid.counts, all: pagesWith(docRef.current, plan.sections, laid) };
          const first = made === 0;
          made += 1;
          update((now) => ({ styles: [...(first ? [] : now.styles), entry].sort((a, b) => a.order - b.order) }));
        } catch (err) {
          if (err?.name === 'AbortError' || signal.aborted) return;
          logError('Could not make a design', err);
          failed = err;
        } finally {
          done += 1;
          progress();
        }
      }));
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      if (!made) throw failed || new Error('No design could be made. Try again.');
    } catch (err) {
      if (err?.name !== 'AbortError' && !signal.aborted) update({ error: err?.message || 'Something went wrong. Please try again.' });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      update({ running: false, status: '' });
    }
  }, [docRef, readDocument, update]);

  // Turns a design into a PDF and puts its pages in the document as one undo
  // step. `onProgress(done, total)`. -> false when the window was closed.
  const applyStyle = useCallback(async (entry, name, onProgress) => {
    const { sections, pictures } = planRef.current;
    const { readPage: readDesign } = await import('../../lib/document/stylerHtml');
    const pages = [];
    for (const page of entry.pages) {
      onProgress?.(pages.length + 1, entry.pages.length);
      pages.push(await readDesign(page, entry.css));
      if (goneRef.current) return false;
    }
    const files = Object.fromEntries(Object.entries(pictures).map(([id, { bytes, mime }]) => [id, { bytes, mime }]));
    const bytes = await engine().composeDesign({ pages, pictures: files });
    const used = docRef.current.sources.reduce((sum, source) => sum + source.size, 0);
    if (used + bytes.length > MAX_DOCUMENT_BYTES) throw new Error(`A document project can hold up to ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB of PDFs, and this redesign would go over it.`);
    if (goneRef.current) return false;
    const stored = await storePdf(bytes, name, { styled: true });
    apply(styledCommands(sections, entry.counts, stored.pages, stored.source));
    const gone = new Set(sections.flatMap((section) => section.pageIds));
    patch((now) => ({ proposals: now.proposals.filter((p) => !gone.has(p.pageId)) }));
    return true;
  }, [apply, docRef, engine, patch, storePdf]);

  return { ...state, propose, applyStyle, stop: useCallback(() => abortRef.current?.abort(), []) };
}
