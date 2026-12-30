// Steers a ship a script flies (Fleet.Fly with Steer) round the hulls about it. A few times a second it looks some
// seconds ahead along a number of ways, above and below and to both sides of its mark, and takes the one that keeps
// clearest of the others, and over land of the ground. Between the looks it only turns, as heavy as it is, and leans into
// the turn.
import { leastHeight, riseOver } from './shipground.js';

const TAU = Math.PI * 2;
const LOOK_EVERY = 0.4;
const STEPS = 10;
const AHEAD = { least: 9, most: 20, turns: 2.4 }; // seconds it looks ahead: longer the slower it turns
const ASIDE = [0, 0.25, -0.25, 0.5, -0.5, 0.95, -0.95, 1.45, -1.45, 2.1, -2.1];
const UP = [-0.6, -0.35, -0.12, 0.12, 0.35, 0.6];
const TOUCHES = 30, // so near a hull is a collision
  ROOM = 170; // and nearer than this is not liked
const COLLISION = 12,
  OUTSIDE = 1.5;
const EDGE = 500;
const STAYS = 0.3; // what another way has to be better by, for each radian it is off the last one
const GATHERS = 0.5; // a turn builds up this fast, as a share of its rate each second
const FOLLOWS = 0.85;
const PACE = { slow: 0.55, change: 0.1 };

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const wrapped = angle => {
  const turn = angle % TAU;
  return turn > Math.PI ? turn - TAU : turn < -Math.PI ? turn + TAU : turn;
};

// Every hull of the battle as a box that moves on, made once a step for all ships that look.
const lists = new WeakMap();
export function hullsOf(world) {
  let list = lists.get(world);
  if (!list || list.time !== world.time) lists.set(world, (list = { time: world.time, hulls: world.units.filter(isHull).map(boxOf) }));
  return list.hulls;
}
const isHull = unit => !unit.dead && !unit.isFighter && !unit.isSquad && !unit.isPad && unit.hitA > 0 && !unit.type?.bool?.('Is_Nebula') && !unit.type?.bool?.('Is_Ion_Storm');

function boxOf(unit) {
  // one that is still coming is taken where it will be
  const at = unit.hyper || unit,
    heading = unit.heading || 0,
    long = unit.hitA,
    wide = unit.hitB || long * 0.45,
    speed = unit.hyper ? 0 : unit.speed || 0;
  return {
    unit, long, wide, high: unit.hitC || wide * 0.6,
    x: unit.hyper ? at.tx : unit.x, y: unit.hyper ? at.ty : unit.y, z: (unit.z || 0) + (unit.hitZ || 0),
    cos: Math.cos(heading), sin: Math.sin(heading), speed
  };
}

// How far a point is outside a hull so many seconds from now.
function gapTo(hull, x, y, z, seconds) {
  const farX = x - hull.x - hull.cos * hull.speed * seconds,
    farY = y - hull.y - hull.sin * hull.speed * seconds;
  return Math.hypot(
    Math.max(0, Math.abs(farX * hull.cos + farY * hull.sin) - hull.long),
    Math.max(0, Math.abs(farY * hull.cos - farX * hull.sin) - hull.wide),
    Math.max(0, Math.abs(z - hull.z) - hull.high)
  );
}

// What it costs to fly this way: the turn into it, and everything it comes near to.
function costOf(world, ship, way, { hulls, span, pace, rate, highest, mark }, least) {
  const step = span / STEPS,
    half = Math.max(ship.hitB || 0, ship.hitC || 0),
    long = ship.hitA || 0;
  let { x, y, heading, pitch = 0 } = ship,
    z = (ship.z || 0) + (ship.hitZ || 0),
    cost = Math.abs(wrapped(way.heading - mark.heading)) + Math.abs(way.climb - mark.climb),
    hits = Infinity;
  for (let i = 1; i <= STEPS && cost < least; i++) {
    const seconds = i * step,
      turn = wrapped(way.heading - heading),
      climb = way.climb - pitch,
      far = Math.hypot(turn, climb),
      share = far > 1e-6 ? Math.min(1, (rate * Math.max(0, i === 1 ? step - 1 : step)) / far) : 0,
      along = heading + (turn * share) / 2,
      level = Math.cos(pitch + (climb * share) / 2);
    x += Math.cos(along) * level * pace * step;
    y += Math.sin(along) * level * pace * step;
    z += Math.sin(pitch + (climb * share) / 2) * pace * step;
    heading += turn * share;
    pitch += climb * share;
    const later = 1 - (0.7 * i) / STEPS,
      bowX = x + Math.cos(heading) * long,
      bowY = y + Math.sin(heading) * long,
      bowZ = z + Math.sin(pitch) * long;
    for (const hull of hulls) {
      const gap = Math.min(gapTo(hull, x, y, z, seconds), gapTo(hull, bowX, bowY, bowZ, seconds)) - half;
      if (gap >= ROOM) continue;
      if (gap < TOUCHES) hits = Math.min(hits, seconds);
      cost += later * (gap < TOUCHES ? COLLISION : 0.7 * (1 - (gap - TOUCHES) / (ROOM - TOUCHES)));
    }
    if (world.ground && z - (ship.hitZ || 0) < leastHeight(world.ground, ship, { x, y, heading, pitch })) {
      hits = Math.min(hits, seconds);
      cost += later * COLLISION;
    }
    if (x < world.min.x + EDGE || x > world.max.x - EDGE || y < world.min.y + EDGE || y > world.max.y - EDGE) cost += OUTSIDE * later;
    if (Math.abs(bowZ) > highest) cost += OUTSIDE * later;
  }
  return { ...way, cost, hits };
}

function look(world, ship, course, helm, pace, rate) {
  const dx = course.x - ship.x,
    dy = course.y - ship.y,
    span = clamp(AHEAD.turns / rate, AHEAD.least, AHEAD.most),
    reach = pace * span + (ship.hitA || 0) + ROOM,
    toward = Math.atan2(dy, dx),
    // (a place in a hill is flown over)
    height = world.ground ? Math.max(course.z, leastHeight(world.ground, ship, { x: course.x, y: course.y, heading: toward })) : course.z,
    mark = { heading: toward, climb: clamp(Math.atan2(height - ship.z, Math.max(1, Math.hypot(dx, dy))), UP[0], UP.at(-1)) },
    hulls = hullsOf(world).filter(hull => hull.unit !== ship && Math.hypot(hull.x - ship.x, hull.y - ship.y, hull.z - ship.z) < reach + hull.long + hull.speed * span),
    sight = { hulls, span, pace, rate, mark, highest: Math.max(Math.abs(height), Math.abs(ship.z), course.highest || 0) + ROOM };
  let best = costOf(world, ship, mark, sight, Infinity);
  const last = helm.way,
    off = last ? STAYS * Math.hypot(wrapped(mark.heading - last.heading), mark.climb - last.climb) : 0;
  const compare = way => {
    const found = costOf(world, ship, way, sight, best.cost);
    if (found.cost < best.cost) best = found;
  };
  // with nothing in the way of its mark there is no need to look further
  if (best.cost > off + 0.02) {
    if (last) compare(last);
    for (const aside of ASIDE) {
      const heading = wrapped(mark.heading + aside);
      if (aside) compare({ heading, climb: mark.climb });
      for (const climb of UP) compare({ heading, climb });
    }
  }
  helm.way = { heading: best.heading, climb: best.climb };
  helm.pace = best.hits < span / 2 ? PACE.slow : 1; // slower it turns tighter
}

const freshHelm = () => ({ next: 0, way: null, pace: 1, yaw: 0, lift: 0, sway: 0 });

export function steer(world, ship, course, dt) {
  const helm = (course.helm ||= freshHelm()),
    rate = Math.max(0.02, ship.turnRate || 0.1),
    top = course.speed * (ship.engineAlive?.() === false ? 0.35 : 1);
  if (world.time >= helm.next) {
    helm.next = world.time + LOOK_EVERY;
    look(world, ship, course, helm, Math.max(1, ship.speed, top * 0.6), rate);
  }
  const pitch = ship.pitch || 0,
    level = Math.max(0.5, Math.cos(pitch)),
    aside = wrapped(helm.way.heading - ship.heading) * level,
    up = helm.way.climb - pitch,
    off = Math.hypot(aside, up),
    gathers = rate * GATHERS,
    swing = off > 1e-5 ? Math.min(rate * FOLLOWS, 0.7 * off, Math.sqrt(1.3 * gathers * off)) / off : 0;
  helm.yaw += clamp(aside * swing - helm.yaw, -gathers * dt, gathers * dt);
  helm.lift += clamp(up * swing - helm.lift, -gathers * dt, gathers * dt);
  ship.heading = wrapped(ship.heading + (helm.yaw / level) * dt);
  ship.pitch = pitch + helm.lift * dt;
  // the inside of the turn goes down
  const lean = course.bank * clamp(helm.yaw / rate, -1, 1);
  helm.sway += ((lean - (ship.roll || 0)) * 1.7 - 2.6 * helm.sway) * dt;
  ship.roll = (ship.roll || 0) + helm.sway * dt;
  ship.speed += clamp(top * helm.pace - ship.speed, -top * PACE.change * 1.5 * dt, top * PACE.change * dt);
  const flat = Math.cos(ship.pitch) * ship.speed * dt;
  ship.x = clamp(ship.x + Math.cos(ship.heading) * flat, world.min.x, world.max.x);
  ship.y = clamp(ship.y + Math.sin(ship.heading) * flat, world.min.y, world.max.y);
  ship.z += Math.sin(ship.pitch) * ship.speed * dt;
  ship.z += riseOver(world, ship, ship.speed, dt);
}

// ---- a clear way to jump ----

const JUMP_ROOM = 60;
const JUMP_REACH = 3300; // how far a jump is seen
const TRIES = 18;

// Whether a ship that jumps this way passes no other hull. Ships that leave as well are not counted when they are skipped.
export function isJumpClear(world, ship, heading, skipsLeaving = false) {
  const cos = Math.cos(heading),
    sin = Math.sin(heading),
    long = ship.hitA || 0,
    wide = ship.hitB || long * 0.5,
    high = ship.hitC || wide * 0.6;
  return !hullsOf(world).some(hull => {
    if (hull.unit === ship || hull.unit.dead || (skipsLeaving && hull.unit.scriptCourse?.leaving >= 0)) return false;
    const x = hull.x - ship.x,
      y = hull.y - ship.y,
      along = x * cos + y * sin,
      beside = Math.abs(y * cos - x * sin),
      ahead = Math.abs(hull.cos * cos + hull.sin * sin),
      across = Math.abs(hull.sin * cos - hull.cos * sin),
      half = ahead * hull.long + across * hull.wide;
    if (Math.abs(hull.z - (ship.z || 0) - (ship.hitZ || 0)) > hull.high + high + JUMP_ROOM) return false;
    return along + half > 0 && along - half < JUMP_REACH + long && beside < wide + across * hull.long + ahead * hull.wide + JUMP_ROOM;
  });
}

// The clear way nearest to the one the ship has, or null.
export function clearWay(world, ship, skipsLeaving) {
  for (let turn = 0; turn <= TRIES; turn++)
    for (const side of turn ? [1, -1] : [1]) {
      const heading = wrapped(ship.heading + (side * turn * Math.PI) / TRIES);
      if (isJumpClear(world, ship, heading, skipsLeaving)) return heading;
    }
  return null;
}
