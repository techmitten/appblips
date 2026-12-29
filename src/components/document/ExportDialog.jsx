import { useEffect, useRef, useState } from 'react';
import { FileText, FileType2, Image as ImageIcon, Loader2 } from 'lucide-react';
import Modal, { ModalCloseButton } from '../Modal';

const FORMATS = [
  { key: 'pdf', label: 'PDF', detail: 'The finished document', Icon: FileText },
  { key: 'docx', label: 'Word', detail: 'Editable text. Complex layouts will differ.', Icon: FileType2 },
  { key: 'png', label: 'PNG', detail: 'A picture of each page', Icon: ImageIcon },
  { key: 'jpeg', label: 'JPEG', detail: 'Smaller pictures', Icon: ImageIcon },
];

// `onExport({ format, password, dpi }, onProgress)` resolves to a note for the
// user, or '' when there is nothing to add.
export default function ExportDialog({ onExport, onClose, hasRedactions, openProposals, busyLabel = 'Exporting…' }) {
  const [format, setFormat] = useState('pdf');
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [dpi, setDpi] = useState(150);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null); // { kind: 'error' | 'note', text }
  const busy = progress !== null;
  const cardRef = useRef(null);
  useEffect(() => { cardRef.current?.querySelector('input')?.focus(); }, []);
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const wantsPassword = format === 'pdf' && protect;
  const mismatch = wantsPassword && again !== '' && password !== again;
  const ready = !busy && (!wantsPassword || (password && password === again));
  const run = async (event) => {
    event.preventDefault();
    if (!ready) return;
    setMessage(null);
    setProgress([0, 0]);
    try {
      const note = await onExport({ format, dpi, password: wantsPassword ? password : '' }, (done, total) => setProgress([done, total]));
      if (note) setMessage({ kind: 'note', text: note });
      else { onClose(); return; }
    } catch (err) {
      setMessage({ kind: 'error', text: err.message });
    }
    setProgress(null);
  };

  return (
    <Modal cardProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Export' }}>
      <form ref={cardRef} className="doc-dialog" onSubmit={run}>
        <header><h2>Export</h2><ModalCloseButton onClick={onClose} disabled={busy} /></header>
        <div className="doc-formats" role="radiogroup" aria-label="Format">
          {FORMATS.map(({ key, label, detail, Icon }) => (
            <label key={key} className={format === key ? 'is-picked' : ''}>
              <input type="radio" name="doc-format" value={key} checked={format === key} disabled={busy} onChange={() => { setFormat(key); setMessage(null); }} />
              <Icon size={18} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span>
            </label>
          ))}
        </div>
        {format === 'pdf' && (
          <>
            <label className="doc-check"><input type="checkbox" checked={protect} disabled={busy} onChange={(e) => setProtect(e.target.checked)} /> Protect with a password</label>
            {protect && (
              <div className="doc-passwords">
                <input type="password" autoComplete="new-password" placeholder="Password" aria-label="Password" value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
                <input type="password" autoComplete="new-password" placeholder="Password again" aria-label="Password again" value={again} disabled={busy} aria-invalid={mismatch} onChange={(e) => setAgain(e.target.value)} />
                <p className="doc-note">{mismatch ? 'The passwords are not the same.' : 'AppBlips can’t recover this password, so keep it somewhere safe.'}</p>
              </div>
            )}
          </>
        )}
        {(format === 'png' || format === 'jpeg') && (
          <label className="doc-prop"><span>Quality</span>
            <select value={dpi} disabled={busy} onChange={(e) => setDpi(Number(e.target.value))}><option value={96}>Screen (96 dpi)</option><option value={150}>Good (150 dpi)</option><option value={300}>Print (300 dpi)</option></select>
          </label>
        )}
        {hasRedactions && <p className="doc-note">Redacted content is removed for good from the exported file. This project keeps the original.</p>}
        {openProposals > 0 && <p className="doc-note">{openProposals} suggested change{openProposals === 1 ? ' is' : 's are'} still waiting for you and won’t be in the export.</p>}
        {message && <p role="alert" className={message.kind === 'error' ? 'doc-ai-error' : 'doc-note'}>{message.text}</p>}
        <footer>
          <button type="button" className="doc-small-btn" disabled={busy} onClick={onClose}>{message?.kind === 'note' ? 'Close' : 'Cancel'}</button>
          <button type="submit" className="doc-small-btn is-primary" disabled={!ready}>{busy ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> {progress[1] ? `Page ${progress[0]} of ${progress[1]}` : busyLabel}</> : 'Export'}</button>
        </footer>
      </form>
    </Modal>
  );
}
