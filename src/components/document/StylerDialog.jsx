import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, Palette, Sparkles, Square, TriangleAlert } from 'lucide-react';
import ErrorText from '../ErrorText';
import Modal, { ModalCloseButton } from '../Modal';
import PagePicture from './PagePicture';
import useStyler from './useStyler';
import { KEEP_REASONS } from '../../lib/document/stylerSource';

const LOOKS = ['Modern and minimal', 'Warm and classic', 'Bold and colorful', 'Formal, for a contract'];
const CARD = 'doc-styler-card bg-surface rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-scale-in';

// "2, 5–7"
const pageList = (numbers) => {
  const spans = [];
  for (const n of numbers) if (spans.at(-1)?.[1] === n - 1) spans.at(-1)[1] = n; else spans.push([n, n]);
  return spans.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(', ');
};

function KeptPages({ kept, total }) {
  if (!kept?.length) return null;
  const byReason = new Map();
  for (const { number, reason } of kept) byReason.set(reason, [...(byReason.get(reason) || []), number]);
  return (
    <details className="doc-styler-kept" open={kept.length === total}>
      <summary>{kept.length === total ? 'No page can be restyled' : `${kept.length} page${kept.length === 1 ? ' keeps its' : 's keep their'} original look`}</summary>
      <p>Laying these out again could lose something, so they stay as they are:</p>
      <ul>{[...byReason].map(([reason, numbers]) => <li key={reason}>Page{numbers.length === 1 ? '' : 's'} {pageList(numbers)}: {KEEP_REASONS[reason]}</li>)}</ul>
    </details>
  );
}

// All pages of `doc`, as wide as the window allows.
function Preview({ doc, engine, images, label }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    const read = () => setWidth(node.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const widest = Math.max(...doc.pages.map((page) => (page.rotation % 180 ? page.height : page.width)));
  // In steps, so resizing the window doesn't draw every page over and over.
  const scale = Math.max(0.2, Math.min(1.3, Math.floor(((width - 40) / widest) * 20) / 20));
  return (
    <div ref={ref} className="doc-styler-pages chat-scrollbar" role="region" aria-label={label} tabIndex={0}>
      {width > 0 && doc.pages.map((page, i) => (
        <figure key={page.id} aria-label={`Page ${i + 1}`}>
          <PagePicture page={page} doc={doc} engine={engine} images={images} scale={scale} sharpness={Math.min(2, window.devicePixelRatio || 1)} />
          <figcaption>{i + 1}</figcaption>
        </figure>
      ))}
    </div>
  );
}

// The AI's new designs for the whole document. Every page can be looked
// through in each of them; the document only changes with Apply.
export default function StylerDialog({ session, measure, images, name, onClose, onApplied }) {
  const { doc, engine } = session;
  const styler = useStyler({ session, measure });
  const { running, status, error, styles, kept } = styler;
  const [look, setLook] = useState('');
  const [pickedId, setPickedId] = useState(null);
  const [original, setOriginal] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const cardRef = useRef(null);
  const picked = styles.find((entry) => entry.id === pickedId) || styles[0] || null;
  const nothing = kept !== null && kept.length === doc.pages.length;

  useEffect(() => { cardRef.current?.querySelector('textarea, input')?.focus(); }, []);
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !applying) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applying, onClose]);

  const propose = () => { if (!running && !applying) { setApplyError(''); setOriginal(false); styler.propose(look.trim()); } };
  const run = async () => {
    setApplying(true);
    setApplyError('');
    try {
      await styler.applyStyle(picked, name);
      onApplied(picked.style.name);
    } catch (err) {
      setApplyError(err.message);
      setApplying(false);
    }
  };
  const problem = error || applyError;
  const alert = problem && <p role="alert" className="doc-ai-error"><TriangleAlert size={14} aria-hidden="true" /><span><ErrorText text={problem} /></span></p>;
  const working = running && <p className="doc-ai-status" role="status"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {status}</p>;
  const lookField = (rows) => (
    <textarea
      rows={rows} value={look} maxLength={600} aria-label="Describe a look" placeholder="Describe a look (optional)" disabled={running || applying}
      onChange={(e) => setLook(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); propose(); } }}
    />
  );
  const stop = <button type="button" className="doc-small-btn" onClick={styler.stop}><Square size={11} fill="currentColor" aria-hidden="true" /> Stop</button>;

  return (
    <Modal cardClass={`${CARD}${picked ? ' is-wide' : ''}`} cardProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Styler' }}>
      <div ref={cardRef} className={`doc-dialog doc-styler${picked ? ' has-styles' : ''}`}>
        <header>
          <h2><Palette size={16} aria-hidden="true" /> Styler</h2>
          <ModalCloseButton onClick={onClose} disabled={applying} />
        </header>
        {!picked ? (
          <>
            <p>The AI proposes three new designs for this document. You can look through every page in each of them before you choose. The words stay the same.</p>
            {!nothing && (
              <>
                {lookField(3)}
                <div className="doc-styler-looks">{LOOKS.map((idea) => <button key={idea} type="button" disabled={running} onClick={() => setLook(idea)}>{idea}</button>)}</div>
                <p className="doc-note">The document’s text is sent to your AI provider. Pages that can’t be restyled are not.</p>
              </>
            )}
            <KeptPages kept={kept} total={doc.pages.length} />
            {alert}
            {working}
            <footer>
              <button type="button" className="doc-small-btn" onClick={onClose}>{nothing ? 'Close' : 'Cancel'}</button>
              {running ? stop : !nothing && <button type="button" className="doc-small-btn is-primary" onClick={propose}><Sparkles size={14} aria-hidden="true" /> Propose styles</button>}
            </footer>
          </>
        ) : (
          <>
            <div className="doc-styler-body">
              <aside>
                <div className="doc-styler-list" role="radiogroup" aria-label="Styles">
                  {styles.map((entry) => (
                    <label key={entry.id} className={entry === picked ? 'is-picked' : ''}>
                      <input type="radio" name="doc-style" checked={entry === picked} disabled={applying} onChange={() => { setPickedId(entry.id); setOriginal(false); }} />
                      <PagePicture page={entry.pages[0]} doc={entry.preview} engine={engine} images={images} scale={84 / Math.max(entry.pages[0].width, entry.pages[0].height)} sharpness={3} />
                      <span className="doc-styler-name"><strong>{entry.style.name}</strong><small>{entry.style.description}</small></span>
                    </label>
                  ))}
                </div>
                {working}
                <div className="doc-styler-more">
                  {lookField(2)}
                  {running ? stop : <button type="button" className="doc-small-btn" disabled={applying} onClick={propose}><Sparkles size={14} aria-hidden="true" /> New ideas</button>}
                </div>
                <KeptPages kept={kept} total={doc.pages.length} />
              </aside>
              <section>
                <div className="doc-styler-compare">
                  <div className="doc-tabs" role="group" aria-label="Compare">
                    <button type="button" aria-pressed={original} onClick={() => setOriginal(true)}>Original</button>
                    <button type="button" aria-pressed={!original} onClick={() => setOriginal(false)}>{picked.style.name}</button>
                  </div>
                  <span className="doc-note">{(original ? doc : picked.preview).pages.length} page{(original ? doc : picked.preview).pages.length === 1 ? '' : 's'}</span>
                </div>
                <Preview key={original ? 'original' : picked.id} doc={original ? doc : picked.preview} engine={engine} images={images} label={original ? 'The document now' : `The document in ${picked.style.name}`} />
              </section>
            </div>
            {alert}
            <footer>
              {doc.proposals.length > 0 && <p className="doc-note">AI suggestions still waiting on restyled pages are dropped.</p>}
              <button type="button" className="doc-small-btn" disabled={applying} onClick={onClose}>Cancel</button>
              <button type="button" className="doc-small-btn is-primary" disabled={applying || running} onClick={run}>{applying ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Applying…</> : `Apply ${picked.style.name}`}</button>
            </footer>
          </>
        )}
      </div>
    </Modal>
  );
}
