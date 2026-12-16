import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Code2, Check, Copy, Loader2, Pencil, Save, X } from 'lucide-react';
import { highlightSource, highlightTokens } from '../lib/sourceHighlight';
import { caretPosition, getCompletions } from '../lib/codeComplete';
import { logError } from '../lib/errorLog';

// Unsaved edits survive switching to the Preview tab (which unmounts this
// view) for the rest of the session, keyed by project and file. They are
// only restored while the file still matches what the edit started from.
const unsavedDrafts = new Map();

// Editor-styled view of the generated (or streaming) HTML and the project's
// other files, one tab each. Read-only until the user presses Edit; saving
// goes through onSaveCode as a new version.
export default function CodeView({
  code, isGenerating, copied, onCopy, autoFollow = true,
  pages = [], activePage = 'index.html', writingPage = null, onSelectPage,
  projectKey = 'default',
  onSaveCode = null, autocomplete = true,
}) {
  const hasTabs = pages.length > 1;
  const scrollRef = useRef(null);
  // Tracks whether the view should keep following new lines as they stream in;
  // cleared when the user scrolls away from the bottom to read earlier code.
  const stickToBottomRef = useRef(true);
  // Hand editing: `target` is the page or file being edited, `base` the code
  // it started from (to notice the AI or undo changing it underneath).
  const editTarget = activePage;
  const draftKey = `${projectKey}\u0000${editTarget}`;
  const [editing, setEditing] = useState(() => {
    const stashed = unsavedDrafts.get(draftKey);
    return stashed && stashed.base === code ? stashed : null;
  });
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef(null);
  const editorLayerRef = useRef(null);
  // Open autocomplete list: { start, prefix, items, index, top, left }.
  const [suggest, setSuggest] = useState(null);
  const isEditing = Boolean(editing && editing.target === editTarget);
  const isDirty = isEditing && editing.draft !== editing.base;
  const editingRef = useRef(editing);
  editingRef.current = editing;

  // Keep unsaved work if this view goes away (switching to Preview).
  useEffect(() => () => {
    const current = editingRef.current;
    if (current && current.draft !== current.base) unsavedDrafts.set(current.key, current);
  }, []);

  // Switching page/file some other way (undo, the AI) ends the edit; the
  // switches made in this view ask first (see confirmLeave).
  useEffect(() => {
    if (editing && editing.target !== editTarget) {
      setEditing(null);
      setSaveError(null);
    }
  }, [editing, editTarget]);

  const confirmLeave = () => !isDirty || window.confirm('You have unsaved code changes. Discard them?');
  const guard = (fn) => (arg) => {
    if (!confirmLeave()) return;
    if (editing) unsavedDrafts.delete(editing.key);
    setEditing(null);
    setSaveError(null);
    fn?.(arg);
  };

  const startEditing = () => {
    setSaveError(null);
    setEditing({ key: draftKey, target: editTarget, base: code || '', draft: code || '' });
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  };

  const cancelEditing = () => {
    if (!confirmLeave()) return;
    unsavedDrafts.delete(draftKey);
    setEditing(null);
    setSaveError(null);
  };

  const saveEditing = async () => {
    if (!isEditing || saving || isGenerating) return;
    if (!isDirty) { setEditing(null); return; }
    if ((code || '') !== editing.base
      && !window.confirm('This code changed since you started editing (for example an AI edit or undo). Save your version anyway?')) return;
    setSaving(true);
    try {
      const result = await onSaveCode(editing.target, editing.draft);
      if (result && result.ok === false) {
        setSaveError(result.error || 'Could not save your changes.');
        return;
      }
      unsavedDrafts.delete(draftKey);
      setEditing(null);
      setSaveError(null);
    } catch (err) {
      logError('Could not save hand-edited code', err);
      setSaveError('Could not save your changes.');
    } finally {
      setSaving(false);
    }
  };

  const completionPath = editTarget;

  // Where to show the list: just under the caret. The editor is monospaced
  // with a known line height, so line/column maths is enough (no DOM probing
  // of the text area, which browsers don't expose).
  const updateSuggestions = (el) => {
    if (!autocomplete || !el || el.selectionStart !== el.selectionEnd) { setSuggest(null); return; }
    const caret = el.selectionStart;
    const result = getCompletions(el.value, caret, completionPath);
    const layer = editorLayerRef.current;
    if (!result || !layer) { setSuggest(null); return; }
    const style = getComputedStyle(layer);
    const lineHeight = parseFloat(style.lineHeight) || 21;
    const ctx = document.createElement('canvas').getContext('2d');
    let charWidth = 7.8;
    if (ctx) { ctx.font = `${style.fontSize} ${style.fontFamily}`; charWidth = ctx.measureText('0000000000').width / 10 || charWidth; }
    const { line, column } = caretPosition(el.value, result.start, 2);
    const rawLeft = (parseFloat(style.paddingLeft) || 0) + column * charWidth;
    const scrollerWidth = scrollRef.current?.clientWidth || 0;
    const clampedLeft = scrollerWidth > 220
      ? Math.min(rawLeft, Math.max(8, (scrollRef.current?.scrollLeft || 0) + scrollerWidth - 208))
      : rawLeft;
    setSuggest({
      ...result,
      index: 0,
      top: (line + 1) * lineHeight,
      left: clampedLeft,
    });
  };

  const acceptSuggestion = (word) => {
    const el = textareaRef.current;
    if (!el || !suggest) return;
    const caret = el.selectionStart;
    setSuggest(null);
    el.focus({ preventScroll: true });
    // Replace the typed prefix with the whole word. execCommand keeps native
    // undo (Ctrl+Z) working; the fallback edits the draft directly.
    el.setSelectionRange(suggest.start, caret);
    if (!document.execCommand?.('insertText', false, word)) {
      const next = `${el.value.slice(0, suggest.start)}${word}${el.value.slice(caret)}`;
      setEditing((cur) => ({ ...cur, draft: next }));
      const end = suggest.start + word.length;
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = end; });
    }
  };

  useEffect(() => {
    if (!autocomplete || !isEditing) setSuggest(null);
  }, [autocomplete, isEditing]);

  const handleEditorKeyDown = (e) => {
    if (suggest && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setSuggest((cur) => cur && { ...cur, index: (cur.index + step + cur.items.length) % cur.items.length });
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        acceptSuggestion(suggest.items[suggest.index]);
        return;
      }
      if (e.key === 'Escape') {
        // Closes the list only; a second Escape leaves edit mode as before.
        e.preventDefault();
        setSuggest(null);
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) setSuggest(null);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveEditing();
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Indent instead of leaving the editor. execCommand keeps the browser's
      // own undo history working; Shift+Tab still moves focus out.
      if (e.shiftKey) return;
      e.preventDefault();
      if (!document.execCommand?.('insertText', false, '  ')) {
        const el = e.currentTarget;
        const { selectionStart: start, selectionEnd: end, value } = el;
        const next = `${value.slice(0, start)}  ${value.slice(end)}`;
        setEditing((cur) => ({ ...cur, draft: next }));
        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2; });
      }
    } else if (e.key === 'Escape' && !isDirty) {
      e.preventDefault();
      cancelEditing();
    }
  };

  useLayoutEffect(() => {
    if (isGenerating) stickToBottomRef.current = true;
  }, [isGenerating]);

  useLayoutEffect(() => {
    if (!autoFollow || !isGenerating || !stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [code, isGenerating, autoFollow]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 48;
  };

  const highlighted = useMemo(
    () => (isEditing ? '' : highlightSource(code, activePage || 'index.html')),
    [isEditing, code, activePage],
  );
  const draft = isEditing ? editing.draft : '';
  // A text area ending in a newline shows an empty last line; a <pre> doesn't,
  // so the layer gets a space there to keep the same number of lines.
  const editorHighlighted = useMemo(
    () => (isEditing ? highlightTokens(draft, editTarget || 'index.html') + (draft === '' || draft.endsWith('\n') ? ' ' : '') : ''),
    [isEditing, draft, editTarget],
  );
  const editorLineNumbers = useMemo(() => {
    if (!isEditing) return '';
    const count = draft.split('\n').length;
    return Array.from({ length: count }, (_, i) => i + 1).join('\n');
  }, [isEditing, draft]);
  const canEdit = Boolean(onSaveCode);
  // HTML studios: the header's line count, live while the code streams in
  // (and while hand editing).
  const countedCode = isEditing ? draft : (code || '');
  const lineCount = useMemo(() => {
    if (!countedCode) return 0;
    let count = 1;
    for (let i = countedCode.indexOf('\n'); i !== -1; i = countedCode.indexOf('\n', i + 1)) count += 1;
    return count;
  }, [countedCode]);
  const codeBody = (
    <div
      className="py-4 font-mono text-[13px] leading-relaxed whitespace-pre min-w-max text-[#cfd8f3]"
      dangerouslySetInnerHTML={{ __html: highlighted }}
    />
  );

  // A transparent text area over the highlighted code: the user types into
  // the text area and sees the colours underneath. Both layers share the
  // `.code-editor-layer` class (font, padding, tab size, white-space) and the
  // same grid cell, so every character and the caret line up. The gutter is a
  // separate column, so it can't shift the text.
  const editorBody = isEditing && (
    <div className="code-editing flex min-w-max py-4 font-mono text-[13px] leading-relaxed">
      <div aria-hidden="true" className="code-editor-gutter">{editorLineNumbers}</div>
      <div className="code-editor-stack">
        <pre ref={editorLayerRef} aria-hidden="true" className="code-editor-layer" dangerouslySetInnerHTML={{ __html: editorHighlighted }} />
        <textarea
          ref={textareaRef}
          value={editing.draft}
          onChange={(e) => {
            const next = e.target.value;
            setEditing((cur) => ({ ...cur, draft: next }));
            // Only typing opens suggestions; deleting, pasting or a line
            // break closes them.
            const inputType = e.nativeEvent?.inputType || '';
            if (autocomplete && (inputType === 'insertText' || inputType === 'insertCompositionText')) updateSuggestions(e.target);
            else setSuggest(null);
          }}
          onMouseDown={() => setSuggest(null)}
          onBlur={() => setSuggest(null)}
          aria-autocomplete={autocomplete ? 'list' : undefined}
          aria-controls={suggest ? 'code-complete-list' : undefined}
          aria-expanded={autocomplete ? Boolean(suggest) : undefined}
          aria-activedescendant={suggest ? `code-complete-${suggest.index}` : undefined}
          onKeyDown={handleEditorKeyDown}
          // The box is always as big as its text (it shares the grid cell
          // with the <pre>), so any inner scroll is a browser nudge that
          // would slide the text away from the colours: undo it. The code
          // panel around it does the real scrolling.
          onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          aria-label={`Edit the code of ${editTarget}`}
          className="code-editor-layer code-editor-input"
        />
        {suggest && (
          <ul id="code-complete-list" role="listbox" aria-label="Suggestions" className="code-complete" style={{ top: suggest.top, left: suggest.left }}>
            {suggest.items.map((word, i) => (
              <li
                key={word}
                id={`code-complete-${i}`}
                role="option"
                aria-selected={i === suggest.index}
                // mousedown, not click, and no focus change: the text area
                // keeps the caret where the word goes.
                onMouseDown={(e) => { e.preventDefault(); acceptSuggestion(word); }}
                onPointerDown={(e) => { if (e.pointerType !== 'mouse') { e.preventDefault(); acceptSuggestion(word); } }}
                onMouseEnter={() => setSuggest((cur) => cur && { ...cur, index: i })}
              >
                <span className="code-complete-match">{word.slice(0, suggest.prefix.length)}</span>{word.slice(suggest.prefix.length)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div className="code-view palette-stock min-w-0 w-full h-full bg-black rounded-lg overflow-hidden shadow-lg border border-neutral-800 flex flex-col">
      <div className="bg-black px-4 py-2 flex items-center border-b border-neutral-800 gap-2">
        <span
          className="mr-2 shrink-0 font-mono text-xs tabular-nums text-slate-400"
          title={isGenerating ? 'Lines written so far' : 'Lines of code'}
        >
          {lineCount.toLocaleString()} line{lineCount === 1 ? '' : 's'}
        </span>
        {hasTabs ? (
          <div className="flex min-w-0 items-end gap-0.5 self-stretch -mb-2 overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y] custom-scrollbar" role="tablist" aria-label="Project files">
            {pages.map((name) => {
              const isActive = name === activePage;
              return (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => { if (name !== activePage) guard(onSelectPage)(name); }}
                  className={`flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-3 py-1.5 font-mono text-xs transition-colors ${
                    isActive
                      ? 'border-blue-400 bg-neutral-900 text-white'
                      : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
                  }`}
                >
                  {name === writingPage && <Loader2 className="animate-spin text-blue-400" size={11} aria-label="Writing" />}
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="flex-1"></div>
        {isEditing ? (
          <>
            {saveError && <span className="min-w-0 truncate text-xs text-red-400" role="alert" title={saveError}>{saveError}</span>}
            {isDirty && !saveError && (
              <span className="shrink-0 text-xs text-amber-300" title="Unsaved changes">
                <span className="hidden sm:inline">Unsaved changes</span>
                <span className="inline-block sm:hidden h-2 w-2 rounded-full bg-amber-400" aria-label="Unsaved changes" />
              </span>
            )}
            <button
              type="button"
              onClick={cancelEditing}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-400 hover:bg-white/10 hover:text-white"
              title={isDirty ? 'Discard your changes' : 'Stop editing'}
            >
              <X size={14} />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              onClick={saveEditing}
              disabled={saving || isGenerating || !isDirty}
              className="flex shrink-0 items-center gap-1.5 rounded-md bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              title={isGenerating ? 'Wait for the AI to finish before saving' : 'Save as a new version (Ctrl+S)'}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>Save</span>
            </button>
          </>
        ) : canEdit && (
          <button
            type="button"
            onClick={startEditing}
            disabled={isGenerating}
            className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            title={isGenerating ? 'Wait for the AI to finish before editing' : 'Edit this page\'s code'}
          >
            <Pencil size={14} />
            <span>Edit</span>
          </button>
        )}
        {code && !isEditing && (
          <button
            onClick={onCopy}
            className={`flex shrink-0 items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-all ${
              copied
                ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
            title="Copy to clipboard"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? 'Copied!' : 'Copy'}</span>
          </button>
        )}
      </div>
      <div className="relative flex flex-1 min-h-0">
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 min-w-0 overflow-auto overscroll-x-contain [touch-action:pan-x_pan-y] bg-black custom-scrollbar">
        {isEditing ? editorBody : code ? (
          <>
            {isGenerating && (!writingPage || writingPage === activePage) && (
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-blue-500/20 bg-black/95 px-4 py-1.5 text-[11px] font-medium uppercase tracking-wider text-blue-300 backdrop-blur-sm">
                <Loader2 className="animate-spin" size={12} />
                <span>{writingPage && writingPage !== 'index.html' ? `Streaming ${writingPage}` : 'Streaming'}</span>
              </div>
            )}
            {codeBody}
          </>
        ) : isGenerating ? (
          <div className="flex items-center justify-center h-full space-x-2.5 text-blue-400 font-mono text-sm">
            <Loader2 className="animate-spin" size={16} />
            <span>Generating...</span>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 font-mono text-sm">
            <Code2 size={36} className="mb-3 text-slate-500" />
            <span>{'// No code yet'}</span>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
