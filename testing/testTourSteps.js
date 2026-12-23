// Run: node testing/testTourSteps.js
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildHomeTourSteps, buildTourSteps, hasBuildToTour, HOME_TOUR_KEY, shouldOfferBuildTour, TOUR_KEY } from '../src/lib/tourSteps.js';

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

// Home tour: the composer and studio switch, then the rail (or, on
// narrow screens, one step for the whole menu).
for (const wideScreen of [true, false]) {
  for (const showPublish of [false, true]) {
    const steps = buildHomeTourSteps({ wideScreen, showPublish });
    const label = `home wide=${wideScreen} publish=${showPublish}`;
    assert.deepEqual(steps.map((step) => step.id), wideScreen
      ? (showPublish
        ? ['idea', 'studios', 'start', 'saved', 'explore', 'publisher', 'extensions', 'settings', 'finish']
        : ['idea', 'studios', 'start', 'saved', 'explore', 'extensions', 'settings', 'finish'])
      : ['idea', 'studios', 'finish'], `${label}: steps`);
    for (const step of steps) {
      for (const target of step.target) assert.ok(anchors.has(target), `${label}: ${step.id} targets missing anchor "${target}"`);
      // Home steps never switch the workspace's Chat/Preview pane.
      assert.equal(step.view, undefined, `${label}: ${step.id} has no view`);
      // The desktop rail no longer expands: its captioned keys are always
      // visible, so no step asks to hold it open.
      assert.equal(step.rail, undefined, `${label}: ${step.id} has no rail flag`);
    }
    assert.match(steps.map(text).join(' '), /import/i, `${label}: mentions importing`);
    assert.equal(/App Publisher/.test(steps.map(text).join(' ')), showPublish, `${label}: App Publisher mention`);
    assert.match(text(steps.at(-1)), /second tour/, `${label}: points to the build tour`);
  }
}

for (const studioMode of ['app', 'website', 'game']) {
  for (const wideScreen of [true, false]) {
    for (const hasCode of [true, false]) {
      for (const isForcedMobile of [false, true]) {
        const steps = buildTourSteps({ wideScreen, hasCode, showCodeView: true, studioMode, isForcedMobile });
        const label = `${studioMode} wide=${wideScreen} code=${hasCode} forcedMobile=${isForcedMobile}`;
        assert.equal(new Set(steps.map((step) => step.id)).size, steps.length, `${label}: unique ids`);
        // Moved to the home tour.
        for (const moved of ['idea', 'apps']) assert.ok(!steps.some((step) => step.id === moved), `${label}: no ${moved} step`);
        assert.equal(steps[0].id, 'refine', `${label}: starts with refining`);
        // Build/Ask sits in the build pane's header, so the build tour shows it.
        assert.equal(steps[1].id, 'modes', `${label}: Build/Ask after refining`);
        assert.equal(steps.some((step) => step.id === 'devices'), !isForcedMobile, `${label}: devices step`);
        assert.equal(Boolean(steps.find((step) => step.id === 'chats')?.tips?.length), !wideScreen, `${label}: mobile new chat tip`);
        for (const step of steps) {
          for (const target of step.target) assert.ok(anchors.has(target), `${label}: ${step.id} targets missing anchor "${target}"`);
          assert.equal(step.rail, undefined, `${label}: ${step.id} has no rail flag`);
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

// GuidedTour must use the same App Publisher gate as HeroSidebar so Docker and
// self-hosted web builds (where isWeb is true but isAndroidPublisherEnabled is
// false) do not show the App Publisher step.
assert.match(
  readFileSync('src/App.jsx', 'utf8'),
  /<GuidedTour\b[^>]*\bshowPublish=\{isAndroidPublisherEnabled\}/,
  'App.jsx gates GuidedTour showPublish on isAndroidPublisherEnabled',
);
assert.match(
  readFileSync('src/components/HeroSidebar.jsx', 'utf8'),
  /\bconst showPublish = isAndroidPublisherEnabled\b/,
  'HeroSidebar gates showPublish on isAndroidPublisherEnabled',
);

console.log('tour steps ok');
