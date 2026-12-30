// Ships a mode's script flies itself (Fleet.Fly and Fleet.Jump_Out in fleetscript.js): straight for a place at a height
// of their own, through whatever the game would steer around, or round it when the script asks for that
// (shipsteering.js), into another ship (shipram.js), and out of the battle by hyperspace.
import { cutPower, driftOn, fall, flyRam } from './shipram.js';
import { flyAway } from './groundarrival.js';
import { leaveByPortal, leavingPace, portalRowOf } from './portalrules.js';
import { clearWay, isJumpClear, steer } from './shipsteering.js';
import { simRandom } from './simrandom.js';

const TAU = Math.PI * 2;
const SPOOL = 5; // seconds a leaving ship gathers way before it jumps
const CRAFT_SPOOL = 1.2;
const SPOOL_PACE = 4; // and how much faster than its cruise it gets
const JUMP_TIME = 0.6; // seconds the jump itself is seen
const JUMP_SPEED = 9000;
const CLEAR_TURN = 0.32; // radians a second a ship that looks for a clear way turns at least
const CLEAR_LOOKS = 0.25;
const FACES = 0.05;
const DUEL_LOOKS = 2.2; // seconds between the looks for an enemy it passes
const LEANS = 0.35; // how fast it leans, as a share of what is left each second

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const turnTo = (from, to) => {
  const turn = (to - from) % TAU;
  return turn > Math.PI ? turn - TAU : turn < -Math.PI ? turn + TAU : turn;
};

// Whether a hit would take the last hardpoint of a ship that dies with it.
export function onLastHardpoint(ship, hit) {
  const part = hit?.route;
  return !!part?.destroyable && ship.hpDies && !ship.hardpoints.some(hardpoint => hardpoint !== part && hardpoint.destroyable && hardpoint.alive);
}

// steers: it goes round hulls, and leans so far into its turns (bank, radians); it does not stop at the place.
// duels: { reach, pace, lean, least, most, rest }, how it slows and leans beside an enemy it passes.
export function setCourse(ship, { x, y, z, speed, steers = false, bank = 0, duels = null }) {
  const { helm = null, duel = null } = ship.scriptCourse || {};
  if (ship.scriptCourse?.powerless) ship.holdFire = undefined;
  ship.scriptCourse = { x, y, z, speed, leaving: -1, steers, bank, duels, helm: steers ? helm : null, duel };
}

// Sends a ship out of the battle. It is no loss for its side. findsWay: it turns to where it hits nothing first.
// time: seconds until it leaps; wait: seconds before it begins to leave.
export function jumpOut(ship, { findsWay = false, time = ship.isFighter ? CRAFT_SPOOL : SPOOL, wait = 0 } = {}) {
  // (over the ground of a planet it flies away, also when it is still on its way in; in space its jump ends first)
  if (ship.world?.ground) {
    if (!ship.hyper?.isLeaving) flyAway(ship, wait);
    return;
  }
  const course = (ship.scriptCourse ||= { x: ship.x, y: ship.y, z: ship.z, speed: ship.maxSpeed, leaving: -1 });
  if (course.leaving >= 0) return;
  Object.assign(course, { leaving: 0, ram: null, powerless: false, falling: null, steers: false, spool: time, wait, way: findsWay ? { heading: null, lookAt: 0 } : null });
  course.speed ||= ship.maxSpeed;
}

// True once the way ahead is clear and the ship faces it. Those that leave as well are expected to be gone by then.
function hasClearWay(world, ship, course, dt) {
  const { way } = course,
    faces = way.heading !== null && Math.abs(turnTo(ship.heading, way.heading)) < FACES;
  if (world.time >= way.lookAt) {
    way.lookAt = world.time + CLEAR_LOOKS;
    if (faces && isJumpClear(world, ship, ship.heading)) way.isClear = true;
    else if (way.heading === null || !isJumpClear(world, ship, way.heading, true)) way.heading = clearWay(world, ship, true);
  }
  if (way.heading !== null) {
    const most = Math.max(CLEAR_TURN, ship.turnRate || 0) * dt;
    ship.heading += clamp(turnTo(ship.heading, way.heading), -most, most);
  }
  return !!way.isClear;
}

function leave(world, ship, course, dt) {
  if (course.wait > 0) {
    course.wait -= dt;
    return true;
  }
  if (ship.isFighter) {
    const level = Math.max(0, 1 - dt * 3);
    ship.pitch = (ship.pitch || 0) * level;
    ship.roll = (ship.roll || 0) * level;
  }
  const spool = course.spool ?? SPOOL,
    isReady = !course.way || hasClearWay(world, ship, course, dt);
  course.leaving = isReady ? course.leaving + dt : Math.min(course.leaving + dt, spool * 0.8);
  if (course.leaving < spool) {
    // a ship that is still turning does not run ahead
    if (isReady && portalRowOf(ship)) ship.speed = leavingPace(ship, course.speed, course.leaving / spool);
    else ship.speed = course.speed * (isReady ? 1 + (SPOOL_PACE - 1) * (course.leaving / spool) : 0.6);
    return true;
  }
  if (!course.gone && leaveByPortal(world, ship)) {
    world.sounds?.playLeaving(ship);
    return false;
  }
  if (!course.gone) {
    course.gone = ship.invulnerable = true;
    ship.targetableUnit = false;
    world.sounds?.playLeaving(ship);
  }
  ship.speed = JUMP_SPEED;
  if (course.leaving < spool + JUMP_TIME) return true;
  takeAway(world, ship);
  return false;
}

// Out of the battle without being a loss.
export function takeAway(world, ship) {
  world.removeUnit(ship);
  const { squad } = ship;
  if (squad) {
    squad.fighters = squad.fighters.filter(craft => craft !== ship);
    if (!squad.fighters.length) squad.dead = true;
  }
  world.recountPop();
}

// ---- ships that pass an enemy ----

const leanTo = (ship, enemy, much) => ((enemy.y - ship.y) * Math.cos(ship.heading) - (enemy.x - ship.x) * Math.sin(ship.heading) >= 0 ? much : -much);

// It slows down and leans toward this enemy for so many seconds.
export function startDuel(world, ship, enemy, seconds) {
  const { duels } = ship.scriptCourse || {};
  if (duels) ship.scriptCourse.duel = { until: world.time + seconds, lean: leanTo(ship, enemy, duels.lean), lookAt: world.time + seconds + duels.rest };
}

function stepDuel(world, ship, course, dt) {
  const { duels } = course,
    duel = (course.duel ||= { until: 0, lean: 0, lookAt: world.time + simRandom() * DUEL_LOOKS });
  if (world.time >= duel.lookAt) {
    duel.lookAt = world.time + DUEL_LOOKS;
    const enemy = world.units.find(unit => unit.scriptCourse && !unit.dead && !unit.hyper && !unit.isFighter && unit.scriptCourse.duels && unit.player.team !== ship.player.team && Math.hypot(unit.x - ship.x, unit.y - ship.y, unit.z - ship.z) < duels.reach);
    if (enemy) startDuel(world, ship, enemy, duels.least + simRandom() * (duels.most - duels.least));
  }
  const isOn = world.time < course.duel.until;
  ship.roll = (ship.roll || 0) + ((isOn ? course.duel.lean : 0) - (ship.roll || 0)) * Math.min(1, dt * LEANS);
  return isOn ? duels.pace : 1;
}

// ---- a step ----

function flyStraight(world, ship, course, dt) {
  const away = Math.hypot(course.x - ship.x, course.y - ship.y),
    pace = course.duels ? stepDuel(world, ship, course, dt) : 1;
  if (away > 1) ship.heading += clamp(turnTo(ship.heading, Math.atan2(course.y - ship.y, course.x - ship.x)), -ship.turnRate * dt, ship.turnRate * dt);
  const wanted = away > Math.max(5, course.speed * dt) ? course.speed * pace : 0;
  ship.speed += clamp(wanted - ship.speed, -ship.deceleration * dt, ship.accel * dt);
  // it reaches the height it was given as it reaches the place
  return away > 1 ? clamp(((course.z - ship.z) / away) * ship.speed, -ship.speed, ship.speed) : 0;
}

function goOn(ship, climb, dt) {
  ship.x += Math.cos(ship.heading) * ship.speed * dt;
  ship.y += Math.sin(ship.heading) * ship.speed * dt;
  ship.z += climb * dt;
}

function stayOnMap(world, ship) {
  ship.x = clamp(ship.x, world.min.x, world.max.x);
  ship.y = clamp(ship.y, world.min.y, world.max.y);
}

export function flyCourse(world, ship, dt) {
  const course = ship.scriptCourse;
  if (course.leaving >= 0) {
    if (!leave(world, ship, course, dt)) return;
    goOn(ship, 0, dt);
    if (!course.gone) stayOnMap(world, ship);
  } else if (course.falling) {
    fall(world, ship, course, dt);
    if (ship.dead) return;
  } else if (course.ram) flyRam(world, ship, course, dt);
  else if (course.powerless) driftOn(ship, course, dt);
  else if (course.steers) steer(world, ship, course, dt);
  else {
    goOn(ship, flyStraight(world, ship, course, dt), dt);
    stayOnMap(world, ship);
  }
  ship.going = ship.speed > 1;
  ship.syncObj();
}

export { cutPower };
