import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { OpShape } from './OpsLayer';
import { useFontsVersion } from './useFontsVersion';
import { fontCss, measureText } from '../../lib/document/fonts';
import { FONTS, withText } from '../../lib/document/textLayout';
import { dragRects, layoutText, movedOp, opBox, replaceParagraph, resizedOp, uprightBox } from '../../lib/document/opLayout';

const MIN_DRAG = 3; // screen pixels before a press counts as a drag
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]];

// Draws the original page, without the text that was changed or removed.
function PageBitmap({ engine, page, erase, scale, onError }) {
  const canvasRef = useRef(null);
  const eraseKey = JSON.stringify(erase);
  useEffect(() => {
    if (!page.sourceId) return undefined;
    let stale = false;
    // Zooming asks for many sizes in a row; only the last is drawn.
    const timer = setTimeout(() => {
      engine().render(page.sourceId, page.index, { scale, erase: JSON.parse(eraseKey) }).then(({ width, height, data }) => {
        const canvas = canvasRef.current;
        if (stale || !canvas) return;
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
        canvas.dataset.ready = 'true';
      }).catch((err) => { if (!stale && err.code !== 'closed') onError(err); });
    }, 60);
    return () => { stale = true; clearTimeout(timer); };
  }, [engine, page.sourceId, page.index, scale, eraseKey, onError]);
  return <canvas ref={canvasRef} className="doc-page-bitmap" aria-hidden="true" />;
}

// The form fields of the original, filled in right on the page.
function PageFields({ fields, page, ops, zoom, onFill, enabled }) {
  const values = new Map(ops.filter((op) => op.type === 'fill' && op.sourceId === page.sourceId).map((op) => [op.name, op.value]));
  return fields.map((field, i) => {
    const key = `${field.name}/${i}`;
    const value = values.has(field.name) ? values.get(field.name) : field.kind === 'radio' ? (field.value ? field.option : '') : field.value;
    const style = { left: field.x * zoom, top: field.y * zoom, width: field.w * zoom, height: field.h * zoom, fontSize: Math.max(7, Math.min(12, field.h * 0.62)) * zoom };
    const props = { className: `doc-field${enabled ? '' : ' is-idle'}`, style, disabled: field.readOnly, tabIndex: enabled ? 0 : -1, 'aria-label': field.name, title: field.name };
    if (field.kind === 'checkbox') return <input key={key} {...props} type="checkbox" checked={value === true} onChange={(e) => onFill(field, e.target.checked)} />;
    if (field.kind === 'radio') return <input key={key} {...props} type="radio" name={`${page.id}/${field.name}`} checked={values.has(field.name) ? value === field.option : field.value} onChange={() => onFill(field, field.option)} />;
    if (field.kind === 'dropdown' || field.kind === 'list') {
      return (
        <select key={key} {...props} value={value} onChange={(e) => onFill(field, e.target.value)}>
          {!field.options.includes('') && <option value=""> </option>}
          {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    if (field.multiline) return <textarea key={key} {...props} style={{ ...style, fontSize: 11 * zoom }} value={value} onChange={(e) => onFill(field, e.target.value)} />;
    return <input key={key} {...props} type="text" value={value} onChange={(e) => onFill(field, e.target.value)} />;
  });
}

function TextEditor({ op, zoom, onDone }) {
  const [text, setText] = useState(op.text);
  const ref = useRef(null);
  const doneRef = useRef(false);
  const finish = (value) => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(value);
  };
  useLayoutEffect(() => {
    const field = ref.current;
    field.focus({ preventScroll: true });
    if (op.fresh) field.select(); else field.setSelectionRange(field.value.length, field.value.length);
  }, [op.fresh]);
  const height = Math.max(op.h, layoutText(withText(op, `${text}\n`), measureText).height);
  return (
    <textarea
      ref={ref}
      className="doc-text-editor"
      aria-label="Edit text"
      value={text}
      spellCheck
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(text); }
      }}
      style={{
        ...fontCss(op), left: op.x * zoom, top: op.y * zoom, width: op.w * zoom + 2, height: height * zoom,
        fontSize: op.size * zoom, letterSpacing: (op.spacing || 0) * op.size * zoom, lineHeight: op.lineHeight, color: op.color, textAlign: op.align,
        // The first line sits where it will in the PDF, whatever the line height.
        paddingTop: 0, marginTop: `${((FONTS[op.font].ascent + FONTS[op.font].descent - op.lineHeight) / 2) * op.size * zoom}px`,
        transform: op.angle ? `rotate(${op.angle}deg)` : undefined,
      }}
    />
  );
}

// One page of the document with everything on it, and the pointer handling of
// all tools. Everything inside is laid out in the page's own points and turned
// with it.
export default function PageView({
  page, number, zoom, doc, engine, readPage, images, tool, toolOptions, selection, editing, found, proposals, activeProposal,
  onSelect, onEdit, onApply, onCreate, onToolDone, onOpenDetails, onError, registerPage,
}) {
  useFontsVersion();
  const outerRef = useRef(null);
  const [near, setNear] = useState(false);
  const [content, setContent] = useState(null); // { paragraphs, fields }
  const [sketch, setSketch] = useState(null); // what is being drawn right now
  const [preview, setPreview] = useState(null); // { id, change } while dragging
  const dragRef = useRef(null);

  const sideways = page.rotation % 180 !== 0;
  const width = (sideways ? page.height : page.width) * zoom;
  const height = (sideways ? page.width : page.height) * zoom;

  useEffect(() => {
    const node = outerRef.current;
    registerPage(page.id, node);
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: node.closest('.doc-scroll'), rootMargin: '100% 0px' });
    observer.observe(node);
    return () => { observer.disconnect(); registerPage(page.id, null); };
  }, [page.id, registerPage]);

  useEffect(() => {
    if (!near || content) return undefined;
    let stale = false;
    readPage(page).then((read) => { if (!stale) setContent(read); }).catch((err) => { if (!stale && err.code !== 'closed') onError(err); });
    return () => { stale = true; };
  }, [near, content, page, readPage, onError]);

  const ops = useMemo(() => doc.ops.filter((op) => op.pageId === page.id), [doc.ops, page.id]);
  const erase = useMemo(() => ops.filter((op) => op.replaces).flatMap((op) => op.replaces.ranges), [ops]);
  const changed = useMemo(() => new Set(ops.filter((op) => op.replaces).map((op) => op.replaces.id)), [ops]);
  const paragraphs = useMemo(() => (content?.paragraphs || []).filter((p) => !changed.has(p.id)), [content, changed]);
  const shownOps = useMemo(() => ops.map((op) => (preview?.id === op.id ? { ...op, ...preview.change } : op)), [ops, preview]);
  const selectedOp = selection?.kind === 'op' ? shownOps.find((op) => op.id === selection.id) : null;
  const selectedParagraph = selection?.kind === 'text' && selection.pageId === page.id ? paragraphs.find((p) => p.id === selection.id) : null;

  // The point of the page under the pointer.
  const pointAt = useCallback((event) => {
    const rect = outerRef.current.getBoundingClientRect();
    const dx = (event.clientX - rect.left) / zoom;
    const dy = (event.clientY - rect.top) / zoom;
    if (page.rotation === 90) return [dy, page.height - dx];
    if (page.rotation === 180) return [page.width - dx, page.height - dy];
    if (page.rotation === 270) return [page.width - dy, dx];
    return [dx, dy];
  }, [page, zoom]);

  const boxBetween = ([ax, ay], [bx, by]) => ({ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) });

  // Follows the pointer until it is let go. `move(point, moved, event)`,
  // `end(point, moved)`; a press that never moves far has `moved` false.
  const track = (event, { move, end }) => {
    const start = [event.clientX, event.clientY];
    let moved = false;
    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      dragRef.current = null;
    };
    const onMove = (e) => {
      if (e.pointerId !== event.pointerId) return;
      if (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < MIN_DRAG) return;
      moved = true;
      move(pointAt(e), e);
    };
    const onUp = (e) => { if (e.pointerId === event.pointerId) { stop(); end(pointAt(e), moved); } };
    const onCancel = () => { stop(); setSketch(null); setPreview(null); };
    dragRef.current = onCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };
  useEffect(() => () => dragRef.current?.(), []);

  const startMove = (event, op, from) => {
    let change = null;
    track(event, {
      move: (point) => { change = movedOp(op, point[0] - from[0], point[1] - from[1]); setPreview({ id: op.id, change }); },
      end: () => { setPreview(null); if (change) onApply({ kind: 'update', id: op.id, change }); },
    });
  };

  const startResize = (event, op, corner) => {
    event.stopPropagation();
    event.preventDefault();
    const before = opBox(op, measureText);
    const fixed = [before.x + (corner[0] ? 0 : before.w), before.y + (corner[1] ? 0 : before.h)];
    // Pictures keep their shape unless Shift is held.
    const ratio = op.type === 'image' ? before.w / before.h : 0;
    let change = null;
    track(event, {
      move: (point, e) => {
        const min = 4;
        let w = Math.max(min, corner[0] ? point[0] - fixed[0] : fixed[0] - point[0]);
        let h = Math.max(min, corner[1] ? point[1] - fixed[1] : fixed[1] - point[1]);
        if (ratio && !e.shiftKey) { if (w / h > ratio) h = w / ratio; else w = h * ratio; }
        if (op.type === 'text' && !(op.angle % 180)) h = before.h;
        change = resizedOp(op, before, { x: corner[0] ? fixed[0] : fixed[0] - w, y: corner[1] ? fixed[1] : fixed[1] - h, w, h });
        if (op.type === 'text' && !(op.angle % 180)) change = { ...change, y: op.y };
        setPreview({ id: op.id, change });
      },
      end: () => { setPreview(null); if (change) onApply({ kind: 'update', id: op.id, change }); },
    });
  };

  // Moving original text turns it into added text in a new place.
  const startMoveParagraph = (event, paragraph, from) => {
    const op = { ...replaceParagraph(paragraph, page, paragraph.text), w: paragraph.lines.length === 1 ? paragraph.w * 1.05 + 4 : paragraph.w * 1.01 + 1 };
    let change = null;
    track(event, {
      move: (point) => { change = movedOp(op, point[0] - from[0], point[1] - from[1]); setSketch({ kind: 'op', op: { ...op, ...change } }); },
      end: () => { setSketch(null); if (change) onCreate({ ...op, ...change }); },
    });
  };

  const drawBox = (event, from, finish) => track(event, {
    move: (point) => setSketch({ kind: 'box', box: boxBetween(from, point) }),
    end: (point, moved) => { setSketch(null); finish(moved ? boxBetween(from, point) : null, point); },
  });

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    if (editing) {
      // A press outside an open text editor only finishes it.
      event.preventDefault();
      document.activeElement?.blur();
      return;
    }
    const from = pointAt(event);
    if (tool === 'select') {
      const opId = event.target.closest?.('[data-op]')?.dataset.op;
      const textId = event.target.closest?.('[data-text]')?.dataset.text;
      if (opId) {
        const op = ops.find((item) => item.id === opId);
        onSelect({ kind: 'op', id: opId, pageId: page.id });
        if (event.pointerType !== 'touch' || selection?.id === opId) { event.preventDefault(); startMove(event, op, from); }
      } else if (textId) {
        const paragraph = paragraphs.find((p) => p.id === textId);
        onSelect({ kind: 'text', id: textId, pageId: page.id });
        if (paragraph.editable && selection?.id === textId && selection.pageId === page.id) { event.preventDefault(); startMoveParagraph(event, paragraph, from); }
      } else onSelect(null);
      return;
    }
    event.preventDefault();
    const pageOp = (op) => ({ pageId: page.id, ...op });
    if (tool === 'text') {
      const { size } = toolOptions;
      const box = uprightBox(from, Math.min(240, Math.max(80, (sideways ? page.height : page.width) * 0.4)), size * 1.2, page.rotation);
      onEdit({ kind: 'new', op: pageOp({ type: 'text', text: '', font: toolOptions.font, bold: false, italic: false, align: 'left', lineHeight: 1.2, size, color: toolOptions.color, ...box }) });
    } else if (tool === 'draw') {
      const stroke = [from];
      track(event, {
        move: (point) => { stroke.push([Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100]); setSketch({ kind: 'op', op: { type: 'ink', strokes: [[...stroke]], color: toolOptions.color, width: toolOptions.width } }); },
        end: () => { setSketch(null); onApply({ kind: 'add', ops: [{ id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, ...pageOp({ type: 'ink', strokes: [stroke], color: toolOptions.color, width: toolOptions.width }) }] }); },
      });
    } else if (tool === 'highlight') {
      const text = content?.paragraphs.length ? paragraphs : [];
      track(event, {
        move: (point) => { const rects = dragRects(text, from, point); setSketch(rects.length ? { kind: 'op', op: { type: 'highlight', rects, color: toolOptions.highlight } } : { kind: 'box', box: boxBetween(from, point) }); },
        end: (point, moved) => {
          setSketch(null);
          if (!moved) return;
          const rects = dragRects(text, from, point);
          const box = boxBetween(from, point);
          if (rects.length || (box.w > 3 && box.h > 3)) onCreate(pageOp({ type: 'highlight', rects: rects.length ? rects : [box], color: toolOptions.highlight }), { keepTool: true });
        },
      });
    } else if (tool === 'redact') {
      drawBox(event, from, (box) => { if (box && box.w > 2 && box.h > 2) onCreate(pageOp({ type: 'redact', rects: [box] }), { keepTool: true }); });
    } else if (tool === 'link') {
      drawBox(event, from, (box) => onCreate(pageOp({ type: 'link', url: 'https://', ...(box && box.w > 4 && box.h > 4 ? box : { x: from[0], y: from[1], w: 120, h: 18 }) })));
    } else if (tool.startsWith('field-')) {
      const kind = tool.slice(6);
      const [w, h] = kind === 'checkbox' ? [14, 14] : [160, 20];
      drawBox(event, from, (box) => onCreate(pageOp({ type: 'field', kind, name: '', value: kind === 'checkbox' ? false : '', multiline: false, options: kind === 'dropdown' ? ['Option 1', 'Option 2'] : [], ...(box && box.w > 6 && box.h > 6 ? box : { x: from[0], y: from[1], w, h }) })));
    } else if (tool.startsWith('shape-')) {
      const shape = tool.slice(6);
      const make = (point) => {
        const box = boxBetween(from, point);
        return pageOp({ type: 'shape', shape, ...box, w: Math.max(0.1, box.w), h: Math.max(0.1, box.h), stroke: toolOptions.color, fill: null, strokeWidth: toolOptions.width, opacity: 1, angle: 0, flip: (point[1] < from[1]) !== (point[0] < from[0]), back: point[0] < from[0] });
      };
      track(event, {
        move: (point) => setSketch({ kind: 'op', op: make(point) }),
        end: (point, moved) => { setSketch(null); onCreate(moved ? make(point) : pageOp({ type: 'shape', shape, x: from[0], y: from[1], w: 100, h: shape === 'line' || shape === 'arrow' ? 0.1 : 60, stroke: toolOptions.color, fill: null, strokeWidth: toolOptions.width, opacity: 1, angle: 0, flip: false, back: false })); },
      });
    } else onToolDone();
  };

  const onDoubleClick = (event) => {
    if (tool !== 'select') return;
    const opId = event.target.closest?.('[data-op]')?.dataset.op;
    const op = opId && ops.find((item) => item.id === opId);
    if (op?.type === 'text') onEdit({ kind: 'op', op });
    const textId = event.target.closest?.('[data-text]')?.dataset.text;
    const paragraph = textId && paragraphs.find((p) => p.id === textId);
    if (paragraph?.editable) onEdit({ kind: 'text', op: replaceParagraph(paragraph, page, paragraph.text) });
  };

  const fill = (field, value) => onApply({ kind: 'add', ops: [{ id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, pageId: page.id, type: 'fill', sourceId: page.sourceId, name: field.name, value }] }, `fill/${page.sourceId}/${field.name}`);

  const editingHere = editing?.op.pageId === page.id ? editing : null;
  const hair = 1 / zoom; // one screen pixel
  const box = selectedOp && !editingHere ? opBox(selectedOp, measureText) : selectedParagraph && !editingHere ? { x: selectedParagraph.x, y: selectedParagraph.y, w: selectedParagraph.w, h: selectedParagraph.h } : null;
  // The bar with quick actions sits above the selection as it is seen.
  const quickBarAt = () => {
    const corners = CORNERS.map(([cx, cy]) => {
      const x = box.x + box.w * cx; const y = box.y + box.h * cy;
      if (page.rotation === 90) return [page.height - y, x];
      if (page.rotation === 180) return [page.width - x, page.height - y];
      if (page.rotation === 270) return [y, page.width - x];
      return [x, y];
    });
    const top = Math.min(...corners.map((c) => c[1])) * zoom; const bottom = Math.max(...corners.map((c) => c[1])) * zoom;
    const left = ((Math.min(...corners.map((c) => c[0])) + Math.max(...corners.map((c) => c[0]))) / 2) * zoom;
    return { left: Math.max(60, Math.min(width - 60, left)), top: top > 48 ? top - 44 : bottom + 10 };
  };
  const barAt = box ? quickBarAt() : null;

  return (
    <section ref={outerRef} className="doc-page" style={{ width, height }} aria-label={`Page ${number}`} data-page={number}>
      {near && (
        <div className="doc-page-inner" style={{ width: page.width * zoom, height: page.height * zoom, transform: `translate(-50%, -50%) rotate(${page.rotation}deg)` }}>
          <PageBitmap engine={engine} page={page} erase={erase} scale={Math.min(4, zoom * Math.min(2.5, window.devicePixelRatio || 1))} onError={onError} />
          <svg
            className={`doc-page-svg doc-tool-${tool.split('-')[0]}`}
            viewBox={`0 0 ${page.width} ${page.height}`}
            onPointerDown={onPointerDown}
            onDoubleClick={onDoubleClick}
          >
            {tool === 'select' && paragraphs.map((p) => (
              <rect key={p.id} data-text={p.id} className={`doc-text-area${selectedParagraph === p ? ' is-selected' : ''}`} x={p.x - 1.5} y={p.y - 1.5} width={p.w + 3} height={p.h + 3} strokeWidth={hair} />
            ))}
            {shownOps.map((op) => {
              if (op.type === 'fill' || op.type === 'erase' || (editingHere && editingHere.op.id === op.id)) return null;
              const area = opBox(op, measureText);
              return (
                <g key={op.id} data-op={op.id} data-op-type={op.type}>
                  <OpShape op={op} images={images} />
                  {tool === 'select' && <rect className="doc-op-area" x={area.x - 2} y={area.y - 2} width={area.w + 4} height={area.h + 4} strokeWidth={hair} />}
                </g>
              );
            })}
            {found.map((r, i) => <rect key={i} className={`doc-found${r.current ? ' is-current' : ''}`} x={r.x} y={r.y} width={r.w} height={r.h} />)}
            {proposals.map((proposal) => <ProposalMark key={proposal.id} proposal={proposal} paragraphs={content?.paragraphs || []} ops={ops} page={page} images={images} hair={hair} active={proposal.id === activeProposal} />)}
            {sketch?.kind === 'op' && <g pointerEvents="none"><OpShape op={sketch.op} images={images} /></g>}
            {sketch?.kind === 'box' && <rect className="doc-sketch" x={sketch.box.x} y={sketch.box.y} width={sketch.box.w} height={sketch.box.h} strokeWidth={hair} />}
            {box && <rect className="doc-selected" x={box.x - 2} y={box.y - 2} width={box.w + 4} height={box.h + 4} strokeWidth={1.5 * hair} />}
          </svg>
          {content?.fields.length > 0 && <PageFields fields={content.fields} page={page} ops={doc.ops} zoom={zoom} onFill={fill} enabled={tool === 'select' && !editing} />}
          {selectedOp && !editingHere && !(selectedOp.type === 'highlight' && selectedOp.rects.length > 1) && CORNERS.map((corner) => (
            <button
              key={corner.join()}
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              className="doc-handle"
              style={{ left: (box.x - 2 + (box.w + 4) * corner[0]) * zoom, top: (box.y - 2 + (box.h + 4) * corner[1]) * zoom, cursor: (corner[0] === corner[1]) !== sideways ? 'nwse-resize' : 'nesw-resize' }}
              onPointerDown={(e) => startResize(e, selectedOp, corner)}
            />
          ))}
          {editingHere && <TextEditor key={editingHere.op.id || 'new'} op={editingHere.op} zoom={zoom} onDone={(text) => onEdit(null, text)} />}
        </div>
      )}
      {barAt && (
        <div className="doc-quick-bar" style={barAt} role="toolbar" aria-label="Selected item">
          {(selectedOp?.type === 'text' || selectedParagraph?.editable) && (
            <button type="button" onClick={() => onEdit(selectedOp ? { kind: 'op', op: selectedOp } : { kind: 'text', op: replaceParagraph(selectedParagraph, page, selectedParagraph.text) })}><Pencil size={14} aria-hidden="true" /> Edit</button>
          )}
          <button type="button" aria-label="Delete" title="Delete" onClick={() => onApply(null, 'delete-selection')}><Trash2 size={15} aria-hidden="true" /></button>
          <button type="button" className="doc-only-narrow" aria-label="Options" title="Options" onClick={onOpenDetails}><MoreHorizontal size={16} aria-hidden="true" /></button>
        </div>
      )}
    </section>
  );
}

// Where an AI suggestion would change the page.
function ProposalMark({ proposal, paragraphs, ops, page, images, hair, active }) {
  const { command } = proposal;
  const className = `doc-proposal${active ? ' is-active' : ''}`;
  if (command.kind === 'update') {
    const op = ops.find((item) => item.id === command.id);
    if (!op) return null;
    const area = opBox(op, measureText);
    return <rect className={className} x={area.x - 2} y={area.y - 2} width={area.w + 4} height={area.h + 4} strokeWidth={1.5 * hair} />;
  }
  if (command.kind !== 'add') return active ? <rect className={className} x={2} y={2} width={page.width - 4} height={page.height - 4} strokeWidth={2 * hair} /> : null;
  return command.ops.filter((op) => op.pageId === page.id && op.type !== 'fill').map((op) => {
    const original = op.replaces && paragraphs.find((p) => p.id === op.replaces.id);
    const area = original || opBox(op, measureText);
    return (
      <g key={op.id} pointerEvents="none">
        {!original && <g opacity={0.55}><OpShape op={op} images={images} /></g>}
        <rect className={`${className}${op.type === 'erase' ? ' is-delete' : ''}`} x={area.x - 2} y={area.y - 2} width={area.w + 4} height={area.h + 4} strokeWidth={1.5 * hair} />
      </g>
    );
  });
}

