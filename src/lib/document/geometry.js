// Converts between a PDF page's own coordinates ("user space": from the bottom
// left, before the page's /Rotate) and the Document studio's "view space":
// points from the top left corner of the page as a viewer shows it. Pure.
//
// `geometry`: { box: [x0, y0, x1, y1] (the crop box), baseRotation: 0-270 }.

export function userToView(x, y, { box: [x0, y0, x1, y1], baseRotation }) {
  if (baseRotation === 90) return [y - y0, x - x0];
  if (baseRotation === 180) return [x1 - x, y - y0];
  if (baseRotation === 270) return [y1 - y, x1 - x];
  return [x - x0, y1 - y];
}

export function viewToUser(vx, vy, { box: [x0, y0, x1, y1], baseRotation }) {
  if (baseRotation === 90) return [x0 + vy, y0 + vx];
  if (baseRotation === 180) return [x1 - vx, y0 + vy];
  if (baseRotation === 270) return [x1 - vy, y1 - vx];
  return [x0 + vx, y1 - vy];
}

// { x, y, w, h } in view space -> [left, bottom, right, top] in user space.
export function viewRectToUser({ x, y, w, h }, geometry) {
  const [ax, ay] = viewToUser(x, y, geometry);
  const [bx, by] = viewToUser(x + w, y + h, geometry);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

// The matrix that lets content be drawn upright with the origin at the bottom
// left of the page as shown (what pdf-lib's drawing calls expect).
export function drawMatrix({ box: [x0, y0, x1, y1], baseRotation }) {
  if (baseRotation === 90) return [0, 1, -1, 0, x1, y0];
  if (baseRotation === 180) return [-1, 0, 0, -1, x1, y1];
  if (baseRotation === 270) return [0, -1, 1, 0, x0, y1];
  return [1, 0, 0, 1, x0, y0];
}

export const rectsOverlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// The space an item turned by a quarter turn takes up on the page.
export function turnedBox({ x, y, w, h, angle = 0 }) {
  if (angle % 180 === 0) return { x, y, w, h };
  return { x: x + (w - h) / 2, y: y + (h - w) / 2, w: h, h: w };
}
