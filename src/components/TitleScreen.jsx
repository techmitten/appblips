import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { SplashBackdrop } from './SplashArt';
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
      <SplashBackdrop />
      <div className="title-screen-content">
        {/* The logo: its line draws itself, then its dot blips. */}
        <svg viewBox="90 120 360 230" className="title-screen-mark" aria-hidden="true">
          <path
            className="title-screen-line"
            pathLength="1"
            d="M126 318C150 214 214 196 250 262S344 352 374 236"
          />
          <circle className="title-screen-ring" cx="390" cy="196" r="38" />
          <circle className="title-screen-ring is-second" cx="390" cy="196" r="38" />
          <circle className="title-screen-dot" cx="390" cy="196" r="38" />
        </svg>
        <h1 id="title-screen-name" className="title-screen-name">App<b>Blips</b></h1>
        <p id="title-screen-tagline" className="title-screen-tagline">Describe an idea. Watch it come to life.</p>
        <button type="button" className="title-screen-start" onClick={() => dialogRef.current.close()}>
          Start <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
