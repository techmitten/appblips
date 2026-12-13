// State of the preview's two iframes (DeviceMockup.jsx useDoubleBufferedDoc).
// `docs[live]` holds the newest document; while `covering`, the other frame
// still shows the last painted one on top until the new one has painted.
//
// A build's result is the exception: the building overlay hid the old page,
// and showing it again for the moment the new one takes to load looked like
// the edit hadn't worked, until the frames swapped. A document that arrives
// while a build runs, or in the commit that ends it, is `held`: DeviceMockup
// keeps the overlay up until the new page has painted (uncoverFrames).

export const initialFrames = (srcDoc, generating = false) => ({
  docs: [srcDoc, ''], live: 0, covering: false, held: false, seen: srcDoc, generating,
});

// -> `frames` itself when nothing changed, else the next state.
export function nextFrames(frames, srcDoc, generating = false) {
  if (frames.seen === srcDoc && frames.generating === generating) return frames;
  if (frames.seen === srcDoc) return { ...frames, generating };
  const docs = [...frames.docs];
  let { live, covering, held } = frames;
  // `frames.generating` is the previous render's: a document handed over in
  // the same commit that ends the build counts as the build's.
  const fromBuild = Boolean(generating || frames.generating);
  if (!srcDoc) {
    docs[0] = docs[1] = '';
    covering = false;
    held = false;
  } else if (covering || !docs[live]) {
    // Already covered by the last painted document (or nothing to keep
    // showing): just point the loading frame at the newest one.
    docs[live] = srcDoc;
    held = covering && (held || fromBuild);
  } else {
    live = 1 - live;
    docs[live] = srcDoc;
    covering = true;
    held = fromBuild;
  }
  return { docs, live, covering, held, seen: srcDoc, generating };
}

// The new document has painted: it goes on top and the old one is unloaded
// so its timers, audio and bridge stop.
export function uncoverFrames(frames) {
  if (!frames.covering) return frames;
  const docs = [...frames.docs];
  docs[1 - frames.live] = '';
  return { ...frames, docs, covering: false, held: false };
}

// The building overlay stays up while a build's new page is still loading
// behind the old one.
export const isAwaitingBuildPage = (frames, generating) => !generating && frames.covering && frames.held;
