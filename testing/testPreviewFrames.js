// Run: node --test testing/testPreviewFrames.js
// The preview's two-frame state (lib/previewFrames.js, used by DeviceMockup's
// useDoubleBufferedDoc). Regression: after an edit was built, the building
// overlay went away while the old page was still on top, so the unedited
// site showed until the new page loaded and the frames swapped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initialFrames, isAwaitingBuildPage, nextFrames, uncoverFrames } from '../src/lib/previewFrames.js';

test('a build result handed over as the build ends is held behind the overlay', () => {
  let frames = initialFrames('old', false);
  frames = nextFrames(frames, 'old', true); // build starts
  assert.equal(isAwaitingBuildPage(frames, true), false);
  // New files and the end of the build land in the same commit.
  frames = nextFrames(frames, 'new', false);
  assert.equal(frames.covering, true);
  assert.equal(frames.docs[frames.live], 'new');
  assert.equal(isAwaitingBuildPage(frames, false), true, 'the old page must not be revealed');
  frames = uncoverFrames(frames);
  assert.equal(isAwaitingBuildPage(frames, false), false);
  assert.deepEqual(frames.docs.filter(Boolean), ['new']);
});

test('a build result that arrives before the build ends stays held after it', () => {
  let frames = nextFrames(initialFrames('old', false), 'old', true);
  frames = nextFrames(frames, 'new', true);
  frames = nextFrames(frames, 'new', false);
  assert.equal(isAwaitingBuildPage(frames, false), true);
  // A newer document while still covered keeps the hold.
  frames = nextFrames(frames, 'newer', false);
  assert.equal(frames.docs[frames.live], 'newer');
  assert.equal(isAwaitingBuildPage(frames, false), true);
});

test('edits outside a build keep the old page up while the new one loads', () => {
  let frames = initialFrames('old', false);
  frames = nextFrames(frames, 'edited', false);
  assert.equal(frames.covering, true);
  assert.equal(isAwaitingBuildPage(frames, false), false);
  // The commit after a build, not the one ending it, is an ordinary edit.
  frames = nextFrames(uncoverFrames(nextFrames(nextFrames(frames, 'edited', true), 'edited', false)), 'again', false);
  assert.equal(isAwaitingBuildPage(frames, false), false);
});

test('unchanged input returns the same state', () => {
  const frames = initialFrames('a', false);
  assert.equal(nextFrames(frames, 'a', false), frames);
  assert.equal(uncoverFrames(frames), frames);
  const cleared = nextFrames(nextFrames(frames, 'b', true), '', false);
  assert.deepEqual(cleared.docs, ['', '']);
  assert.equal(isAwaitingBuildPage(cleared, false), false);
});
