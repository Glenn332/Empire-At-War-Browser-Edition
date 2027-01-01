// What a script needs for something that reaches the whole battle, such as a flare of its sun or a pulse from a station: who
// stands in cover from it, shields that go out, and locks that break. It works on every unit alike, whoever leads or
// flies it, and is part of the Lua object Battle.
import { lockTimes } from './battleclouds.js';
import { isBehindCover } from './locksight.js';
import { asNumber } from './scriptdisplay.js';

const DEGREE = Math.PI / 180;
const LOCKS_AGAIN = 0.85; // seconds a computer pilot needs for a new lock, as people do
const LEAST_AWAY = 20000; // units along a direction that are looked at in any case

const isPlace = ({ x, y }) => Number.isFinite(x) && Number.isFinite(y);
const leadOf = entity => (entity.isSquad ? entity.fighters.find(craft => !craft.dead) : entity);

// The way to something so far off that it is the same for everyone: { Facing, Height } in degrees, or "Sun".
function wayTo(from, environment) {
  if (typeof from === 'string' && /^sun$/i.test(from)) {
    const [sun] = environment?.lights || [],
      way = sun?.nativeDir || sun?.dir || [0, 0, 1],
      long = Math.hypot(...way) || 1;
    return way.map(part => part / long);
  }
  if (typeof from !== 'object' || !Number.isFinite(from?.Facing)) return null;
  const { Facing, Height = 0 } = from,
    level = Math.cos(Height * DEGREE);
  return [Math.cos(Facing * DEGREE) * level, Math.sin(Facing * DEGREE) * level, Math.sin(Height * DEGREE)];
}

// The way from a unit to what may reach it, of length 1.
export function wayFrom(from, unit, environment) {
  const place = from.isSquad ? leadOf(from) || from : from;
  if (!isPlace(place)) return wayTo(from, environment);
  const way = [place.x - unit.x, place.y - unit.y, (place.z || 0) - (unit.z || 0)],
    long = Math.hypot(...way) || 1;
  return way.map(part => part / long);
}

// Whether nothing stands between a unit and another unit, a place or the far end of a direction.
export function isExposed(world, entity, from, environment) {
  const unit = leadOf(entity);
  if (!unit) return false;
  if (from.isSquad || isPlace(from)) return !isBehindCover(world, leadOf(from) || from, unit);
  const [x, y, z] = wayTo(from, environment),
    { min, max } = world,
    away = Math.max(LEAST_AWAY, min && max ? Math.hypot(max.x - min.x, max.y - min.y) : 0);
  return !isBehindCover(world, { x: unit.x + x * away, y: unit.y + y * away, z: (unit.z || 0) + z * away }, unit);
}

// The share a shield is filled to from now on, on every side of it. seconds: it is out for so long, holds nothing back and
// then fills from nothing.
export function setShield(unit, share, seconds = 0) {
  if (!(unit.maxShield > 0)) return;
  const kept = Math.min(1, Math.max(0, seconds > 0 ? 0 : share)),
    { shieldSides } = unit;
  unit.shield = unit.maxShield * kept;
  if (shieldSides) shieldSides.left = shieldSides.most.map(most => most * kept);
  unit.shieldDownTimer = Math.max(0, seconds);
  unit.shieldBarDown = seconds > 0;
}

// Breaks the locks on these craft (on) and those they have themselves (by), and with isInFlight what is on its way
// already flies straight on.
export function breakLocks({ world, spaceShooter }, units, { on = true, by = true, isInFlight = false }) {
  const meant = new Set(units),
    isBroken = (craft, target) => (on && meant.has(target)) || (by && meant.has(craft));
  if (spaceShooter?.me && isBroken(spaceShooter.me, spaceShooter.target)) spaceShooter.breakLock();
  const { combatPilots } = spaceShooter || {};
  if (combatPilots)
    for (const craft of world.units) {
      const target = craft.isFighter && !craft.dead && !craft.pilot && craft.fstate?.mind?.target;
      if (target && isBroken(craft, target)) combatPilots.missiles.lostLock(craft, LOCKS_AGAIN * lockTimes(world, craft, target));
    }
  const { net } = spaceShooter || {},
    ids = units.map(({ id }) => id);
  for (const peer of net?.peers || []) net.session?.send(peer, { k: 'ss-unlock', on: on ? ids : [], by: by ? ids : [] });
  if (!isInFlight) return;
  for (const shot of world.projectiles)
    if (shot.homing && !shot.dead && isBroken(shot.from, shot.target)) {
      shot.target = shot.targetHp = null;
      shot.scan = 0;
    }
}

// What a script says something comes from: a unit, a position, "Sun" or { Facing, Height }.
export function sourceOf(scripts, from, call) {
  const source = scripts.of(from) || scripts.at(from) || from;
  if (!source || (!source.isSquad && !isPlace(source) && !wayTo(source)))
    throw new Error(`${call} needs a unit, a position, "Sun" or a table with Facing`);
  return source;
}

// Functions for the Lua object Battle.
export function eventFunctions(scripts) {
  const { world } = scripts;
  const unitOf = (value, call) => {
    const entity = scripts.land ? null : value?.__entity;
    if (!entity) throw new Error(`Battle.${call} needs a craft, squadron or ship of a battle in space`);
    return entity;
  };
  // one craft, squadron or ship, a list of them, or "All" for every unit of the battle, as single craft
  const craftOf = (value, call) => {
    if (value === 'All') return scripts.land ? [] : world.units.filter(unit => !unit.dead);
    const list = value && typeof value === 'object' && !value.__entity ? Object.values(value) : [value];
    return list
      .map(unit => unitOf(unit, call))
      .flatMap(entity => (entity.isSquad ? entity.fighters.filter(craft => !craft.dead) : [entity]));
  };
  return {
    Set_Shields: (units, share, seconds) => {
      for (const unit of craftOf(units, 'Set_Shields')) setShield(unit, asNumber(share), asNumber(seconds));
    },
    Break_Locks: (units, { On = true, By = true, Missiles = false } = {}) =>
      breakLocks(scripts.game, craftOf(units, 'Break_Locks'), { on: On === true, by: By === true, isInFlight: Missiles === true }),
    Is_Exposed: (unit, from) =>
      isExposed(world, unitOf(unit, 'Is_Exposed'), sourceOf(scripts, from, 'Battle.Is_Exposed'), scripts.game.map?.environment)
  };
}
