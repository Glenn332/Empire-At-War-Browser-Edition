// Ships a script lets run into each other: one rams another and shoves it along (Fleet.Ram), a ship without power
// (Fleet.Cut_Power), and one that falls out of the battle (Fleet.Fall). Hulls meet where their meshes do: rays from the
// outermost points of either hull, looked at twice a second and at every step once they are close.
import { depthOf, leastHeight, middleOf, riseOver } from './shipground.js';
import { hullsOf } from './shipsteering.js';
import { simRandom } from './simrandom.js';

const POINTS = 160; // of each hull that are looked at
const TOUCH = 4;
const LOOK_EVERY = 0.5;
const FAR = 600; // how far ahead it looks at least
const STEPS = 30; // of the battle in a second
const STALL = 2; // seconds the ramming ship sticks in the hull before it opens up its engines
const RAMP = 15; // and until it shoves at its full pace
const JOLT = 3;
const LONGEST_RUN = 90,
  LONGEST_PUSH = 90;
const SLEW = [0.012, 0.022]; // radians a second a shoved ship turns
const HEEL = [0.18, 0.3]; // and how far it leans over
const BACKS_OFF = { seconds: 4, speed: 30, change: 8 };
const TIPS = 0.1; // radians a second its nose comes up or down on the way
const LOW = 8; // so near the ground a ship comes to ram one
const FALL = { faster: 4, most: 80, nose: 0.75, turn: [0.006, 0.016], roll: [0.008, 0.02], mostRoll: 0.6, clear: 250, looks: 0.5 };

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const between = ([least, most]) => least + simRandom() * (most - least);
const eased = (value, wanted, change) => value + clamp(wanted - value, -change, change);

// ---- where hulls meet ----

// A point of a hull's mesh in the world. Forward is the model's -y and left its x.
function inWorld(ship, x, y, z, out) {
  const scale = ship.scale || 1,
    roll = ship.roll || 0,
    pitch = ship.pitch || 0,
    turn = ship.heading + Math.PI / 2,
    side = (x * Math.cos(roll) + z * Math.sin(roll)) * scale,
    up = (z * Math.cos(roll) - x * Math.sin(roll)) * scale,
    back = y * scale * Math.cos(pitch) + up * Math.sin(pitch);
  out.x = ship.x + side * Math.cos(turn) - back * Math.sin(turn);
  out.y = ship.y + side * Math.sin(turn) + back * Math.cos(turn);
  out.z = (ship.z || 0) + up * Math.cos(pitch) - y * scale * Math.sin(pitch);
  return out;
}

// The points of a hull that would touch first on the way { x, y, z }.
function outermost(ship, way) {
  const places = ship.coll?.T;
  if (!places) return [];
  const seen = new Set(),
    found = [],
    at = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < places.length; i += 3) {
    const key = `${places[i]},${places[i + 1]},${places[i + 2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    inWorld(ship, places[i], places[i + 1], places[i + 2], at);
    found.push({ i, far: at.x * way.x + at.y * way.y + at.z * way.z });
  }
  return found
    .sort((one, other) => other.far - one.far || one.i - other.i)
    .slice(0, POINTS)
    .map(({ i }) => [places[i], places[i + 1], places[i + 2]]);
}

function leastRay(world, points, from, to, way, reach) {
  const at = { x: 0, y: 0, z: 0 };
  let least = Infinity;
  for (const [x, y, z] of points) {
    inWorld(from, x, y, z, at);
    const share = world.meshStep(to, at.x, at.y, at.z, at.x + way.x * reach, at.y + way.y * reach, at.z + way.z * reach, true);
    if (share >= 0) least = Math.min(least, share * reach);
  }
  return least;
}

// How far a ship can go this way until its hull touches the other's; Infinity when it does not within reach. Without
// meshes the hulls are balls.
class Gap {
  constructor(ship, other, way) {
    this.pair = [ship, other];
    this.turn(way);
    this.points = [outermost(ship, way), outermost(other, this.back)];
  }

  turn(way) {
    this.way = way;
    this.back = { x: -way.x, y: -way.y, z: -way.z };
  }

  measure(world, reach) {
    const [ship, other] = this.pair,
      [own, its] = this.points;
    if (!own.length || !its.length) {
      const along = (other.x - ship.x) * this.way.x + (other.y - ship.y) * this.way.y + ((other.z || 0) - (ship.z || 0)) * this.way.z;
      return Math.max(0, along - (ship.hitB || 50) - (other.hitB || 50));
    }
    return Math.min(leastRay(world, own, ship, other, this.way, reach), leastRay(world, its, other, ship, this.back, reach));
  }
}

const wayFrom = (one, other) => {
  const x = other.x - one.x,
    y = other.y - one.y,
    z = (other.z || 0) + (other.hitZ || 0) - (one.z || 0) - (one.hitZ || 0),
    far = Math.hypot(x, y, z) || 1;
  return { x: x / far, y: y / far, z: z / far, far };
};

// Whether the two touch after the next step. It looks far ahead now and then, and at every step when they are close.
function touches(world, ram, speed) {
  if (world.time >= ram.lookAt || ram.near < Math.max(30, speed * LOOK_EVERY * 2)) {
    ram.near = ram.gap.measure(world, Math.max(FAR, speed * 10));
    ram.lookAt = world.time + LOOK_EVERY;
  } else ram.near -= speed / STEPS;
  return ram.near <= speed / STEPS + TOUCH;
}

const sparks = (world, one, other, size) => {
  const way = wayFrom(one, other),
    reach = Math.min(one.hitA || 0, way.far / 2),
    off = () => (simRandom() - 0.5) * (one.hitB || 50);
  world.fx?.explosion?.(one.x + way.x * reach + off(), one.y + way.y * reach + off(), (one.z || 0) + way.z * reach + off(), size, size > 100);
};

// ---- one ship rams another ----

// options: { into, speed, push }. into: a ship the rammed one is shoved into.
export function startRam(world, ship, target, { into = null, speed, push }) {
  for (const other of [target, into]) if (other && !other.scriptCourse?.powerless && !(other.scriptCourse?.leaving >= 0)) cutPower(other, false);
  ship.scriptCourse = {
    x: target.x, y: target.y, z: target.z, speed, leaving: -1,
    ram: { state: 'Coming', target, into, push, vx: 0, vy: 0, vz: 0, near: Infinity, lookAt: 0, until: world.time + LONGEST_RUN, gap: null, sparkAt: 0 }
  };
  if (target.scriptCourse.powerless) target.scriptCourse.rammedBy = ship;
}

export const ramState = ship => ship.scriptCourse?.ram?.state;

const isThere = unit => unit && !unit.dead && !(unit.scriptCourse?.leaving >= 0) && !unit.scriptCourse?.falling;

function giveUp(ram) {
  if (ram.target.scriptCourse) ram.target.scriptCourse.rammedBy = null;
  ram.state = 'Failed';
}

// How far a ship still flies until its bow is at the ship it rams.
const leftTo = (ship, target) =>
  Math.max(
    0,
    Math.hypot(target.x - ship.x, target.y - ship.y) - (ship.hitA || 0) - (ship.hitF || 0) - Math.min(target.hitA || 0, target.hitB || 0)
  );

// The way to the ship it rams. Over land a large ship does not dive at a low one into the ground.
function wayInto({ ground }, ship, target) {
  const way = wayFrom(ship, target);
  if (!ground) return way;
  const { x, y, z, hitZ } = target,
    heading = Math.atan2(way.y, way.x),
    left = leftTo(ship, target),
    there = { x: ship.x + Math.cos(heading) * left, y: ship.y + Math.sin(heading) * left, heading, room: LOW };
  return wayFrom(ship, { x, y, z: Math.max((z || 0) + (hitZ || 0), leastHeight(ground, ship, there) + (ship.hitZ || 0)) });
}

// How far a ship that rams one puts its nose down or up: over land only as far as there is room under its hull.
function noseInto({ ground }, ship, pitch) {
  if (!ground) return pitch;
  const { x, y, z, heading } = ship,
    long = (ship.hitA || 0) + Math.abs(ship.hitF || 0),
    most = Math.asin(clamp((z - leastHeight(ground, ship, { x, y, heading, room: LOW })) / Math.max(1, long), 0, 1));
  return clamp(pitch, -most, most);
}

function come(world, ship, course, ram, dt) {
  const way = wayInto(world, ship, ram.target);
  ship.heading = Math.atan2(way.y, way.x);
  ship.pitch = noseInto(world, ship, eased(ship.pitch || 0, Math.asin(clamp(way.z, -1, 1)), TIPS * dt));
  ship.speed = eased(ship.speed, course.speed, course.speed * dt);
  ram.gap ||= new Gap(ship, ram.target, way);
  ram.gap.turn(way);
  if (!touches(world, ram, ship.speed)) {
    ship.x += way.x * ship.speed * dt;
    ship.y += way.y * ship.speed * dt;
    ship.z += way.z * ship.speed * dt;
    ship.z += riseOver(world, ship, ship.speed, dt, { farthest: leftTo(ship, ram.target), pitch: 0, room: LOW });
    if (way.far < ship.speed * dt) giveUp(ram);
    return;
  }
  meet(world, ship, ram, way);
}

function meet(world, ship, ram, way) {
  const { target, into } = ram,
    on = into ? wayFrom(target, into) : way,
    cos = Math.cos(target.heading),
    sin = Math.sin(target.heading),
    x = ship.x - target.x,
    y = ship.y - target.y,
    ahead = x * cos + y * sin,
    side = Math.sign(on.y * cos - on.x * sin) || 1;
  ship.speed = 0;
  Object.assign(ram, {
    state: 'Pushing', way: on, since: world.time, until: world.time + LONGEST_PUSH, near: Infinity, lookAt: 0,
    vx: way.x * JOLT, vy: way.y * JOLT, vz: way.z * JOLT,
    hold: { ahead, left: y * cos - x * sin, up: ship.z - target.z, heading: ship.heading - target.heading },
    // struck off its middle it slews round, and it leans over away from the other
    spin: (Math.abs(ahead) > 0.1 * (target.hitA || 0) ? -Math.sign(ahead) : simRandom() < 0.5 ? -1 : 1) * side * between(SLEW),
    heel: side * between(HEEL),
    gap: into ? new Gap(target, into, on) : null
  });
  sparks(world, ship, target, 200);
}

function shove(world, ship, course, ram, dt) {
  const { target, into, way, hold } = ram,
    since = world.time - ram.since - STALL,
    share = clamp(since / RAMP, 0, 1),
    fade = Math.min(1, dt / STALL);
  for (const [axis, along] of [['vx', way.x], ['vy', way.y], ['vz', way.z]]) ram[axis] += (along * ram.push * share - ram[axis]) * (since < 0 ? fade : Math.min(1, dt));
  const speed = Math.hypot(ram.vx, ram.vy, ram.vz),
    along = Math.atan2(ram.vy, ram.vx),
    rise = Math.max(riseOver(world, target, speed, dt, { way: along }), riseOver(world, ship, speed, dt, { way: along, room: LOW }));
  target.x += ram.vx * dt;
  target.y += ram.vy * dt;
  // (nothing shoves them into the ground)
  target.z += (rise > 0 ? Math.max(0, ram.vz) : ram.vz) * dt + rise;
  target.heading += ram.spin * share * dt;
  target.roll = (target.roll || 0) + (ram.heel * share - (target.roll || 0)) * Math.min(1, dt * 0.35);
  target.syncObj();
  const cos = Math.cos(target.heading),
    sin = Math.sin(target.heading);
  ship.x = target.x + hold.ahead * cos - hold.left * sin;
  ship.y = target.y + hold.ahead * sin + hold.left * cos;
  ship.z = target.z + hold.up;
  ship.heading = target.heading + hold.heading;
  if (world.time >= ram.sparkAt) {
    ram.sparkAt = world.time + between([0.4, 0.9]);
    sparks(world, ship, target, between([40, 80]));
  }
  if (!into) {
    if (world.time > ram.until - LONGEST_PUSH + STALL + RAMP * 2) letGo(world, ship, course, ram);
    return;
  }
  if (world.time > ram.until) giveUp(ram);
  else if (since > 0 && touches(world, ram, speed)) {
    for (let i = 0; i < 4; i++) sparks(world, target, into, between([140, 220]));
    letGo(world, ship, course, ram);
  }
}

function letGo(world, ship, course, ram) {
  ram.state = 'Met';
  ram.since = world.time;
  ram.target.scriptCourse.rammedBy = null;
  ram.target.scriptCourse.drift = { x: ram.vx * 0.4, y: ram.vy * 0.4, z: ram.vz * 0.4 };
}

// Its bow comes out of the hull: astern for some seconds. After that it waits for what the script does with it.
function backOff(world, ship, ram, dt) {
  const goes = world.time - ram.since < BACKS_OFF.seconds;
  ram.astern = eased(ram.astern || 0, goes ? BACKS_OFF.speed : 0, BACKS_OFF.change * dt);
  ship.x -= Math.cos(ship.heading) * ram.astern * dt;
  ship.y -= Math.sin(ship.heading) * ram.astern * dt;
  ship.pitch = eased(ship.pitch || 0, 0, 0.05 * dt);
  ship.speed = 0;
}

export function flyRam(world, ship, course, dt) {
  const { ram } = course;
  if (ram.state === 'Met') backOff(world, ship, ram, dt);
  else if (ram.state !== 'Failed') {
    if (!isThere(ram.target) || (ram.into && !isThere(ram.into)) || (ram.state === 'Coming' && world.time > ram.until)) giveUp(ram);
    else if (ram.state === 'Coming') come(world, ship, course, ram, dt);
    else shove(world, ship, course, ram, dt);
  }
}

// ---- a ship without power, and one that falls ----

export function cutPower(ship, isSilent = true) {
  ship.scriptCourse = { x: ship.x, y: ship.y, z: ship.z, speed: 0, leaving: -1, powerless: true };
  if (isSilent) ship.holdFire = true;
}

export function driftOn(ship, course, dt) {
  if (course.rammedBy) return; // the other one moves it
  ship.speed = eased(ship.speed, 0, Math.max(1, (ship.accel || 4) * 0.4) * dt);
  ship.x += Math.cos(ship.heading) * ship.speed * dt;
  ship.y += Math.sin(ship.heading) * ship.speed * dt;
}

// options: { from, depth, floor }. from: the ship it falls away from. It is gone so far below the lowest ship of the
// battle, or breaks up at the height floor or over a ship in its way. Over land it falls until its hull meets the ground.
export function startFall(ship, { from = null, depth, floor }) {
  const away = from ? (Math.cos(ship.heading) * (from.y - ship.y) - Math.sin(ship.heading) * (from.x - ship.x) > 0 ? -1 : 1) : simRandom() < 0.5 ? -1 : 1,
    drift = ship.scriptCourse?.drift || { x: Math.cos(ship.heading) * ship.speed, y: Math.sin(ship.heading) * ship.speed, z: 0 };
  ship.holdFire = true;
  ship.scriptCourse = {
    x: ship.x, y: ship.y, z: ship.z, speed: 0, leaving: -1,
    falling: { drift: { ...drift }, depth, floor, pace: between([0.75, 1.25]), nose: -FALL.nose * between([0.7, 1.1]), turn: away * between(FALL.turn), roll: -away * between(FALL.roll), lookAt: 0 }
  };
}

export function fall(world, ship, course, dt) {
  const { falling } = course,
    { drift } = falling;
  drift.z = Math.max(-FALL.most * falling.pace, drift.z - FALL.faster * falling.pace * dt);
  ship.speed = eased(ship.speed, 0, dt * 2);
  ship.x += drift.x * dt;
  ship.y += drift.y * dt;
  ship.z += drift.z * dt;
  ship.heading += falling.turn * dt;
  ship.pitch = (ship.pitch || 0) + (falling.nose - (ship.pitch || 0)) * Math.min(1, dt * 0.05);
  ship.roll = clamp((ship.roll || 0) + falling.roll * dt, -FALL.mostRoll, FALL.mostRoll);
  if (world.time < falling.lookAt) return;
  falling.lookAt = world.time + FALL.looks;
  const end = endOfFall(world, ship, falling);
  if (end === 'Gone') {
    world.removeUnit(ship);
    world.recountPop();
  } else if (end === 'Breaks') {
    ship.leastHull = 0;
    ship.invulnerable = false;
    world.kill(ship, null);
  }
}

// Whether a hull is on the ground, or on something that stands there, before it is looked at again.
function meetsGround(ground, ship, drift, floor) {
  const at = { x: 0, y: 0, z: 0 },
    down = -drift.z * FALL.looks,
    lowest = ship.z - depthOf(ship, ship.pitch, ship.roll) - down,
    middle = middleOf(ship, ship.x, ship.y, ship.heading),
    // (a ship whose model is not there yet has no size)
    { hitA: long = 0, hitB: wide = 0 } = ship,
    places = ship.coll?.T;
  if (lowest > Math.max(floor, ground.highestUnder(middle.x, middle.y, ship.heading, long, wide))) return false;
  if (!places) return true;
  for (let i = 0; i < places.length; i += 3) {
    inWorld(ship, places[i], places[i + 1], places[i + 2], at);
    if (at.z - down < Math.max(floor, ground.surfaceAt(at.x, at.y))) return true;
    if (ground.hit(at.x, at.y, at.z, at.x + drift.x * FALL.looks, at.y + drift.y * FALL.looks, at.z - down) >= 0) return true;
  }
  return false;
}

function endOfFall(world, ship, { drift, depth, floor }) {
  const long = ship.hitA || 0,
    under = world.ground ? depthOf(ship, ship.pitch, ship.roll) : long,
    pace = Math.max(20, -drift.z);
  let lowest = Infinity;
  if (world.ground ? meetsGround(world.ground, ship, drift, floor) : ship.z - long - FALL.clear < floor) return 'Breaks';
  for (const hull of hullsOf(world)) {
    if (hull.unit === ship || hull.unit.dead || hull.unit.scriptCourse?.falling || hull.unit.scriptCourse?.ram) continue;
    // (it falls down to a building over land, which counts as ground)
    if (world.ground && !hull.unit.isMobile) continue;
    lowest = Math.min(lowest, hull.z - hull.high);
    // one beside it or above is none it falls on
    const above = ship.z - under - hull.z - hull.high;
    if (above > FALL.clear || above < 0) continue;
    const later = above / pace;
    if (Math.hypot(ship.x + drift.x * later - hull.x, ship.y + drift.y * later - hull.y) < long + hull.long) return 'Breaks';
  }
  if (world.ground) return null;
  return ship.z < (Number.isFinite(lowest) ? lowest : ship.z + depth) - depth - long ? 'Gone' : null;
}
