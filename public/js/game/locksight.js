// Whether a pilot sees what a missile is to lock on to, for a mode whose script sets the rule Lock_Needs_Sight: the hulls of
// ships and stations, rocks, and over land the ground, buildings and solid things on it cut the line, trees and bushes do
// not. Asked for the player's own lock (spaceshooter.js) and before a computer pilot fires (sim.js).
import { isPlant } from './groundthings.js';
import { isTorpedo } from './repairships.js';
import { flownThrough } from './sim.js';

const EVERY = 0.1; // seconds between two looks of a player's lock
const SHORT = 15; // units before the middle of a craft at which the line ends
const MOST_SHORT = 0.9; // and the share of the line it is cut by at most
const TO_TOP = 0.8; // how far up from its middle to its top a building is looked at as well

// Missiles that follow only what is ahead of them can be fired at any time.
export const needsLock = (rules, proj) => isTorpedo(proj) || !rules?.Missile_Cone;

const isSeenThrough = (thing, target) => thing.unit === target || isPlant(thing.type?.name || '');

// Whether the hull of a ship, a station or a rock is on a line. Over land what stands on the ground is asked for there.
function isHullBetween(world, line, ends) {
  const [x0, y0, z0, x1, y1, z1] = line,
    way = [x1 - x0, y1 - y0, z1 - z0],
    long = way[0] ** 2 + way[1] ** 2 + way[2] ** 2 || 1;
  for (const unit of world.units || []) {
    if (unit.isFighter || unit.dead || unit.hyper || ends.includes(unit) || (!unit.coll && !unit.lookBox)) continue;
    if ((world.ground && unit.isStructure) || flownThrough(unit)) continue;
    const to = [unit.x - x0, unit.y - y0, (unit.z || 0) - z0],
      along = Math.min(1, Math.max(0, (to[0] * way[0] + to[1] * way[1] + to[2] * way[2]) / long)),
      reach = Math.max(unit.hitRadius || 0, unit.collR || 0, unit.visualRadius || 0);
    if (Math.hypot(to[0] - way[0] * along, to[1] - way[1] * along, to[2] - way[2] * along) > reach) continue;
    if ((unit.coll ? world.meshStep(unit, ...line, true) : (world.lookStep?.(unit, ...line) ?? -1)) >= 0) return true;
  }
  return false;
}

export function isBehindCover(world, craft, target) {
  if (!target) return false;
  const { ground } = world,
    fromZ = craft.z || 0,
    middle = (target.z || 0) + (target.isFighter ? 0 : target.hitZ || 0),
    distance = Math.hypot(target.x - craft.x, target.y - craft.y, middle - fromZ),
    share = 1 - Math.min(MOST_SHORT, (SHORT + (target.isFighter ? 0 : target.hitRadius || 0)) / Math.max(1, distance)),
    isCut = height => {
      const line = [
        craft.x,
        craft.y,
        fromZ,
        craft.x + (target.x - craft.x) * share,
        craft.y + (target.y - craft.y) * share,
        fromZ + (height - fromZ) * share
      ];
      return (
        (!!ground &&
          (ground.hitGround(...line) >= 0 || ground.standing.hit(...line, null, false, thing => isSeenThrough(thing, target)) >= 0)) ||
        isHullBetween(world, line, [craft, target])
      );
    };
  // (over a rise the top of a building or ship is still seen)
  return isCut(middle) && (target.isFighter || isCut(middle + TO_TOP * (target.hitC || 0)));
}

// Whether a missile a computer pilot would fire has no lock for it.
export const isLockCut = (world, craft, { proj }, target) =>
  !!world.controlRules?.values.Lock_Needs_Sight && needsLock(world.controlRules.values, proj) && isBehindCover(world, craft, target);

// The line from a player's craft to its target.
export class LockSight {
  constructor() {
    this.target = null;
    this.next = 0;
    this.isCut = false;
  }

  look(world, craft, target) {
    const { controlRules, time } = world;
    if (!controlRules?.values.Lock_Needs_Sight) return (this.isCut = false);
    if (target !== this.target || time >= this.next || time < this.next - EVERY) {
      this.target = target;
      this.next = time + EVERY;
      this.isCut = isBehindCover(world, craft, target);
    }
    return this.isCut;
  }
}
