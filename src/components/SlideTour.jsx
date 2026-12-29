import '../styles/app/slide-tour.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildSlideTourSteps, setTourState, SLIDE_TOUR_INTRO, TOUR_GREETING } from '../lib/tourSteps';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY } from '../lib/config';
import useMediaQuery from '../hooks/useMediaQuery';
import useTourDialog from '../hooks/useTourDialog';
import useTitleSequence from '../hooks/useTitleSequence';
import { SplashArt } from './SplashScreen';
import NarrationButton from './tour/NarrationButton';
import TourScene from './tour/TourScenes';

// How long the introduction takes to leave (.is-leaving in slide-tour.css).
const LEAVE_MS = 480;
// And how long the whole tour takes to open onto the app (.is-finishing).
const FINISH_MS = 900;
// Skipping is the same idea, but quicker (.is-skipping).
const SKIP_MS = 400;

function Greeting({ onDone }) {
  const { index, phase } = useTitleSequence({ holds: [2300, 2900], startDelay: 400, reducedHold: 2200, onDone });
  return (
    <div className="slide-tour-greeting" aria-live="polite">
      <h1 id="slide-tour-title" className={`is-${phase}`}>{TOUR_GREETING[index]}</h1>
    </div>
  );
}

// The guided tour: a full window with the words on one side and an animated
// drawing of the app on the other (above the words on a phone, where the app is
// drawn as it looks on one). It opens on an introduction with the still splash
// picture and waits there for the start button.
// `greet` (straight after setup) plays the greeting titles first.
export default function SlideTour({ onClose, isForcedMobile = false, greet = false }) {
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isCompact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const steps = useMemo(() => buildSlideTourSteps({ isForcedMobile, isPhone, isCompact }), [isForcedMobile, isPhone, isCompact]);
  const [greeting, setGreeting] = useState(greet);
  // The introduction fades out (leaving) before the first step opens (opening,
  // until the person moves on, so coming back to it doesn't replay that).
  const [started, setStarted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [opening, setOpening] = useState(false);
  // On the way out: 'finishing' (Start building) or 'skipping' (Skip, Escape).
  const [exit, setExit] = useState(null);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [index, setIndex] = useState(0);
  const step = started ? steps[Math.min(index, steps.length - 1)] : SLIDE_TOUR_INTRO;
  const last = index >= steps.length - 1;
  const dialogRef = useRef(null);
  const trapTab = useTourDialog(dialogRef);

  // On opening, and whenever the focused button goes away (the greeting, Start the
  // tour, or Back on the way to the first slide), so the arrow keys keep working.
  useEffect(() => {
    if (!dialogRef.current.contains(document.activeElement)) dialogRef.current.focus({ preventScroll: true });
  }, [greeting, started, index]);

  useEffect(() => {
    if (!leaving || exit) return undefined;
    const timer = setTimeout(() => { setLeaving(false); setOpening(true); setStarted(true); }, LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving, exit]);
  const start = () => (reducedMotion ? setStarted(true) : setLeaving(true));

  // Marks both parts of the tour this one replaced (tourSteps.js).
  const markSeen = (state) => {
    setTourState(state, 'home');
    setTourState(state, 'build');
  };
  // The tour counts as seen at once, fades away over the app, then closes.
  const leave = (state, how) => {
    if (exit) return;
    markSeen(state);
    if (reducedMotion) onClose();
    else setExit(how);
  };
  const finish = () => leave('completed', 'finishing');
  const skip = () => leave('dismissed', 'skipping');
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    if (!exit) return undefined;
    const timer = setTimeout(() => onCloseRef.current(), exit === 'skipping' ? SKIP_MS : FINISH_MS);
    return () => clearTimeout(timer);
  }, [exit]);
  const go = (next) => {
    const target = Math.max(0, Math.min(steps.length - 1, next));
    if (target !== index) setOpening(false);
    setIndex(target);
  };

  const handleKeyDown = (event) => {
    // Already on its way out.
    if (exit) { event.preventDefault(); return; }
    if (greeting) {
      // Like the launch splash: these keys (or a click) skip ahead. There is
      // nothing to Tab to yet.
      if (['Escape', 'Enter', ' ', 'Tab'].includes(event.key)) event.preventDefault();
      if (['Escape', 'Enter', ' '].includes(event.key) && !event.repeat) setGreeting(false);
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); skip(); return; }
    if (!started) { trapTab(event); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1); return; }
    trapTab(event);
  };

  if (greeting) {
    return createPortal(
      <section
        key="greeting"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="slide-tour-title"
        className="slide-tour is-greeting"
        onKeyDown={handleKeyDown}
        // Not the second half of a double-click on setup's last button.
        onClick={(event) => { if (event.detail < 2) setGreeting(false); }}
      >
        <Greeting onDone={() => setGreeting(false)} />
      </section>, document.body,
    );
  }

  return createPortal(
    <section
      key="tour"
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="slide-tour-title"
      aria-describedby="slide-tour-text"
      className={`slide-tour${greet && !started && !leaving ? ' is-arriving' : ''}${leaving ? ' is-leaving' : ''}${opening ? ' is-opening' : ''}${exit ? ` is-${exit}` : ''}`}
      onKeyDown={handleKeyDown}
    >
      <header className="slide-tour-top">
        <img src="/appblips-wordmark-dark.svg" alt="AppBlips" width={1203} height={276} className="slide-tour-wordmark is-dark" draggable={false} />
        <img src="/appblips-wordmark-light.svg" alt="AppBlips" width={1203} height={276} className="slide-tour-wordmark is-light" draggable={false} />
        {!last && <button type="button" className="slide-tour-key" onClick={skip}>Skip</button>}
      </header>

      <div className="slide-tour-copy" aria-live="polite" aria-atomic="true">
        <div key={step.id} className="slide-tour-words">
          {started && <p className="sr-only">Step {index + 1} of {steps.length}</p>}
          <div className="slide-tour-title">
            <h1 id="slide-tour-title">{step.title}</h1>
            {step.audio && <NarrationButton src={step.audio} />}
          </div>
          <p id="slide-tour-text">{step.body}</p>
        </div>
      </div>

      <div className={`slide-tour-stage${started ? '' : ' is-splash'}`} aria-hidden="true">
        {started ? <TourScene key={step.id} id={step.id} isForcedMobile={isForcedMobile} /> : <SplashArt />}
      </div>

      <footer className="slide-tour-nav">
        {started ? (
          <>
            <div className="slide-tour-dots" role="group" aria-label="Tour steps">
              {steps.map((item, i) => (
                <button
                  type="button"
                  key={item.id}
                  className="slide-tour-dot"
                  aria-label={`Go to step ${i + 1}: ${item.title}`}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => go(i)}
                >
                  <span />
                </button>
              ))}
            </div>
            <div className="slide-tour-keys">
              {index > 0 && <button type="button" className="slide-tour-key" onClick={() => go(index - 1)}>Back</button>}
              <button type="button" className={`slide-tour-next${last ? ' is-last' : ''}`} onClick={() => (last ? finish() : go(index + 1))}>
                {last ? 'Start building' : 'Continue'}
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="slide-tour-next is-start" onClick={start}>Start the tour</button>
        )}
      </footer>
    </section>, document.body,
  );
}
