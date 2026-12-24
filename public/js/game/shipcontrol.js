// What a mod's battle script can do with single ships in space (the Lua object Ships in shipsscript.js): craft it steers
// itself, a ship it holds in place and whose systems it switches off, and a ship that changes hands.
//
//   unit.course      a craft that flies to a ship's hull or is fixed to it
//   unit.restricted  what a ship cannot do for now
//
// Both only last as long as the script wants them. A save does not hold them: the script sets them again when a saved
// battle is loaded, as it does with its screens. That a ship was captured is saved with the ship.
import { damageOf, damageAsBefore } from './shiprecords.js';
import { takeUnitName } from './unitnames.js';

const NEAREST = 40; // a craft at a small hull still stays beside it
const HULL_SHARE = 0.6;
const WEAPON_PAUSE = 1; // seconds, renewed at each step

export const isSingleShip = unit => !!unit && !unit.isSquad && !unit.fighters && !unit.squad && !unit.isFighter && !unit.isPad && !!unit.hardpoints;
export const isHeld = unit => !!unit.restricted?.at;
export const isLeaving = unit => unit.dead || !!unit.retreated || !!unit.retreatFlight || !!unit.hyper;
// A ship can only change hands when it is there to stay and no story needs it alive.
export const canChangeHands = unit => isSingleShip(unit) && unit.isMobile && !unit.isStation && !isLeaving(unit) && !unit.cannotDie;

const track = (world, unit) => {
  const list = (world.scriptedShips ||= []);
  if (!list.includes(unit)) list.push(unit);
};

// ---- craft ----

export function launchCraft(world, type, ship, aside) {
  const craft = world.spawn(type, ship.player, ship.x - Math.sin(ship.heading) * aside, ship.y + Math.cos(ship.heading) * aside, ship.heading);
  if (!isSingleShip(craft)) {
    if (craft) for (const unit of craft.fighters || [craft]) world.removeUnit(unit);
    return null;
  }
  craft.z = ship.z;
  // only the script moves it: no player, computer player or story gives it orders
  craft.suspended = true;
  craft.noAI = craft.scriptNoAI = true;
  craft.selectable = craft.scriptSelectable = false;
  craft.syncObj();
  return craft;
}

export function flyToHull(world, craft, ship, speed) {
  craft.suspended = true;
  craft.course = { ship, speed, atHull: false, fixed: null };
  track(world, craft);
}

export function fixToHull(world, craft, ship) {
  const dx = craft.x - ship.x,
    dy = craft.y - ship.y,
    cos = Math.cos(ship.heading),
    sin = Math.sin(ship.heading);
  craft.suspended = true;
  craft.course = { ship, speed: 0, atHull: true, fixed: { ahead: dx * cos + dy * sin, left: dy * cos - dx * sin } };
  track(world, craft);
}

function follow(craft, dt) {
  const { course } = craft,
    { ship, fixed, speed } = course;
  if (ship.dead) return;
  if (fixed) {
    const cos = Math.cos(ship.heading),
      sin = Math.sin(ship.heading);
    craft.x = ship.x + fixed.ahead * cos - fixed.left * sin;
    craft.y = ship.y + fixed.ahead * sin + fixed.left * cos;
  } else {
    const dx = ship.x - craft.x,
      dy = ship.y - craft.y,
      distance = Math.hypot(dx, dy),
      step = speed * dt;
    craft.heading = Math.atan2(dy, dx);
    course.atHull = distance <= Math.max(NEAREST, (ship.hitRadius || ship.radius || 100) * HULL_SHARE) + step;
    if (!course.atHull) {
      craft.x += (dx / distance) * step;
      craft.y += (dy / distance) * step;
      craft.z += (ship.z - craft.z) * Math.min(1, dt);
    }
  }
  craft.syncObj();
}

// ---- a ship that is held or has systems switched off ----

// held: it stays where it is, turns no more and cannot jump away. silent: the numbers of hardpoints that do not fire.
// fireRate: 0.5 is half as fast. noShield, noLaunches and noAbilities switch the rest off. Null lets the ship go.
export function restrict(world, unit, wanted) {
  if (!wanted) {
    unit.restricted = null;
    return;
  }
  const { held, ...rest } = wanted;
  unit.restricted = { ...rest, at: held ? unit.restricted?.at || { x: unit.x, y: unit.y, z: unit.z, heading: unit.heading } : null };
  if (held) stay(world, unit);
  track(world, unit);
}

// It drops out of the retreat of its fleet.
function stay(world, unit) {
  if (world.retreatState?.list.delete(unit)) unit.holdFire = undefined;
}

function apply(world, unit, dt) {
  const { at, silent, fireRate, noShield, noLaunches, noAbilities } = unit.restricted;
  if (at) {
    Object.assign(unit, at);
    unit.speed = 0;
    unit.syncObj();
  }
  if (silent) for (const number of silent) if (unit.hardpoints[number]) unit.hardpoints[number].cooldown = Math.max(unit.hardpoints[number].cooldown, WEAPON_PAUSE);
  if (fireRate < 1) for (const hardpoint of unit.hardpoints) if (hardpoint.isWeapon && hardpoint.cooldown > 0) hardpoint.cooldown += dt * (1 - fireRate);
  if (noShield) unit.shieldTick = 0;
  if (noLaunches) unit.spawnTimer = Math.max(unit.spawnTimer || 0, unit.spawnDelay || 5);
  if (noAbilities) for (const ability of unit.abilities) if (ability.active) world.useAbility(unit, ability.def.kind, false);
}

// One step of the battle, after everything has moved.
export function stepScriptedShips(world, dt) {
  world.scriptedShips = world.scriptedShips.filter(unit => !unit.dead && (unit.course || unit.restricted));
  for (const unit of world.scriptedShips) if (unit.restricted) apply(world, unit, dt);
  for (const unit of world.scriptedShips) if (unit.course) follow(unit, dt);
}

// The rest of its fleet has jumped. True when the script saw to it that the ship no longer belongs to that side; without
// that it gets away after all.
export function leftBehind(world, ship) {
  const taken = world.scripts?.modes?.shipLeftBehind(ship);
  ship.restricted = null;
  return !!taken || ship.dead;
}

// ---- a ship that changes hands ----

const nameWithoutRank = (world, unit) => {
  const rank = unit.shipRank > 0 && world.battleRules?.ranks?.levels[unit.shipRank].name;
  return rank && unit.unitName ? unit.unitName.replace(` (${rank})`, '') : unit.unitName;
};

// The other side gets a ship of the same type with the same damage. Its fighters stay with the old crew, and so does its
// experience.
export function capture(world, ship, player) {
  const damage = damageOf(ship),
    { type, x, y, z, heading, shield, shieldSides } = ship,
    name = nameWithoutRank(world, ship);
  world.removeUnit(ship);
  const taken = world.spawn(type, player, x, y, heading);
  taken.z = z;
  taken.noGarrison = taken.startingPlaced = true;
  damageAsBefore(world, taken, damage);
  if (shieldSides && taken.shieldSides) {
    taken.shieldSides.left = shieldSides.left.map((side, index) => Math.min(side, taken.shieldSides.most[index]));
    taken.shield = taken.shieldSides.left.reduce((sum, side) => sum + side, 0);
  } else taken.shield = Math.min(taken.maxShield, shield);
  if (world.battleRules?.ranks) taken.earned = 0;
  taken.captured = true;
  taken.capturedName = name;
  takeUnitName(taken, name);
  taken.syncObj();
  (world.shipsTaken ||= []).push(taken);
  world.recountPop();
  world.onEvent('died', { entity: ship });
  return taken;
}

// For the result of a battle: the captured ships their new owners still have.
export function capturedShips(world, isLost = () => false) {
  const ships = (world.shipsTaken || []).filter(unit => (!unit.dead || unit.retreated) && !isLost(unit));
  if (!ships.length) return {};
  return {
    captured: ships.map(unit => ({
      type: unit.type.name,
      owner: unit.player.factionName,
      ...(world.battleRules?.lastingDamage ? { kept: damageOf(unit) } : {}),
      ...(unit.capturedName ? { unitName: unit.capturedName } : {})
    }))
  };
}

export function restoreCaptured(world) {
  const taken = world.units.filter(unit => unit.captured && !unit.dead);
  for (const unit of taken) takeUnitName(unit, unit.capturedName);
  if (taken.length) world.shipsTaken = taken;
}
