import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, Sparkles, Square, TriangleAlert, X } from 'lucide-react';
import ErrorText from '../ErrorText';
import Markdown from '../Markdown';

const IDEAS = ['Summarize this document', 'Fix spelling and grammar mistakes', 'Redact all phone numbers and email addresses', 'Highlight every deadline'];

// The chat with the document's AI, and the changes it suggests. Nothing in
// that list is in the document until it is accepted.
export default function AiPanel({ chat, proposals, draft, onDraft, onSend, onStop, running, status, empty, activeProposal, onShowProposal, onAccept, onReject, pageNumberOf }) {
  const listRef = useRef(null);
  const [text, setText] = [draft, onDraft];
  const [noteOpen, setNoteOpen] = useState(true);
  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [chat.length, running, proposals.length]);
  const send = () => { if (text.trim() && !running) onSend(text.trim()); };

  return (
    <div className="doc-ai">
      <div ref={listRef} className="doc-ai-list chat-scrollbar" aria-live="polite">
        {!chat.length && !running && (
          <div className="doc-ai-empty">
            <Sparkles size={20} aria-hidden="true" />
            <p>{empty ? 'Describe a document and the AI writes it here.' : 'Ask about this PDF or for changes to it. You approve every change before it is made.'}</p>
            {!empty && IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setText(idea)}>{idea}</button>)}
          </div>
        )}
        {chat.map((message, i) => (message.role === 'error'
          ? <div key={i} role="alert" className="doc-ai-error"><TriangleAlert size={14} aria-hidden="true" /><span><ErrorText text={message.text} /></span></div>
          : <div key={i} className={`doc-ai-message is-${message.role}`}>{message.role === 'user' ? message.text : <Markdown text={message.text} />}</div>
        ))}
        {running && <p className="doc-ai-status"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {status || 'Thinking…'}</p>}
        {proposals.length > 0 && (
          <section className="doc-proposals" aria-label="Suggested changes">
            <header>
              <h3>{proposals.length} suggested change{proposals.length === 1 ? '' : 's'}</h3>
              <button type="button" className="doc-small-btn" disabled={running} onClick={() => onReject(proposals)}>Reject all</button>
              <button type="button" className="doc-small-btn is-primary" disabled={running} onClick={() => onAccept(proposals)}>Accept all</button>
            </header>
            <ul>
              {proposals.map((proposal) => (
                <li key={proposal.id} className={proposal.id === activeProposal ? 'is-active' : ''}>
                  <button type="button" className="doc-proposal-text" onClick={() => onShowProposal(proposal)}>
                    <strong>{proposal.label}{pageNumberOf(proposal.pageId) ? <span> · page {pageNumberOf(proposal.pageId)}</span> : null}</strong>
                    <span>{proposal.detail}</span>
                  </button>
                  <button type="button" className="doc-icon-btn" aria-label={`Reject: ${proposal.label}`} title="Reject" disabled={running} onClick={() => onReject([proposal])}><X size={15} /></button>
                  <button type="button" className="doc-icon-btn is-accept" aria-label={`Accept: ${proposal.label}`} title="Accept" disabled={running} onClick={() => onAccept([proposal])}><Check size={15} /></button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <form className="doc-ai-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea
          id="doc-ai-prompt"
          rows={2}
          value={text}
          aria-label="Message the AI"
          placeholder={empty ? 'Write a one-page project proposal…' : 'Ask or request a change…'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        />
        {running
          ? <button type="button" className="doc-send" aria-label="Stop" title="Stop" onClick={onStop}><Square size={13} fill="currentColor" aria-hidden="true" /></button>
          : <button type="submit" className="doc-send" aria-label="Send" title="Send" disabled={!text.trim()}><ArrowUp size={16} aria-hidden="true" /></button>}
      </form>
      {noteOpen && !empty && (
        <p className="doc-ai-note">The pages the AI reads are sent to your AI provider. Everything else stays on this device. <button type="button" aria-label="Hide this note" onClick={() => setNoteOpen(false)}><X size={12} /></button></p>
      )}
    </div>
  );
}
