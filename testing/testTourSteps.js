// Run: node testing/testTourSteps.js
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { MIME_TYPES } from '../electron/server/staticFiles.js';
import { buildSlideTourSteps, hasBuildToTour, HOME_TOUR_KEY, shouldOfferBuildTour, SLIDE_TOUR_INTRO, TOUR_KEY } from '../src/lib/tourSteps.js';

// The two parts remember themselves separately; the build tour keeps the old
// single tour's key so people who finished it aren't asked again.
assert.equal(TOUR_KEY, 'appblips-tour-v2');
assert.notEqual(HOME_TOUR_KEY, TOUR_KEY);

// Every slide has a scene for computers and one for phones, and a touch-only
// device, which has no preview size switch, skips that one.
const scenes = readFileSync('src/components/tour/TourScenes.jsx', 'utf8').match(/const SCENES = \{([^}]+)\}/)[1];
const phoneScenes = readFileSync('src/components/tour/PhoneScenes.jsx', 'utf8').match(/export default \{([^}]+)\}/)[1];
const slideIds = ['studios', 'describe', 'build', 'refine', 'devices', 'versions', 'share', 'yours', 'ready'];
assert.deepEqual(buildSlideTourSteps().map((step) => step.id), slideIds);
assert.deepEqual(buildSlideTourSteps({ isForcedMobile: true }).map((step) => step.id), slideIds.filter((id) => id !== 'devices'));
for (const step of buildSlideTourSteps()) {
  assert.match(scenes, new RegExp(`\\b${step.id}:`), `${step.id} has a scene`);
  assert.match(phoneScenes, new RegExp(`\\b${step.id}:`), `${step.id} has a phone scene`);
  assert.ok(step.title && step.body, `${step.id} has words`);
}
// Touch-only devices have no size buttons, and phones keep them in a menu, so
// this slide doesn't mention them there.
const refineBody = (options) => buildSlideTourSteps(options).find((step) => step.id === 'refine').body;
assert.match(refineBody(), /size buttons/);
assert.doesNotMatch(refineBody({ isForcedMobile: true }), /size buttons/);
assert.doesNotMatch(refineBody({ isPhone: true }), /size buttons/);
// The conclusion says where the documentation is: the sidebar, or the menu
// where the layout has no sidebar.
const readyBody = (options) => buildSlideTourSteps(options).at(-1).body;
assert.match(readyBody(), /Help & Docs in the sidebar/);
for (const options of [{ isCompact: true }, { isPhone: true }, { isForcedMobile: true }]) assert.match(readyBody(options), /help documentation from the menu/);
// Narration files exist, and the app's own server sends them as audio (it
// also sends nosniff, so an unknown type wouldn't play).
assert.deepEqual(buildSlideTourSteps().filter((step) => step.audio).map((step) => [step.id, step.audio]), [['studios', '/tour_audio/0.mp3'], ['describe', '/tour_audio/1.mp3'], ['build', '/tour_audio/2.mp3'], ['refine', '/tour_audio/3.mp3'], ['devices', '/tour_audio/4.mp3'], ['versions', '/tour_audio/5.mp3'], ['share', '/tour_audio/6.mp3'], ['yours', '/tour_audio/7.mp3'], ['ready', '/tour_audio/8.mp3']]);
for (const { id, audio } of buildSlideTourSteps().filter((step) => step.audio)) {
  assert.ok(existsSync(`public${audio}`), `${id} narration file exists`);
  assert.match(MIME_TYPES[extname(audio)] || '', /^audio\//, `${id} narration is served as audio`);
}
assert.ok(SLIDE_TOUR_INTRO.title && SLIDE_TOUR_INTRO.body, 'introduction has words');

// The build tour's invitation says the build is ready, so it waits for one:
// not while clarifying questions (or an image confirmation) are unanswered.
assert.equal(hasBuildToTour([]), false, 'no versions: nothing built yet');
assert.equal(hasBuildToTour([{ editMode: 'clarify', clarifyingQuestions: [{ question: 'Style?', options: ['Clean', 'Bold'] }] }]), false, 'clarifying questions waiting');
assert.equal(hasBuildToTour([{ editMode: 'clarify', imageConfirm: { matches: [] } }]), false, 'image confirmation waiting');
assert.equal(hasBuildToTour([{ editMode: 'ask', reply: 'An answer' }]), false, 'Ask answer only');
assert.equal(hasBuildToTour([{ editMode: 'clarify' }, { editMode: 'full-generation' }]), true, 'built after answering');
assert.equal(hasBuildToTour([{ editMode: 'import' }]), true, 'imported site');
assert.equal(hasBuildToTour([{ code: '<p>saved</p>' }]), true, 'version saved without editMode');

// Declining or skipping the home tour suppresses the build tour invitation too.
assert.equal(shouldOfferBuildTour(null, null), true, 'unseen home and build tours');
assert.equal(shouldOfferBuildTour('completed', null), true, 'completed home tour offers build tour');
assert.equal(shouldOfferBuildTour('dismissed', null), false, 'dismissed home tour suppresses build tour');
assert.equal(shouldOfferBuildTour('completed', 'dismissed'), false, 'dismissed build tour stays hidden');
assert.equal(shouldOfferBuildTour('completed', 'completed'), false, 'completed build tour stays hidden');
assert.equal(shouldOfferBuildTour(null, 'dismissed'), false, 'dismissed build tour alone stays hidden');

console.log('tour steps ok');
