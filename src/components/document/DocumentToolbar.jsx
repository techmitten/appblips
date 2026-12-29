import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, CheckSquare, ChevronDown, Circle, Download, EyeOff, FormInput, Highlighter, Image as ImageIcon, Link2, List, Maximize2, Minus, MousePointer2, PanelLeft, PanelRight, PenLine, Pencil, Plus, Redo2, Search, Slash, Square, Type, Undo2,
} from 'lucide-react';

const TOOLS = [
  { key: 'select', label: 'Select and edit', shortcut: 'V', Icon: MousePointer2 },
  { key: 'text', label: 'Add text', shortcut: 'T', Icon: Type },
  { key: 'highlight', label: 'Highlight', shortcut: 'H', Icon: Highlighter },
  { key: 'draw', label: 'Draw', shortcut: 'D', Icon: Pencil },
  { key: 'shape', label: 'Shapes', Icon: Square, menu: [
    { key: 'shape-rect', label: 'Rectangle', Icon: Square }, { key: 'shape-ellipse', label: 'Ellipse', Icon: Circle },
    { key: 'shape-line', label: 'Line', Icon: Slash }, { key: 'shape-arrow', label: 'Arrow', Icon: ArrowUpRight },
  ] },
  { key: 'image', label: 'Add a picture', Icon: ImageIcon, action: true },
  { key: 'sign', label: 'Sign', Icon: PenLine, action: true, wide: true },
  { key: 'link', label: 'Add a link', Icon: Link2 },
  { key: 'field', label: 'Form fields', Icon: FormInput, menu: [
    { key: 'field-text', label: 'Text box', Icon: FormInput }, { key: 'field-checkbox', label: 'Checkbox', Icon: CheckSquare }, { key: 'field-dropdown', label: 'Dropdown', Icon: List },
  ] },
  { key: 'redact', label: 'Redact', shortcut: 'R', Icon: EyeOff, wide: true },
];
const COLORS = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#7c3aed'];
const HIGHLIGHTS = ['#ffe14d', '#a7f3a0', '#9adcff', '#ffb3d9'];

function ToolMenu({ tool, current, onPick }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => { if (event.type === 'keydown' ? event.key === 'Escape' : !ref.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  const active = tool.menu.find((item) => item.key === current);
  const Icon = active?.Icon || tool.Icon;
  return (
    <div ref={ref} className="doc-tool-menu">
      <button type="button" className="doc-tool" aria-haspopup="menu" aria-expanded={open} aria-pressed={Boolean(active)} aria-label={tool.label} title={tool.label} onClick={() => setOpen((v) => !v)}>
        <Icon size={17} aria-hidden="true" /><ChevronDown size={11} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="doc-menu">
          {tool.menu.map((item) => (
            <button key={item.key} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(item.key); }}><item.Icon size={15} aria-hidden="true" />{item.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

const HINTS = {
  text: 'Click where the text should go.',
  highlight: 'Drag over the words to mark.',
  draw: 'Draw on the page.',
  link: 'Drag a box over what should be clickable.',
  redact: 'Drag a box over what to remove. It is deleted for good when you export.',
  shape: 'Drag to draw.',
  field: 'Drag a box where the field should go.',
};

export default function DocumentToolbar({
  name, onRename, tool, onTool, options, onOptions, zoom, onZoom, onFit, canUndo, canRedo, onUndo, onRedo, onFind, onExport, onTogglePages, onTogglePanel, pagesOpen, panelOpen, pageNumber, pageCount,
}) {
  const [draft, setDraft] = useState(null);
  const group = tool.split('-')[0];
  const commitName = () => {
    const next = draft?.trim();
    setDraft(null);
    if (next && next !== name) onRename(next.slice(0, 200));
  };
  return (
    <header className="doc-toolbar">
      <div className="doc-toolbar-row">
        <button type="button" className="doc-icon-btn" aria-label="Pages" title="Pages" aria-pressed={pagesOpen} onClick={onTogglePages}><PanelLeft size={17} aria-hidden="true" /></button>
        <input
          className="doc-name"
          aria-label="Document name"
          value={draft ?? name}
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); e.stopPropagation(); } }}
        />
        <span className="doc-page-count">{pageNumber} / {pageCount}</span>
        <div className="doc-zoom" role="group" aria-label="Zoom">
          <button type="button" className="doc-icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(zoom / 1.2)}><Minus size={15} aria-hidden="true" /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" className="doc-icon-btn" aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(zoom * 1.2)}><Plus size={15} aria-hidden="true" /></button>
          <button type="button" className="doc-icon-btn" aria-label="Fit width" title="Fit width" onClick={onFit}><Maximize2 size={14} aria-hidden="true" /></button>
        </div>
        <button type="button" className="doc-icon-btn" aria-label="Find" title="Find (Ctrl+F)" onClick={onFind}><Search size={16} aria-hidden="true" /></button>
        <button type="button" className="doc-export-btn" onClick={onExport}><Download size={15} aria-hidden="true" /> <span>Export</span></button>
        <button type="button" className="doc-icon-btn" aria-label="Assistant and options" title="Assistant and options" aria-pressed={panelOpen} onClick={onTogglePanel}><PanelRight size={17} aria-hidden="true" /></button>
      </div>
      <div className="doc-toolbar-row doc-tools" role="toolbar" aria-label="Tools">
        <button type="button" className="doc-tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={onUndo}><Undo2 size={17} aria-hidden="true" /></button>
        <button type="button" className="doc-tool" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={onRedo}><Redo2 size={17} aria-hidden="true" /></button>
        <span className="doc-tool-sep" />
        {TOOLS.map((item) => (item.menu
          ? <ToolMenu key={item.key} tool={item} current={tool} onPick={onTool} />
          : (
            <button key={item.key} type="button" className="doc-tool" aria-pressed={item.action ? undefined : tool === item.key} aria-label={item.label} title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label} onClick={() => onTool(item.key)}>
              <item.Icon size={17} aria-hidden="true" />{item.wide && <span>{item.label}</span>}
            </button>
          )))}
        {['text', 'draw', 'shape'].includes(group) && (
          <span className="doc-tool-options">
            {COLORS.map((color) => <button key={color} type="button" className="doc-swatch" style={{ background: color }} aria-label={`Color ${color}`} aria-pressed={options.color === color} onClick={() => onOptions({ color })} />)}
            {group !== 'text' && (
              <label>Width <input type="range" min="0.5" max="12" step="0.5" value={options.width} onChange={(e) => onOptions({ width: Number(e.target.value) })} /></label>
            )}
          </span>
        )}
        {group === 'highlight' && (
          <span className="doc-tool-options">
            {HIGHLIGHTS.map((color) => <button key={color} type="button" className="doc-swatch" style={{ background: color }} aria-label={`Color ${color}`} aria-pressed={options.highlight === color} onClick={() => onOptions({ highlight: color })} />)}
          </span>
        )}
        {HINTS[group] && <span className="doc-tool-hint">{HINTS[group]}</span>}
      </div>
    </header>
  );
}
