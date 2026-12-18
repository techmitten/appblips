import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, ChevronDown, Check } from 'lucide-react';
import Modal, { ModalCloseButton } from './Modal';
import { Button } from './ui/Button';
import useEnhancedWebsites, { setEnhancedWebsites, setEnhancedStyle } from '../hooks/useEnhancedWebsites';
import { ENHANCED_STYLES, findEnhancedStyle } from '../lib/enhancedWebsites';

// A style's preview, drawn in code from its palette and type: no pictures.
function StylePreview({ style }) {
  const [bg, surface, text, accent] = style.swatches;
  return (
    <div aria-hidden="true" className="relative h-24 w-full overflow-hidden rounded-xl border border-black/10" style={{ background: bg }}>
      <div className="absolute left-3 top-3 right-3 flex items-center justify-between">
        <span className="h-1.5 w-8 rounded-full" style={{ background: text, opacity: 0.8 }} />
        <span className="h-3.5 w-10 rounded-full" style={{ background: accent }} />
      </div>
      <div className="absolute left-3 bottom-3 leading-none" style={{ color: text, fontFamily: style.previewFont, fontWeight: style.previewWeight, fontStyle: style.previewItalic ? 'italic' : 'normal', letterSpacing: style.previewTracking || '-0.03em', fontSize: 28 }}>
        Aa
      </div>
      <div className="absolute right-3 bottom-3 h-10 w-16 rounded-lg" style={{ background: surface, boxShadow: '0 4px 14px rgb(0 0 0 / 0.18)' }}>
        <span className="absolute left-2 top-2 h-1 w-8 rounded-full" style={{ background: text, opacity: 0.55 }} />
        <span className="absolute left-2 top-4.5 h-1 w-5 rounded-full" style={{ background: text, opacity: 0.3 }} />
        <span className="absolute right-2 bottom-2 h-2.5 w-2.5 rounded-full" style={{ background: accent }} />
      </div>
    </div>
  );
}

const AUTO_PREVIEW = { swatches: ['linear-gradient(135deg,#f4f1ea 0%,#0e0f12 50%,#f6d9c6 100%)', '#ffffff', '#ffffff', '#e8572f'], previewFont: 'inherit', previewWeight: 600 };

function StylePickerModal({ style, onPick, onClose }) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const options = [{ id: 'auto', label: 'Auto', blurb: 'The AI picks the style that fits each website best.', ...AUTO_PREVIEW }, ...ENHANCED_STYLES];
  return (
    <Modal
      zIndex={80}
      cardClass="w-full max-w-3xl bg-surface rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-scale-in flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[90vh]"
      cardProps={{ role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'enhanced-style-title' }}
    >
      <div className="shrink-0 px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-4">
        <div>
          <h2 id="enhanced-style-title" className="text-base 2xl:text-lg font-semibold text-slate-900">Enhanced website style</h2>
          <p className="mt-0.5 text-xs text-slate-500">Styles modeled on today&apos;s most popular web designs. Your prompt always wins: name colors or fonts and the AI uses yours.</p>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>
      <div role="radiogroup" aria-labelledby="enhanced-style-title" className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 overflow-y-auto">
        {options.map((option) => {
          const selected = option.id === style;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onPick(option.id)}
              className={`group text-left rounded-2xl border-2 p-2.5 cursor-pointer transition-colors ${selected ? 'border-indigo-500 bg-indigo-50/60' : 'border-slate-200 hover:border-slate-300'}`}
            >
              <StylePreview style={option} />
              <div className="mt-2.5 px-1 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900">{option.label}</div>
                  <div className="mt-0.5 text-xs leading-snug text-slate-500">{option.blurb}</div>
                </div>
                {selected && <Check size={16} className="mt-0.5 shrink-0 text-indigo-600" aria-hidden="true" />}
              </div>
            </button>
          );
        })}
      </div>
      <div className="shrink-0 bg-slate-50 px-6 py-4 flex justify-end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}

// The Website Studio composer's Enhanced key: the sparkle switches Enhanced
// websites on and off; while on, the style key next to it opens the style
// picker. Applies to the next new website (and keeps its polish in edits).
export default function EnhancedWebsiteControl({ disabled = false }) {
  const { on, style } = useEnhancedWebsites();
  const [pickerOpen, setPickerOpen] = useState(false);
  const styleLabel = style === 'auto' ? 'Auto' : findEnhancedStyle(style)?.label || 'Auto';
  const title = on
    ? 'Enhanced websites are on: new websites are designed after today\'s most popular web designs. Click to turn off.'
    : 'Turn on Enhanced websites: new websites are designed after today\'s most popular web designs.';

  return (
    <>
      <button
        type="button"
        onClick={() => setEnhancedWebsites(!on)}
        disabled={disabled}
        aria-pressed={on}
        aria-label={title}
        title={title}
        className="chat-mode-option prompt-enhanced"
      >
        <Sparkles size={16} aria-hidden="true" />
        <span className="hidden sm:inline">Enhanced</span>
      </button>
      {on && (
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-label={`Enhanced website style: ${styleLabel}. Click to choose another style.`}
          title="Choose the Enhanced website style"
          className="chat-mode-option prompt-enhanced-style"
        >
          <span className="max-w-28 truncate">{styleLabel}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
      {pickerOpen && createPortal(
        <StylePickerModal
          style={style}
          onPick={(id) => setEnhancedStyle(id)}
          onClose={() => setPickerOpen(false)}
        />,
        document.body
      )}
    </>
  );
}
