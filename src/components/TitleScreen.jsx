import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import '../styles/app/title-screen.css';

const FADE_MS = 420; // matches .title-screen's transition

/**
 * The title screen shown on every launch, unless turned off in Settings →
 * Appearance. It stays until Start (or Escape) is pressed. A modal dialog, so
 * the app loading behind it can't be reached. `onStart` runs as it closes and
 * begins to fade, `onDone` once it is gone.
 */
export default function TitleScreen({ onStart, onDone }) {
  const [leaving, setLeaving] = useState(false);
  const dialogRef = useRef(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  // Opening it focuses Start, so Enter or Space starts right away.
  useEffect(() => {
    if (!dialogRef.current.open) dialogRef.current.showModal();
  }, []);

  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => onDoneRef.current?.(), FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  // Closed by Start or Escape. The CSS keeps it on screen for the fade.
  const handleClose = () => {
    setLeaving(true);
    onStart?.();
  };

  return (
    <dialog
      ref={dialogRef}
      className={`title-screen splash-root${leaving ? ' is-leaving' : ''}`}
      aria-labelledby="title-screen-name"
      aria-describedby="title-screen-tagline"
      onClose={handleClose}
      inert={leaving}
    >
      <div className="title-screen-content">
        {/* The wordmark: a dotless i, so its red dot can blip on its own. */}
        <h1 id="title-screen-name" className="title-screen-name" aria-label="AppBlips">
          <span aria-hidden="true">
            AppBl
            <span className="title-screen-i">
              ı
              <span className="title-screen-ring" />
              <span className="title-screen-ring is-second" />
              <span className="title-screen-dot" />
            </span>
            ps
          </span>
        </h1>
        <p id="title-screen-tagline" className="title-screen-tagline">Ship your ideas.</p>
        <button type="button" className="title-screen-start" onClick={() => dialogRef.current.close()}>
          Start <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
