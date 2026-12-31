import { useEffect, useRef, useState } from 'react';
import { Copy, FilePlus2, FileOutput, Files, RotateCw, Trash2, X } from 'lucide-react';
import PagePicture from './PagePicture';

const THUMB = 118; // pixels, the longer side

// The page list: click to go to a page, Ctrl or Shift to pick several, drag to
// reorder. The keys below act on the picked pages.
export default function PageThumbnails({ doc, engine, images, currentPageId, picked, onPick, onGo, onApply, onMerge, onBlank, onExtract, onClose, busy }) {
  const [drop, setDrop] = useState(null); // index the dragged page would land before
  const dragRef = useRef(null);
  const fileRef = useRef(null);
  const listRef = useRef(null);
  const numbers = new Map(doc.pages.map((page, i) => [page.id, i]));
  const chosen = doc.pages.filter((page) => picked.has(page.id));
  const ids = chosen.map((page) => page.id);
  const last = ids.length ? numbers.get(ids.at(-1)) + 1 : doc.pages.length;

  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [currentPageId]);

  const click = (event, page) => {
    const next = new Set(event.ctrlKey || event.metaKey ? picked : []);
    if (event.shiftKey && currentPageId) {
      const [a, b] = [numbers.get(currentPageId), numbers.get(page.id)].sort((x, y) => x - y);
      for (const { id } of doc.pages.slice(a, b + 1)) next.add(id);
    } else if (next.has(page.id)) next.delete(page.id);
    else next.add(page.id);
    onPick(next.size ? next : new Set([page.id]));
    if (!event.shiftKey) onGo(page.id);
  };
  const move = (page, by) => {
    onApply({ kind: 'movePage', pageId: page.id, to: numbers.get(page.id) + by });
  };
  const actions = [
    { label: 'Turn', Icon: RotateCw, run: () => onApply(ids.map((pageId) => ({ kind: 'rotatePage', pageId, by: 90 }))) },
    { label: 'Duplicate', Icon: Copy, run: () => onApply(ids.map((pageId) => ({ kind: 'duplicatePage', pageId }))) },
    { label: 'Save as a new PDF', Icon: FileOutput, run: () => onExtract(ids) },
    { label: 'Delete', Icon: Trash2, run: () => onApply({ kind: 'deletePages', pageIds: ids }), disabled: ids.length >= doc.pages.length },
  ];

  return (
    <aside className="doc-thumbs" aria-label="Pages">
      <header className="doc-panel-head">
        <h2>Pages</h2>
        <button type="button" className="doc-icon-btn doc-only-narrow" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </header>
      <ol ref={listRef} className="doc-thumb-list chat-scrollbar">
        {doc.pages.map((page, i) => (
          <li
            key={page.id}
            className={`${drop === i ? 'is-drop' : ''}${drop === i + 1 && i === doc.pages.length - 1 ? ' is-drop-after' : ''}`}
            onDragOver={(e) => {
              if (!dragRef.current) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              setDrop(e.clientY < rect.top + rect.height / 2 ? i : i + 1);
            }}
            onDrop={(e) => {
              if (!dragRef.current) return;
              e.preventDefault();
              e.stopPropagation();
              const from = numbers.get(dragRef.current);
              if (drop !== null) onApply({ kind: 'movePage', pageId: dragRef.current, to: drop > from ? drop - 1 : drop });
              dragRef.current = null;
              setDrop(null);
            }}
          >
            <button
              type="button"
              draggable
              className={`doc-thumb${picked.has(page.id) ? ' is-picked' : ''}`}
              aria-current={page.id === currentPageId}
              aria-label={`Page ${i + 1}`}
              title="Drag to move. Ctrl or Shift + click picks several."
              onClick={(e) => click(e, page)}
              onKeyDown={(e) => {
                if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(page, e.key === 'ArrowUp' ? -1 : 1); }
              }}
              onDragStart={(e) => { dragRef.current = page.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `Page ${i + 1}`); }}
              onDragEnd={() => { dragRef.current = null; setDrop(null); }}
            >
              <PagePicture page={page} doc={doc} engine={engine} images={images} scale={THUMB / Math.max(page.width, page.height)} />
              <span className="doc-thumb-number">{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
      <footer className="doc-thumb-actions">
        <div role="toolbar" aria-label={ids.length > 1 ? `${ids.length} pages` : 'This page'}>
          {actions.map(({ label, Icon, run, disabled }) => (
            <button key={label} type="button" className="doc-icon-btn" aria-label={label} title={label} disabled={!ids.length || disabled || busy} onClick={run}><Icon size={16} aria-hidden="true" /></button>
          ))}
        </div>
        <div>
          <button type="button" className="doc-small-btn" onClick={() => onBlank(last)}><FilePlus2 size={14} aria-hidden="true" /> Blank</button>
          <button type="button" className="doc-small-btn" disabled={busy} onClick={() => fileRef.current?.click()}><Files size={14} aria-hidden="true" /> Add PDF</button>
          <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onMerge(file, last); }} />
        </div>
      </footer>
    </aside>
  );
}
