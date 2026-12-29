// Guided-tour content and persistence. Pure, so the step lists can be
// reasoned about (and tested) without React or the DOM.
//
// One slide tour with drawn scenes, so it needs no build. Phones get their own
// drawings of the same steps. It replaced a tour in two parts (home, build)
// that each remembered whether it was seen; the slide tour marks both.

import { safeStorage } from './config.js';

// The build tour keeps the key of the single tour it grew out of (bumped
// from v1 when that was rewritten), so people who already finished or
// dismissed it aren't offered it again. The home tour is new.
// fixed AppBlips id: kept so finished tours survive any rename.
export const TOUR_KEY = 'appblips-tour-v2';
export const HOME_TOUR_KEY = 'appblips-tour-home-v1';
const TOUR_KEYS = { build: TOUR_KEY, home: HOME_TOUR_KEY };

// 'dismissed' | 'completed' | null (never seen), per part: 'home' | 'build'.
export function getTourState(part = 'build') {
  try { return safeStorage('local')?.getItem(TOUR_KEYS[part]) ?? null; }
  catch { return null; }
}

export function setTourState(state, part = 'build') {
  try { safeStorage('local')?.setItem(TOUR_KEYS[part], state); } catch { /* Optional preference. */ }
}

// Whether to offer the build-tour invitation once a build exists. Declining or
// skipping the home tour opts out of automatic tour prompts altogether (Help >
// Take the tour stays available); completing the home tour still offers the
// second part once a build is ready.
export function shouldOfferBuildTour(homeState = getTourState('home'), buildState = getTourState('build')) {
  return buildState == null && homeState !== 'dismissed';
}

// Whether the project has a build for the build tour to show, so its
// invitation ("Your build is ready") can be offered. Clarifying questions and
// image confirmations ('clarify') and Ask answers come before the first build
// and change nothing, so they don't count. Imports and versions saved without
// an editMode do.
export function hasBuildToTour(versions) {
  return Array.isArray(versions) && versions.some((v) => v && v.editMode !== 'clarify' && v.editMode !== 'ask');
}

// Full-screen titles that lead from first-run setup into the tour, one at a
// time. Only right after setup: nothing was just saved otherwise.
export const TOUR_GREETING = [
  'Great! Your preferences are saved.',
  'Now let’s take a quick tour to help you get started.',
];

// Shown before the first slide, until the person starts the tour. Not a step:
// it has no dot and isn't counted.
export const SLIDE_TOUR_INTRO = {
  id: 'welcome',
  title: 'Welcome to AppBlips',
  body: 'Turn an idea into something you can use and share, just by describing it. This quick tour shows you how, from picking a studio to publishing.',
};

// The slide tour, in the order things are done: the home page can't send a
// prompt until a studio is picked, so that comes first. Each id names its scene (components/tour/, one
// drawing for computers and tablets and one for phones).
// On a phone the size buttons are in a menu, so only their own slide mentions them.
// `isCompact` is the layout with a menu instead of the sidebar (COMPACT_LAYOUT_QUERY).
// `audio` is a narration of the slide (in public/), played from its speaker button.
export function buildSlideTourSteps({ isForcedMobile = false, isPhone = false, isCompact = isPhone || isForcedMobile } = {}) {
  return [
    {
      id: 'studios',
      title: 'First, pick a studio',
      body: 'Select App, Website, Game or Agent above the prompt box. It decides how AppBlips builds your idea, and you can’t send a prompt until you’ve picked one.',
      audio: '/tour_audio/0.mp3',
    },
    {
      id: 'describe',
      title: 'Describe what you want',
      body: 'Say who it’s for and what it should do. Type it, speak it, or attach an image to show what you mean.',
      audio: '/tour_audio/1.mp3',
    },
    {
      id: 'build',
      title: 'Watch it come to life',
      body: 'AppBlips builds it and runs it right here, so you can click, type and test it straight away.',
      audio: '/tour_audio/2.mp3',
    },
    {
      id: 'refine',
      title: 'Keep refining',
      body: `Each message changes your project in place. Switch to Ask for answers without changes.${isForcedMobile || isPhone ? '' : ' The size buttons show it on a phone, tablet or desktop.'} On websites, Edit Mode lets you click any text and rewrite it yourself.`,
      audio: '/tour_audio/3.mp3',
    },
    // Touch-only devices always preview as a phone, with no size switch.
    ...(isForcedMobile ? [] : [{
      id: 'devices',
      title: 'Check every screen size',
      body: 'Switch the preview between phone, tablet and desktop to see how it looks everywhere.',
      audio: '/tour_audio/4.mp3',
    }]),
    {
      id: 'versions',
      title: 'Every change is a version',
      body: 'Don’t like a change? Step back, or restore any earlier version from History. Your work saves automatically.',
      audio: '/tour_audio/5.mp3',
    },
    {
      id: 'share',
      title: 'Share it with anyone',
      body: 'Publish puts it online at a free surge.sh address you can send to anyone. Or download it and host it anywhere.',
      audio: '/tour_audio/6.mp3',
    },
    {
      id: 'yours',
      title: 'Make it yours',
      body: 'Extensions add services like contact forms, payments and analytics. Settings holds your AI provider and theme. Replay this tour from Help any time.',
      audio: '/tour_audio/7.mp3',
    },
    {
      id: 'ready',
      title: 'You’re all set',
      body: `Pick a studio, describe your first idea, and AppBlips will build it with you. You can change anything as you go. If you ever need help, open the help documentation from ${isCompact ? 'the menu' : 'Help & Docs in the sidebar'}.`,
      audio: '/tour_audio/8.mp3',
    },
  ];
}
