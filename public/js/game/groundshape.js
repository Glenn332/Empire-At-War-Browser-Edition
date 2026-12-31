// The shape of the ground under a battle over a land map (flightground.js). A land map is made to be seen from high above.
// Flown over low and at twice its size it has thin spikes, sheer drops and beds just under the water, so here no ground is
// steeper than the options allow, nothing thin stands alone, and every shore is a beach. Numbers only: every page and
// every test makes the same ground from the same map.
//
// A field is { xs, ys, heights }: the lines of both axes and the height where two of them cross, row after row.

const THIN = 14; // what stands on less than three lines is at most this much higher than the ground about it
const THIN_LINES = 130; // lines further apart than this are left alone
const SMALLEST_ISLAND = 170000,
  SMALLEST_POND = 120000;
const SHORE = {
  // a beach: how steep it is, how wide, and how steep the ground behind it may rise
  slope: 0.13, narrow: 70, wide: 140, behind: 1.1,
  // land lies at least so far above the water by its distance from the shore, up to the most; the bed as far under it
  above: 0.1, mostAbove: 12, below: 0.17, mostBelow: 30,
  // open water takes so much of a low shore, and its bed falls off fast at the edge
  cutBack: 60, low: 50, high: 130, drop: 0.75, dropWidth: 60
};
const DRY = 40; // how far from a shore the ground of a drowned island or a filled pond counts as
const LEAST = 1e-4;

export const clamp = (value, least = 0, most = 1) => (value < least ? least : value > most ? most : value);
export const eased = share => share * share * (3 - 2 * share);
export const easedBetween = (from, to, value) => eased(clamp((value - from) / (to - from)));

function chance(x, y) {
  let mixed = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967295;
}

// Smooth noise from -1 to 1, the same everywhere for the same place.
export function noise(x, y) {
  const column = Math.floor(x),
    row = Math.floor(y),
    across = eased(x - column),
    along = eased(y - row),
    low = chance(column, row) * (1 - across) + chance(column + 1, row) * across,
    high = chance(column, row + 1) * (1 - across) + chance(column + 1, row + 1) * across;
  return (low * (1 - along) + high * along) * 2 - 1;
}

// Every corner becomes pick(itself, the one before, the one after), first along the rows and then along the columns.
function overNeighbours({ xs, ys }, values, pick) {
  const columns = xs.length,
    rows = ys.length,
    along = new Float32Array(values.length),
    out = new Float32Array(values.length);
  for (let row = 0, at = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, at++) along[at] = pick(values[at], values[column ? at - 1 : at], values[column < columns - 1 ? at + 1 : at]);
  for (let row = 0, at = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, at++) out[at] = pick(along[at], along[row ? at - columns : at], along[row < rows - 1 ? at + columns : at]);
  return out;
}
const lowest = (own, before, after) => Math.min(own, before, after);
const highest = (own, before, after) => Math.max(own, before, after);
const average = (own, before, after) => (before + 2 * own + after) / 4;

const soften = (field, values) => values.set(overNeighbours(field, values, average));

function removeSpikes(field) {
  const { xs, ys, heights } = field,
    columns = xs.length,
    open = overNeighbours(field, overNeighbours(field, heights, lowest), highest);
  for (let row = 1; row < ys.length - 1; row++) {
    if (ys[row + 1] - ys[row - 1] > THIN_LINES) continue;
    for (let column = 1; column < columns - 1; column++) {
      const at = row * columns + column;
      if (xs[column + 1] - xs[column - 1] <= THIN_LINES) heights[at] = Math.min(heights[at], open[at] + THIN);
    }
  }
}

// Lowers whatever stands higher over another corner than `steepest` allows for the way between them.
function limitSlope({ xs, ys }, values, steepest, rounds) {
  const columns = xs.length,
    rows = ys.length;
  const sweep = (rowStep, columnStep) => {
    for (let count = 0; count < rows; count++) {
      const row = rowStep > 0 ? count : rows - 1 - count,
        up = count ? Math.abs(ys[row] - ys[row - rowStep]) * steepest : 0;
      for (let step = 0; step < columns; step++) {
        const column = columnStep > 0 ? step : columns - 1 - step,
          at = row * columns + column,
          side = step ? Math.abs(xs[column] - xs[column - columnStep]) * steepest : 0;
        let value = values[at];
        if (step) value = Math.min(value, values[at - columnStep] + side);
        if (count) value = Math.min(value, values[at - rowStep * columns] + up);
        if (step && count) value = Math.min(value, values[at - rowStep * columns - columnStep] + Math.sqrt(side * side + up * up));
        values[at] = value;
      }
    }
  };
  for (let round = 0; round < rounds; round++) for (const rowStep of [1, -1]) for (const columnStep of [1, -1]) sweep(rowStep, columnStep);
}

// How far every corner is from the line where `values` changes its sign: less than 0 on the wet side.
function distanceToShore(field, values) {
  const { xs, ys } = field,
    columns = xs.length,
    distances = new Float32Array(values.length).fill(1e9);
  const meet = (one, other, gap) => {
    const from = values[one] || LEAST,
      to = values[other] || LEAST;
    if (from > 0 === to > 0) return;
    const along = (gap * from) / (from - to);
    distances[one] = Math.min(distances[one], along);
    distances[other] = Math.min(distances[other], gap - along);
  };
  for (let row = 0, at = 0; row < ys.length; row++)
    for (let column = 0; column < columns; column++, at++) {
      if (column < columns - 1) meet(at, at + 1, xs[column + 1] - xs[column]);
      if (row < ys.length - 1) meet(at, at + columns, ys[row + 1] - ys[row]);
    }
  limitSlope(field, distances, 1, 1);
  for (let at = 0; at < distances.length; at++) if (values[at] < 0) distances[at] = -distances[at];
  return distances;
}

// Every piece of land and water, as each(corners, area, isLand).
export function forEachPatch({ xs, ys }, values, each) {
  const columns = xs.length,
    rows = ys.length,
    seen = new Uint8Array(values.length),
    widthAt = (lines, at) => ((lines[at + 1] ?? lines[at]) - (lines[at - 1] ?? lines[at])) / 2;
  for (let first = 0; first < values.length; first++) {
    if (seen[first]) continue;
    const isLand = values[first] > 0,
      corners = [first];
    let area = 0;
    const add = at => {
      if (seen[at] || values[at] > 0 !== isLand) return;
      seen[at] = 1;
      corners.push(at);
    };
    seen[first] = 1;
    for (let next = 0; next < corners.length; next++) {
      const at = corners[next],
        column = at % columns,
        row = (at / columns) | 0;
      area += widthAt(xs, column) * widthAt(ys, row);
      if (column) add(at - 1);
      if (column < columns - 1) add(at + 1);
      if (row) add(at - columns);
      if (row < rows - 1) add(at + columns);
    }
    each(corners, area, isLand);
  }
}

function removeSmallPatches(field, values) {
  forEachPatch(field, values, (corners, area, isLand) => {
    if (area < (isLand ? SMALLEST_ISLAND : SMALLEST_POND)) for (const at of corners) values[at] = isLand ? -DRY : DRY;
  });
}

// Open water widens over low shores, where nothing stands on them.
function widenWater(field, water, shore, freeAt) {
  const { xs, ys, heights } = field,
    columns = xs.length,
    distances = distanceToShore(field, shore);
  for (let row = 0, at = 0; row < ys.length; row++)
    for (let column = 0; column < columns; column++, at++) {
      const away = distances[at];
      if (away > 0 && away < 2 * SHORE.cutBack) {
        const isLow = clamp((SHORE.high - (heights[at] - water)) / (SHORE.high - SHORE.low), 0, 1),
          x = xs[column],
          y = ys[row];
        distances[at] = away - SHORE.cutBack * isLow * freeAt(x, y) * (1 + 0.35 * roughAt(x * 1.7, y * 1.7));
      }
      shore[at] = distances[at] || -LEAST;
    }
  removeSmallPatches(field, shore);
}

const roughAt = (x, y) => noise(x / 330 + 9, y / 330);

function beachHeight(away, above, x, y) {
  const wide = SHORE.narrow + (SHORE.wide - SHORE.narrow) * (0.5 + 0.5 * roughAt(x, y)),
    least = Math.min(SHORE.mostAbove, away * SHORE.above),
    most = away * SHORE.slope + (SHORE.behind * away * away) / (away + 2 * wide);
  return Math.max(least, Math.min(most, above));
}

function bedDepth(away, free) {
  const plain = Math.min(SHORE.mostBelow, away * SHORE.below),
    open = Math.min(away, SHORE.dropWidth) * SHORE.drop + clamp(away - SHORE.dropWidth, 0, 200) * 0.1;
  return plain + (open - plain) * free;
}

// Shapes the heights of a field. water: how high the water is, or null; steepest: the most the ground rises over as far;
// freeAt(x, y): for open water, from 0 to 1 how far its shores may be cut back there. Returns how far each corner is from
// the shore, less than 0 in the water, or null for a map without any.
export function shapeField(field, { water, steepest, freeAt }) {
  const { xs, ys, heights } = field;
  removeSpikes(field);
  limitSlope(field, heights, steepest, 2);
  soften(field, heights);
  if (water === null) return null;
  let shore = distanceToShore(field, heights.map(height => height - water));
  // (smoothing can cut more islands and ponds off, so twice)
  for (let round = 0; round < 2; round++) {
    removeSmallPatches(field, shore);
    shore = distanceToShore(field, shore);
    for (let times = 0; times < 2; times++) soften(field, shore);
  }
  removeSmallPatches(field, shore);
  if (freeAt) widenWater(field, water, shore, freeAt);
  shore = distanceToShore(field, shore);
  soften(field, shore);
  for (let row = 0, at = 0; row < ys.length; row++)
    for (let column = 0; column < xs.length; column++, at++) {
      const away = shore[at],
        x = xs[column],
        y = ys[row];
      if (away > 0) heights[at] = water + beachHeight(away, heights[at] - water, x, y);
      else heights[at] = Math.max(water + away * SHORE.behind, Math.min(heights[at], water - bedDepth(-away, freeAt ? freeAt(x, y) : 0))) - LEAST;
    }
  limitSlope(field, heights, steepest, 2);
  soften(field, heights);
  return shore;
}
