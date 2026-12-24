// How craft and ships come and go in a battle over the ground of a planet (flightground.js): nobody jumps into its air, so
// they fly in from beyond the edge they arrive at and fly away again, in sight all the way. They have the state of a jump
// meanwhile (unit.hyper), so all that leaves arriving craft alone does so here as well.
import { takeAway } from './shipcourse.js';
import { keepPlace } from './wingarrival.js';

const FRAMES = 150; // a state of a jump counts to this
const RATE = 30;
const OUTSIDE = 0.9; // seconds before they cross the edge, and from there until they are free to fly
const INSIDE = 1.5;
const PACE = 0.9; // the share of their top speed
const LEAST_PACE = 90;
const FARTHEST = 4000;
const MARGIN = 20;
const LOOKS = { from: -600, to: 1500, step: 100, sides: [-110, -55, 0, 55, 110], under: 15, raise: 45, tries: 12 };
const BESIDE = { ahead: 40, aheadEach: 32, aside: 10, asideEach: 26, up: 2, upEach: 3 }; // places of a pilot's wingmen, by pairs
const AWAY = { rate: 0.6, gains: 90, most: 620, climbs: 0.16, steepest: 0.32 };
const VIEW = { black: 0.2, clears: 0.9 }; // seconds a pilot who comes in sees nothing, and then until all is clear

const craftOf = entity => (entity.isSquad ? entity.fighters : [entity]).filter(unit => !unit.dead);

// Whether a unit is in a real jump, which has its streaks, its flash and its sounds.
export const isJumping = unit => !!unit.hyper && !unit.world?.ground;

// A height clear of the ground and all that stands on it, for a whole squadron on its way in over a place.
export function arrivalHeight(ground, x, y, heading) {
  const aheadX = Math.cos(heading),
    aheadY = Math.sin(heading);
  let height = -Infinity;
  for (let along = LOOKS.from; along <= LOOKS.to; along += LOOKS.step) height = Math.max(height, ground.clearHeightAt(x + aheadX * along, y + aheadY * along));
  const isOpen = z =>
    LOOKS.sides.every(aside => {
      const fromX = x + aheadX * LOOKS.from - aheadY * aside,
        fromY = y + aheadY * LOOKS.from + aheadX * aside,
        long = LOOKS.to - LOOKS.from;
      return ground.hit(fromX, fromY, z, fromX + aheadX * long, fromY + aheadY * long, z) < 0;
    });
  for (let tries = 0; tries < LOOKS.tries && !isOpen(height - LOOKS.under); tries++) height += LOOKS.raise;
  return height;
}

// How far back along its way the edge is that a craft comes over.
function edgeBehind(ground, { x, y }, aheadX, aheadY) {
  const back = (at, half, way) => (Math.abs(way) < 0.05 ? Infinity : Math.max(0, (half + at * Math.sign(way)) / Math.abs(way)));
  return Math.min(FARTHEST, back(x, ground.halfX, aheadX), back(y, ground.halfY, aheadY));
}

// Starts the way in of a squadron or ship that stands where it is to come over the edge.
export function flyIn(world, entity) {
  const crew = craftOf(entity),
    [lead] = crew;
  if (!lead) return;
  const { heading, z: leadHeight = 0 } = lead,
    aheadX = Math.cos(heading),
    aheadY = Math.sin(heading),
    speed = Math.min(...crew.map(unit => Math.max(LEAST_PACE, (unit.maxSpeed || 150) * PACE))),
    // (a height a script asked for is over that)
    least = arrivalHeight(world.ground, lead.x, lead.y, heading) + Math.max(0, entity.flightHeight || 0),
    // (so that the foremost of them starts outside as well)
    outside = Math.max(OUTSIDE, (Math.max(...crew.map(unit => edgeBehind(world.ground, unit, aheadX, aheadY))) + MARGIN) / speed),
    seconds = outside + INSIDE;
  for (const unit of crew) {
    unit.hyper = { f: FRAMES - seconds * RATE, tx: unit.x + aheadX * speed * INSIDE, ty: unit.y + aheadY * speed * INSIDE, h: heading, shown: true, resumes: false, dark: 0, speed, least: least + (unit.z || 0) - leadHeight, length: seconds };
    unit.speed = speed;
    unit.z = unit.hyper.least;
    unit.pitch = unit.roll = 0;
    placeOnWay(unit);
  }
  if (!entity.isSquad) return;
  entity.hyper = seconds;
  entity.alone = true;
}

function placeOnWay(unit) {
  const { hyper } = unit,
    left = (Math.max(0, FRAMES - hyper.f) / RATE) * hyper.speed;
  unit.x = hyper.tx - Math.cos(hyper.h) * left;
  unit.y = hyper.ty - Math.sin(hyper.h) * left;
  unit.syncObj();
}

// The others of a squadron a person will fly come in beside and a little ahead of the pilot, in view.
export function besidePilot(squad) {
  const [lead, ...others] = squad.fighters || [];
  if (!lead?.hyper?.speed) return;
  const { tx, ty, h } = lead.hyper;
  others.forEach((craft, index) => {
    if (!craft.hyper) return;
    const pair = Math.floor(index / 2) + 1,
      ahead = BESIDE.ahead + BESIDE.aheadEach * pair,
      aside = (index % 2 ? -1 : 1) * (BESIDE.aside + BESIDE.asideEach * pair),
      up = BESIDE.up + BESIDE.upEach * pair;
    craft.hyper.tx = tx + Math.cos(h) * ahead - Math.sin(h) * aside;
    craft.hyper.ty = ty + Math.sin(h) * ahead + Math.cos(h) * aside;
    craft.z = craft.hyper.least = lead.z + up;
    craft.hyper.keeps = { place: { ahead, aside, up }, index, heading: h };
    placeOnWay(craft);
  });
}

// Sends a craft or ship away over the edge, faster and higher until the haze has it. It is no loss.
export function flyAway(unit, wait = 0) {
  unit.hyper = { f: FRAMES, tx: unit.x, ty: unit.y, h: unit.heading, shown: true, resumes: false, dark: 0, speed: unit.speed || 0, isLeaving: true, climb: Math.max(0, unit.pitch || 0), wait };
}

// Craft on their way in that nobody can have seen yet.
export const isStillOutside = unit => !!unit.hyper?.speed && !unit.hyper.isLeaving && Math.hypot(unit.x - unit.hyper.tx, unit.y - unit.hyper.ty) > unit.hyper.speed * INSIDE;

// One step on the way in or away, in place of that of a jump.
export function flyStep(world, unit, dt) {
  const { hyper } = unit;
  if (hyper.isLeaving) {
    leaveStep(world, unit, hyper, dt);
    return;
  }
  hyper.f += dt * RATE;
  placeOnWay(unit);
  unit.speed = hyper.speed;
  if (hyper.f < FRAMES) return;
  if (hyper.keeps) keepPlace(world, unit, hyper.keeps);
  unit.hyper = null;
}

function leaveStep(world, unit, hyper, dt) {
  if (hyper.wait > 0) hyper.wait -= dt;
  else {
    hyper.f -= dt * RATE * AWAY.rate;
    hyper.speed = Math.min(AWAY.most, hyper.speed + AWAY.gains * dt);
    hyper.climb = Math.min(AWAY.steepest, hyper.climb + AWAY.climbs * dt);
  }
  // (what flew low comes up over the hills ahead of it)
  const flat = Math.cos(hyper.climb) * hyper.speed * dt,
    x = unit.x + Math.cos(hyper.h) * flat,
    y = unit.y + Math.sin(hyper.h) * flat,
    climb = Math.sin(hyper.climb) * hyper.speed * dt,
    short = world.ground.clearHeightAt(x, y) - (unit.z || 0);
  unit.x = x;
  unit.y = y;
  unit.z = (unit.z || 0) + Math.max(climb, Math.min(short, hyper.speed * 0.5 * dt));
  unit.pitch = hyper.climb;
  unit.roll = (unit.roll || 0) * Math.max(0, 1 - dt * 3);
  unit.speed = hyper.speed;
  unit.syncObj();
  if (hyper.f <= 0) takeAway(world, unit);
}

// How black the view of a pilot is whose craft comes in, 1 to 0. age: seconds since it began.
export function arrivalBlack(age) {
  const share = Math.min(1, Math.max(0, (age - VIEW.black) / VIEW.clears));
  return 1 - share * share * (3 - 2 * share);
}
