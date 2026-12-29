import { useEffect, useRef, useState } from 'react';
import { Copy, FilePlus2, FileOutput, Files, RotateCw, Trash2, X } from 'lucide-react';
import { OpShape } from './OpsLayer';
import { useFontsVersion } from './useFontsVersion';

const THUMB = 118; // pixels, the longer side

function Thumbnail({ page, doc, engine, images }) {
  useFontsVersion();
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const [near, setNear] = useState(false);
  const scale = THUMB / Math.max(page.width, page.height);
  const ops = near ? doc.ops.filter((op) => op.pageId === page.id) : [];
  const erase = JSON.stringify(ops.filter((op) => op.replaces).flatMap((op) => op.replaces.ranges));
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: '300px' });
    observer.observe(hostRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near || !page.sourceId) return undefined;
    let stale = false;
    engine().render(page.sourceId, page.index, { scale: scale * 2, forms: true, erase: JSON.parse(erase) }).then(({ width, height, data }) => {
      if (stale || !canvasRef.current) return;
      canvasRef.current.width = width;
      canvasRef.current.height = height;
      canvasRef.current.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    }).catch(() => { /* the page itself shows the error */ });
    return () => { stale = true; };
  }, [near, engine, page.sourceId, page.index, scale, erase]);
  const sideways = page.rotation % 180 !== 0;
  const w = page.width * scale; const h = page.height * scale;
  return (
    <span ref={hostRef} className="doc-thumb-page" style={{ width: sideways ? h : w, height: sideways ? w : h }}>
      <span style={{ width: w, height: h, transform: `translate(-50%, -50%) rotate(${page.rotation}deg)` }}>
        <canvas ref={canvasRef} />
        <svg viewBox={`0 0 ${page.width} ${page.height}`}>{ops.map((op) => <OpShape key={op.id} op={op} images={images} />)}</svg>
      </span>
    </span>
  );
}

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
              <Thumbnail page={page} doc={doc} engine={engine} images={images} />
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
