import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileCode2, FolderDown, Smartphone } from 'lucide-react';

// The preview toolbar's single download key. With one format (websites,
// games, plain apps, imported codebases) it downloads straight away; React
// apps can also leave as a Vite project, so there it opens a menu to pick
// the HTML file or the React project. A ghost key like the toolbar keys
// beside it; `showLabel` (no Publish key in the row) adds the "Export" label. The menu is
// position: fixed under the key because the toolbar row clips overflow on
// narrow widths.
export default function ExportButton({ onExportHtml, onExportReactProject = null, onBuildAndroid = null, disabled = false, showLabel = false, tip }) {
  const [menuOpen, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  const hasChoice = Boolean(onExportReactProject || onBuildAndroid);
  // The menu closes by itself once the app stops being a React app (undo).
  const open = menuOpen && hasChoice;

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewport = window.visualViewport;
    const vpWidth = viewport?.width || window.innerWidth;
    const menuWidth = Math.min(272, vpWidth - 16);
    const maxRight = Math.max(8, vpWidth - menuWidth - 8);
    setPosition({
      top: rect.bottom + 6,
      right: Math.min(maxRight, Math.max(8, window.innerWidth - rect.right)),
    });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (open && position) menuRef.current?.querySelector('[role="menuitem"]')?.focus();
  }, [open, position]);

  const onMenuKeyDown = (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])];
    const at = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
        : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  const pick = (fn) => {
    close();
    fn?.();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-tour="download"
        onClick={() => (hasChoice ? toggle() : onExportHtml?.())}
        disabled={disabled}
        className={`nav-btn nav-ghost${showLabel ? '' : ' nav-btn-icon'}${open ? ' nav-ghost-active' : ''}`}
        aria-label={hasChoice ? 'Download' : 'Export app'}
        aria-haspopup={hasChoice ? 'menu' : undefined}
        aria-expanded={hasChoice ? open : undefined}
        aria-controls={hasChoice && open ? menuId : undefined}
        data-tip={open ? undefined : (hasChoice ? 'Download as an HTML file or a React project' : tip || 'Download this app as an HTML file')}
        data-tip-align="end"
      >
        <Download size={16} />
        {showLabel && <span className="preview-key-label">Export</span>}
      </button>
      {open && position && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Download as"
          className="insert-menu export-menu"
          style={{
            top: position.top,
            right: position.right,
            maxWidth: 'calc(100vw - 16px)',
            maxHeight: 'calc(var(--app-viewport-height, 100dvh) - 100px)',
            overflowY: 'auto',
          }}
          onKeyDown={onMenuKeyDown}
        >
          <div className="insert-menu-heading">Download as</div>
          <button type="button" role="menuitem" className="insert-menu-item export-menu-item" onClick={() => pick(onExportHtml)}>
            <FileCode2 size={16} />
            <span>
              <span className="export-menu-title">HTML file</span>
              <span className="export-menu-detail">Opens in any browser. Ready to upload or share.</span>
            </span>
          </button>
          {onExportReactProject && (
            <button type="button" role="menuitem" className="insert-menu-item export-menu-item" onClick={() => pick(onExportReactProject)}>
              <FolderDown size={16} />
              <span>
                <span className="export-menu-title">React project (.zip)</span>
                <span className="export-menu-detail">For developers. Needs Node.js and npm install to run.</span>
              </span>
            </button>
          )}
          {onBuildAndroid && (
            <button type="button" role="menuitem" className="insert-menu-item export-menu-item" onClick={() => pick(onBuildAndroid)}>
              <Smartphone size={16} />
              <span>
                <span className="export-menu-title">Android app (.apk / .aab)</span>
                <span className="export-menu-detail">Build a signed Android app in App Publisher.</span>
              </span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
