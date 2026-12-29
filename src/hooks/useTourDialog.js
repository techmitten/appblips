import { useEffect } from 'react';

// What both tours need to be a modal: the app behind goes inert, focus returns
// to whatever launched the tour (or a sensible header control) when it closes,
// and Tab stays inside. Returns the Tab handler; the caller focuses the dialog
// itself, once it is visible.
export default function useTourDialog(dialogRef) {
  useEffect(() => {
    const root = document.getElementById('root');
    const previousInert = root?.inert;
    const previousFocus = document.activeElement;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = previousInert;
      const menu = document.querySelector('[data-tour="menu"]');
      const fallback = menu?.getBoundingClientRect().width ? menu : document.querySelector('[data-tour="help"]');
      const restore = previousFocus?.isConnected && previousFocus !== document.body && !previousFocus.closest('[inert]') ? previousFocus : fallback;
      restore?.focus({ preventScroll: true });
    };
  }, []);

  return (event) => {
    if (event.key !== 'Tab') return;
    const dialog = dialogRef.current;
    const buttons = [...dialog.querySelectorAll('button:not(:disabled)')];
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
      event.preventDefault(); first.focus();
    }
  };
}
