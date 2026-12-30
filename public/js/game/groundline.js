// Lines that a mod draws over a land map, by their points: a <Lane> (groundtraffic.js) and a <Way> (groundways.js).
import { clamp } from './groundshape.js';

const FARTHEST = 1000000; // of a point from the middle, far past the end of any land
const ROUND_STEPS = 12; // to a radian of a bend

// The rows <Point> of a row: [[x, y, z], ...]. One without three numbers, or beyond all land, is left out.
export const pointsOf = row =>
  row
    .all('Point')
    .map(({ text }) =>
      (text || '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number)
    )
    .filter(point => point.length === 3 && point.every(value => Math.abs(value) <= FARTHEST));

const between = (from, to, share) => from.map((value, axis) => value + (to[axis] - value) * share);
export const distance = (from, to) => Math.hypot(...from.map((value, axis) => to[axis] - value));

// The line through them with its corners rounded: `round` is the radius of a bend, as far as there is room for it.
export function roundedLine(points, round) {
  const line = [points[0]];
  for (let at = 1; at < points.length - 1; at++) {
    const [before, corner, after] = points.slice(at - 1, at + 2),
      [back, ahead] = [distance(corner, before), distance(corner, after)],
      straight = corner.reduce((sum, value, axis) => sum + (value - before[axis]) * (after[axis] - value), 0) / (back * ahead || 1),
      bend = Math.acos(clamp(straight, -1, 1)),
      cut = Math.min(round * Math.tan(bend / 2), back * 0.49, ahead * 0.49);
    if (!(cut > 0.01)) {
      line.push(corner);
      continue;
    }
    const from = between(corner, before, cut / back),
      to = between(corner, after, cut / ahead),
      steps = Math.max(3, Math.ceil(bend * ROUND_STEPS));
    for (let step = 0; step <= steps; step++)
      line.push(between(between(from, corner, step / steps), between(corner, to, step / steps), step / steps));
  }
  return [...line, points.at(-1)];
}
