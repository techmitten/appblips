import { useLayoutEffect, useState } from 'react';

// Positioning engine for the phone tour: finds the step's anchor, keeps a
// spotlight rect on it, and docks the card as a sheet that doesn't cover it.
// Stays attached across pane switches, resizing, scrolling, the on-screen
// keyboard (visualViewport), and late-mounting anchors (e.g. Export appearing
// once a build lands).

const PAD = 6;       // spotlight <-> anchor

// Anchors like `apps`/`settings`/`help` exist twice (desktop nav + the hidden
// mobile drawer); the visible one is the one that counts. `names` is a
// fallback list: the first name with a visible element wins.
export function findTarget(names) {
  for (const name of [].concat(names)) {
    const element = [...document.querySelectorAll(`[data-tour="${name}"]`)]
      .find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (element) return element;
  }
  return null;
}

function sameGeometry(a, b) {
  if (!a || !b) return a === b;
  const keys = ['maxHeight', 'placement'];
  if (keys.some(k => a[k] !== b[k])) return false;
  const ta = a.target; const tb = b.target;
  if (!ta || !tb) return ta === tb;
  return ta.left === tb.left && ta.top === tb.top && ta.width === tb.width && ta.height === tb.height;
}

function viewportBox() {
  const vv = window.visualViewport;
  return {
    x: vv?.offsetLeft || 0,
    y: vv?.offsetTop || 0,
    width: vv?.width || window.innerWidth,
    height: vv?.height || window.innerHeight,
  };
}

function computeGeometry(element, card) {
  const vp = viewportBox();
  const cardHeight = card ? Math.max(card.scrollHeight, card.offsetHeight) : 260;
  const rect = element?.getBoundingClientRect();
  const visible = rect && rect.width > 0 && rect.height > 0
    && rect.bottom > vp.y && rect.top < vp.y + vp.height;

  let target = null;
  if (visible) {
    const left = Math.max(vp.x + PAD, rect.left - PAD);
    const top = Math.max(vp.y + PAD, rect.top - PAD);
    const right = Math.min(vp.x + vp.width - PAD, rect.right + PAD);
    const bottom = Math.min(vp.y + vp.height - PAD, rect.bottom + PAD);
    target = { left: Math.round(left), top: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) };
  }

  // The card docks as a full-width sheet, so only the spotlight moves. It sits
  // at the bottom unless that would cover the anchor (the prompt dock and mode
  // key live at the bottom of a phone screen) and docking on top leaves it
  // fully clear. A screen-filling anchor (the preview) keeps the bottom sheet,
  // so its toolbar and the Chat/Preview switch stay visible.
  const maxHeight = Math.round(vp.height * 0.6);
  const sheetHeight = Math.min(cardHeight, maxHeight);
  const coversBottom = target && target.top + target.height > vp.y + vp.height - sheetHeight;
  const clearOnTop = target && target.top >= vp.y + sheetHeight;
  return { target, placement: coversBottom && clearOnTop ? 'sheet-top' : 'sheet', maxHeight };
}

export default function useTourGeometry({ targets, cardRef, stepKey }) {
  // Joined so a fresh-but-equal array never re-subscribes every listener.
  const targetKey = [].concat(targets).join('|');
  const [geometry, setGeometry] = useState(null);

  useLayoutEffect(() => {
    let frame;
    let observed = null;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const resizeObserver = new ResizeObserver(() => schedule());

    const measure = () => {
      const element = findTarget(targetKey.split('|'));
      // Re-point the observer when the visible anchor changes (pane switch,
      // breakpoint crossing, Export mounting after a build).
      if (element !== observed) {
        if (observed) resizeObserver.unobserve(observed);
        if (element) resizeObserver.observe(element);
        observed = element;
      }
      const next = computeGeometry(element, cardRef.current);
      setGeometry(previous => (sameGeometry(previous, next) ? previous : next));
    };
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }

    resizeObserver.observe(document.documentElement);
    if (cardRef.current) resizeObserver.observe(cardRef.current);

    // The pane switch for this step was committed in the same tick; wait one
    // frame so the anchor has its real layout, then bring it on screen.
    const scrollFrame = requestAnimationFrame(() => {
      const element = findTarget(targetKey.split('|'));
      const rect = element?.getBoundingClientRect();
      if (rect && (rect.top < 0 || rect.bottom > window.innerHeight)) {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
      }
      measure();
    });

    // Cheap catch-all for anchors that mount/unmount or change size via class
    // toggles without resizing the document.
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-tour', 'hidden'] });

    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    document.addEventListener('transitionend', schedule, true);
    document.addEventListener('animationend', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      document.removeEventListener('transitionend', schedule, true);
      document.removeEventListener('animationend', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [targetKey, cardRef, stepKey]);

  return geometry;
}
