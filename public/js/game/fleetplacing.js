// Where the ships of a fleet stand when a space battle of a conquest begins, and which of them begin it, when a mod's
// script has decided so (the object Deployment, see deployment.js). A unit of the battle's setup may carry
//   begins   whether it is there from the start; the others wait as reinforcements
//   place    { x, y, facing }: how far to the right of its side's marker and how far ahead of it, towards the enemy, and
//            how many degrees it is turned to starboard
// A battle without these is set up as always.
//
// The rules follow Admiral's Directive by hostileninja.
import { spacePop } from './campaignbattle.js';

const DEGREES = Math.PI / 180;
// No ship begins nearer to the enemy than this part of the way there.
export const FARTHEST = 0.6;
const ROOM_BETWEEN = 18;
const ROUNDS = 80;
// overlaps this small are left alone
const SLIGHT = 1;
const MOST_CROWDED = 400;

// Who begins, out of what the battle would do by itself. As many as the population limit holds, in the battle's own
// order. `stays` tells of units that are no part of the choice, and `admit` is a further limit on the field.
export function chosenToBegin(usual, limit, stays, admit = null) {
  const all = [...usual.field, ...usual.waiting];
  if (!all.some(unit => unit.begins !== undefined) || all.some(unit => unit.pathfinder)) return usual;
  const field = new Set(usual.field.filter(stays));
  let room = limit > 0 ? limit : Infinity,
    chosen = 0;
  for (const unit of field) {
    admit?.(unit.type);
    room -= spacePop(unit.type);
  }
  for (const unit of all) {
    if (stays(unit) || !unit.begins || spacePop(unit.type) > room || (admit && !admit(unit.type))) continue;
    field.add(unit);
    room -= spacePop(unit.type);
    chosen++;
  }
  return chosen ? { field: all.filter(unit => field.has(unit)), waiting: all.filter(unit => !field.has(unit)) } : usual;
}

// Keeps a place within `limit` of the marker.
export function within(place, limit) {
  const away = Math.hypot(place.x, place.y),
    share = away > limit ? limit / away : 1;
  return { ...place, x: place.x * share, y: place.y * share };
}

// The usual arrangement, [{ u, x, y }] on the map, with the ships that have a place of their own put there.
export function standAt(arranged, marker, facing, enemy) {
  if (!arranged.some(({ u }) => u.place)) return arranged;
  const ahead = { x: Math.cos(facing), y: Math.sin(facing) },
    limit = FARTHEST * Math.hypot(enemy.x - marker.x, enemy.y - marker.y);
  return arranged.map(spot => {
    const { place } = spot.u;
    if (!place || ![place.x, place.y, place.facing].every(Number.isFinite)) return spot;
    const { x, y } = within(place, limit);
    return {
      ...spot,
      x: marker.x + ahead.x * y + ahead.y * x,
      y: marker.y + ahead.y * y - ahead.x * x,
      heading: facing - place.facing * DEGREES
    };
  });
}

// ---- room between ships ----

const axesOf = ({ facing }) => {
  const turn = facing * DEGREES;
  return [
    { x: Math.sin(turn), y: Math.cos(turn) },
    { x: Math.cos(turn), y: -Math.sin(turn) }
  ];
};
const reach = (box, [bow, side], axis) =>
  (box.length / 2) * Math.abs(bow.x * axis.x + bow.y * axis.y) + (box.beam / 2) * Math.abs(side.x * axis.x + side.y * axis.y);

// The shortest way for `b` to get clear of `a`, or null when they do not touch.
function wayOut(a, b) {
  const apart = { x: b.x - a.x, y: b.y - a.y };
  if (Math.hypot(apart.x, apart.y) > (Math.hypot(a.length, a.beam) + Math.hypot(b.length, b.beam)) / 2 + ROOM_BETWEEN) return null;
  const axesA = axesOf(a),
    axesB = axesOf(b);
  let best = null;
  for (const axis of [...axesA, ...axesB]) {
    const along = apart.x * axis.x + apart.y * axis.y,
      overlap = reach(a, axesA, axis) + reach(b, axesB, axis) + ROOM_BETWEEN - Math.abs(along);
    if (overlap <= 0) return null;
    if (!best || overlap < best.overlap) best = { overlap, x: along < 0 ? -axis.x : axis.x, y: along < 0 ? -axis.y : axis.y };
  }
  return best;
}
export const touching = (a, b) => !!wayOut(a, b);

// Moves ships apart: boxes { x, y, facing, length, beam }. Those in `held` keep their place and the others give way.
export function makeRoom(boxes, held, limit) {
  const out = boxes.map(box => ({ ...box })),
    rounds = out.length > MOST_CROWDED ? 0 : ROUNDS;
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const way = wayOut(out[i], out[j]);
        if (!way || way.overlap < SLIGHT) continue;
        moved = true;
        const share = held.has(i) === held.has(j) ? 0.5 : held.has(i) ? 0 : 1;
        out[i].x -= way.x * way.overlap * share;
        out[i].y -= way.y * way.overlap * share;
        out[j].x += way.x * way.overlap * (1 - share);
        out[j].y += way.y * way.overlap * (1 - share);
      }
    if (limit > 0) out.forEach((box, at) => (out[at] = within(box, limit)));
    if (!moved) break;
  }
  return out;
}
