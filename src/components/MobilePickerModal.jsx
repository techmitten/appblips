import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import '../styles/app/model-combobox.css';

// Centered, safe-area-aware, scrollable picker dialog for Android/mobile/touch
// layouts. Follows --app-viewport-top / --app-viewport-height so it stays
// centered in the visible area whether the soft keyboard is closed or open.
export default function MobilePickerModal({
  title,
  subtitle,
  listId,
  listLabel,
  listRef,
  search,
  searchInputRef,
  onClose,
  children,
}) {
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    // Capture phase so Escape (and Android's back button) closes only this
    // picker instead of dismissing Settings or onboarding underneath.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return createPortal(
    <div
      className="mobile-picker-scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="mobile-picker-dialog"
      >
        <div className="mobile-picker-header">
          <div className="mobile-picker-heading">
            <h3 id={titleId} className="mobile-picker-title">{title}</h3>
            {subtitle && <p className="mobile-picker-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="mobile-picker-close"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        {search && (
          <div className="mobile-picker-search">
            <Search size={18} className="mobile-picker-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label={search.label || 'Search'}
              aria-controls={listId}
              aria-activedescendant={search.activeDescendant}
              value={search.value}
              placeholder={search.placeholder}
              onChange={search.onChange}
              onKeyDown={search.onKeyDown}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="done"
              spellCheck={false}
            />
            {search.value && (
              <button
                type="button"
                className="mobile-picker-clear"
                aria-label="Clear search"
                onClick={search.onClear}
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}

        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={listLabel || title}
          className="mobile-picker-list"
        >
          {children}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
