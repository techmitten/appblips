import '../styles/app/slide-tour.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildSlideTourSteps, setTourState, SLIDE_TOUR_INTRO } from '../lib/tourSteps';
import useTourDialog from '../hooks/useTourDialog';
import TourScene from './tour/TourScenes';

// The tour on computers and tablets: a full window with the words on one side
// and an animated drawing of the app on the other. It opens on an introduction
// and waits there for the start button. Phones get GuidedTour.
export default function SlideTour({ onClose, isForcedMobile = false }) {
  const steps = useMemo(() => buildSlideTourSteps({ isForcedMobile }), [isForcedMobile]);
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const step = started ? steps[Math.min(index, steps.length - 1)] : SLIDE_TOUR_INTRO;
  const last = index >= steps.length - 1;
  const dialogRef = useRef(null);
  const trapTab = useTourDialog(dialogRef);

  // On opening, and whenever the focused button goes away (Start the
  // tour, or Back on the way to the first slide), so the arrow keys keep working.
  useEffect(() => {
    if (!dialogRef.current.contains(document.activeElement)) dialogRef.current.focus({ preventScroll: true });
  }, [started, index]);

  // Both phone parts count as seen too: this covers them.
  const close = (state) => {
    setTourState(state, 'home');
    setTourState(state, 'build');
    onClose();
  };
  const go = (next) => setIndex(Math.max(0, Math.min(steps.length - 1, next)));

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close('dismissed'); return; }
    if (!started) { trapTab(event); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1); return; }
    trapTab(event);
  };

  return createPortal(
    <section
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="slide-tour-title"
      aria-describedby="slide-tour-text"
      className="slide-tour"
      onKeyDown={handleKeyDown}
    >
      <header className="slide-tour-top">
        <img src="/appblips-wordmark-dark.svg" alt="AppBlips" width={1203} height={276} className="slide-tour-wordmark is-dark" draggable={false} />
        <img src="/appblips-wordmark-light.svg" alt="AppBlips" width={1203} height={276} className="slide-tour-wordmark is-light" draggable={false} />
        <button type="button" className="slide-tour-key" onClick={() => close('dismissed')}>Skip</button>
      </header>

      <div className="slide-tour-copy" aria-live="polite" aria-atomic="true">
        <div key={step.id} className="slide-tour-words">
          {started && <p className="sr-only">Step {index + 1} of {steps.length}</p>}
          <h1 id="slide-tour-title">{step.title}</h1>
          <p id="slide-tour-text">{step.body}</p>
        </div>
      </div>

      <div className="slide-tour-stage" aria-hidden="true">
        <TourScene key={step.id} id={step.id} />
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
              <button type="button" className="slide-tour-next" onClick={() => (last ? close('completed') : go(index + 1))}>
                {last ? 'Start building' : 'Continue'}
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="slide-tour-next is-start" onClick={() => setStarted(true)}>Start the tour</button>
        )}
      </footer>
    </section>, document.body,
  );
}
