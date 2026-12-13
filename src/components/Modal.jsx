import { X } from 'lucide-react';
import { Button } from './ui/Button';

const DEFAULT_SCRIM_CLASS = 'fixed inset-0 bg-scrim backdrop-blur-sm flex items-center justify-center p-4';
const DEFAULT_CARD_CLASS = 'w-full max-w-md xl:max-w-lg 2xl:max-w-xl bg-surface rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-scale-in';

// Shared scrim + card shell for the app's modals. `zIndex` is applied inline
// (Tailwind can't generate dynamic z-[n] classes), and `scrimClass` /
// `cardClass` replace the defaults wholesale for the few modals whose shell
// differs (Settings, ProjectsList).
export default function Modal({
  zIndex = 60,
  scrimClass = DEFAULT_SCRIM_CLASS,
  cardClass = DEFAULT_CARD_CLASS,
  cardProps,
  children,
}) {
  return (
    <div className={`modal-scrim ${scrimClass}`} style={{ zIndex }}>
      <div className={`modal-card ${cardClass}`} {...cardProps}>
        {children}
      </div>
    </div>
  );
}

export function ModalCloseButton({ onClick, label = 'Close', disabled = false }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="text-slate-400 hover:text-slate-600 hover:bg-slate-50"
    >
      <X size={18} />
    </Button>
  );
}
