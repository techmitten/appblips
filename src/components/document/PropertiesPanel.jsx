import { useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, BringToFront, Copy, EyeOff, Highlighter, Italic, SendToBack, Trash2, Undo2 } from 'lucide-react';
import { FONTS } from '../../lib/document/textLayout';
import { safeUrl } from '../../lib/document/model';

const TITLES = { text: 'Text', erase: 'Removed text', image: 'Picture', shape: 'Shape', highlight: 'Highlight', ink: 'Drawing', link: 'Link', redact: 'Redaction', field: 'Form field' };

function NumberInput({ label, value, min, max, step = 1, onChange }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    const next = Number(draft);
    if (draft !== null && draft.trim() && Number.isFinite(next)) onChange(Math.max(min, Math.min(max, next)));
    setDraft(null);
  };
  return (
    <label className="doc-prop"><span>{label}</span>
      <input type="number" min={min} max={max} step={step} value={draft ?? Math.round(value * 10) / 10} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
    </label>
  );
}

const ColorInput = ({ label, value, onChange }) => (
  <label className="doc-prop"><span>{label}</span><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /></label>
);

function LinkInput({ value, onChange }) {
  const [draft, setDraft] = useState(value);
  const bad = Boolean(draft.trim()) && !safeUrl(draft);
  return (
    <label className="doc-prop doc-prop-wide"><span>Address</span>
      <input type="url" value={draft} placeholder="https://example.com" autoFocus onFocus={(e) => e.target.select()} aria-invalid={bad} onChange={(e) => { setDraft(e.target.value); if (safeUrl(e.target.value)) onChange(safeUrl(e.target.value)); }} />
      {bad && <small role="alert">Enter a web, email or phone address.</small>}
    </label>
  );
}

function TextStyle({ style, onChange }) {
  return (
    <>
      <label className="doc-prop"><span>Font</span>
        <select value={style.face ? 'own' : style.font} onChange={(e) => onChange({ font: e.target.value })}>{style.face && <option value="own" disabled>From this PDF</option>}{Object.entries(FONTS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}</select>
      </label>
      <NumberInput label="Size" value={style.size} min={1} max={500} step={0.5} onChange={(size) => onChange({ size })} />
      <ColorInput label="Color" value={style.color} onChange={(color) => onChange({ color })} />
      <div className="doc-prop-keys" role="group" aria-label="Style">
        <button type="button" className="doc-icon-btn" aria-label="Bold" aria-pressed={style.bold} onClick={() => onChange({ bold: !style.bold })}><Bold size={15} /></button>
        <button type="button" className="doc-icon-btn" aria-label="Italic" aria-pressed={style.italic} onClick={() => onChange({ italic: !style.italic })}><Italic size={15} /></button>
        <span className="doc-tool-sep" />
        {[['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]].map(([align, Icon]) => (
          <button key={align} type="button" className="doc-icon-btn" aria-label={`Align ${align}`} aria-pressed={style.align === align} onClick={() => onChange({ align })}><Icon size={15} /></button>
        ))}
      </div>
    </>
  );
}

// Options of the selected item: `op` for something added or changed,
// `paragraph` for original text (changing its look retypes it).
export default function PropertiesPanel({ op, paragraph, onChange, onRestyle, onDelete, onRevert, onDuplicate, onOrder, onMark, onCopyText }) {
  if (paragraph) {
    return (
      <div className="doc-props">
        <h3>Text on the page</h3>
        <blockquote>{paragraph.text}</blockquote>
        {paragraph.editable ? (
          <>
            <TextStyle style={{ ...paragraph.style, size: paragraph.size, align: paragraph.align }} onChange={onRestyle} />
            <p className="doc-note">Double-click the text to edit it. It keeps the PDF’s own font; letters the PDF doesn’t contain are written in the closest matching one.</p>
          </>
        ) : <p className="doc-note">{paragraph.hidden ? 'This is the hidden text layer of a scan.' : 'This text is turned.'} It can be marked, redacted or deleted, but not retyped.</p>}
        <div className="doc-prop-actions">
          <button type="button" className="doc-small-btn" onClick={() => onMark('highlight')}><Highlighter size={14} aria-hidden="true" /> Highlight</button>
          <button type="button" className="doc-small-btn" onClick={() => onMark('redact')}><EyeOff size={14} aria-hidden="true" /> Redact</button>
          <button type="button" className="doc-small-btn" onClick={() => onCopyText(paragraph.text)}><Copy size={14} aria-hidden="true" /> Copy text</button>
          <button type="button" className="doc-small-btn is-danger" onClick={onDelete}><Trash2 size={14} aria-hidden="true" /> Delete</button>
        </div>
      </div>
    );
  }
  const set = (change) => onChange(change);
  return (
    <div className="doc-props">
      <h3>{TITLES[op.type]}</h3>
      {op.type === 'text' && <TextStyle style={op} onChange={set} />}
      {op.type === 'text' && <NumberInput label="Line height" value={op.lineHeight} min={0.7} max={4} step={0.1} onChange={(lineHeight) => set({ lineHeight })} />}
      {op.type === 'shape' && (
        <>
          <ColorInput label="Line" value={op.stroke || '#111827'} onChange={(stroke) => set({ stroke })} />
          <NumberInput label="Line width" value={op.strokeWidth} min={0} max={100} step={0.5} onChange={(strokeWidth) => set({ strokeWidth, stroke: strokeWidth ? op.stroke || '#111827' : op.stroke })} />
          {(op.shape === 'rect' || op.shape === 'ellipse') && (
            <>
              <label className="doc-prop"><span>Filled</span><input type="checkbox" checked={Boolean(op.fill)} onChange={(e) => set({ fill: e.target.checked ? '#ffffff' : null })} /></label>
              {op.fill && <ColorInput label="Fill" value={op.fill} onChange={(fill) => set({ fill })} />}
            </>
          )}
        </>
      )}
      {(op.type === 'shape' || op.type === 'image') && (
        <label className="doc-prop"><span>Opacity</span><input type="range" min="0.05" max="1" step="0.05" value={op.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} /></label>
      )}
      {(op.type === 'highlight' || op.type === 'ink') && <ColorInput label="Color" value={op.color} onChange={(color) => set({ color })} />}
      {op.type === 'ink' && <NumberInput label="Width" value={op.width} min={0.5} max={100} step={0.5} onChange={(width) => set({ width })} />}
      {op.type === 'link' && <LinkInput key={op.id} value={op.url} onChange={(url) => set({ url })} />}
      {op.type === 'redact' && <p className="doc-note">Everything under this box is deleted for good in the exported PDF, along with the document’s title, bookmarks and other hidden copies of its text. The original stays in this project until you delete it.</p>}
      {op.type === 'field' && (
        <>
          <label className="doc-prop doc-prop-wide"><span>Name</span><input type="text" value={op.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></label>
          {op.kind === 'text' && <label className="doc-prop"><span>Several lines</span><input type="checkbox" checked={op.multiline} onChange={(e) => set({ multiline: e.target.checked })} /></label>}
          {op.kind === 'checkbox'
            ? <label className="doc-prop"><span>Ticked</span><input type="checkbox" checked={op.value === true} onChange={(e) => set({ value: e.target.checked })} /></label>
            : op.kind === 'text' && <label className="doc-prop doc-prop-wide"><span>Starting text</span><input type="text" value={op.value} onChange={(e) => set({ value: e.target.value })} /></label>}
          {op.kind === 'dropdown' && <label className="doc-prop doc-prop-wide"><span>Options, one per line</span><textarea rows={5} value={op.options.join('\n')} onChange={(e) => set({ options: e.target.value.split('\n') })} /></label>}
        </>
      )}
      <div className="doc-prop-actions">
        {op.type !== 'field' && !op.replaces && <button type="button" className="doc-small-btn" onClick={onDuplicate}><Copy size={14} aria-hidden="true" /> Duplicate</button>}
        {['text', 'image', 'shape', 'ink'].includes(op.type) && (
          <>
            <button type="button" className="doc-small-btn" onClick={() => onOrder('front')}><BringToFront size={14} aria-hidden="true" /> To front</button>
            <button type="button" className="doc-small-btn" onClick={() => onOrder('back')}><SendToBack size={14} aria-hidden="true" /> To back</button>
          </>
        )}
        {op.replaces && <button type="button" className="doc-small-btn" onClick={onRevert}><Undo2 size={14} aria-hidden="true" /> Back to the original</button>}
        <button type="button" className="doc-small-btn is-danger" onClick={onDelete}><Trash2 size={14} aria-hidden="true" /> Delete</button>
      </div>
    </div>
  );
}
