// How a model stands on ground it was not made for (groundthings.js): the points it stands on, how far these are over or
// under the ground, and how the ground slopes beneath it. Matrices are 16 numbers, column by column, as three.js has them.

const PARTS = 11; // a foot is looked at in so many parts each way
const feet = new WeakMap();

// The points a solid shape (collmesh.js) stands on: { points: x, y, z, x, ..., wide: how far they reach from the middle,
// tall, deep: how far the lowest is under the model's own floor }.
export function footOf(shape) {
  let foot = feet.get(shape);
  if (!foot) feet.set(shape, (foot = measureFoot(shape)));
  return foot;
}

function measureFoot({ T: corners, box }) {
  const lowest = new Map(),
    partsX = PARTS / (box[3] - box[0] + 1e-6),
    partsY = PARTS / (box[4] - box[1] + 1e-6),
    limit = Math.max(0, box[2]) + Math.max(0.6, (box[5] - box[2]) * 0.02);
  const take = (x, y, z) => {
    const part = Math.min(PARTS - 1, ((x - box[0]) * partsX) | 0) * PARTS + Math.min(PARTS - 1, ((y - box[1]) * partsY) | 0),
      known = lowest.get(part);
    if (!known || z < known[2]) lowest.set(part, [x, y, z]);
  };
  for (let at = 0; at < corners.length; at += 9) {
    if (Math.min(corners[at + 2], corners[at + 5], corners[at + 8]) > limit) continue;
    // (places spread over the triangle, as a floor may be one large one)
    for (let second = 0; second <= 3; second++)
      for (let third = 0; third <= 3 - second; third++) {
        const shares = [1 - (second + third) / 3, second / 3, third / 3],
          mixed = axis => corners[at + axis] * shares[0] + corners[at + 3 + axis] * shares[1] + corners[at + 6 + axis] * shares[2];
        take(mixed(0), mixed(1), mixed(2));
      }
  }
  const points = [...lowest.values()].filter(point => point[2] <= limit);
  return {
    points: Float32Array.from(points.flat()),
    wide: points.reduce((most, [x, y]) => Math.max(most, Math.hypot(x, y)), 0),
    tall: box[5],
    deep: points.reduce((most, point) => Math.max(most, -point[2]), 0)
  };
}

// The most any point of a foot is over the ground, and the most the ground is over any of them.
export function fitOf(ground, shape, matrix) {
  const { points } = footOf(shape),
    fit = { over: -Infinity, under: -Infinity };
  for (let at = 0; at < points.length; at += 3) {
    const x = points[at],
      y = points[at + 1],
      z = points[at + 2],
      height = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
      floor = ground.heightAt(matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12], matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]);
    fit.over = Math.max(fit.over, height - floor);
    fit.under = Math.max(fit.under, floor - height);
  }
  return fit;
}

// How much the ground beneath a foot rises along x and along y: the plane that fits it best.
export function slopeUnder(ground, shape, matrix) {
  const { points } = footOf(shape),
    count = points.length / 3;
  if (count < 3) return [0, 0];
  let sumX = 0,
    sumY = 0,
    sumZ = 0,
    xx = 0,
    xy = 0,
    yy = 0,
    xz = 0,
    yz = 0;
  for (let at = 0; at < points.length; at += 3) {
    const x = matrix[0] * points[at] + matrix[4] * points[at + 1] + matrix[8] * points[at + 2],
      y = matrix[1] * points[at] + matrix[5] * points[at + 1] + matrix[9] * points[at + 2],
      z = ground.heightAt(x + matrix[12], y + matrix[13]);
    sumX += x;
    sumY += y;
    sumZ += z;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
  }
  xx -= (sumX * sumX) / count;
  xy -= (sumX * sumY) / count;
  yy -= (sumY * sumY) / count;
  xz -= (sumX * sumZ) / count;
  yz -= (sumY * sumZ) / count;
  const determinant = xx * yy - xy * xy;
  // (points all in one line say nothing about the way across it)
  if (determinant < 1e-3 * xx * yy + 1e-6) return xx > yy ? [xz / Math.max(1, xx), 0] : [0, yz / Math.max(1, yy)];
  return [(xz * yy - yz * xy) / determinant, (yz * xx - xz * xy) / determinant];
}

// Turns the three axes of a model so that it stands on ground that rises so much along x and along y.
export function leaned(axes, riseX, riseY) {
  const long = Math.hypot(riseX, riseY, 1),
    turnX = riseY / long,
    turnY = -riseX / long,
    cos = 1 / long,
    rest = 1 / (1 + cos);
  return axes.map(([x, y, z]) => [
    (1 - rest * turnY * turnY) * x + rest * turnX * turnY * y + turnY * z,
    rest * turnX * turnY * x + (1 - rest * turnX * turnX) * y - turnX * z,
    -turnY * x + turnX * y + cos * z
  ]);
}

// The matrix of a model and its inverse. turns: the degrees about x, y and z as a map has them; stretch: how much longer
// it is along its own axis `along` (0, 1, or null); lean: the rise of the ground it lies on, or null.
export function placeMatrix({ x, y, z, turns, scale, stretch = 1, along = null, lean = null }) {
  const [aboutX, aboutY, aboutZ] = turns.map(turn => (turn * Math.PI) / 180),
    cosX = Math.cos(aboutX),
    sinX = Math.sin(aboutX),
    cosY = Math.cos(aboutY),
    sinY = Math.sin(aboutY),
    cosZ = Math.cos(aboutZ),
    sinZ = Math.sin(aboutZ),
    ahead = [cosY * cosZ, cosY * sinZ, -sinY],
    aside = [sinX * sinY * cosZ - cosX * sinZ, sinX * sinY * sinZ + cosX * cosZ, sinX * cosY],
    upward = [cosX * sinY * cosZ + sinX * sinZ, cosX * sinY * sinZ - sinX * cosZ, cosX * cosY];
  // (a model looks along its own -y, so it is turned a quarter)
  let axes = [aside, ahead.map(value => -value), upward];
  if (lean) axes = leaned(axes, ...lean);
  const place = [x, y, z],
    matrix = new Float64Array(16),
    inverse = new Float64Array(16);
  for (let axis = 0; axis < 3; axis++) {
    const size = axis === along ? scale * stretch : scale;
    for (let part = 0; part < 3; part++) {
      matrix[axis * 4 + part] = axes[axis][part] * size;
      inverse[part * 4 + axis] = axes[axis][part] / size;
    }
    matrix[12 + axis] = place[axis];
    inverse[12 + axis] = -(axes[axis][0] * x + axes[axis][1] * y + axes[axis][2] * z) / size;
  }
  matrix[15] = inverse[15] = 1;
  return { matrix, inverse };
}
