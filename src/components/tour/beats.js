import { useEffect, useState } from 'react';
import { Box, FileText, Gamepad2, Layers, Lock, Monitor, Search, Smartphone, Sparkles } from 'lucide-react';
import useMediaQuery from '../../hooks/useMediaQuery';

// A scene is a list of beats. useBeats walks through them, holds the last one,
// then starts over; the scene decides what each beat looks like and CSS
// transitions do the moving. With reduced motion it stays on the last beat,
// (or on `still`), so that beat must read as the finished picture.
export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');

export function useBeats(durations, still = durations.length - 1) {
  const reduced = useReducedMotion();
  const last = durations.length - 1;
  const [{ beat, loop }, setState] = useState({ beat: 0, loop: 0 });
  const wait = durations[beat];
  useEffect(() => {
    if (reduced) return undefined;
    const timer = setTimeout(() => {
      setState((now) => (now.beat < last ? { ...now, beat: now.beat + 1 } : { beat: 0, loop: now.loop + 1 }));
    }, wait);
    return () => clearTimeout(timer);
  }, [reduced, beat, loop, last, wait]);
  return reduced ? { beat: still, loop: 0 } : { beat, loop };
}

export const on = (condition, name = 'is-on') => (condition ? ` ${name}` : '');

export const STUDIOS = [
  ['app', Box, 'App', 'an app'], ['website', Monitor, 'Website', 'a website'],
  ['game', Gamepad2, 'Game', 'a game'], ['agent', Layers, 'Agent', 'Agent'], ['document', FileText, 'Document', 'a PDF'],
];

// Before a studio is picked: the page asks for one and Send stays off.
export const NO_PICK = 'none';

// What the drawings say. Both sets act out the same project.
export const IDEA = 'A tip calculator. I enter the bill, pick a tip and it shows what each person pays.';
export const CHANGE = 'Make the total card dark and the amount bigger.';
export const NEW_TITLE = 'Dinner Splitter';
export const LOOKS = { 1: 'plain', 2: 'dark', 3: 'warm' };

// The last slide: what each studio makes, and the prompt box waiting for an idea.
export const FIRST_IDEA = 'What will you build first?';

// Publish's options: icon, label, on by default.
export const SITE_OPTIONS = [
  [Search, 'Let search engines find this site', true], [Smartphone, 'Prompt visitors to install as an app', false],
  [Sparkles, 'Show “Remix on AppBlips” widget', true], [Lock, 'Password protect this site', false],
];
