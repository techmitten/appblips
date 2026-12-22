import { useEffect, useId } from 'react';
import Modal, { ModalCloseButton } from './Modal';
import { Button } from './ui/Button';

// Generic header/body/footer confirmation dialog (delete app, start new app).
// `children` is the message body; `confirmClass` styles the confirm button.
// An optional secondary action (e.g. "Discard changes") sits between Cancel
// and the confirm button.
export default function ConfirmModal({
  title,
  subtitle,
  onClose,
  onConfirm,
  confirmLabel,
  cancelLabel = 'Cancel',
  secondaryLabel,
  onSecondary,
  busyLabel,
  busy = false,
  confirmDisabled = false,
  confirmClass,
  icon: Icon,
  zIndex = 70,
  children,
}) {
  const titleId = useId();
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) {
        event.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  return (
    <Modal
      zIndex={zIndex}
      cardClass="w-full max-w-md xl:max-w-lg 2xl:max-w-xl bg-surface rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-scale-in flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[90vh]"
      cardProps={{ role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': titleId }}
    >
      <div className="shrink-0 px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-base 2xl:text-lg font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-sm text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <ModalCloseButton onClick={onClose} disabled={busy} />
      </div>
      <div className="p-6 space-y-4 overflow-y-auto">
        {children}
      </div>
      <div className="shrink-0 bg-slate-50 px-6 py-4 flex flex-wrap justify-end gap-2 sm:gap-3">
        <Button
          variant="ghost"
          onClick={onClose}
          disabled={busy}
          className="font-medium hover:bg-transparent"
        >
          {cancelLabel}
        </Button>
        {secondaryLabel && (
          <Button
            variant="ghost-destructive"
            onClick={onSecondary}
            disabled={busy}
          >
            {secondaryLabel}
          </Button>
        )}
        <Button
          onClick={onConfirm}
          disabled={busy || confirmDisabled}
          className={confirmClass}
        >
          {Icon && <Icon size={14} />}
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
