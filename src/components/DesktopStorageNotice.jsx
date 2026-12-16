import { useEffect, useState } from 'react';
import { CircleAlert, X } from 'lucide-react';
import { onDesktopStorageError, dismissDesktopStorageError } from '../lib/desktop';

// Surfaces a failed save (lib/desktop.js writes to disk in the background,
// so the code that triggered it has already moved on; the browser version
// reports a full localStorage the same way). Shows the latest failure until
// dismissed.
export default function DesktopStorageNotice() {
  const [message, setMessage] = useState(null);

  useEffect(() => onDesktopStorageError(setMessage), []);

  if (!message) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] lg:bottom-4 left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-2rem)] max-w-lg flex items-start gap-3 rounded-xl border border-red-200 bg-surface px-4 py-3 shadow-xl text-sm text-slate-700"
    >
      <CircleAlert size={18} className="text-red-500 shrink-0 mt-0.5" />
      <span className="flex-1 min-w-0 wrap-break-word">{message}</span>
      <button
        type="button"
        onClick={dismissDesktopStorageError}
        className="text-slate-400 hover:text-slate-700 min-w-11 min-h-11 inline-flex items-center justify-center mr-[-0.5rem] my-[-0.5rem] ml-0 lg:min-w-0 lg:min-h-0 lg:block lg:p-1 lg:mr-[-0.25rem] lg:my-[-0.25rem] lg:ml-[-0.25rem] rounded-lg transition-colors"
        aria-label="Dismiss"
      >
        <X size={16} />
      </button>
    </div>
  );
}
