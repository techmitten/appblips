// Run: node testing/testTourSteps.js
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname } from 'node:path';
import { MIME_TYPES } from '../electron/server/staticFiles.js';
import { buildHomeTourSteps, buildSlideTourSteps, buildTourSteps, hasBuildToTour, HOME_TOUR_KEY, shouldOfferBuildTour, SLIDE_TOUR_INTRO, TOUR_KEY } from '../src/lib/tourSteps.js';

// Every anchor a step names must exist somewhere in the UI, or the step loses
// its spotlight (it falls back to the next anchor, and the last one is final).
// Rail keys (HeroSidebar's RailItem) take theirs as a `tour="..."` prop.
const anchors = new Set();
for (const dir of ['src', 'src/components']) {
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.jsx'))) {
    for (const [, id] of readFileSync(`${dir}/${name}`, 'utf8').matchAll(/\b(?:data-)?tour="([a-z-]+)"/g)) anchors.add(id);
  }
}

const text = (step) => [step.title, step.body, ...(step.tips || [])].join(' ');

// The two parts remember themselves separately; the build tour keeps the old
// single tour's key so people who finished it aren't asked again.
assert.equal(TOUR_KEY, 'appblips-tour-v2');
assert.notEqual(HOME_TOUR_KEY, TOUR_KEY);

// Slide tour (computers and tablets): every slide has a scene, and a
// touch-only device, which has no preview size switch, skips that one.
const scenes = readFileSync('src/components/tour/TourScenes.jsx', 'utf8').match(/const SCENES = \{([^}]+)\}/)[1];
const slideIds = ['studios', 'describe', 'build', 'refine', 'devices', 'versions', 'share', 'yours'];
assert.deepEqual(buildSlideTourSteps().map((step) => step.id), slideIds);
assert.deepEqual(buildSlideTourSteps({ isForcedMobile: true }).map((step) => step.id), slideIds.filter((id) => id !== 'devices'));
for (const step of buildSlideTourSteps()) {
  assert.match(scenes, new RegExp(`\\b${step.id}:`), `${step.id} has a scene`);
  assert.ok(step.title && step.body, `${step.id} has words`);
}
// Narration files exist, and the app's own server sends them as audio (it
// also sends nosniff, so an unknown type wouldn't play).
assert.equal(buildSlideTourSteps().find((step) => step.id === 'describe').audio, '/tour_audio/1.mp3');
for (const { id, audio } of buildSlideTourSteps().filter((step) => step.audio)) {
  assert.ok(existsSync(`public${audio}`), `${id} narration file exists`);
  assert.match(MIME_TYPES[extname(audio)] || '', /^audio\//, `${id} narration is served as audio`);
}
assert.ok(SLIDE_TOUR_INTRO.title && SLIDE_TOUR_INTRO.body, 'introduction has words');

// Phone home tour: the studio switch and composer, then one step for the menu.
{
  const steps = buildHomeTourSteps();
  assert.deepEqual(steps.map((step) => step.id), ['studios', 'idea', 'finish'], 'home: steps');
  for (const step of steps) {
    for (const target of step.target) assert.ok(anchors.has(target), `home: ${step.id} targets missing anchor "${target}"`);
    // Home steps never switch the workspace's Chat/Preview pane.
    assert.equal(step.view, undefined, `home: ${step.id} has no view`);
  }
  assert.match(steps.map(text).join(' '), /import/i, 'home: mentions importing');
  assert.match(text(steps.at(-1)), /second tour/, 'home: points to the build tour');
}

for (const studioMode of ['app', 'website', 'game']) {
  for (const hasCode of [true, false]) {
    for (const isForcedMobile of [false, true]) {
      const steps = buildTourSteps({ hasCode, showCodeView: true, studioMode, isForcedMobile });
      const label = `${studioMode} code=${hasCode} forcedMobile=${isForcedMobile}`;
      assert.equal(new Set(steps.map((step) => step.id)).size, steps.length, `${label}: unique ids`);
      // Moved to the home tour.
      for (const moved of ['idea', 'apps']) assert.ok(!steps.some((step) => step.id === moved), `${label}: no ${moved} step`);
      assert.equal(steps[0].id, 'refine', `${label}: starts with refining`);
      // Build/Ask sits in the build pane's header, so the build tour shows it.
      assert.equal(steps[1].id, 'modes', `${label}: Build/Ask after refining`);
      assert.equal(steps.some((step) => step.id === 'devices'), !isForcedMobile, `${label}: devices step`);
      assert.ok(steps.find((step) => step.id === 'chats')?.tips?.length, `${label}: mobile new chat tip`);
      for (const step of steps) {
        for (const target of step.target) assert.ok(anchors.has(target), `${label}: ${step.id} targets missing anchor "${target}"`);
        // AI mode was removed from the composer; the tour must not offer it.
        assert.doesNotMatch(text(step), /\bAI builds\b|Build, Ask, or AI/, `${label}: ${step.id} mentions AI mode`);
      }
      const share = steps.find((step) => step.id === 'share');
      const download = steps.find((step) => step.id === 'download');
      // The download key has its own spotlit step in every studio.
      assert.ok(download, `${label}: download step`);
      assert.equal(download.target[0], 'download');
      assert.equal(share.target[0], 'publish');
      assert.match(text(share), /Publish/);
      // Left to right, as in the toolbar: download key, then Publish.
      assert.equal(steps.indexOf(download) + 1, steps.indexOf(share), `${label}: download before Publish`);
      assert.equal(/React project/.test(text(download)), studioMode === 'app', `${label}: React project choice`);
      assert.equal(steps.some((step) => step.id === 'edit'), studioMode === 'website' && hasCode, `${label}: edit step`);
      if (studioMode === 'website' && hasCode) {
        assert.equal(steps.find((step) => step.id === 'edit').target[0], 'edit', `${label}: edit targets edit button`);
      }
      // The settings tab was renamed Connectors -> Extensions.
      assert.match(text(steps.at(-1)), /Extensions/, `${label}: finish mentions Extensions`);
    }
  }
}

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
