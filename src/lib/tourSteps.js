// Guided-tour content and persistence. Pure, so the step lists can be
// reasoned about (and tested) without React or the DOM.
//
// Computers and tablets get one slide tour (buildSlideTourSteps) with drawn
// scenes, so it needs no build and no anchors. Phones get a spotlight tour in
// two parts: the home tour (buildHomeTourSteps) covers the home page, the
// build tour (buildTourSteps) the workspace once a build exists. Each part
// remembers on its own whether it was seen; the slide tour marks both.
//
// Each phone step names one or more `data-tour` anchors, tried in order: several
// controls only render after a first build or at wide widths, so a step falls
// back to a broader anchor rather than losing its spotlight. `view` switches
// the mobile pane before the step is measured.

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
// prompt until a studio is picked, so that comes first. Each id names its scene (components/tour/TourScenes.jsx).
// `audio` is a narration of the slide (in public/), played from its speaker button.
export function buildSlideTourSteps({ isForcedMobile = false } = {}) {
  return [
    {
      id: 'studios',
      title: 'First, pick a studio',
      body: 'Select App, Website, Game or Agent above the prompt box. It decides how AppBlips builds your idea, and you can’t send a prompt until you’ve picked one.',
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
    },
    {
      id: 'refine',
      title: 'Keep refining',
      body: 'Each message changes your project in place. Switch to Ask for answers without changes. On websites, Edit Mode lets you click any text and rewrite it yourself.',
    },
    // Touch-only devices always preview as a phone, with no size switch.
    ...(isForcedMobile ? [] : [{
      id: 'devices',
      title: 'Check every screen size',
      body: 'Switch the preview between phone, tablet and desktop to see how it looks everywhere.',
    }]),
    {
      id: 'versions',
      title: 'Every change is a version',
      body: 'Don’t like a change? Step back, or restore any earlier version from History. Your work saves automatically.',
    },
    {
      id: 'share',
      title: 'Share it with anyone',
      body: 'Publish puts it online at a free surge.sh address you can send to anyone. Or download it and host it anywhere.',
    },
    {
      id: 'yours',
      title: 'Make it yours',
      body: 'Extensions add services like contact forms, payments and analytics. Settings holds your AI provider and theme. Replay this tour from Help any time.',
    },
  ];
}

// The home page, before anything is built.
export function buildHomeTourSteps() {
  return [
    {
      id: 'studios',
      icon: 'studios',
      target: ['studios', 'prompt'],
      title: 'First, pick a studio',
      body: 'Select App, Website, Game or Agent. It decides how AppBlips builds your idea, and you can’t send a prompt until you’ve picked one.',
    },
    {
      id: 'idea',
      icon: 'idea',
      target: ['prompt'],
      title: 'Describe what you want',
      body: 'Say who it is for and what it should do. AppBlips builds it and runs it right here, then you refine it one message at a time.',
      tips: ['Attach an image to show what you mean, or use the mic to speak.'],
    },
    // One step for the whole drawer: highlighting the same closed hamburger
    // twice in a row reads as the tour being stuck.
    {
      id: 'finish',
      icon: 'menu',
      target: ['menu'],
      title: 'Everything else is in the menu',
      body: 'Start a new project, import an AppBlips export, or reopen your saved projects.',
      tips: [
        'Settings, Extensions, Help, What’s New and this tour live here too.',
        'Once you have a build, a second tour walks through the workspace.',
      ],
    },
  ];
}

export function buildTourSteps({ hasCode, showCodeView, studioMode, isForcedMobile = false }) {
  const site = studioMode === 'website';
  const game = studioMode === 'game';
  const noun = site ? 'site' : game ? 'game' : 'app';
  const steps = [];

  steps.push({
    id: 'refine',
    icon: 'idea',
    target: ['prompt'],
    view: 'chat',
    title: 'Keep refining',
    body: `Each message changes your ${noun} in place, one step at a time. Say what to add, fix or restyle.`,
    tips: ['Attach a screenshot of the preview to point at what you mean.'],
  });

  steps.push({
    id: 'modes',
    icon: 'modes',
    target: ['mode', 'prompt'],
    view: 'chat',
    title: 'Build or Ask',
    body: 'The Build / Ask button in the prompt box chooses what your message does. Click it to switch.',
    tips: [
      `Build changes your ${noun}.`,
      `Ask answers questions about it without changing anything.`,
    ],
  });

  steps.push({
    id: 'preview',
    icon: 'preview',
    target: ['preview'],
    view: 'preview',
    title: `Try it live`,
    body: `Preview runs your ${noun} for real, so you can click, type, and test as you go.${site ? ' Links between pages work, and the page menu jumps between them.' : ''}${showCodeView ? ' The Code tab shows the generated HTML.' : ''}`,
    tips: ['Use Chat and Preview at the top to switch panels.'],
  });

  if (!isForcedMobile) {
    steps.push({
      id: 'devices',
      icon: 'devices',
      target: ['devices', 'tools', 'preview'],
      view: 'preview',
      title: 'Check every screen size',
      body: 'Preview tools switch between phone, tablet, and desktop frames, and add rotation, Full size, and zoom.',
    });
  }

  if (site && hasCode) {
    steps.push({
      id: 'edit',
      icon: 'edit',
      target: ['edit', 'preview'],
      view: 'preview',
      title: 'Edit text directly',
      body: 'Turn on Edit Mode in the preview toolbar, then click any element to change its words, font, color, links or images, or to duplicate or delete it. Drag elements anywhere on the page to move them. No prompt needed. Every change is saved as a new version.',
    });
  }

  steps.push({
    id: 'versions',
    icon: 'history',
    target: ['versions', 'tools', 'history', 'preview'],
    view: 'preview',
    title: 'Every change is a version',
    body: 'Preview tools step back and forward through versions. History in the menu lists every checkpoint, grouped by chat session.',
  });

  // The download key, then Publish: left to right as they sit in the toolbar.
  steps.push({
    id: 'download',
    icon: 'download',
    target: ['download', 'preview'],
    view: 'preview',
    title: 'Download',
    body: `The download key saves your ${noun}${site ? ' as a ZIP of pages' : ' as a ZIP or HTML file'} you can open in any browser or host anywhere.`,
    ...(studioMode === 'app' ? { tips: ['For a React app it asks first: HTML file, or a React project to keep building with npm.'] } : {}),
  });

  steps.push({
    id: 'share',
    icon: 'share',
    target: ['publish', 'preview'],
    view: 'preview',
    title: 'Share it',
    body: `Publish puts your ${noun} online at a free surge.sh address you can send to anyone.`,
    tips: ['Open in a new tab runs it in your browser.'],
  });

  steps.push({
    id: 'chats',
    icon: 'chats',
    target: ['newchat', 'prompt'],
    view: 'chat',
    title: 'Fresh chat, same project',
    body: 'Start a new chat when the conversation gets long or you change direction. Your versions stay; the model just starts from the current code with a clean slate.',
    tips: ['Open the menu and tap New chat once you have a build.'],
  });

  // One step for the whole drawer: highlighting the same closed hamburger
  // several times in a row reads as the tour being stuck.
  steps.push({
    id: 'finish',
    icon: 'menu',
    target: ['menu'],
    title: 'Everything else is in the menu',
    body: `History lists every checkpoint of this ${noun}, and Exit closes the project and returns to the home page.`,
    tips: [
      'Projects: reopen a recent one, or open All projects to rename or delete.',
      'Settings (including Extensions and Tools) and Help live here too.',
      'Take the tour replays this walkthrough.',
    ],
  });
  return steps;
}
