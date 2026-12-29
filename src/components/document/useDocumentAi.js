import { useCallback, useEffect, useRef, useState } from 'react';
import { applyCommand } from '../../lib/document/model';
import { missingLetters } from '../../lib/document/fonts';
import { pageText } from '../../lib/document/opLayout';
import { startUserMessage } from '../../lib/messageId';
import { documentAiSettings } from '../../lib/document/aiSettings';
import { STUDIO_MODES } from '../../lib/constants';

const isBlank = (doc) => !doc.sources.length && !doc.ops.length;

// The chat with the document's AI (lib/document/documentAi.js). What it
// suggests is kept in `doc.proposals` until the user accepts or rejects it.
export default function useDocumentAi({ session, name, onRename, measure }) {
  const { doc, docRef, apply, patch, readPage, writePages } = session;
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const say = useCallback((role, text, ideas = []) => patch((now) => ({ chat: [...now.chat, { role, text, ...(ideas.length ? { ideas } : {}) }].slice(-200) })), [patch]);

  const send = useCallback(async (text) => {
    if (abortRef.current || !docRef.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    abortRef.current = controller;
    const before = docRef.current.chat;
    say('user', text);
    setRunning(true);
    setStatus('Checking your request…');
    startUserMessage();
    try {
      // The same checks as every build (App.jsx handleGenerate): what the user
      // typed goes to the content check and is judged against the policy
      // before anything else is sent.
      const [{ checkContent }, { checkRequestPolicy }, { runDocumentAi }] = await Promise.all([import('../../lib/moderation'), import('../../lib/llm'), import('../../lib/document/documentAi')]);
      const check = await checkContent({ text, signal });
      if (!check.allowed) throw new Error(check.message);
      const chatHistory = before.filter((m) => m.role !== 'error').map((m) => ({ role: m.role, content: m.text }));
      const { userProvider, reasoningEffort } = await documentAiSettings();
      const policy = await checkRequestPolicy({ prompt: text, chatHistory, signal, studioMode: 'document', userProvider });
      if (!policy.allowed) throw new Error(policy.reason);
      let ideas = [];
      const reply = await runDocumentAi({
        prompt: text,
        chat: before,
        signal,
        userProvider,
        reasoningEffort,
        onStatus: (next) => { if (!signal.aborted) setStatus(next); },
        host: {
          doc: () => docRef.current,
          content: async (page, ops) => pageText(page, ops, (await readPage(page)).paragraphs, measure),
          fields: async (page) => (await readPage(page)).fields,
          measure,
          missing: missingLetters,
          writePages,
          isEmpty: () => isBlank(docRef.current),
        },
        propose: (proposal) => { if (!signal.aborted) patch((now) => ({ proposals: now.proposals.some((p) => p.id === proposal.id) ? now.proposals.map((p) => (p.id === proposal.id ? proposal : p)) : [...now.proposals, proposal] })); },
        offer: (list) => { ideas = list; },
        fill: (written, title) => {
          if (signal.aborted) return;
          const blank = docRef.current.pages.map((page) => page.id);
          apply([{ kind: 'insertPages', ...written, at: 0 }, { kind: 'deletePages', pageIds: blank }]);
          if (title && name.startsWith(STUDIO_MODES.document.untitledName)) onRename(title);
        },
      });
      if (!signal.aborted) say('assistant', reply, ideas);
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) { if (docRef.current) say('assistant', 'Stopped.'); } else say('error', err?.message || 'Something went wrong. Please try again.');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
      setStatus('');
    }
  }, [apply, docRef, measure, name, onRename, patch, readPage, say, writePages]);

  // Accepts proposals as one undo step. -> how many no longer apply.
  const accept = useCallback((list) => {
    let now = docRef.current;
    const commands = [];
    for (const { command } of list) {
      const next = applyCommand(now, command);
      if (next !== now) commands.push(command);
      now = next;
    }
    if (commands.length) apply(commands);
    patch((current) => ({ proposals: current.proposals.filter((p) => !list.some((done) => done.id === p.id)) }));
    return list.length - commands.length;
  }, [apply, docRef, patch]);

  return { send, stop: useCallback(() => abortRef.current?.abort(), []), running, status, accept, isEmpty: !doc || isBlank(doc) };
}
