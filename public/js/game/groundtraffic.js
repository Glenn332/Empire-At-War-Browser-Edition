// What flies along the lanes of a land map (<Lane> in a <Ground>, groundfiles.js): one thing behind the other at one speed,
// each lane one way. Where each of them is comes from the clock of the battle alone, so every page has it at the same place
// and nothing is sent. Craft and shots meet them by their own shape (flightground.js asks), trafficview.js draws them.
import { randomFrom } from './distantplan.js';
import { isNo, numberIn, wordsOf } from './effectrows.js';
import { distance, pointsOf, roundedLine } from './groundline.js';
import { placeMatrix } from './groundseat.js';
import { clamp } from './groundshape.js';
import { hitThing } from './groundthings.js';

const MOST_THINGS = 2000; // in one lane
const GROUPS = { most: 5, apart: 0.5, uneven: 0.16 }; // they fly in groups, closer to each other than the lane's gap
const STRAYS = { group: 7, each: 4 }; // how far from the middle of the lane, across and up
const SEED = 977;

const SHORTEST = 0.01; // of a piece of a lane
// Whether something can fly along these points.
const isLong = points => points.some((point, index) => index > 0 && distance(points[index - 1], point) >= SHORTEST);

// The rows <Lane> of a <Ground>: { models, speed, gap, round, isSolid, points: [[x, y, z], ...] }.
export function readLanes(node) {
  const rows = node.all('Lane').map(row => ({
    models: wordsOf(row.attrs.Models).map(name => name.replace(/\.alo$/i, '') + '.ALO'),
    speed: numberIn(row.attrs.Speed, 70, 1, 1000),
    gap: numberIn(row.attrs.Gap, 100, 10, 5000),
    round: numberIn(row.attrs.Round, 0, 0, 5000),
    isSolid: !isNo(row.attrs.Solid),
    points: pointsOf(row)
  }));
  const isWhole = ({ models, points }) => models.length > 0 && isLong(points);
  if (!rows.every(isWhole)) console.warn('Grounds: a <Lane> without Models or without two different <Point> of three numbers is left out');
  return rows.filter(isWhole);
}

class Lane {
  constructor({ models, speed, gap, round, isSolid, points }, seed, shapeOf) {
    Object.assign(this, { models, speed, isSolid });
    this.shapes = models.map(shapeOf);
    // how far one of them reaches from its middle
    this.reach = Math.max(
      1,
      ...this.shapes.map(shape => (shape ? Math.hypot(...[0, 1, 2].map(axis => Math.max(-shape.box[axis], shape.box[axis + 3]))) : 0))
    );
    this.room = this.reach + STRAYS.group / 2 + STRAYS.each / 2;
    this.pieces = [];
    this.long = 0;
    this.measure(roundedLine(points, round));
    const count = clamp(Math.floor(this.long / gap), 1, MOST_THINGS);
    this.gap = this.long / count;
    this.things = this.fill(count, randomFrom(seed));
  }

  measure(line) {
    for (let at = 1; at < line.length; at++) {
      const [from, to] = [line[at - 1], line[at]],
        long = distance(from, to);
      if (long < SHORTEST) continue;
      const way = from.map((value, axis) => (to[axis] - value) / long),
        flat = Math.hypot(way[0], way[1]) || 1;
      this.pieces.push({
        from,
        way,
        long,
        start: this.long,
        aside: [-way[1] / flat, way[0] / flat],
        heading: Math.atan2(way[1], way[0]),
        pitch: Math.asin(clamp(way[2], -1, 1)),
        least: from.map((value, axis) => Math.min(value, to[axis])),
        most: from.map((value, axis) => Math.max(value, to[axis]))
      });
      this.long += long;
    }
  }

  // They fly in loose groups with a longer gap between two of these. None is more than a gap from its even place, which
  // forEachOn counts on.
  fill(count, chance) {
    const things = [];
    while (things.length < count) {
      const many = Math.min(count - things.length, 2 + Math.floor(chance() * (GROUPS.most - 1))),
        aside = (chance() - 0.5) * STRAYS.group,
        up = (chance() - 0.5) * STRAYS.group;
      for (let number = 0; number < many; number++)
        things.push({
          at: (things.length + ((many - 1) / 2 - number) * GROUPS.apart + (chance() - 0.5) * GROUPS.uneven) * this.gap,
          aside: aside + (chance() - 0.5) * STRAYS.each,
          up: up + (chance() - 0.5) * STRAYS.each,
          kind: Math.floor(chance() * this.models.length)
        });
    }
    return things;
  }

  // How far along the lane one of its things is.
  wayOf(thing, time) {
    return (((thing.at + this.speed * time) % this.long) + this.long) % this.long;
  }

  // Where it is then and how it is turned, in `out`: { x, y, z, heading, pitch }.
  placeOf(thing, time, out) {
    const along = this.wayOf(thing, time);
    let low = 0,
      high = this.pieces.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.pieces[middle].start <= along) low = middle;
      else high = middle - 1;
    }
    const { from, way, start, aside, heading, pitch } = this.pieces[low];
    out.x = from[0] + way[0] * (along - start) + aside[0] * thing.aside;
    out.y = from[1] + way[1] * (along - start) + aside[1] * thing.aside;
    out.z = from[2] + way[2] * (along - start) + thing.up;
    out.heading = heading;
    out.pitch = pitch;
    return out;
  }

  // Whether a box comes within reach of a piece of the lane.
  meets({ least, most }, low, high) {
    return [0, 1, 2].every(axis => least[axis] - this.room <= high[axis] && most[axis] + this.room >= low[axis]);
  }

  // Calls each(thing) for those between two places along the lane.
  forEachOn(from, to, time, each) {
    const { things, gap } = this,
      first = Math.floor((from - this.speed * time) / gap) - 2,
      last = Math.min(first + things.length - 1, Math.ceil((to - this.speed * time) / gap) + 2);
    for (let number = first; number <= last; number++) {
      const thing = things[((number % things.length) + things.length) % things.length],
        along = this.wayOf(thing, time);
      if (along >= from && along <= to) each(thing);
    }
  }
}

const place = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 };
export const trafficMatrix = ({ x, y, z, heading, pitch }) =>
  placeMatrix({ x, y, z, turns: [0, (-pitch * 180) / Math.PI, (heading * 180) / Math.PI], scale: 1 });

export class GroundTraffic {
  // shapeOf(file): the solid shape of a model (collmesh.js), or null
  constructor(lanes, shapeOf) {
    this.lanes = lanes.map((lane, number) => new Lane(lane, SEED + number * 31, shapeOf));
    this.solid = this.lanes.filter(lane => lane.isSolid);
    this.world = null; // the battle, whose clock counts
  }

  get time() {
    return this.world?.time || 0;
  }

  // Whether any of them may be within `room` of a place.
  near(x, y, z, room) {
    const low = [x - room, y - room, z - room],
      high = [x + room, y + room, z + room];
    return this.solid.some(lane => lane.pieces.some(piece => lane.meets(piece, low, high)));
  }

  // The share of the way at which a line first meets one of them, or -1.
  hit(x0, y0, z0, x1, y1, z1, outNormal = null) {
    const low = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
      high = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
      { time } = this;
    let first = -1;
    for (const lane of this.solid)
      for (const piece of lane.pieces) {
        if (!lane.meets(piece, low, high)) continue;
        const { from, way, long, start } = piece,
          alongOf = (x, y, z) => (x - from[0]) * way[0] + (y - from[1]) * way[1] + (z - from[2]) * way[2],
          [one, other] = [alongOf(x0, y0, z0), alongOf(x1, y1, z1)];
        lane.forEachOn(
          start + Math.max(-lane.reach, Math.min(one, other) - lane.reach),
          start + Math.min(long + lane.reach, Math.max(one, other) + lane.reach),
          time,
          thing => {
            const shape = lane.shapes[thing.kind];
            if (!shape) return;
            const { inverse } = trafficMatrix(lane.placeOf(thing, time, place)),
              share = hitThing({ inverse, shape }, x0, y0, z0, x1, y1, z1, outNormal && facing);
            if (share < 0 || (first >= 0 && first <= share)) return;
            first = share;
            if (outNormal) Object.assign(outNormal, facing);
          }
        );
      }
    return first;
  }
}

const facing = { x: 0, y: 0, z: 1 };
