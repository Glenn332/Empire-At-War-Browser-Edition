// The ways of a land map: lines through a tunnel, under a street or between trees that computer pilots fly along
// (pilotways.js). They come from the file of Data/XML/Grounds/Ways that the <Ground> names, and a map without one has none.
// Heights and places are those of the battle.
//
//   ground.ways        [Way], or null
//   way.places         its middle line, a place every STEP units: { x, y, z, radius }. radius: how tight the bend is there
//   way.joins          where another way starts, ends or goes on from here: { at, way, to }, two places of the two lines
import { fetchText } from '../vfs.js';
import { parseXML } from '../xml.js';
import { distance, pointsOf, roundedLine } from './groundline.js';

export const STEP = 40; // from one place of a line to the next
const LIMITS = { Width: [100, 20, 2000], Height: [80, 20, 2000], Round: [0, 0, 5000] }; // when left out, least, most
const BEND = 3; // places to either side that a bend is measured over
const STRAIGHT = 1e5;
const FARTHEST = 1e5; // no land reaches as far from its middle

const isYes = text => /^\s*(yes|true|1)\s*$/i.test(text || '');

function numberOf(attrs, name) {
  const [standard, least, most] = LIMITS[name],
    value = parseFloat(attrs[name]);
  return Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : standard;
}

const between = (from, to, share) => ({
  x: from.x + (to.x - from.x) * share,
  y: from.y + (to.y - from.y) * share,
  z: from.z + (to.z - from.z) * share
});
const gap = (from, to) => Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);

// A line with its places evenly apart.
function evenly(line) {
  const places = [{ ...line[0] }];
  let left = STEP;
  for (let index = 1; index < line.length; index++) {
    const from = line[index - 1],
      far = gap(from, line[index]);
    let along = left;
    for (; along <= far; along += STEP) places.push(between(from, line[index], along / far));
    left = along - far;
  }
  if (gap(places.at(-1), line.at(-1)) < STEP / 4) places.pop();
  places.push({ ...line.at(-1) });
  return places;
}

// The circle through three places: its radius.
function radiusOf(before, here, after) {
  const [one, two, three] = [gap(before, here), gap(here, after), gap(before, after)],
    half = (one + two + three) / 2,
    area = Math.sqrt(Math.max(0, half * (half - one) * (half - two) * (half - three)));
  return area < 1e-3 ? STRAIGHT : Math.min(STRAIGHT, (one * two * three) / (4 * area));
}

export class Way {
  constructor({ name = '', width, height, isCovered = false, isFollowed = false, points, round = 0 }) {
    Object.assign(this, { name, width, height, isCovered, isFollowed, joins: [] });
    this.places = evenly(roundedLine(points, round).map(([x, y, z]) => ({ x, y, z })));
    this.last = this.places.length - 1;
    const { places, last } = this;
    places.forEach((place, index) => {
      const reach = Math.min(BEND, index, last - index);
      place.radius = reach ? radiusOf(places[index - reach], place, places[index + reach]) : STRAIGHT;
    });
  }

  // The place of the line nearest to one of the battle, from `first` to `last` of them.
  nearest(at, first = 0, last = this.last) {
    let best = -1,
      least = Infinity;
    for (let index = Math.max(0, first); index <= Math.min(this.last, last); index++) {
      const far = gap(this.places[index], at);
      if (far >= least) continue;
      least = far;
      best = index;
    }
    return best;
  }

  // Whether a place of the battle is in the free room round a place of the line.
  holds(at, index) {
    const place = this.places[index];
    return Math.hypot(at.x - place.x, at.y - place.y) < this.width / 2 + STEP / 2 && Math.abs((at.z || 0) - place.z) < this.height;
  }

  // How the line runs at a place, forward (1) or back (-1).
  headingAt(index, turn) {
    const from = this.places[Math.max(0, index - 1)],
      to = this.places[Math.min(this.last, index + 1)];
    return Math.atan2((to.y - from.y) * turn, (to.x - from.x) * turn);
  }
}

// Two ways meet where one of them ends in the room of the other.
function join(way, other) {
  for (const at of [0, way.last]) {
    const place = way.places[at],
      to = other.nearest(place);
    if (Math.hypot(place.x - other.places[to].x, place.y - other.places[to].y) > (way.width + other.width) / 2 || Math.abs(place.z - other.places[to].z) > other.height / 2) continue;
    way.joins.push({ at, way: other, to });
    if (to > 0 && to < other.last) other.joins.push({ at: to, way, to: at });
  }
}

export function readWays(text, warn = line => console.warn(line)) {
  const root = parseXML(text).child('Ways'),
    ways = [];
  for (const node of root?.all('Way') || []) {
    const { attrs } = node,
      points = pointsOf(node);
    if (!points.some(point => distance(point, points[0]) >= STEP)) {
      warn(`Ways: ${attrs.Name || 'a way'} needs two points, ${STEP} apart or more`);
      continue;
    }
    if (points.some(point => distance(point, [0, 0, 0]) > FARTHEST)) {
      warn(`Ways: ${attrs.Name || 'a way'} has a point far outside the land`);
      continue;
    }
    ways.push(
      new Way({
        name: attrs.Name || '',
        width: numberOf(attrs, 'Width'),
        height: numberOf(attrs, 'Height'),
        round: numberOf(attrs, 'Round'),
        isCovered: isYes(attrs.Covered),
        isFollowed: isYes(attrs.Follow),
        points
      })
    );
  }
  for (const way of ways) for (const other of ways) if (other !== way) join(way, other);
  return ways.length ? ways : null;
}

export async function loadWays(file) {
  if (!/^[\w -]+$/.test(file || '')) return null;
  const text = await fetchText(`DATA/XML/GROUNDS/WAYS/${file.toUpperCase()}.XML`).catch(() => null),
    ways = text && readWays(text);
  if (!ways) console.warn(`Ways of a ground: ${file}.xml was not found or has no ways`);
  return ways || null;
}
