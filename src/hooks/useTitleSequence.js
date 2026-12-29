import { useEffect, useRef, useState } from 'react';

// Full-screen titles that fade in and out one after another, then hand over:
// onboarding's greeting and the lines before the first tour. `holds` is how
// long each title stays up, in ms. The CSS fades (0.6s out) must fit in the gap.
// With reduced motion the titles just swap, each held for `reducedHold`.
const GAP_MS = 750;
const END_MS = 700;

export default function useTitleSequence({ holds, startDelay = 0, reducedHold = 900, onDone }) {
  const [plan] = useState(() => {
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const events = [];
    let at = reduced ? 0 : startDelay;
    holds.forEach((hold, index) => {
      if (!reduced || index > 0) events.push([at, { index, phase: 'in' }]);
      at += reduced ? reducedHold : hold;
      if (reduced) return;
      events.push([at, { index, phase: 'out' }]);
      at += index === holds.length - 1 ? END_MS : GAP_MS;
    });
    return { reduced, events, end: at };
  });
  const [title, setTitle] = useState({ index: 0, phase: plan.reduced ? 'in' : 'init' });
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    const timers = plan.events.map(([at, next]) => setTimeout(() => setTitle(next), at));
    timers.push(setTimeout(() => onDoneRef.current?.(), plan.end));
    return () => timers.forEach(clearTimeout);
  }, [plan]);
  return title;
}
