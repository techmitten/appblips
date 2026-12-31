import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import useAnchoredList from '../hooks/useAnchoredList';
import useCompactLayout from '../hooks/useCompactLayout';
import MobilePickerModal from './MobilePickerModal';
import '../styles/app/model-combobox.css';

// Every whitespace-separated term must appear in the model's name or id,
// so "claude sonnet" or "gpt mini" narrow things down naturally.
function filterModels(models, query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return models;
  return models.filter((m) => {
    const haystack = `${m.label} ${m.id}`.toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}

// `canOpen`, when given, is asked before the list opens; returning false keeps
// it closed (the caller explains why, e.g. no API key yet). A model with an
// empty id is a "none picked" choice, listed by its label alone.
export default function ModelCombobox({ value, onChange, models, loading = false, allowCustom = false, placeholder = 'Select a model…', canOpen, browseWithoutKeyboard = false, inputLabel, invalid, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();
  const compact = useCompactLayout();
  const [position, place] = useAnchoredList(wrapRef, listRef, open && !compact);

  const selected = models.find((m) => m.id === value);
  const results = useMemo(() => {
    const matches = filterModels(models, query);
    const custom = query.trim();
    return allowCustom && custom && !models.some((model) => model.id === custom)
      ? [...matches, { id: custom, label: `Use “${custom}”` }]
      : matches;
  }, [models, query, allowCustom]);

  const openList = () => {
    if (disabled || open || canOpen?.() === false) return;
    if (!compact) place();
    setQuery('');
    setActive(Math.max(0, models.findIndex((m) => m.id === value)));
    setOpen(true);
  };

  const close = () => {
    if (compact) searchRef.current?.blur();
    setOpen(false);
    setQuery('');
  };

  const choose = (model) => {
    onChange(model.id);
    close();
  };

  const toggleList = () => {
    if (open) {
      close();
      return;
    }
    if (!compact && !browseWithoutKeyboard) inputRef.current?.focus();
    openList();
  };

  useEffect(() => {
    if (!open || compact) return undefined;
    const onPointerDown = (e) => {
      if (wrapRef.current?.contains(e.target) || listRef.current?.contains(e.target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, compact]);

  // Keep the selected row visible when opening the centered mobile picker.
  useEffect(() => {
    if (!open || !compact) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'center' });
    // Only on open, not every keystroke while filtering.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, compact]);

  // Keep the keyboard-highlighted row visible while arrowing through the list.
  useEffect(() => {
    if (!open || compact) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, compact]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openList();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (results.length ? (i + step + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      if (results[active]) choose(results[active]);
    } else if (e.key === 'Escape') {
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close();
    }
  };

  const inputValue = !compact && open ? query : selected?.label || value || '';
  const inputPlaceholder = loading
    ? 'Loading models…'
    : !compact && open ? (selected?.label || 'Search models…') : placeholder;
  const activeDescendant = open && results[active] ? `${listId}-${active}` : undefined;
  const modelCount = models.filter((m) => m.id).length;
  const mobileSubtitle = loading
    ? 'Loading models…'
    : modelCount
      ? (query.trim() ? `${results.filter((m) => m.id).length} of ${modelCount}` : `${modelCount} ${modelCount === 1 ? 'model' : 'models'}`)
      : allowCustom ? 'Type a model ID below' : undefined;

  const optionItems = results.length === 0 ? (
    <li className="model-combobox-empty">
      {loading ? <><Loader2 size={15} className="animate-spin" aria-hidden="true" /> Loading models…</> : `No models match “${query}”`}
    </li>
  ) : results.map((m, i) => (
    <li
      key={m.id}
      id={`${listId}-${i}`}
      data-index={i}
      role="option"
      aria-selected={m.id === value}
      className={`model-combobox-option${!compact && i === active ? ' is-active' : ''}${m.id === value ? ' is-selected' : ''}`}
      onMouseMove={compact ? undefined : () => { if (i !== active) setActive(i); }}
      onClick={() => choose(m)}
    >
      <span className="model-combobox-text">
        <span className="model-combobox-label">{m.label}</span>
        {m.id && <span className="model-combobox-id">{m.id}</span>}
      </span>
      {m.id === value && <Check size={compact ? 18 : 14} className="model-combobox-check" />}
    </li>
  ));

  return (
    <div ref={wrapRef} className={`model-combobox${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}>
      <Search size={15} className="model-combobox-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        readOnly={compact}
        disabled={disabled}
        aria-label={inputLabel}
        aria-invalid={invalid || undefined}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={compact ? undefined : activeDescendant}
        value={inputValue}
        placeholder={inputPlaceholder}
        onChange={compact ? undefined : (e) => { if (!open) { if (canOpen?.() === false) return; place(); setOpen(true); } setQuery(e.target.value); setActive(0); }}
        onFocus={compact ? undefined : openList}
        onClick={openList}
        onKeyDown={onKeyDown}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        className="model-combobox-toggle"
        aria-label={open ? 'Close model list' : 'Open model list'}
        onClick={toggleList}
      >
        <ChevronDown size={16} />
      </button>

      {open && compact && (
        <MobilePickerModal
          title={inputLabel || 'Select a model'}
          subtitle={mobileSubtitle}
          listId={listId}
          listLabel={inputLabel || 'Models'}
          listRef={listRef}
          searchInputRef={searchRef}
          onClose={close}
          search={{
            label: 'Search models',
            placeholder: allowCustom ? 'Search models or enter an ID…' : 'Search models…',
            value: query,
            activeDescendant,
            onChange: (e) => { setQuery(e.target.value); setActive(0); },
            onKeyDown,
            onClear: () => { setQuery(''); setActive(0); searchRef.current?.focus(); },
          }}
        >
          {optionItems}
        </MobilePickerModal>
      )}

      {open && !compact && position && createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="model-combobox-list"
          style={{ position: 'fixed', ...position }}
          onMouseDown={(e) => e.preventDefault() /* keep focus in the input */}
        >
          {optionItems}
        </ul>,
        document.body,
      )}
    </div>
  );
}
