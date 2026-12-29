import '../styles/app/build-ready-toast.css';
import { useEffect, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';
import { WIDE_LAYOUT_QUERY } from '../lib/config';
import { shouldOfferBuildTour } from '../lib/tourSteps';
import useMediaQuery from '../hooks/useMediaQuery';

// "Your build is ready" on phones and tablets, where the preview is on another
// screen: a toast that opens it. Floats over the workspace instead of pushing
// it down, and fades away if ignored. The desktop layout shows the preview
// beside the chat already, so it gets nothing.
const INVITE_TIMEOUT_MS = 20000;
// Must match the .tour-invite.is-leaving animation duration in build-ready-toast.css.
const INVITE_FADE_MS = 400;

export default function BuildReadyToast({ onPreview, mobileView = 'chat', building = false, buildReadyKey = null }) {
  // The toast waits while building or while Preview is already open.
  const wideScreen = useMediaQuery(WIDE_LAYOUT_QUERY);
  const held = wideScreen || building || mobileView === 'preview';
  const [mobileVisible, setMobileVisible] = useState(() => shouldOfferBuildTour());
  const [prevBuildKey, setPrevBuildKey] = useState(null);
  const [dismissedBuildKey, setDismissedBuildKey] = useState(null);
  const asideRef = useRef(null);
  const [leaving, setLeaving] = useState(false);
  // Hovering or focusing the toast pauses the countdown, so it cannot vanish
  // from under someone who is reading or about to click it.
  const [paused, setPaused] = useState(false);

  // On mobile/Android, show the "Preview" suggestion after every completed
  // build while on Chat (including the first build and after the tour was
  // completed or dismissed). If Preview is already open when it finishes,
  // mark it seen so it doesn't pop up later when returning to Chat.
  if (buildReadyKey !== prevBuildKey) {
    setPrevBuildKey(buildReadyKey);
    if (buildReadyKey != null && !wideScreen) {
      setLeaving(false);
      if (mobileView === 'preview') setDismissedBuildKey(buildReadyKey);
    }
  }

  const visible = buildReadyKey != null ? buildReadyKey !== dismissedBuildKey : mobileVisible;

  useEffect(() => {
    if (!visible || held || paused || leaving) return;
    const timer = setTimeout(() => setLeaving(true), INVITE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [visible, held, paused, leaving]);

  // On a phone/tablet the toast sits above the prompt dock, whose height changes
  // as the prompt grows, so track it instead of guessing. BuildPanel may mount
  // asynchronously after this, so watch the DOM until it appears.
  const shown = visible && !held;
  useEffect(() => {
    const aside = asideRef.current;
    if (!aside) return;
    if (!shown) {
      aside.style.removeProperty('--tour-invite-bottom');
      return;
    }
    let observedComposer = null;
    const resizeObserver = new ResizeObserver(() => update());
    const update = () => {
      const composer = document.querySelector('.build-panel-composer');
      if (composer !== observedComposer) {
        if (observedComposer) resizeObserver.unobserve(observedComposer);
        if (composer) resizeObserver.observe(composer);
        observedComposer = composer;
      }
      // Hidden while the Preview view is showing; then the toast rests at the screen edge.
      if (!composer || !composer.offsetParent) {
        aside.style.removeProperty('--tour-invite-bottom');
        return;
      }
      const height = window.innerHeight - composer.getBoundingClientRect().top;
      aside.style.setProperty('--tour-invite-bottom', `${Math.max(0, Math.round(height)) + 10}px`);
    };
    update();
    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    window.addEventListener('resize', update);
    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [shown]);

  // Unmount after the fade. A timer rather than animationend so it still
  // finishes when reduced-motion turns the animation off.
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => {
      if (buildReadyKey != null) {
        setDismissedBuildKey(buildReadyKey);
      } else {
        setMobileVisible(false);
      }
      setLeaving(false);
    }, INVITE_FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, buildReadyKey]);

  if (!visible || held) return null;
  const dismiss = () => {
    if (buildReadyKey != null) {
      setDismissedBuildKey(buildReadyKey);
    } else {
      setMobileVisible(false);
    }
  };
  const accept = () => {
    dismiss();
    onPreview?.();
  };
  return (
    <aside
      ref={asideRef}
      className={`tour-invite bg-surface text-slate-900${leaving ? ' is-leaving' : ''}`}
      aria-label="Your build is ready"
      inert={leaving || undefined}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}
    >
      <span className="tour-invite-icon" aria-hidden="true">
        <Play size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight">Your build is ready</p>
        <p className="text-xs text-slate-600 mt-0.5">
          Tap to view it live.
        </p>
      </div>
      <button type="button" onClick={accept} className="tour-button tour-button-primary bg-brand brand-fill-text text-white hover:bg-brand-hover">
        Preview
      </button>
      <button type="button" onClick={dismiss} className="tour-close text-slate-500 hover:bg-slate-100" aria-label="Dismiss preview prompt"><X size={16} /></button>
    </aside>
  );
}
