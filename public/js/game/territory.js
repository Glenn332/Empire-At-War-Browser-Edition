// Which ground of a flat map belongs to whom, and the outlines of it, for borders on the galaxy map and the radar
// (territoryborders.js). The rules and the look follow the Admiral's Directive edition by hostileninja.
//
// Every place spreads influence that fades with distance. Ground belongs to the owner with the most influence there, and
// to nobody where all of it is weak.

const LEAST_INFLUENCE = 0.07;
const MOST_EXTRA_REACH = 0.15;
const OUTSIDE = -1e-6;

// The usual distance between a place and the one next to it.
export function usualGap(places) {
  const gaps = places
    .map(place => Math.min(...places.filter(other => other !== place).map(other => Math.hypot(place.x - other.x, place.y - other.y))))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] || 1;
}

// `places`: [{ x, y, owner, weight }], with a weight of 1 or more. `frame`: { x, y, width, height } in the same units, cut
// in cells of `cell`. `reach`: how far a place of weight 1 spreads its influence.
export function territoryOf(places, frame, cell, reach) {
  const columns = Math.max(1, Math.ceil(frame.width / cell)),
    rows = Math.max(1, Math.ceil(frame.height / cell)),
    grounds = new Map();
  for (const place of places) {
    let ground = grounds.get(place.owner);
    if (!ground) grounds.set(place.owner, (ground = { owner: place.owner, influence: new Float32Array(columns * rows), left: columns, right: -1, top: rows, bottom: -1 }));
    const far = reach * (1 + MOST_EXTRA_REACH * Math.min(1, place.weight - 1)),
      x = (place.x - frame.x) / cell - 0.5,
      y = (place.y - frame.y) / cell - 0.5,
      left = Math.max(0, Math.ceil(x - far / cell)),
      right = Math.min(columns - 1, Math.floor(x + far / cell)),
      top = Math.max(0, Math.ceil(y - far / cell)),
      bottom = Math.min(rows - 1, Math.floor(y + far / cell));
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++) {
        const near = 1 - (Math.hypot(column - x, row - y) * cell) / far;
        if (near <= 0) continue;
        const at = row * columns + column;
        ground.influence[at] = Math.max(ground.influence[at], place.weight * near * near);
      }
    ground.left = Math.min(ground.left, left);
    ground.right = Math.max(ground.right, right);
    ground.top = Math.min(ground.top, top);
    ground.bottom = Math.max(ground.bottom, bottom);
  }
  return { columns, rows, grounds: [...grounds.values()], ...strongest([...grounds.values()], columns * rows) };
}

// The two strongest influences in every cell, and whose the first is.
function strongest(grounds, cells) {
  const first = new Float32Array(cells),
    second = new Float32Array(cells),
    holder = new Int16Array(cells).fill(-1);
  grounds.forEach(({ influence }, number) => {
    for (let at = 0; at < cells; at++) {
      const value = influence[at];
      if (value > first[at]) {
        second[at] = first[at];
        first[at] = value;
        holder[at] = number;
      } else if (value > second[at]) second[at] = value;
    }
  });
  return { first, second, holder };
}

export function ownerAt(territory, column, row) {
  const at = row * territory.columns + column;
  return territory.first[at] >= LEAST_INFLUENCE ? territory.grounds[territory.holder[at]].owner : null;
}

// The outlines of one owner's ground as closed loops of [x, y] in cells. They run where the owner's lead over the
// strongest other is zero, so two neighbours share exactly the same line.
export function outlinesOf(territory, number) {
  const { columns, rows, first, second, holder } = territory,
    ground = territory.grounds[number];
  const lead = (column, row) => {
    if (column < 0 || row < 0 || column >= columns || row >= rows) return OUTSIDE;
    const at = row * columns + column;
    // never exactly zero, so a corner is always on one side of the line
    return ground.influence[at] - Math.max(LEAST_INFLUENCE, holder[at] === number ? second[at] : first[at]) || OUTSIDE;
  };
  const points = new Map(),
    links = new Map(),
    wide = columns + 2;
  // where the line crosses between the middle of a cell and that of the next one, to the right or below
  const crossing = (column, row, below) => {
    const key = ((row + 1) * wide + column + 1) * 2 + below;
    if (!points.has(key)) {
      const here = lead(column, row),
        part = here / (here - (below ? lead(column, row + 1) : lead(column + 1, row)));
      points.set(key, [column + 0.5 + (below ? 0 : part), row + 0.5 + (below ? part : 0)]);
      links.set(key, []);
    }
    return key;
  };
  const join = (a, b) => {
    links.get(a).push(b);
    links.get(b).push(a);
  };
  for (let row = ground.top - 1; row <= ground.bottom; row++)
    for (let column = ground.left - 1; column <= ground.right; column++) {
      const a = lead(column, row),
        b = lead(column + 1, row),
        c = lead(column + 1, row + 1),
        d = lead(column, row + 1),
        held = [a > 0, b > 0, c > 0, d > 0],
        count = held.filter(Boolean).length;
      if (!count || count === 4) continue;
      const sides = [];
      if (held[0] !== held[1]) sides.push(crossing(column, row, 0));
      if (held[1] !== held[2]) sides.push(crossing(column + 1, row, 1));
      if (held[2] !== held[3]) sides.push(crossing(column, row + 1, 0));
      if (held[3] !== held[0]) sides.push(crossing(column, row, 1));
      if (sides.length === 2) join(...sides);
      else {
        // two opposite corners are held: they are joined if the middle is held too
        const [top, right, bottom, left] = sides;
        if (a + b + c + d > 0 === held[0]) (join(top, right), join(bottom, left));
        else (join(left, top), join(right, bottom));
      }
    }
  const loops = [],
    walked = new Set();
  for (const start of links.keys()) {
    if (walked.has(start)) continue;
    const loop = [];
    for (let key = start; key !== undefined; key = links.get(key).find(next => !walked.has(next))) {
      walked.add(key);
      loop.push(points.get(key));
    }
    loops.push(loop);
  }
  return loops;
}

// Cuts the corners off a closed loop: two points take the place of each, a quarter along its sides.
export function rounded(loop, times = 2) {
  for (let time = 0; time < times; time++)
    loop = loop.flatMap(([x, y], at) => {
      const [toX, toY] = loop[(at + 1) % loop.length];
      return [
        [x * 0.75 + toX * 0.25, y * 0.75 + toY * 0.25],
        [x * 0.25 + toX * 0.75, y * 0.25 + toY * 0.75]
      ];
    });
  return loop;
}

const GLOW_LAYERS = Array.from({ length: 9 }, (_, layer) => ({ depth: 1 - layer * 0.105, strength: 0.04 + layer * 0.012 }));

// Draws each owner's outlines in its colour ([r, g, b], each 0 to 1): a sharp line with a glow that fades inwards. Both stay
// inside the owner's own ground, so neighbours keep a line each. `scale`: pixels to a cell. `style`: { line, glow, strength }
// in pixels. `upwards`: the rows of the territory count from the bottom. Pauses after each owner, so a large map can be
// drawn over several frames.
export function* drawingTerritory(context, territory, colorOf, scale, style, upwards = false) {
  for (const [number, { owner }] of territory.grounds.entries()) {
    const loops = outlinesOf(territory, number);
    if (!loops.length) continue;
    const color = colorOf(owner).slice(0, 3).map(part => Math.round(Math.min(1, part) * 255)).join(',');
    context.save();
    context.beginPath();
    for (const loop of loops) {
      rounded(loop).forEach(([x, y], at) => context[at ? 'lineTo' : 'moveTo'](x * scale, (upwards ? territory.rows - y : y) * scale));
      context.closePath();
    }
    context.clip('evenodd');
    context.lineJoin = 'round';
    for (const { depth, strength } of GLOW_LAYERS) {
      context.lineWidth = 2 * style.glow * depth;
      context.strokeStyle = `rgba(${color},${Math.min(1, strength * style.strength)})`;
      context.stroke();
    }
    context.lineWidth = 2 * style.line;
    context.strokeStyle = `rgba(${color},0.95)`;
    context.stroke();
    context.restore();
    yield;
  }
}

export function drawTerritory(...drawing) {
  for (const _ of drawingTerritory(...drawing));
}
