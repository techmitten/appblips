// Lines and arrows, drawn the same in the editor and in the finished PDF. Pure.

// Where a line or arrow starts and ends inside its box. `flip`: it runs from
// the bottom edge to the top one; `back`: from the right edge to the left one.
export const lineEnds = ({ x, y, w, h, flip, back }) => {
  const [left, right] = back ? [x + w, x] : [x, x + w];
  return flip ? [[left, y + h], [right, y]] : [[left, y], [right, y + h]];
};
export const arrowWings = (from, to, width) => {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const length = 6 + width * 3;
  return [0.5, -0.5].map((turn) => [to[0] - length * Math.cos(angle + turn), to[1] - length * Math.sin(angle + turn)]);
};
