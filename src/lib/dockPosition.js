// Where the floating click-to-edit dock may be dragged (useDraggableDock).
// Pure math, so it can be tested without a browser.
//
// The dock is drawn at its default spot (centred at the bottom of the canvas)
// and moved from there by an offset { x, y } in CSS pixels. `clampDockOffset`
// keeps the moved dock fully inside `bounds` (the visible canvas, in viewport
// pixels): `rect` is where the dock is drawn right now and `current` the
// offset it is drawn with, so rect minus current is its default spot.
export const DOCK_ORIGIN = Object.freeze({ x: 0, y: 0 });

// Space kept between the dock and the canvas edges.
export const DOCK_EDGE_GAP = 8;

// Arrow keys on the grip move the dock by this much (Shift: three times).
export const DOCK_KEY_STEP = 16;

const clampAxis = (value, min, max) => {
  // A dock larger than the canvas stays put rather than jumping to one side.
  if (min > max) return 0;
  return Math.min(max, Math.max(min, value));
};

export function clampDockOffset(offset, rect, current, bounds, gap = DOCK_EDGE_GAP) {
  if (!offset || !rect || !bounds) return DOCK_ORIGIN;
  const baseLeft = rect.left - (current?.x || 0);
  const baseTop = rect.top - (current?.y || 0);
  const x = clampAxis(offset.x, bounds.left + gap - baseLeft, bounds.right - gap - (baseLeft + rect.width));
  const y = clampAxis(offset.y, bounds.top + gap - baseTop, bounds.bottom - gap - (baseTop + rect.height));
  const round = (n) => Math.round(n) || 0;
  return { x: round(x), y: round(y) };
}

export const isDockMoved = (offset) => Boolean(offset && (offset.x || offset.y));
