// Missiles of fighters and bombers that see only what is ahead of them, for modes that ask for it (the rules Missile_Cone
// and Torpedo_Cone): they turn slowly after their target and lose it once it is out of sight, so a hard turn shakes
// them off. A missile without a target takes the first enemy that comes in sight, so it can be fired without a lock.
import { hiddenShare, missileSight } from './battleclouds.js';
import { isTorpedo } from './repairships.js';

const DEGREES = Math.PI / 180;
const LOOKS_EVERY = 0.3;

// How the missile a craft fires at this target sees and flies; null when it homes as its game has it. A torpedo at a ship
// always does, and so does what a bomber fires at one when those have a speed of their own.
export function sightOf(rules, shooter, proj, target) {
  if (!rules || !shooter.isFighter) return null;
  const torpedo = isTorpedo(proj),
    sight = torpedo ? rules.Torpedo_Cone : rules.Missile_Cone;
  if (!sight || (torpedo && !target.isFighter) || torpedoAtShip(rules, shooter, proj, target)) return null;
  return {
    least: Math.cos(sight * DEGREES),
    turn: (torpedo ? rules.Torpedo_Turning : rules.Missile_Turning) * DEGREES,
    speed: torpedo ? rules.Torpedo_Speed : rules.Missile_Speed,
    firedAt: target, // also once it has lost it
    looksAt: 0,
    seesAgainAt: 0, // (battleclouds.js)
    seen: null // where its target was then
  };
}

// How fast a craft's torpedo at a ship, or any missile of a bomber, flies and turns, where the rules say so; else null.
export function torpedoAtShip(rules, shooter, proj, target) {
  if (!rules?.Torpedo_Ship_Speed || !shooter.isFighter || !target || target.isFighter) return null;
  if (!isTorpedo(proj) && !shooter.squad?.isBomber) return null;
  return { speed: rules.Torpedo_Ship_Speed, turn: rules.Torpedo_Ship_Turning * DEGREES };
}

const isInSight = (shot, target, least = shot.sight.least) => {
  const x = target.x - shot.x,
    y = target.y - shot.y,
    z = (target.z || 0) - shot.z;
  return x * shot.vx + y * shot.vy + z * shot.vz >= least * Math.hypot(x, y, z) * shot.speed;
};

// Before each step of the shot: drops a target out of sight, and now and then looks for another.
export function keepInSight(world, shot) {
  const { sight, target } = shot,
    isThere = target && !target.dead && !target.free && !target.hyper;
  if (isThere && world.time < sight.seesAgainAt) return;
  // (through a cloud it sees less wide, and between two looks it flies for where its target was)
  const { least, every } = missileSight(world, sight.least, isThere ? hiddenShare(world, shot, target) : 0);
  if (isThere && isInSight(shot, target, least)) {
    sight.seesAgainAt = world.time + every;
    sight.seen = every ? { x: target.x, y: target.y, z: target.z || 0 } : null;
    return;
  }
  sight.seen = null;
  shot.target = shot.targetHp = null;
  if (world.time < sight.looksAt || !(shot.scan > 0)) return;
  sight.looksAt = world.time + LOOKS_EVERY;
  const found = world.seekTarget(shot);
  if (found && isInSight(shot, found)) shot.target = found;
}
